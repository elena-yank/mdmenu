/**
 * Проверка пароля администратора.
 *
 * В коде НЕТ самого пароля — хранится только соль и результат
 * PBKDF2-HMAC-SHA256 (в `admin-password.json`). Проверка выполняется
 * в браузере через Web Crypto, поэтому даже зная хеш восстановить пароль
 * перебором крайне дорого.
 *
 * Тот же файл читает сервер ([`server/index.mjs`](server/index.mjs)) и
 * проверяет пароль при публикации содержимого, так что правки не может
 * сохранить посторонний, даже если обойдёт клиентскую проверку.
 */

import passwordConfig from '../../admin-password.json';

/** Соль в base64 (16 случайных байт). */
const SALT_BASE64 = passwordConfig.salt;

/** Количество итераций PBKDF2. */
const ITERATIONS = passwordConfig.iterations;

/** Ожидаемый ключ PBKDF2 (32 байта) в base64. */
const HASH_BASE64 = passwordConfig.hash;

const base64ToArrayBuffer = (value: string): ArrayBuffer => {
  const binary = atob(value);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return buffer;
};

/** Сравнение без утечки по времени. */
const timingSafeEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
};

/** Доступен ли Web Crypto (нужен HTTPS или localhost). */
export const isPasswordCheckSupported = (): boolean =>
  typeof crypto !== 'undefined' && Boolean(crypto.subtle);

/** Возвращает true, если пароль совпадает с сохранённым хешем. */
export const verifyPassword = async (password: string): Promise<boolean> => {
  if (!isPasswordCheckSupported() || !password) {
    return false;
  }

  try {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: base64ToArrayBuffer(SALT_BASE64),
        iterations: ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      256,
    );

    return timingSafeEqual(
      new Uint8Array(bits),
      new Uint8Array(base64ToArrayBuffer(HASH_BASE64)),
    );
  } catch {
    return false;
  }
};
