import infoImage from '../assets/info.png';
import hatImage from '../assets/hat.png';
import wandImage from '../assets/wand.png';
import adminImage from '../assets/admin.png';
import quibblerImage from '../assets/quibbler.png';

export type ModalBlock =
  | { type: 'lead'; value: string }
  | { type: 'heading'; value: string }
  | { type: 'text'; value: string }
  | { type: 'list'; items: string[] }
  | { type: 'facts'; items: { label: string; value: string }[] }
  | {
      type: 'contacts';
      items: { label: string; value: string; href?: string }[];
    };

interface MenuItemBase {
  /** Уникальный id плитки */
  id: string;
  title: string;
  image: string;
  /** Цвет-заглушка, пока грузится изображение */
  accent: string;
  /**
   * Короткое описание для плитки виджета сообщества (до 50 символов).
   * VK требует, чтобы `descr` был либо у всех плиток, либо ни у одной.
   */
  widgetDescr: string;
}

/** Плитка, открывающая диалоговое окно */
export interface ModalMenuItem extends MenuItemBase {
  kind: 'modal';
  modalTitle: string;
  blocks: ModalBlock[];
}

/** Плитка, открывающая другое мини-приложение VK */
export interface LinkMenuItem extends MenuItemBase {
  kind: 'app';
  /** id приложения из ссылки vk.ru/app<id> */
  appId: number;
  /** Запасная ссылка, если bridge недоступен */
  url: string;
}

export type MenuItem = ModalMenuItem | LinkMenuItem;

export const isModalItem = (item: MenuItem): item is ModalMenuItem => item.kind === 'modal';

/**
 * Содержимое меню.
 * Чтобы добавить раздел — допишите объект в массив:
 * плитка и модальное окно появятся автоматически.
 */
export const MENU_ITEMS: MenuItem[] = [
  {
    kind: 'modal',
    id: 'info',
    title: 'Информация',
    image: infoImage,
    accent: '#10151B',
    widgetDescr: 'Кто мы и чем занимаемся',
    modalTitle: 'Информация',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'modal',
    id: 'distribution',
    title: 'Распределение',
    image: hatImage,
    accent: '#2D3343',
    widgetDescr: 'Как проходит распределение',
    modalTitle: 'Распределение',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'app',
    id: 'stick',
    title: 'Получить палочку',
    image: wandImage,
    accent: '#262322',
    widgetDescr: 'Открыть мини-приложение',
    appId: 54660044,
    url: 'https://vk.ru/app54660044',
  },
  {
    kind: 'modal',
    id: 'administration',
    title: 'Администрация',
    image: adminImage,
    accent: '#27253A',
    widgetDescr: 'Состав администрации',
    modalTitle: 'Администрация',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'modal',
    id: 'pridira',
    title: 'Придира',
    image: quibblerImage,
    accent: '#591919',
    widgetDescr: 'Отзывы и проверки',
    modalTitle: 'Придира',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
];
