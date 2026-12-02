/**
 * Синхронизация содержимого с сервером.
 *
 * Раньше правки админки лежали только в localStorage браузера, поэтому
 * в приложении ВК (другой WebView/устройство) их не было. Теперь:
 *  - при запуске приложение загружает опубликованное содержимое с сервера;
 *  - админка публикует изменения на сервер (с паролем администратора);
 *  - localStorage остаётся локальным кешем — если сервер недоступен,
 *    показываем последнюю известную версию, а не значения из `menu.ts`.
 */
import { applyContent, getContentSnapshot } from './contentStore';
import type { ContentMap } from './contentStore';
import { applyLinks, getLinksSnapshot } from './linkStore';
import type { TileLinksMap } from './linkStore';
import { applyRating } from './ratingStore';
import type {
  RatingDateRange,
  RatingPeriod,
  RatingSnapshot,
  RatingWeights,
} from './ratingStore';

/** Эндпоинт API. `BASE_URL` всегда заканчивается на `/`. */
const API_URL = `${import.meta.env.BASE_URL}api/content`;
/** Эндпоинт настроек и обновления рейтинга. */
const RATING_URL = `${import.meta.env.BASE_URL}api/rating`;
/** Эндпоинт публикации снимка, рассчитанного в браузере. */
const RATING_SNAPSHOT_URL = `${import.meta.env.BASE_URL}api/rating/snapshot`;
/** Эндпоинт токена доступа к статистике (только для админки). */
const RATING_TOKEN_URL = `${import.meta.env.BASE_URL}api/rating/token`;
/** Эндпоинт id сообщества для рейтинга (только для админки). */
const RATING_CONFIG_URL = `${import.meta.env.BASE_URL}api/rating/config`;
/** Эндпоинт диагностики доступа к статистике (только для админки). */
const RATING_CHECK_URL = `${import.meta.env.BASE_URL}api/rating/check`;

/** Где сервер хранит опубликованное содержимое. */
export type StorageKind = 'postgres' | 'file';

/** Как смонтирован каталог данных контейнера. */
export type DataMountKind = 'named' | 'anonymous' | 'bind' | 'none' | 'unknown';

export interface StorageInfo {
  storage: StorageKind;
  /** Задан ли DATABASE_URL (даже если база сейчас недоступна). */
  databaseConfigured: boolean;
  /** Последняя ошибка подключения к PostgreSQL (если база недоступна). */
  databaseError: string | null;
  dataMount: DataMountKind;
  dataVolumeName: string | null;
  /**
   * Переживут ли правки пересоздание контейнера: PostgreSQL, именованный том
   * или папка хоста — да; анонимный том или слой контейнера — нет.
   */
  persistent: boolean;
}

interface SnapshotPayload extends Partial<StorageInfo> {
  content?: unknown;
  links?: unknown;
  rating?: unknown;
  updatedAt?: string | null;
  error?: string;
}

export type PublishResult =
  | { ok: true }
  | { ok: false; error: string; offline?: boolean };

/**
 * Коды ответа, означающие «серверного хранилища сейчас нет» (неверный путь,
 * API не запущен, прокси не достучался, база недоступна). В этом случае
 * правки нужно сохранить локально, а не выбрасывать.
 */
const STORAGE_UNAVAILABLE_STATUSES = new Set([
  404, 405, 500, 501, 502, 503, 504,
]);

/** Версия, уже применённая в этом сеансе: не дёргаем React зря при опросе. */
let lastAppliedUpdatedAt: string | null = null;

/** Последние сведения о хранилище, полученные от сервера. */
let storageInfo: StorageInfo | null = null;

/** Запоминает сведения о хранилище из ответа API. */
const rememberStorage = (data: SnapshotPayload | null) => {
  if (data && (data.storage === 'postgres' || data.storage === 'file')) {
    storageInfo = {
      storage: data.storage,
      databaseConfigured: Boolean(data.databaseConfigured),
      databaseError:
        typeof data.databaseError === 'string' ? data.databaseError : null,
      dataMount: data.dataMount ?? 'unknown',
      dataVolumeName: data.dataVolumeName ?? null,
      persistent: Boolean(data.persistent),
    };
  }
};

/** Сведения о хранилище, уже известные этому сеансу (может быть `null`). */
export const getStorageInfo = (): StorageInfo | null => storageInfo;

/**
 * Запрашивает сохранённый снимок. Бросает ошибку, если сервер недоступен.
 *
 * При повторных запросах отправляет `If-None-Match` с уже применённой
 * версией: если содержимое не менялось, сервер отвечает `304` без тела.
 * Без этого приложение ВК при каждом запуске скачивало весь снимок заново
 * и подолгу показывало старую версию.
 */
const requestSnapshot = async (
  conditional = true,
): Promise<SnapshotPayload | null> => {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (conditional && lastAppliedUpdatedAt) {
    headers['If-None-Match'] = `"${lastAppliedUpdatedAt}"`;
  }

  const response = await fetch(API_URL, {
    method: 'GET',
    cache: 'no-store',
    headers,
  });

  // 304 — содержимое не изменилось, применять нечего.
  if (response.status === 304) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Сервер вернул ${response.status}`);
  }

  // Если вместо API пришёл index.html (SPA-фолбэк), это не снимок данных.
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('Сервер вернул не JSON — API содержимого недоступен.');
  }

  const data = (await response.json()) as unknown;
  return data && typeof data === 'object' ? (data as SnapshotPayload) : null;
};

/**
 * Применяет снимок к локальным хранилищам. Пустые поля не трогаем, чтобы
 * не затереть локальный кеш значениями по умолчанию.
 */
const applySnapshot = (data: SnapshotPayload | null): boolean => {
  if (!data) {
    return false;
  }

  rememberStorage(data);

  let applied = false;

  if (data.content && typeof data.content === 'object') {
    applyContent(data.content);
    applied = true;
  }

  if (data.links && typeof data.links === 'object') {
    applyLinks(data.links);
    applied = true;
  }

  if (data.rating && typeof data.rating === 'object') {
    applyRating(data.rating);
    applied = true;
  }

  if (applied && typeof data.updatedAt === 'string') {
    lastAppliedUpdatedAt = data.updatedAt;
  }

  return applied;
};

/**
 * Загружает опубликованное содержимое с сервера.
 * Возвращает `true`, если что-то применилось. Ошибки сети не пробрасывает:
 * приложение продолжает работать на локальном кеше.
 */
export const loadPublishedContent = async (): Promise<boolean> => {
  try {
    const data = await requestSnapshot();
    rememberStorage(data);
    if (data?.updatedAt && data.updatedAt === lastAppliedUpdatedAt) {
      return false;
    }
    return applySnapshot(data);
  } catch {
    return false;
  }
};

/**
 * Запрашивает у сервера сведения о хранилище (не трогая содержимое).
 * Возвращает `null`, если сервер недоступен.
 */
export const detectStorage = async (): Promise<StorageInfo | null> => {
  try {
    const data = await requestSnapshot(false);
    rememberStorage(data);
    return storageInfo;
  } catch {
    return null;
  }
};

/**
 * Публикует содержимое и ссылки на сервер.
 * Пароль администратора проверяется на сервере по PBKDF2-хешу.
 */
export const publishContent = async (
  content: ContentMap,
  links: TileLinksMap,
  password: string,
): Promise<PublishResult> => {
  let response: Response;

  try {
    response = await fetch(API_URL, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': password,
      },
      body: JSON.stringify({ content, links }),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error:
        'Сервер недоступен — изменения сохранены только в этом браузере. ' +
        'Проверьте, что контейнер запущен, и повторите сохранение.',
    };
  }

  const data = (await response
    .json()
    .catch(() => null)) as SnapshotPayload | null;

  if (!response.ok) {
    // Сервер не смог принять правки (не запущен, неверный путь, база лежит).
    // Помечаем как offline: вызывающий код сохранит черновик локально.
    if (STORAGE_UNAVAILABLE_STATUSES.has(response.status)) {
      return {
        ok: false,
        offline: true,
        error:
          `Сервер хранения недоступен (код ${response.status}) — ` +
          'изменения сохранены только в этом браузере.',
      };
    }

    return {
      ok: false,
      error: data?.error ?? `Не удалось опубликовать (код ${response.status}).`,
    };
  }

  // Сервер вернул сохранённый снимок — применяем его и обновляем кеш.
  applySnapshot(data ?? { content, links });
  return { ok: true };
};

/**
 * Однократная миграция: если на сервере ещё ничего нет, публикуем текущее
 * содержимое из этого браузера (например, правки, сделанные до появления
 * серверного хранения). Вызывается из админки после ввода пароля.
 */
export const ensurePublished = async (password: string): Promise<void> => {
  let data: SnapshotPayload | null;

  try {
    data = await requestSnapshot(false);
  } catch {
    // Сервер недоступен — публиковать некуда, работаем локально.
    return;
  }

  if (data && (data.content || data.links)) {
    return;
  }

  await publishContent(getContentSnapshot(), getLinksSnapshot(), password);
};

export type RatingActionResult =
  | { ok: true; warnings?: string[] }
  | { ok: false; error: string; offline?: boolean };

/**
 * Отправляет на сервер настройки рейтинга или команду пересчёта.
 * Пароль администратора проверяется на сервере так же, как при публикации
 * содержимого.
 */
const requestRating = async (
  method: 'PUT' | 'POST',
  body: unknown,
  password: string,
): Promise<RatingActionResult> => {
  let response: Response;

  try {
    response = await fetch(RATING_URL, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': password,
      },
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error:
        'Сервер недоступен — проверьте, что контейнер запущен, и повторите.',
    };
  }

  const data = (await response
    .json()
    .catch(() => null)) as SnapshotPayload | null;

  if (!response.ok) {
    // Сервер объясняет причину (нет ключа сообщества, ошибка VK API,
    // неверные даты) — показываем именно её, а не общий текст про хранилище.
    if (typeof data?.error === 'string' && data.error) {
      return { ok: false, error: data.error };
    }
    if (STORAGE_UNAVAILABLE_STATUSES.has(response.status)) {
      return {
        ok: false,
        offline: true,
        error: `Сервер хранения недоступен (код ${response.status}).`,
      };
    }
    return {
      ok: false,
      error: `Не удалось обновить рейтинг (код ${response.status}).`,
    };
  }

  if (data?.rating && typeof data.rating === 'object') {
    applyRating(data.rating);
  }

  // Предупреждения серверного расчёта: по ним админка понимает, что,
  // например, опросы сервисным ключом прочитать не удалось, и можно
  // пересчитать рейтинг в браузере пользовательским токеном.
  const snapshot = (
    data?.rating as { snapshot?: { warnings?: unknown } } | undefined
  )?.snapshot;
  const warnings = Array.isArray(snapshot?.warnings)
    ? snapshot.warnings.filter(
        (warning): warning is string => typeof warning === 'string',
      )
    : [];

  return { ok: true, warnings };
};

/** Сохраняет, сколько баллов даёт каждая активность. */
export const saveRatingSettings = (
  weights: RatingWeights,
  password: string,
): Promise<RatingActionResult> => requestRating('PUT', { weights }, password);

/**
 * Пересчитывает рейтинг за выбранный период и сохраняет снимок.
 * Для периода `custom` передаются конкретные даты начала и конца.
 *
 * `groupId` — id сообщества, в которое добавлено приложение (из параметров
 * запуска ВКонтакте). Сервер считает рейтинг именно по нему.
 */
export const refreshRating = (
  period: RatingPeriod,
  weights: RatingWeights,
  password: string,
  range?: RatingDateRange,
  groupId?: number,
): Promise<RatingActionResult> =>
  requestRating(
    'POST',
    {
      period,
      weights,
      ...(range ? { start: range.start, end: range.end } : {}),
      ...(groupId ? { groupId } : {}),
    },
    password,
  );

/**
 * Публикует снимок, рассчитанный в браузере администратора.
 *
 * Нужен, когда сервер не может читать стену (например, сохранён ключ
 * сообщества): приложение считает рейтинг пользовательским токеном ВК
 * и отдаёт серверу уже готовый результат.
 */
export const publishRatingSnapshot = async (
  snapshot: RatingSnapshot,
  weights: RatingWeights,
  password: string,
): Promise<RatingActionResult> => {
  let response: Response;

  try {
    response = await fetch(RATING_SNAPSHOT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': password,
      },
      body: JSON.stringify({ snapshot, weights }),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error:
        'Сервер недоступен — рейтинг рассчитан, но опубликовать его не удалось.',
    };
  }

  const data = (await response
    .json()
    .catch(() => null)) as SnapshotPayload | null;

  if (!response.ok) {
    return {
      ok: false,
      error:
        data?.error ?? `Не удалось опубликовать рейтинг (код ${response.status}).`,
    };
  }

  if (data?.rating && typeof data.rating === 'object') {
    applyRating(data.rating);
  }

  return { ok: true };
};

/** Откуда сервер берёт токен для чтения статистики. */
export type RatingTokenSource = 'env' | 'file' | null;

export interface RatingTokenStatus {
  configured: boolean;
  source: RatingTokenSource;
}

/** Узнаёт, задан ли на сервере токен для чтения статистики. */
export const getRatingTokenStatus = async (
  password: string,
): Promise<RatingTokenStatus | null> => {
  try {
    const response = await fetch(RATING_TOKEN_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Admin-Password': password,
      },
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as {
      configured?: unknown;
      source?: unknown;
    };
    return {
      configured: Boolean(data?.configured),
      source:
        data?.source === 'env' || data?.source === 'file' ? data.source : null,
    };
  } catch {
    return null;
  }
};

const requestRatingToken = async (
  method: 'PUT' | 'DELETE',
  body: unknown,
  password: string,
): Promise<RatingActionResult> => {
  let response: Response;

  try {
    response = await fetch(RATING_TOKEN_URL, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': password,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error: 'Сервер недоступен — проверьте, что контейнер запущен.',
    };
  }

  const data = (await response
    .json()
    .catch(() => null)) as { error?: string } | null;

  if (!response.ok) {
    return {
      ok: false,
      error: data?.error ?? `Не удалось сохранить токен (код ${response.status}).`,
    };
  }

  return { ok: true };
};

export interface RatingConfig {
  groupId: number | null;
  source: RatingTokenSource;
}

/** Узнаёт id сообщества, для которого считается рейтинг. */
export const getRatingConfig = async (
  password: string,
): Promise<RatingConfig | null> => {
  try {
    const response = await fetch(RATING_CONFIG_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Admin-Password': password,
      },
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as {
      groupId?: unknown;
      source?: unknown;
    };
    const groupId = Number(data?.groupId);
    return {
      groupId: Number.isInteger(groupId) && groupId > 0 ? groupId : null,
      source:
        data?.source === 'env' || data?.source === 'file' ? data.source : null,
    };
  } catch {
    return null;
  }
};

/** Сохраняет id сообщества для рейтинга. */
export const saveRatingGroupId = async (
  groupId: number,
  password: string,
): Promise<RatingActionResult> => {
  let response: Response;
  try {
    response = await fetch(RATING_CONFIG_URL, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': password,
      },
      body: JSON.stringify({ groupId }),
    });
  } catch {
    return {
      ok: false,
      offline: true,
      error: 'Сервер недоступен — проверьте, что контейнер запущен.',
    };
  }

  const data = (await response
    .json()
    .catch(() => null)) as { error?: string } | null;

  if (!response.ok) {
    return {
      ok: false,
      error:
        data?.error ?? `Не удалось сохранить id сообщества (код ${response.status}).`,
    };
  }

  return { ok: true };
};

/**
 * Что за токен используется для чтения статистики.
 *
 * `community` — ключ сообщества: VK не разрешает ему `wall.get`
 * (ошибка 27), правами это не исправляется. Нужен `user` или `service`.
 */
export type RatingTokenKind =
  | 'user'
  | 'service'
  | 'community'
  | 'invalid'
  | 'no-access'
  | 'unknown'
  | null;

/** Результат диагностики доступа к статистике сообщества. */
export interface RatingCheckResult {
  tokenConfigured: boolean;
  tokenSource: RatingTokenSource;
  tokenKind: RatingTokenKind;
  groupId: number | null;
  groupIdSource: RatingTokenSource;
  groupName: string | null;
  wallCount: number | null;
  error: string | null;
  /** Готовая подсказка от сервера: что именно сделать. */
  hint: string | null;
}

/**
 * Спрашивает сервер, видит ли он токен и id сообщества и отвечает ли VK API.
 * Помогает понять, почему обновление рейтинга не работает.
 */
export const checkRatingAccess = async (
  password: string,
): Promise<RatingCheckResult | null> => {
  let response: Response;
  try {
    response = await fetch(RATING_CHECK_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Admin-Password': password,
      },
    });
  } catch {
    return null;
  }

  if (!response.ok) {
    return null;
  }

  const data = (await response
    .json()
    .catch(() => null)) as {
    tokenConfigured?: unknown;
    tokenSource?: unknown;
    tokenKind?: unknown;
    groupId?: unknown;
    groupIdSource?: unknown;
    groupName?: unknown;
    wallCount?: unknown;
    error?: unknown;
    hint?: unknown;
  } | null;

  const toSource = (value: unknown): RatingTokenSource =>
    value === 'env' || value === 'file' ? value : null;

  const tokenKinds: ReadonlyArray<Exclude<RatingTokenKind, null>> = [
    'user',
    'service',
    'community',
    'invalid',
    'no-access',
    'unknown',
  ];
  const toTokenKind = (value: unknown): RatingTokenKind =>
    typeof value === 'string' &&
    tokenKinds.includes(value as Exclude<RatingTokenKind, null>)
      ? (value as Exclude<RatingTokenKind, null>)
      : null;

  const groupId = Number(data?.groupId);
  const wallCount = Number(data?.wallCount);

  return {
    tokenConfigured: Boolean(data?.tokenConfigured),
    tokenSource: toSource(data?.tokenSource),
    tokenKind: toTokenKind(data?.tokenKind),
    groupId: Number.isInteger(groupId) && groupId > 0 ? groupId : null,
    groupIdSource: toSource(data?.groupIdSource),
    groupName:
      typeof data?.groupName === 'string' && data.groupName
        ? data.groupName
        : null,
    wallCount:
      Number.isInteger(wallCount) && wallCount >= 0 ? wallCount : null,
    error: typeof data?.error === 'string' && data.error ? data.error : null,
    hint: typeof data?.hint === 'string' && data.hint ? data.hint : null,
  };
};

/**
 * Сохраняет пользовательский токен, полученный через VK Bridge.
 * Если известен id сообщества, сохраняет и его.
 */
export const saveRatingToken = (
  token: string,
  password: string,
  groupId?: number,
): Promise<RatingActionResult> =>
  requestRatingToken(
    'PUT',
    { token, ...(groupId ? { groupId } : {}) },
    password,
  );

/** Удаляет сохранённый токен (возврат к VK_RATING_TOKEN, если он задан). */
export const clearRatingToken = (
  password: string,
): Promise<RatingActionResult> =>
  requestRatingToken('DELETE', undefined, password);

/**
 * Поддерживает содержимое в актуальном состоянии без перезагрузки страницы:
 * обновляет данные при возврате во вкладку/приложение и раз в минуту.
 */
export const startContentSync = (intervalMs = 30000): (() => void) => {
  let stopped = false;

  const refresh = () => {
    if (stopped || document.visibilityState === 'hidden') {
      return;
    }
    void loadPublishedContent();
  };

  void loadPublishedContent();

  const timer = window.setInterval(refresh, intervalMs);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);

  return () => {
    stopped = true;
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('focus', refresh);
  };
};
