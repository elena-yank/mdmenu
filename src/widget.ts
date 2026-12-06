import { MENU_ITEMS } from './data/menu';
import type { MenuItem } from './data/menu';
import { getTileLinkOverride } from './data/linkStore';
import widgetIconIds from './data/widgetIcons.json';

/**
 * Типы виджетов сообщества, которые умеет собирать приложение.
 *
 * VK поддерживает ещё `table`, `cover_list`, `match`, `matches`, `donation` —
 * их можно добавить сюда, когда появится подходящий контент.
 *
 * @see https://dev.vk.com/ru/reference/objects/app-widget
 */
export type CommunityWidgetType = 'list' | 'compact_list' | 'tiles';

/**
 * Тип виджета по умолчанию — плитки с картинками.
 * Именно `tiles` визуально ближе всего к сетке плиток внутри приложения:
 * VK раскладывает карточки сам, а не выводит строки-ссылки.
 */
export const DEFAULT_WIDGET_TYPE: CommunityWidgetType = 'tiles';

/** Строка виджета-списка (`list` / `compact_list`). */
export interface WidgetListRow {
  title: string;
  title_url?: string;
}

/** Плитка виджета `tiles`. */
export interface WidgetTile {
  title: string;
  descr?: string;
  /** Идентификатор картинки 160×240 (загружается в коллекцию сообщества). */
  icon_id?: string;
  url?: string;
}

export interface ListWidgetData {
  title: string;
  rows: WidgetListRow[];
  more?: string;
  more_url?: string;
}

export interface TilesWidgetData {
  title: string;
  tiles: WidgetTile[];
  more?: string;
  more_url?: string;
}

export type CommunityWidgetData = ListWidgetData | TilesWidgetData;

/** Заголовок блока в зоне виджета сообщества. */
export const WIDGET_TITLE = '► МЕНЮ';

/**
 * Ссылка внутрь мини-приложения.
 *
 * Виджеты сообществ могут содержать только внутренние ссылки на vk.com и vk.me,
 * поэтому внешние URL в виджете использовать нельзя.
 */
export const buildAppLink = (appId: number, sectionId?: string): string => {
  const base = `https://vk.com/app${appId}`;
  return sectionId ? `${base}#${sectionId}` : base;
};

/**
 * Ссылка на приложение в контексте сообщества.
 *
 * Формат `vk.com/app<APP_ID>_-<GROUP_ID>` VK использует для запуска плагина
 * внутри сообщества: клиент открывает приложение поверх страницы сообщества,
 * а не отдельной страницей. Если приложение не добавлено в сообщество
 * плагином, VK откроет его как обычное мини-приложение.
 *
 * Важно: домен должен быть именно `vk.com`, а не `vk.ru`. `vk.com/app...` —
 * это deep link: мобильные клиенты VK перехватывают его и открывают
 * мини-приложение. Ссылку на `vk.ru` клиент считает обычной веб-страницей
 * и показывает её во встроенном браузере, поэтому плитка виджета на телефоне
 * открывала сайт вместо приложения.
 *
 * `sectionId` передаётся после `#`: по документации VK произвольные параметры
 * при запуске по прямой ссылке передаются только так (знак `?` не работает).
 * VK кладёт всё, что было после `#`, в параметр запуска `hash`.
 *
 * @see https://dev.vk.com/ru/development/launch/launch-params
 * @see https://dev.vk.com/ru/plugins/creating-and-settings
 */
export const buildCommunityAppLink = (
  appId: number,
  groupId: number,
  sectionId?: string,
): string => {
  const base = `https://vk.com/app${appId}_-${groupId}`;
  return sectionId ? `${base}#${encodeURIComponent(sectionId)}` : base;
};

/**
 * Приводит ссылку на мини-приложение к домену `vk.com`.
 *
 * В редакторе плиток можно сохранить ссылку вида `https://vk.ru/app...`.
 * Мобильные клиенты VK не считают её deep link и открывают во встроенном
 * браузере, поэтому перед подстановкой в виджет меняем домен на `vk.com`.
 * Ссылки на другие разделы VK (обсуждения, статьи) не трогаем.
 */
export const normalizeVkAppUrl = (url: string): string =>
  url.replace(/^https?:\/\/(?:www\.)?vk\.ru\/app/i, 'https://vk.com/app');

/**
 * Формат ссылок в виджете:
 * - `community` — `vk.com/app<id>_-<group>`: на десктопе VK открывает
 *   приложение поверх страницы сообщества;
 * - `plain` — `vk.com/app<id>`: прямой deep link, который мобильные клиенты
 *   VK гарантированно распознают как запуск мини-приложения. Ссылка
 *   `_-<group>` в мобильных клиентах может быть обработана как обычная
 *   страница сообщества и открыта во встроенном браузере — тогда вместо
 *   приложения пользователь видит URL сайта (`https://<домен>/mdmenu`);
 * - `auto` — `community`, если известен `group_id`, иначе `plain`.
 */
export type WidgetLinkMode = 'auto' | 'community' | 'plain';

/**
 * Куда ведёт плитка:
 * - плитка-приложение открывает своё мини-приложение (в контексте сообщества
 *   или прямой ссылкой — зависит от `mode`);
 * - плитка-раздел открывает приложение и передаёт раздел через `#` — оно
 *   сразу показывает нужное модальное окно. Без `group_id` остаётся прямая
 *   ссылка с hash.
 */
const menuItemLink = (
  appId: number,
  item: MenuItem,
  groupId?: number,
  mode: WidgetLinkMode = 'auto',
): string => {
  // Ссылки «Учебники» и «Локации» можно менять в редакторе.
  const override = getTileLinkOverride(item.id);
  const useCommunity =
    Boolean(groupId) && (mode === 'community' || mode === 'auto');

  if (item.kind === 'link') {
    return normalizeVkAppUrl(override?.url ?? item.url);
  }
  if (item.kind === 'app') {
    const resolvedAppId = override?.appId ?? item.appId;
    return useCommunity && groupId
      ? buildCommunityAppLink(resolvedAppId, groupId)
      : normalizeVkAppUrl(override?.url ?? item.url);
  }
  return useCommunity && groupId
    ? buildCommunityAppLink(appId, groupId, item.id)
    : buildAppLink(appId, item.id);
};

/**
 * Содержимое `widgetIcons.json` (см. `scripts/upload-widget-icons.mjs`).
 *
 * Новый формат: `{ appId, icons }` — id приложения и картинки, загруженные
 * этим приложением. Старый формат (просто `{ раздел: icon_id }`) тоже
 * поддерживается: тогда id приложения неизвестен и проверяется только
 * полнота набора.
 */
interface WidgetIconsFile {
  appId?: number;
  icons?: Record<string, string>;
}

const WIDGET_ICONS_FILE = widgetIconIds as unknown as WidgetIconsFile & {
  [key: string]: unknown;
};

/** Картинки виджета: раздел меню → `icon_id`. */
const UPLOADED_ICON_IDS: Record<string, string> =
  WIDGET_ICONS_FILE.icons ??
  Object.fromEntries(
    Object.entries(WIDGET_ICONS_FILE).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );

/** Приложение, которым загружены картинки (если записано в файле). */
const UPLOADED_APP_ID =
  typeof WIDGET_ICONS_FILE.appId === 'number' ? WIDGET_ICONS_FILE.appId : null;

/**
 * id приложения-владельца коллекции изображений: префикс `icon_id` до `_`.
 * Например, `231087322_1583003` → `231087322`.
 */
const iconOwnerId = (iconId: string): number | null => {
  const [prefix] = iconId.split('_');
  const id = Number(prefix);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/**
 * Подходят ли картинки из `widgetIcons.json` для виджета этого приложения.
 *
 * Префикс `icon_id` (`231087322_...`) — это коллекция приложения-владельца.
 * VK принимает такие `icon_id` в виджете любого сообщества, где установлено
 * это же приложение, но картинки чужого приложения отклоняет с ошибкой
 * «...images <префикс>_<номер>...». Поэтому проверяем не записанный в файле
 * `appId`, а реального владельца каждой картинки: его префикс должен
 * совпадать с id текущего приложения. Если совпадения нет — картинки
 * считаем непригодными, и приложение загрузит их в коллекцию заново
 * (или покажет фото сообщества), а не отправит в VK чужие идентификаторы.
 */
export const hasWidgetIconsForGroup = (appId?: number): boolean => {
  if (!MENU_ITEMS.every((item) => Boolean(UPLOADED_ICON_IDS[item.id]))) {
    return false;
  }
  const expected = appId ?? UPLOADED_APP_ID ?? null;
  if (!expected) {
    return true;
  }
  return MENU_ITEMS.every(
    (item) => iconOwnerId(UPLOADED_ICON_IDS[item.id]) === expected,
  );
};

/** Все ли картинки виджета уже загружены (по данным `widgetIcons.json`). */
export const hasAllWidgetIcons = (): boolean => hasWidgetIconsForGroup();

/** Идентификаторы картинок, которые уже загружены. */
export const getStoredWidgetIconIds = (): Record<string, string> => ({ ...UPLOADED_ICON_IDS });

/**
 * Возвращает функцию «пункт меню → icon_id».
 *
 * VK принимает картинку только как идентификатор изображения из коллекции
 * сообщества (160×240). Источник выбирается так:
 * 1. идентификаторы, загруженные только что из приложения (переданы в `iconIds`);
 * 2. идентификаторы из `src/data/widgetIcons.json` — только если они загружены
 *    в коллекцию того же сообщества (`icon_id` из чужой коллекции VK не видит
 *    и отвечает `tiles[0].icon_id is empty`);
 * 3. `club<group_id>` — фото сообщества (VK может показать пустой квадрат,
 *    но `icon_id` для `tiles` обязателен, иначе VK отклоняет виджет);
 * 4. если не известен и `group_id` — `icon_id` не передаём.
 */
const resolveTileIconId = (
  iconIds: Record<string, string> | undefined,
  appId: number,
  groupId?: number,
): ((item: MenuItem) => string | undefined) => {
  const source =
    iconIds && MENU_ITEMS.every((item) => iconIds[item.id])
      ? iconIds
      : hasWidgetIconsForGroup(appId)
        ? UPLOADED_ICON_IDS
        : undefined;

  if (source) {
    return (item) => source[item.id];
  }

  if (groupId) {
    return () => `club${groupId}`;
  }

  return () => undefined;
};

/**
 * Собирает JSON виджета из пунктов меню.
 * Виджет обновляется только при переустановке — для динамических данных нужен
 * серверный `appWidgets.update` (см. docs/vk-guide.md).
 */
export const buildCommunityWidget = (
  appId: number,
  type: CommunityWidgetType = DEFAULT_WIDGET_TYPE,
  iconIds?: Record<string, string>,
  groupId?: number,
  linkMode: WidgetLinkMode = 'auto',
): CommunityWidgetData => {
  const useCommunity =
    Boolean(groupId) && (linkMode === 'community' || linkMode === 'auto');
  const footer = {
    more: 'Открыть меню',
    // В контексте сообщества футер открывает приложение поверх его страницы,
    // прямой ссылкой — обычный запуск мини-приложения.
    more_url:
      useCommunity && groupId
        ? buildCommunityAppLink(appId, groupId)
        : buildAppLink(appId),
  };

  if (type === 'tiles') {
    const iconId = resolveTileIconId(iconIds, appId, groupId);

    return {
      title: WIDGET_TITLE,
      tiles: MENU_ITEMS.map((item) => {
        // VK требует, чтобы `descr` был либо у всех плиток, либо ни у одной.
        // Показываем только названия пунктов — без подписей.
        const tile: WidgetTile = {
          title: item.title,
          url: menuItemLink(appId, item, groupId, linkMode),
        };
        const icon = iconId(item);
        if (icon) {
          tile.icon_id = icon;
        }
        return tile;
      }),
      ...footer,
    };
  }

  return {
    title: WIDGET_TITLE,
    rows: MENU_ITEMS.map((item) => ({
      title: item.title,
      title_url: menuItemLink(appId, item, groupId, linkMode),
    })),
    ...footer,
  };
};

/**
 * Код виджета на VKScript: VK выполняет его и рисует блок в зоне виджета.
 *
 * Для десктопа (`Args.platform == "web"`) оставляем ссылки в контексте
 * сообщества, чтобы приложение открывалось поверх страницы сообщества.
 * В мобильных клиентах используем прямые `vk.com/app<id>#<раздел>`: это
 * единственная форма, которую клиент гарантированно распознаёт как запуск
 * мини-приложения. Иначе плитка открывается во встроенном браузере по URL
 * сайта приложения, и пользователь видит `https://<домен>/mdmenu`
 * вместо приложения внутри ВКонтакте.
 *
 * @see https://dev.vk.com/ru/api/community-apps-widgets/getting-started
 */
export const buildWidgetCode = (
  appId: number,
  type: CommunityWidgetType = DEFAULT_WIDGET_TYPE,
  iconIds?: Record<string, string>,
  groupId?: number,
): string => {
  // `groupId` передаём и в прямые ссылки: он нужен для резервных `icon_id`
  // (`club<group_id>`), иначе мобильный вариант остался бы без картинок.
  const plain = buildCommunityWidget(appId, type, iconIds, groupId, 'plain');

  if (!groupId) {
    return `return ${JSON.stringify(plain)};`;
  }

  const community = buildCommunityWidget(
    appId,
    type,
    iconIds,
    groupId,
    'community',
  );

  return `return (Args.platform == "web" ? ${JSON.stringify(community)} : ${JSON.stringify(plain)});`;
};

/** id всех разделов меню — чтобы отличить раздел от служебных параметров. */
const KNOWN_SECTION_IDS = new Set(MENU_ITEMS.map((item) => item.id));

/**
 * Синонимы id разделов.
 *
 * Нужны по двум причинам:
 *  - уже установленный в сообществе виджет и старые адреса ссылаются на
 *    прежние id (`distribution`, `books`, `administration`, `stick`,
 *    `pridira`) — приводим их к новым, чтобы плитки продолжали открывать
 *    свои окна;
 *  - администратор может написать название раздела по-английски
 *    (`#information/...`, `#news/...`) вместо внутреннего id.
 */
const SECTION_ALIASES: Record<string, string> = {
  // Прежние id (до переименования).
  distribution: 'news',
  books: 'news',
  administration: 'lists',
  stick: 'locations',
  pridira: 'characters',
  // Понятные названия для ссылок внутри приложения.
  information: 'info',
  textbooks: 'news',
  textbook: 'news',
  location: 'locations',
  character: 'characters',
};

/** Приводит синоним раздела к его настоящему id (иначе возвращает как есть). */
const resolveSectionAlias = (id: string): string =>
  SECTION_ALIASES[id.trim().toLowerCase()] ?? id;

/**
 * Параметры запуска из адреса страницы.
 *
 * На десктопе VK кладёт их в query-строку (`?...`), а в мобильных клиентах —
 * во фрагмент (`#vk_app_id=...&hash=info`). Поэтому читаем оба источника:
 * иначе на телефоне раздел не находится и открывается просто меню.
 */
export const getLocationSearchParams = (): URLSearchParams => {
  const params = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.replace(/^#/, '');

  if (rawHash) {
    const hashParams = new URLSearchParams(rawHash);
    hashParams.forEach((value, key) => {
      if (!params.has(key)) {
        params.set(key, value);
      }
    });
  }

  return params;
};

/**
 * Приводит значение к id раздела.
 *
 * Поддерживает `info`, `#info`, `/#info`, `%23info`, а также строку
 * параметров запуска (`vk_app_id=1&hash=info`), из которой достаёт `hash`,
 * `section`, `ref` или `vk_ref`.
 */
export const normalizeSectionId = (raw: string | null | undefined): string | null => {
  if (!raw) {
    return null;
  }

  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // Некорректное кодирование — работаем со строкой как есть.
  }

  value = value.replace(/^#?\/?/, '').trim();
  if (!value) {
    return null;
  }

  if (value.includes('=') || value.includes('&')) {
    const params = new URLSearchParams(value);
    for (const key of ['hash', 'section', 'ref', 'vk_ref']) {
      const nested = normalizeSectionId(params.get(key));
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  const segment = value.split(/[&?/#]/)[0];
  return segment ? resolveSectionAlias(segment) : null;
};

/**
 * Достаёт id раздела из адреса страницы.
 *
 * Виджет ведёт на `vk.com/app<id>_-<group>#<section>`. VK передаёт всё, что было
 * после `#`, в параметре запуска `hash` (query-строка iframe), поэтому сначала
 * читаем его. Дополнительно поддерживаем `window.location.hash`, `vk_ref`/`ref`
 * и `?section=` — это удобно при локальной проверке и в прямой ссылке.
 *
 * @see https://dev.vk.com/ru/development/launch/launch-params
 */
export const getSectionFromLocation = (): string | null => {
  const params = getLocationSearchParams();

  const candidates = [
    // Фрагмент целиком идёт первым: VK может оставить в query-строке
    // параметр запуска `hash` от предыдущего запуска, а актуальный раздел
    // положить в `#...`. На мобильных во фрагменте лежат параметры запуска —
    // `normalizeSectionId` достанет `hash` и оттуда.
    window.location.hash,
    params.get('hash'),
    params.get('section'),
    params.get('vk_ref'),
    params.get('ref'),
  ];

  for (const candidate of candidates) {
    const section = normalizeSectionId(candidate);
    if (section && KNOWN_SECTION_IDS.has(section)) {
      return section;
    }
  }

  // Ничего из известных разделов — вернём первое осмысленное значение,
  // решение о поддержке раздела принимает вызывающий код.
  for (const candidate of candidates) {
    const section = normalizeSectionId(candidate);
    if (section) {
      return section;
    }
  }

  return null;
};

/**
 * Достаёт id раздела из произвольного адреса.
 *
 * Нужен для события `VKWebAppChangeFragment`: VK присылает новый `location`
 * (полный URL, путь или просто `#раздел`) без перезагрузки страницы.
 * Поддерживает и полный адрес, и строку параметров запуска.
 */
export const getSectionFromUrl = (
  rawLocation: string | null | undefined,
): string | null => {
  if (!rawLocation) {
    return null;
  }

  const direct = normalizeSectionId(rawLocation);
  if (direct && KNOWN_SECTION_IDS.has(direct)) {
    return direct;
  }

  try {
    const url = new URL(rawLocation, window.location.href);
    const candidates = [
      // Явный фрагмент важнее параметра запуска `hash`: последний может
      // относиться к предыдущему запуску приложения.
      url.hash,
      url.searchParams.get('hash'),
      url.searchParams.get('section'),
      url.searchParams.get('vk_ref'),
      url.searchParams.get('ref'),
    ];

    for (const candidate of candidates) {
      const section = normalizeSectionId(candidate);
      if (section && KNOWN_SECTION_IDS.has(section)) {
        return section;
      }
    }
  } catch {
    // Некорректный адрес — остаётся только прямое значение выше.
  }

  return direct;
};

/**
 * Разбирает строку адреса на id раздела и якорь блока (часть после `/`).
 * Поддерживает `#info`, `#administration/news-january`, строку параметров
 * запуска и полный URL. Возвращает `null`, если разобрать не удалось.
 */
export const parseSectionTarget = (
  raw: string | null | undefined,
): { section: string; anchor?: string } | null => {
  if (!raw) {
    return null;
  }

  let value = raw.trim();
  try {
    value = decodeURIComponent(value);
  } catch {
    // Некорректное кодирование — работаем со строкой как есть.
  }

  value = value.replace(/^#?\/?/, '').trim();
  if (!value) {
    return null;
  }

  if (value.includes('=') || value.includes('&')) {
    const params = new URLSearchParams(value);
    for (const key of ['hash', 'section', 'ref', 'vk_ref']) {
      const nested = parseSectionTarget(params.get(key));
      if (nested) {
        return nested;
      }
    }
    return null;
  }

  // Делим по `?` и `#`, но НЕ по `/`: после слэша идёт якорь блока.
  const segment = value.split(/[&?#]/)[0];
  const [rawSection, ...rest] = segment.split('/');
  if (!rawSection) {
    return null;
  }
  const section = resolveSectionAlias(rawSection);
  const anchor = rest.join('/').trim();
  return anchor ? { section, anchor } : { section };
};

/**
 * Достаёт раздел и якорь блока из адреса страницы.
 * Порядок источников тот же, что в `getSectionFromLocation`.
 */
export const getTargetFromLocation = (): {
  section: string | null;
  anchor?: string;
} => {
  const params = getLocationSearchParams();
  const candidates = [
    window.location.hash,
    params.get('hash'),
    params.get('section'),
    params.get('vk_ref'),
    params.get('ref'),
  ];

  for (const candidate of candidates) {
    const target = parseSectionTarget(candidate);
    if (target && KNOWN_SECTION_IDS.has(target.section)) {
      return { section: target.section, anchor: target.anchor };
    }
  }

  for (const candidate of candidates) {
    const target = parseSectionTarget(candidate);
    if (target) {
      return { section: target.section, anchor: target.anchor };
    }
  }

  return { section: null };
};
