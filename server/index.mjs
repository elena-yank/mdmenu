/**
 * Сервер мини-приложения.
 *
 * Делает две вещи:
 *  1. раздаёт собранную статику из `dist` по подпути `/worldmenu/`;
 *  2. хранит опубликованное содержимое (`content` + `links`) в JSON-файле
 *     и отдаёт его всем клиентам (включая WebView ВКонтакте).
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
 *  - ADMIN_PASSWORD — необязательный пароль в открытом виде; если задан,
 *                     используется вместо PBKDF2-хеша из `admin-password.json`;
 *  - MAX_BODY_BYTES — максимальный размер запроса с содержимым (по умолчанию 50 МБ).
 */
import { createServer } from 'node:http';
import { createReadStream, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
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
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 50 * 1024 * 1024);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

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

/** Читает сохранённое содержимое. Если файла нет — возвращает пустой снимок. */
const readSnapshot = async () => {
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
      console.warn('[server] не удалось прочитать данные:', error);
    }
    return { content: null, links: null, updatedAt: null };
  }
};

/** Атомарно сохраняет содержимое: временный файл + rename. */
const writeSnapshot = async (snapshot) => {
  await mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
  await rename(tmpFile, DATA_FILE);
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
    sendJson(res, 200, snapshot);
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

  const snapshot = {
    content: parsed.content ?? null,
    links: parsed.links ?? null,
    updatedAt: new Date().toISOString(),
  };

  try {
    await writeSnapshot(snapshot);
  } catch (error) {
    console.error('[server] не удалось сохранить содержимое:', error);
    sendJson(res, 500, { error: 'Не удалось сохранить содержимое на сервере.' });
    return;
  }

  sendJson(res, 200, snapshot);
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

server.listen(PORT, () => {
  console.log(
    `[server] http://0.0.0.0:${PORT}${BASE_PATH}/ — статика: ${STATIC_DIR}, данные: ${DATA_FILE}`,
  );
});
