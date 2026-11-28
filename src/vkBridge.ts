import bridge, { parseURLSearchParamsForGetLaunchParams } from '@vkontakte/vk-bridge';
import { DEFAULT_WIDGET_TYPE, buildWidgetCode } from './widget';
import type { CommunityWidgetType } from './widget';

export type Appearance = 'light' | 'dark';

export interface VkUser {
  id: number;
  first_name: string;
  last_name: string;
  photo_100?: string;
}

/**
 * Приводит схему оформления VK к теме VKUI.
 */
const schemeToAppearance = (scheme: string): Appearance => {
  if (scheme === 'bright_light' || scheme === 'client_light') {
    return 'light';
  }
  return 'dark';
};

/**
 * Инициализация мини-приложения.
 * Вне VK (в обычном браузере) вызовы отклоняются — это нормально,
 * поэтому все ошибки проглатываем и возвращаем null.
 */
export const initVk = async (): Promise<VkUser | null> => {
  try {
    await bridge.send('VKWebAppInit');
  } catch {
    return null;
  }

  try {
    const info = await bridge.send('VKWebAppGetUserInfo');
    return {
      id: info.id,
      first_name: info.first_name,
      last_name: info.last_name,
      photo_100: info.photo_100,
    };
  } catch {
    return null;
  }
};

/**
 * Подписка на изменение темы VK.
 * Возвращает функцию отписки.
 */
export const subscribeAppearance = (onChange: (appearance: Appearance) => void): (() => void) => {
  const handler: Parameters<typeof bridge.subscribe>[0] = (event) => {
    const detail = event.detail as { type: string; data?: { scheme?: string } };
    if (detail.type === 'VKWebAppUpdateConfig' && detail.data?.scheme) {
      onChange(schemeToAppearance(detail.data.scheme));
    }
  };

  bridge.subscribe(handler);

  // Пытаемся сразу узнать текущую тему (если поддерживается)
  void bridge
    .send('VKWebAppGetConfig')
    .then((config) => {
      if (config.scheme) {
        onChange(schemeToAppearance(config.scheme));
      }
    })
    .catch(() => undefined);

  return () => bridge.unsubscribe(handler);
};

/**
 * Открывает другое мини-приложение VK по app_id.
 * Если bridge недоступен (обычный браузер) — открываем ссылку.
 */
export const openVkApp = async (appId: number, url: string): Promise<void> => {
  try {
    await bridge.send('VKWebAppOpenApp', { app_id: appId });
  } catch {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      window.location.href = url;
    }
  }
};

/** Параметры запуска, которые нужны для установки виджета сообщества. */
export interface LaunchParams {
  /** id текущего мини-приложения */
  appId: number | null;
  /** id сообщества, из которого запущено приложение */
  groupId: number | null;
  /** Роль пользователя в сообществе: admin / editor / moder / member / none */
  groupRole: string | null;
  /** Источник запуска (vk_ref) */
  ref: string | null;
}

const EMPTY_LAUNCH_PARAMS: LaunchParams = {
  appId: null,
  groupId: null,
  groupRole: null,
  ref: null,
};

const toPositiveInt = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const readLaunchParams = (params: Record<string, unknown>): LaunchParams => ({
  appId: toPositiveInt(params.vk_app_id),
  groupId: toPositiveInt(params.vk_group_id),
  groupRole: typeof params.vk_viewer_group_role === 'string' ? params.vk_viewer_group_role : null,
  ref: typeof params.vk_ref === 'string' ? params.vk_ref : null,
});

const readLaunchParamsFromUrl = (): LaunchParams => {
  try {
    const params = parseURLSearchParamsForGetLaunchParams(window.location.search);
    return readLaunchParams(params as Record<string, unknown>);
  } catch {
    return EMPTY_LAUNCH_PARAMS;
  }
};

/** Сколько ждём быстрый ответ bridge (проверка поддержки, параметры запуска). */
const QUICK_TIMEOUT_MS = 2000;
/** Сколько ждём, пока пользователь выберет сообщество в диалоге VK. */
const DIALOG_TIMEOUT_MS = 25000;
/** Предпросмотр виджета должен открыться почти сразу. */
const PREVIEW_TIMEOUT_MS = 10000;

class BridgeTimeoutError extends Error {
  constructor() {
    super('VK Bridge timeout');
    this.name = 'BridgeTimeoutError';
  }
}

const isTimeoutError = (error: unknown): boolean => error instanceof BridgeTimeoutError;

/**
 * VK Bridge может не ответить вовсе (метод не поддерживается клиентом или
 * приложение настроено не как плагин сообщества). Ограничиваем ожидание,
 * чтобы интерфейс не «зависал» в состоянии загрузки.
 */
const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new BridgeTimeoutError()), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });

const isMethodSupported = async (
  method: 'VKWebAppAddToCommunity' | 'VKWebAppShowCommunityWidgetPreviewBox',
): Promise<boolean> => {
  try {
    return await withTimeout(bridge.supportsAsync(method), QUICK_TIMEOUT_MS);
  } catch {
    // Проверка недоступна — пробуем вызвать метод напрямую.
    return true;
  }
};

/**
 * Возвращает параметры запуска мини-приложения.
 * Внутри VK — через bridge, вне VK — из query-строки адреса (там их нет, вернутся null).
 */
export const getLaunchParams = async (): Promise<LaunchParams> => {
  // VK передаёт параметры запуска в query-строке — читаем их сразу, без ожидания bridge.
  const fromUrl = readLaunchParamsFromUrl();
  if (fromUrl.appId) {
    return fromUrl;
  }

  // Вне VK bridge не отвечает на запросы — не ждём его вхолостую.
  if (!bridge.isEmbedded()) {
    return fromUrl;
  }

  try {
    const params = await withTimeout(bridge.send('VKWebAppGetLaunchParams'), QUICK_TIMEOUT_MS);
    const parsed = readLaunchParams(params as unknown as Record<string, unknown>);
    return parsed.appId ? parsed : fromUrl;
  } catch {
    return fromUrl;
  }
};

/** Достаёт текст ошибки из объекта ошибки VK Bridge. */
const getErrorReason = (error: unknown): string => {
  if (typeof error !== 'object' || error === null) {
    return '';
  }

  const data = (
    error as {
      error_data?: {
        error_reason?: string;
        error_msg?: string;
        error_description?: string | string[];
      };
    }
  ).error_data;

  if (!data) {
    return '';
  }
  if (typeof data.error_reason === 'string') {
    return data.error_reason;
  }
  if (typeof data.error_msg === 'string') {
    return data.error_msg;
  }
  if (Array.isArray(data.error_description)) {
    return data.error_description.join(', ');
  }
  return data.error_description ?? '';
};

export type CommunityWidgetInstallResult =
  | { ok: true; groupId: number }
  | { ok: false; reason: 'not-in-vk' | 'denied' | 'error'; message: string };

/**
 * Устанавливает виджет сообщества (блок в верхней части страницы сообщества).
 *
 * Шаги по документации VK:
 * 1. `VKWebAppAddToCommunity` — добавить плагин в сообщество (если приложение
 *    запущено не из сообщества и мы не знаем group_id);
 * 2. `VKWebAppShowCommunityWidgetPreviewBox` — показать админу предпросмотр
 *    виджета, из которого он его устанавливает.
 *
 * @see https://dev.vk.com/ru/api/community-apps-widgets/getting-started
 */
export const installCommunityWidget = async (
  type: CommunityWidgetType = DEFAULT_WIDGET_TYPE,
): Promise<CommunityWidgetInstallResult> => {
  const launch = await getLaunchParams();

  if (!launch.appId) {
    return {
      ok: false,
      reason: 'not-in-vk',
      message: 'Установить виджет можно только внутри ВКонтакте.',
    };
  }

  let groupId = launch.groupId;

  if (!groupId) {
    if (!(await isMethodSupported('VKWebAppAddToCommunity'))) {
      return {
        ok: false,
        reason: 'error',
        message:
          'Этот клиент VK не поддерживает добавление приложения в сообщество. Попробуйте открыть приложение в другом клиенте ВКонтакте.',
      };
    }

    try {
      const data = await withTimeout(bridge.send('VKWebAppAddToCommunity'), DIALOG_TIMEOUT_MS);
      groupId = toPositiveInt(data.group_id);
    } catch (error) {
      if (isTimeoutError(error)) {
        console.warn('[vkBridge] VKWebAppAddToCommunity не ответил за отведённое время');
        return {
          ok: false,
          reason: 'error',
          message:
            'Окно выбора сообщества не открылось. Проверьте, что приложение добавлено как плагин для сообществ и в его настройках включён «Запуск приложения из сообщества».',
        };
      }

      const reason = getErrorReason(error);
      return {
        ok: false,
        reason: /denied/i.test(reason) ? 'denied' : 'error',
        message: reason || 'Не удалось добавить приложение в сообщество.',
      };
    }
  }

  if (!groupId) {
    return { ok: false, reason: 'error', message: 'Сообщество не выбрано.' };
  }

  if (!(await isMethodSupported('VKWebAppShowCommunityWidgetPreviewBox'))) {
    return {
      ok: false,
      reason: 'error',
      message:
        'Этот клиент VK не поддерживает установку виджетов сообщества. Попробуйте открыть приложение в другом клиенте ВКонтакте.',
    };
  }

  try {
    const data = await withTimeout(
      bridge.send('VKWebAppShowCommunityWidgetPreviewBox', {
        group_id: groupId,
        type,
        // group_id нужен, чтобы подставить фото сообщества (icon_id = club<id>),
        // если картинки для плиток ещё не загружены в коллекцию сообщества.
        code: buildWidgetCode(launch.appId, type, groupId),
      }),
      PREVIEW_TIMEOUT_MS,
    );

    if (data.result) {
      return { ok: true, groupId };
    }
    return { ok: false, reason: 'error', message: 'Экран установки виджета не открылся.' };
  } catch (error) {
    if (isTimeoutError(error)) {
      console.warn('[vkBridge] VKWebAppShowCommunityWidgetPreviewBox не ответил за отведённое время');
      return {
        ok: false,
        reason: 'error',
        message:
          'Экран установки виджета не открылся. Проверьте, что приложение настроено как плагин для сообществ, а вы — администратор этого сообщества.',
      };
    }

    const reason = getErrorReason(error);
    return {
      ok: false,
      reason: /denied/i.test(reason) ? 'denied' : 'error',
      message: reason || 'Не удалось открыть установку виджета.',
    };
  }
};
