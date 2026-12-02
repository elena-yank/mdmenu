/**
 * Загрузка файлов на сервер и галерея загруженных изображений.
 *
 * Раньше картинка из админки сохранялась прямо в содержимое как data URL.
 * Один снимок с несколькими фотографиями вырастал до десятков мегабайт:
 * приложение ВК скачивало его при каждом запуске, поэтому новая версия
 * появлялась с большой задержкой. Теперь файл лежит на сервере
 * (`DATA_DIR/uploads`), а в содержимом хранится только ссылка.
 */
import { useEffect, useState } from 'react';

/** Эндпоинт загрузок. `BASE_URL` всегда заканчивается на `/`. */
const UPLOADS_URL = `${import.meta.env.BASE_URL}api/uploads`;

/**
 * Пароль администратора для запросов загрузки.
 *
 * Хранится только в памяти страницы: он уже есть в админке после входа,
 * а сервер всё равно проверяет его на каждом запросе.
 */
let adminPassword = '';

/** Запоминает пароль после входа в админку. */
export const setUploadsPassword = (password: string): void => {
  adminPassword = password;
};

/** Задавать файлы можно только после входа в админку. */
export const isUploadsAvailable = (): boolean => Boolean(adminPassword);

export interface UploadedFile {
  id: string;
  /** Исходное имя файла. */
  name: string;
  /** MIME-тип. */
  mime: string;
  /** Размер в байтах. */
  size: number;
  /** Время загрузки в ISO-формате. */
  uploadedAt: string;
  /** Публичный адрес файла. */
  url: string;
}

const isUploadedFile = (value: unknown): value is UploadedFile => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const entry = value as Partial<UploadedFile>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.url === 'string'
  );
};

const authHeaders = (): Record<string, string> =>
  adminPassword ? { 'X-Admin-Password': adminPassword } : {};

/** Кеш списка галереи: не дёргаем сервер из каждого поля редактора. */
let cachedFiles: UploadedFile[] | null = null;
let pendingList: Promise<UploadedFile[]> | null = null;

const rememberFile = (file: UploadedFile): void => {
  cachedFiles = [file, ...(cachedFiles ?? []).filter((item) => item.id !== file.id)];
};

/** Список загруженных файлов (кешируется на время сеанса). */
export const listUploads = async (force = false): Promise<UploadedFile[]> => {
  if (!adminPassword) {
    return [];
  }
  if (!force && cachedFiles) {
    return cachedFiles;
  }
  if (pendingList) {
    return pendingList;
  }

  pendingList = (async () => {
    try {
      const response = await fetch(UPLOADS_URL, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json', ...authHeaders() },
      });
      if (!response.ok) {
        return cachedFiles ?? [];
      }
      const data = (await response.json()) as { files?: unknown };
      const files = Array.isArray(data.files)
        ? data.files.filter(isUploadedFile)
        : [];
      cachedFiles = files;
      return files;
    } catch {
      return cachedFiles ?? [];
    } finally {
      pendingList = null;
    }
  })();

  return pendingList;
};

/** Загружает двоичные данные на сервер. `null` — сервер недоступен. */
const uploadBlob = async (
  blob: Blob,
  name: string,
): Promise<UploadedFile | null> => {
  if (!adminPassword) {
    return null;
  }

  try {
    const response = await fetch(UPLOADS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(name || 'file'),
        ...authHeaders(),
      },
      body: blob,
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as { file?: unknown };
    if (!isUploadedFile(data.file)) {
      return null;
    }
    rememberFile(data.file);
    return data.file;
  } catch {
    return null;
  }
};

/** Загружает выбранный в админке файл. */
export const uploadFile = (file: File): Promise<UploadedFile | null> =>
  uploadBlob(file, file.name);

/** Удаляет файл из галереи (и с диска сервера). */
export const deleteUpload = async (id: string): Promise<boolean> => {
  if (!adminPassword) {
    return false;
  }
  try {
    const response = await fetch(`${UPLOADS_URL}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (!response.ok) {
      return false;
    }
    cachedFiles = (cachedFiles ?? []).filter((file) => file.id !== id);
    return true;
  } catch {
    return false;
  }
};

/** Хук со списком загруженных файлов для галереи в редакторе. */
export const useUploads = (): UploadedFile[] => {
  const [files, setFiles] = useState<UploadedFile[]>(cachedFiles ?? []);

  useEffect(() => {
    let active = true;
    void listUploads().then((next) => {
      if (active) {
        setFiles(next);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return files;
};

/** Разобранный data URL. */
interface ParsedDataUrl {
  blob: Blob;
  name: string;
}

const DATA_URL_RE = /^data:([^;,]+)(;base64)?,([\s\S]*)$/;

const parseDataUrl = (value: string): ParsedDataUrl | null => {
  const match = value.match(DATA_URL_RE);
  if (!match) {
    return null;
  }

  const mime = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] ?? '';

  try {
    if (isBase64) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return {
        blob: new Blob([bytes], { type: mime }),
        name: `upload${MIME_NAMES[mime] ?? ''}`,
      };
    }

    return {
      blob: new Blob([decodeURIComponent(payload)], { type: mime }),
      name: `upload${MIME_NAMES[mime] ?? ''}`,
    };
  } catch {
    return null;
  }
};

/** Расширение по типу — только для читаемого имени в галерее. */
const MIME_NAMES: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
  'application/pdf': '.pdf',
};

/**
 * Data URL внутри произвольной строки (в том числе в HTML визуального
 * редактора). Берём всё до кавычки/пробела/скобки.
 */
const INLINE_DATA_URL_RE = /data:[a-z]+\/[-+.a-z0-9]+(?:;base64)?,[^"'\s<>)]+/gi;

export interface DataUrlMigration {
  /** Значение с загруженными файлами вместо data URL. */
  value: unknown;
  /** Сколько data URL удалось перенести на сервер. */
  replaced: number;
  /** Сколько data URL загрузить не удалось (остались как есть). */
  failed: number;
}

/**
 * Переносит data URL из содержимого на сервер.
 *
 * Вызывается перед публикацией: старые картинки, сохранённые как data URL,
 * один раз загружаются в галерею и заменяются ссылками. После этого снимок
 * снова становится компактным.
 */
export const migrateDataUrls = async (
  value: unknown,
): Promise<DataUrlMigration> => {
  const uploaded = new Map<string, string>();
  let replaced = 0;
  let failed = 0;

  const uploadOnce = async (dataUrl: string): Promise<string | null> => {
    const known = uploaded.get(dataUrl);
    if (known) {
      return known;
    }
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) {
      failed += 1;
      return null;
    }
    const file = await uploadBlob(parsed.blob, parsed.name);
    if (!file) {
      failed += 1;
      return null;
    }
    uploaded.set(dataUrl, file.url);
    replaced += 1;
    return file.url;
  };

  const migrateString = async (text: string): Promise<string> => {
    const matches = text.match(INLINE_DATA_URL_RE);
    if (!matches) {
      return text;
    }

    let result = text;
    for (const dataUrl of new Set(matches)) {
      const url = await uploadOnce(dataUrl);
      if (url) {
        result = result.split(dataUrl).join(url);
      }
    }
    return result;
  };

  const walk = async (node: unknown): Promise<unknown> => {
    if (typeof node === 'string') {
      return migrateString(node);
    }
    if (Array.isArray(node)) {
      const next: unknown[] = [];
      for (const item of node) {
        next.push(await walk(item));
      }
      return next;
    }
    if (node && typeof node === 'object') {
      const next: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(node)) {
        next[key] = await walk(item);
      }
      return next;
    }
    return node;
  };

  const migrated = await walk(value);
  return { value: migrated, replaced, failed };
};
