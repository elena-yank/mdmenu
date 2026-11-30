/**
 * Проверка пароля администратора.
 *
 * Сам пароль и его хеш в клиентскую сборку не попадают: браузер отправляет
 * пароль на сервер (`POST /api/admin/verify`), а сервер сверяет его с
 * PBKDF2-хешем из `admin-password.json`. Так хеш нельзя скачать вместе с
 * JS-бандлом и подобрать пароль офлайн.
 *
 * Серверные операции (публикация содержимого, настройки и обновление
 * рейтинга, сохранение токена) всё равно требуют этот же пароль, поэтому
 * обойти клиентскую проверку и что-то сохранить посторонний не сможет.
 */

/** Эндпоинт проверки пароля. `BASE_URL` всегда заканчивается на `/`. */
const VERIFY_URL = `${import.meta.env.BASE_URL}api/admin/verify`;

export type PasswordCheckResult =
  | { ok: true }
  | { ok: false; error: string; offline?: boolean };

/** Доступна ли защищённая передача пароля (HTTPS или localhost). */
export const isPasswordCheckSupported = (): boolean =>
  typeof window !== 'undefined' && window.isSecureContext;

/** Проверяет пароль на сервере. */
export const verifyPassword = async (
  password: string,
): Promise<PasswordCheckResult> => {
  if (!password) {
    return { ok: false, error: 'Введите пароль.' };
  }

  let response: Response;
  try {
    response = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error:
        'Сервер недоступен. Проверьте, что контейнер запущен, и повторите.',
    };
  }

  if (response.ok) {
    return { ok: true };
  }

  if (response.status === 429) {
    return {
      ok: false,
      error: 'Слишком много попыток входа. Подождите несколько минут.',
    };
  }

  if (response.status === 401) {
    return { ok: false, error: 'Неверный пароль. Попробуйте ещё раз.' };
  }

  return {
    ok: false,
    error: `Не удалось проверить пароль (код ${response.status}).`,
  };
};
