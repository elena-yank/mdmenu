import { MENU_ITEMS } from './data/menu';
import type { MenuItem } from './data/menu';

/**
 * Типы виджетов сообщества, которые умеет собирать приложение.
 *
 * VK поддерживает ещё `table`, `cover_list`, `match`, `matches`, `donation` —
 * их можно добавить сюда, когда появится подходящий контент.
 *
 * @see https://dev.vk.com/ru/reference/objects/app-widget
 */
export type CommunityWidgetType = 'list' | 'compact_list' | 'tiles';

/** Строка виджета-списка (`list` / `compact_list`). */
export interface WidgetListRow {
  title: string;
  title_url?: string;
}

/** Плитка виджета `tiles`. */
export interface WidgetTile {
  title: string;
  descr?: string;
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
 * Куда ведёт строка виджета:
 * - плитка-приложение открывает своё мини-приложение;
 * - остальные плитки открывают наш раздел через hash (`#info`, `#team` и т.д.).
 */
const menuItemLink = (appId: number, item: MenuItem): string =>
  item.kind === 'app' ? item.url : buildAppLink(appId, item.id);

/**
 * Собирает JSON виджета из пунктов меню.
 * Виджет обновляется только при переустановке — для динамических данных нужен
 * серверный `appWidgets.update` (см. docs/vk-guide.md).
 */
export const buildCommunityWidget = (
  appId: number,
  type: CommunityWidgetType = 'list',
): CommunityWidgetData => {
  const footer = {
    more: 'Открыть меню',
    more_url: buildAppLink(appId),
  };

  if (type === 'tiles') {
    return {
      title: WIDGET_TITLE,
      tiles: MENU_ITEMS.map((item) => ({
        title: item.title,
        url: menuItemLink(appId, item),
      })),
      ...footer,
    };
  }

  return {
    title: WIDGET_TITLE,
    rows: MENU_ITEMS.map((item) => ({
      title: item.title,
      title_url: menuItemLink(appId, item),
    })),
    ...footer,
  };
};

/**
 * Код виджета на VKScript: VK выполняет его и рисует блок в зоне виджета.
 * Формат — `return { ... };`, где объект описывает виджет выбранного типа.
 */
export const buildWidgetCode = (
  appId: number,
  type: CommunityWidgetType = 'list',
): string => `return ${JSON.stringify(buildCommunityWidget(appId, type))};`;

/**
 * Достаёт id раздела из адреса страницы.
 * Виджет ведёт на `https://vk.com/app<id>#<section>`, а VK открывает приложение
 * с этим hash — по нему сразу открываем нужное модальное окно.
 */
export const getSectionFromLocation = (): string | null => {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash) {
    return hash;
  }
  return new URLSearchParams(window.location.search).get('section');
};
