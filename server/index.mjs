/**
 * Сервер мини-приложения.
 *
 * Делает две вещи:
 *  1. раздаёт собранную статику из `dist` по подпути `/worldmenu/`;
 *  2. хранит опубликованное содержимое (`content` + `links`) в PostgreSQL
 *     (если задан `DATABASE_URL`) или в JSON-файле, и отдаёт его всем
 *     клиентам (включая WebView ВКонтакте).
 *
 * Без этого правки из админки жили только в localStorage браузера
 * администратора и не попадали в приложение ВК.
 *
 * Запуск: `node server/index.mjs`.
 *
 * Переменные окружения:
 *  - PORT          — порт (по умолчанию 8080);
 *  - BASE_PATH     — подпуть приложения (по умолчанию `/worldmenu`);
 *  - STATIC_DIR    — папка со сборкой (по умолчанию `./dist`);
 *  - DATA_DIR      — папка с данными (по умолчанию `./data`);
 *  - DATABASE_URL  — строка подключения PostgreSQL, например
 *                    `postgresql://postgres:password@localhost:5432/vidget`.
 *                    Если задана — содержимое хранится в базе (и дублируется
 *                    в JSON-файл как зеркало). Если нет — только в файле;
 *  - DB_CONNECT_ATTEMPTS — сколько раз пробовать подключиться к базе
 *                    при старте (по умолчанию 10, пауза 2 с);
 *  - BACKUP_LIMIT  — сколько резервных копий хранить (по умолчанию 20);
 *  - ADMIN_PASSWORD — необязательный пароль в открытом виде; если задан,
 *                     используется вместо PBKDF2-хеша из `admin-password.json`;
 *  - MAX_BODY_BYTES — максимальный размер запроса с содержимым (по умолчанию 50 МБ).
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pbkdf2Sync, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8080);
const BASE_PATH = (process.env.BASE_PATH ?? '/worldmenu').replace(/\/+$/, '');
const STATIC_DIR = resolve(process.env.STATIC_DIR || join(ROOT, 'dist'));
const DATA_DIR = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const DATA_FILE = join(DATA_DIR, 'content.json');
const BACKUP_DIR = join(DATA_DIR, 'backups');
const BACKUP_LIMIT = Number(process.env.BACKUP_LIMIT || 20);
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 50 * 1024 * 1024);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

const DATABASE_URL = process.env.DATABASE_URL || '';
const DB_CONNECT_ATTEMPTS = Number(process.env.DB_CONNECT_ATTEMPTS || 10);
const DB_TABLE = 'app_content';

/** Пул PostgreSQL. `null` — храним содержимое в JSON-файле. */
let pool = null;

/** Запущены ли мы внутри контейнера (нужно для проверки тома данных). */
const IN_DOCKER = existsSync('/.dockerenv');

/**
 * Как смонтирован каталог данных.
 *
 * Это критично для сохранности правок: если контейнер запущен без `-v`,
 * Docker создаёт АНОНИМНЫЙ том (из-за `VOLUME` в Dockerfile). При удалении
 * контейнера такой том остаётся «висячим», а новый контейнер получает
 * пустой — именно так правки админки и «сбрасываются» после пересоздания.
 *
 * Возвращает:
 *  - `named`     — именованный том (`-v vidget-data:/app/data`) — безопасно;
 *  - `bind`      — папка хоста (`-v /opt/vidget/data:/app/data`) — безопасно;
 *  - `anonymous` — анонимный том Docker — данные привязаны к контейнеру;
 *  - `none`      — том не смонтирован, пишем в слой контейнера;
 *  - `unknown`   — не удалось определить (не Linux, нет /proc).
 */
const detectDataMount = () => {
  try {
    const mountInfo = readFileSync('/proc/self/mountinfo', 'utf8');
    const line = mountInfo
      .split('\n')
      .find((entry) => entry.split(' ')[4] === DATA_DIR);
    if (!line) {
      return { kind: 'none' };
    }

    // Поле 4 (индекс 3) — корень монтирования внутри устройства.
    const root = line.split(' ')[3] ?? '';
    const anonymous = root.match(/\/volumes\/([0-9a-f]{64})\/_data$/);
    if (anonymous) {
      return { kind: 'anonymous' };
    }
    const named = root.match(/\/volumes\/([^/]+)\/_data$/);
    if (named) {
      return { kind: 'named', name: named[1] };
    }
    if (root.startsWith('/')) {
      return { kind: 'bind', path: root };
    }
  } catch {
    // Не Linux или /proc недоступен — просто не знаем.
  }
  return { kind: 'unknown' };
};

/**
 * Сведения о хранилище для API и логов. Клиент показывает их в админке,
 * чтобы администратор сразу видел, переживут ли правки пересоздание
 * контейнера.
 */
const getStorageInfo = () => {
  const mount = detectDataMount();
  return {
    storage: pool ? 'postgres' : 'file',
    databaseConfigured: Boolean(DATABASE_URL),
    dataMount: mount.kind,
    dataVolumeName: mount.name ?? null,
    // В PostgreSQL данные живут отдельно от контейнера. Файл — только
    // на именованном томе или папке хоста. `unknown` — не Linux: считаем,
    // что данные лежат на диске хоста (локальная разработка).
    persistent:
      Boolean(pool) ||
      mount.kind === 'named' ||
      mount.kind === 'bind' ||
      mount.kind === 'unknown' ||
      (mount.kind === 'none' && !IN_DOCKER),
  };
};

/** Громко предупреждает о конфигурации, в которой правки можно потерять. */
const warnAboutStorage = () => {
  const info = getStorageInfo();

  if (info.storage === 'file' && info.databaseConfigured) {
    console.error(
      '[server] ВНИМАНИЕ: DATABASE_URL задан, но PostgreSQL недоступен — ' +
        'данные пишутся в JSON-файл. Проверьте, что база запущена и строка ' +
        'подключения верна.',
    );
  }

  if (info.storage === 'file' && info.dataMount === 'anonymous') {
    console.error(
      '[server] ВНИМАНИЕ: /app/data — АНОНИМНЫЙ том Docker. Он привязан к ' +
        'текущему контейнеру: после `docker rm` новый контейнер получит пустой ' +
        'том, и правки админки пропадут. Запускайте с ' +
        '`-v vidget-data:/app/data`.',
    );
  }

  if (info.storage === 'file' && info.dataMount === 'none' && IN_DOCKER) {
    console.warn(
      '[server] ВНИМАНИЕ: /app/data не смонтирован постоянным томом — при ' +
        'пересоздании контейнера правки пропадут. Добавьте ' +
        '`-v vidget-data:/app/data`.',
    );
  }
};

const PASSWORD_CONFIG = JSON.parse(
  readFileSync(join(ROOT, 'admin-password.json'), 'utf8'),
);

/** Проверка пароля администратора: либо env-пароль, либо PBKDF2-хеш. */
const verifyPassword = (password) => {
  if (!password) {
    return false;
  }

  if (ADMIN_PASSWORD) {
    const provided = Buffer.from(password);
    const expected = Buffer.from(ADMIN_PASSWORD);
    return (
      provided.length === expected.length && timingSafeEqual(provided, expected)
    );
  }

  try {
    const salt = Buffer.from(PASSWORD_CONFIG.salt, 'base64');
    const expected = Buffer.from(PASSWORD_CONFIG.hash, 'base64');
    const actual = pbkdf2Sync(
      password,
      salt,
      PASSWORD_CONFIG.iterations,
      expected.length,
      'sha256',
    );
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const COMPRESSIBLE = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.svg',
  '.txt',
  '.map',
]);

const sendJson = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
};

const readRequestBody = (req, limit) =>
  new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error('Слишком большой запрос');
        error.code = 'TOO_LARGE';
        rejectBody(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', rejectBody);
  });

/** Снимок из JSON-файла: используется как зеркало и как резервный вариант. */
const readFileSnapshot = async () => {
  try {
    const raw = await readFile(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      content: parsed?.content ?? null,
      links: parsed?.links ?? null,
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('[server] не удалось прочитать данные из файла:', error.message);
    }
    return { content: null, links: null, updatedAt: null };
  }
};

/** Преобразует строку таблицы PostgreSQL в снимок для API. */
const rowToSnapshot = (row) => {
  if (!row) {
    return null;
  }

  const updated = row.updated_at;
  return {
    content: row.content ?? null,
    links: row.links ?? null,
    updatedAt:
      updated instanceof Date
        ? updated.toISOString()
        : typeof updated === 'string'
          ? new Date(updated).toISOString()
          : null,
  };
};

/** Атомарно сохраняет содержимое в JSON-файл: временный файл + rename. */
const writeFileSnapshot = async (snapshot) => {
  await mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
  await rename(tmpFile, DATA_FILE);
};

/** Удаляет старые резервные копии, оставляя последние BACKUP_LIMIT. */
const pruneBackups = async () => {
  try {
    const entries = await readdir(BACKUP_DIR);
    const files = entries
      .filter((name) => /^content-.*\.json$/.test(name))
      .sort();
    const extra = files.length - BACKUP_LIMIT;
    for (let index = 0; index < extra; index += 1) {
      await unlink(join(BACKUP_DIR, files[index]));
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.warn('[server] не удалось почистить резервные копии:', error.message);
    }
  }
};

/**
 * Резервная копия предыдущей версии. Пишется при каждом сохранении и не
 * зависит от основного хранилища — страховка от случайной перезаписи.
 */
const backupSnapshot = async (snapshot) => {
  if (!snapshot || (!snapshot.content && !snapshot.links)) {
    return;
  }

  try {
    await mkdir(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await writeFile(
      join(BACKUP_DIR, `content-${stamp}.json`),
      JSON.stringify(snapshot, null, 2),
      'utf8',
    );
    await pruneBackups();
  } catch (error) {
    console.warn('[server] не удалось создать резервную копию:', error.message);
  }
};

/** Читает содержимое: PostgreSQL → JSON-файл → пустой снимок. */
const readSnapshot = async () => {
  if (pool) {
    try {
      const { rows } = await pool.query(
        `SELECT content, links, updated_at FROM ${DB_TABLE} WHERE id = 1`,
      );
      const snapshot = rowToSnapshot(rows[0]);
      if (snapshot && (snapshot.content || snapshot.links)) {
        return snapshot;
      }
    } catch (error) {
      console.warn(
        '[server] PostgreSQL: не удалось прочитать данные:',
        error.message,
      );
    }
  }

  return readFileSnapshot();
};

/**
 * Сохраняет снимок. Если подключён PostgreSQL — пишет в таблицу и дублирует
 * в JSON-файл; если база недоступна — остаётся файл, чтобы ничего не потерять.
 */
const writeSnapshot = async (snapshot) => {
  if (pool) {
    try {
      const { rows } = await pool.query(
        `INSERT INTO ${DB_TABLE} (id, content, links, updated_at)
         VALUES (1, $1::jsonb, $2::jsonb, now())
         ON CONFLICT (id) DO UPDATE
           SET content = EXCLUDED.content,
               links = EXCLUDED.links,
               updated_at = now()
         RETURNING content, links, updated_at`,
        [JSON.stringify(snapshot.content), JSON.stringify(snapshot.links)],
      );
      const saved = rowToSnapshot(rows[0]) ?? snapshot;
      // Зеркало в файл: быстрый откат и работа без базы.
      await writeFileSnapshot(saved).catch((error) =>
        console.warn('[server] не удалось записать зеркало:', error.message),
      );
      return saved;
    } catch (error) {
      console.error(
        '[server] PostgreSQL: не удалось сохранить, пишу в JSON-файл:',
        error.message,
      );
    }
  }

  await writeFileSnapshot(snapshot);
  return snapshot;
};

/** Подключение к PostgreSQL с повторами: база может стартовать позже. */
const initPostgres = async () => {
  let pg;
  try {
    pg = await import('pg');
  } catch {
    console.error(
      '[server] DATABASE_URL задан, но пакет "pg" не установлен — ' +
        'работаю с JSON-файлом. Выполните `npm install`.',
    );
    return false;
  }

  pool = new pg.default.Pool({
    connectionString: DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
  });
  pool.on('error', (error) => {
    console.error('[server] ошибка соединения PostgreSQL:', error.message);
  });

  for (let attempt = 1; attempt <= DB_CONNECT_ATTEMPTS; attempt += 1) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS ${DB_TABLE} (
          id smallint PRIMARY KEY DEFAULT 1,
          content jsonb,
          links jsonb,
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT ${DB_TABLE}_single_row CHECK (id = 1)
        )
      `);
      return true;
    } catch (error) {
      console.warn(
        `[server] PostgreSQL недоступен (попытка ${attempt}/${DB_CONNECT_ATTEMPTS}): ${error.message}`,
      );
      if (attempt === DB_CONNECT_ATTEMPTS) {
        await pool.end().catch(() => {});
        pool = null;
        return false;
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 2000));
    }
  }

  return false;
};

/**
 * Готовит хранилище к работе: подключает PostgreSQL и переносит туда данные
 * из старого JSON-файла, если таблица ещё пуста.
 */
const prepareStorage = async () => {
  if (DATABASE_URL) {
    await initPostgres();
  }

  if (pool) {
    try {
      const { rows } = await pool.query(
        `SELECT content, links, updated_at FROM ${DB_TABLE} WHERE id = 1`,
      );
      const existing = rowToSnapshot(rows[0]);

      if (existing && (existing.content || existing.links)) {
        // Держим файловое зеркало свежим на случай проблем с базой.
        await writeFileSnapshot(existing).catch(() => {});
        console.log('[server] хранилище: PostgreSQL (данные загружены)');
        return;
      }

      const legacy = await readFileSnapshot();
      if (legacy.content || legacy.links) {
        await writeSnapshot(legacy);
        console.log(
          '[server] хранилище: PostgreSQL (данные перенесены из JSON-файла)',
        );
        return;
      }

      console.log('[server] хранилище: PostgreSQL (пусто — ждём публикацию)');
      return;
    } catch (error) {
      console.warn(
        '[server] PostgreSQL: ошибка инициализации хранилища:',
        error.message,
      );
    }
  }

  console.log(`[server] хранилище: JSON-файл ${DATA_FILE}`);
};

const getAuthPassword = (req) => {
  const header = req.headers['x-admin-password'];
  if (typeof header === 'string' && header) {
    return header;
  }

  const authorization = req.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return authorization.slice('Bearer '.length).trim();
  }

  return '';
};

const handleApi = async (req, res) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    const snapshot = await readSnapshot();
    // storage/dataMount/persistent — чтобы админка показала, переживут ли
    // правки пересоздание контейнера.
    sendJson(res, 200, { ...snapshot, ...getStorageInfo() });
    return;
  }

  if (req.method !== 'PUT' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, HEAD, PUT, POST, OPTIONS');
    sendJson(res, 405, { error: 'Метод не поддерживается.' });
    return;
  }

  if (!verifyPassword(getAuthPassword(req))) {
    sendJson(res, 401, { error: 'Неверный пароль администратора.' });
    return;
  }

  let raw;
  try {
    raw = await readRequestBody(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error?.code === 'TOO_LARGE') {
      sendJson(res, 413, {
        error: `Слишком большой запрос (максимум ${Math.round(MAX_BODY_BYTES / 1024 / 1024)} МБ).`,
      });
      return;
    }
    sendJson(res, 400, { error: 'Не удалось прочитать запрос.' });
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    sendJson(res, 400, { error: 'Тело запроса — не JSON.' });
    return;
  }

  if (!parsed || typeof parsed !== 'object') {
    sendJson(res, 400, { error: 'Ожидается объект { content, links }.' });
    return;
  }

  // Защита от случайной публикации пустого снимка (например, из-за сбоя
  // клиента): пустая публикация не должна затирать уже сохранённые данные.
  if (parsed.content == null && parsed.links == null) {
    sendJson(res, 400, {
      error: 'Пустой снимок: нечего сохранять.',
    });
    return;
  }

  const snapshot = {
    content: parsed.content ?? null,
    links: parsed.links ?? null,
    updatedAt: new Date().toISOString(),
  };

  try {
    // Предыдущая версия уходит в резервные копии перед перезаписью.
    const previous = await readSnapshot();
    const saved = await writeSnapshot(snapshot);
    await backupSnapshot(previous);
    sendJson(res, 200, { ...saved, ...getStorageInfo() });
  } catch (error) {
    console.error('[server] не удалось сохранить содержимое:', error);
    sendJson(res, 500, { error: 'Не удалось сохранить содержимое на сервере.' });
    return;
  }
};

const serveStatic = async (req, res, relativePath) => {
  const safeRelative = relativePath.replace(/^\/+/, '');
  const filePath = resolve(STATIC_DIR, safeRelative);

  // Защита от выхода за пределы STATIC_DIR.
  if (filePath !== STATIC_DIR && !filePath.startsWith(STATIC_DIR + sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  let target = filePath;
  try {
    const info = await stat(target);
    if (info.isDirectory()) {
      target = join(target, 'index.html');
    }
  } catch {
    // Нет такого файла: для «страничных» путей отдаём index.html (SPA),
    // для файлов с расширением — честный 404.
    if (extname(safeRelative)) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    target = join(STATIC_DIR, 'index.html');
  }

  let fileInfo;
  try {
    fileInfo = await stat(target);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }

  const ext = extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isIndex = target === join(STATIC_DIR, 'index.html');
  const isAsset = safeRelative.startsWith('assets/');

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': isAsset
      ? 'public, max-age=31536000, immutable'
      : isIndex
        ? 'no-cache'
        : 'public, max-age=3600',
    Vary: 'Accept-Encoding',
  };

  if (req.method === 'HEAD') {
    headers['Content-Length'] = fileInfo.size;
    res.writeHead(200, headers);
    res.end();
    return;
  }

  const acceptsGzip =
    COMPRESSIBLE.has(ext) &&
    typeof req.headers['accept-encoding'] === 'string' &&
    req.headers['accept-encoding'].includes('gzip');

  if (acceptsGzip) {
    const buffer = await readFile(target);
    const compressed = gzipSync(buffer);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = compressed.length;
    res.writeHead(200, headers);
    res.end(compressed);
    return;
  }

  headers['Content-Length'] = fileInfo.size;
  res.writeHead(200, headers);
  createReadStream(target).pipe(res);
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        Allow: 'GET, HEAD, PUT, POST, OPTIONS',
        'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password, Authorization',
      });
      res.end();
      return;
    }

    if (pathname === '/healthz' || pathname === `${BASE_PATH}/healthz`) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok\n');
      return;
    }

    if (pathname === `${BASE_PATH}/api/content`) {
      await handleApi(req, res);
      return;
    }

    if (pathname === BASE_PATH) {
      res.writeHead(301, { Location: `${BASE_PATH}/` });
      res.end();
      return;
    }

    if (!pathname.startsWith(`${BASE_PATH}/`)) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const relativePath = pathname.slice(BASE_PATH.length + 1) || 'index.html';
    await serveStatic(req, res, relativePath);
  } catch (error) {
    console.error('[server] необработанная ошибка:', error);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Внутренняя ошибка сервера.' });
    } else {
      res.end();
    }
  }
});

/** Корректно закрывает пул соединений при остановке контейнера. */
const shutdown = async () => {
  if (pool) {
    await pool.end().catch(() => {});
  }
  process.exit(0);
};

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

const start = async () => {
  await prepareStorage();
  warnAboutStorage();
  server.listen(PORT, () => {
    const info = getStorageInfo();
    const mountLabel =
      info.dataMount === 'named'
        ? `том ${info.dataVolumeName ?? ''}`.trim()
        : info.dataMount;
    console.log(
      `[server] http://0.0.0.0:${PORT}${BASE_PATH}/ — статика: ${STATIC_DIR}, ` +
        `данные: ${pool ? 'PostgreSQL' : DATA_FILE}, ` +
        `каталог данных: ${mountLabel}`,
    );
  });
};

start().catch((error) => {
  console.error('[server] не удалось запустить сервер:', error);
  process.exit(1);
});
