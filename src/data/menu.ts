import infoImage from '../assets/info.png';
import hatImage from '../assets/hat.png';
import wandImage from '../assets/wand.png';
import adminImage from '../assets/admin.png';
import quibblerImage from '../assets/quibbler.png';
import infoWidgetImage from '../assets/info1.png';
import hatWidgetImage from '../assets/hat1.png';
import wandWidgetImage from '../assets/wand1.png';
import adminWidgetImage from '../assets/admin1.png';
import quibblerWidgetImage from '../assets/quibbler1.png';

export type ModalBlock =
  | { type: 'lead'; value: string }
  | { type: 'heading'; value: string }
  | { type: 'text'; value: string }
  | { type: 'list'; items: string[] }
  | { type: 'facts'; items: { label: string; value: string }[] }
  | {
      type: 'contacts';
      items: { label: string; value: string; href?: string }[];
    }
  | {
      /**
       * Встроенное мини-приложение VK.
       * VK может запретить встраивание (X-Frame-Options), поэтому
       * `fallbackUrl` показывается как запасная ссылка.
       */
      type: 'iframe';
      src: string;
      title?: string;
      fallbackUrl?: string;
    };

interface MenuItemBase {
  /** Уникальный id плитки */
  id: string;
  title: string;
  image: string;
  /**
   * Квадратная картинка для плитки виджета сообщества.
   * Загружается в коллекцию сообщества из приложения (см. `vkBridge.ts`):
   * VK принимает только `icon_id`, а не URL.
   */
  widgetImage: string;
  /** Цвет-заглушка, пока грузится изображение */
  accent: string;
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
    widgetImage: infoWidgetImage,
    accent: '#10151B',
    modalTitle: 'Информация',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'modal',
    id: 'distribution',
    title: 'Распределение',
    image: hatImage,
    widgetImage: hatWidgetImage,
    accent: '#2D3343',
    modalTitle: 'Распределение',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'modal',
    id: 'stick',
    title: 'Получить палочку',
    image: wandImage,
    widgetImage: wandWidgetImage,
    accent: '#262322',
    modalTitle: 'Получить палочку',
    blocks: [
      {
        // Прямой адрес самого мини-приложения. Из ссылки запуска удалены
        // персональные и сессионные параметры (vk_user_id, sign, vk_ts,
        // vk_is_app_user, vk_is_favorite и т.п.) — в коде их хранить нельзя.
        // Приложение разрешает встраивание только с доменов VK (CSP
        // frame-ancestors), поэтому fallback открывает его в новой вкладке.
        type: 'iframe',
        src: 'https://ollivanders.aurorhq.ru/?vk_app_id=54660044&vk_language=ru&vk_platform=desktop_web&vk_ref=left_nav',
        title: 'Получить палочку',
        fallbackUrl:
          'https://ollivanders.aurorhq.ru/?vk_app_id=54660044&vk_language=ru&vk_platform=desktop_web&vk_ref=left_nav',
      },
    ],
  },
  {
    kind: 'modal',
    id: 'administration',
    title: 'Администрация',
    image: adminImage,
    widgetImage: adminWidgetImage,
    accent: '#27253A',
    modalTitle: 'Администрация',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
  {
    kind: 'modal',
    id: 'pridira',
    title: 'Придира',
    image: quibblerImage,
    widgetImage: quibblerWidgetImage,
    accent: '#591919',
    modalTitle: 'Придира',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
];
