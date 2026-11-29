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
import hpworldImage from '../assets/hpworld.jpg';
import hpschoolImage from '../assets/hpschool.jpg';
import lanaImage from '../assets/lana.jpg';
import grifImage from '../assets/grif.jpg';
import ravenImage from '../assets/raven.jpg';
import pufImage from '../assets/puf.jpg';
import slyImage from '../assets/sly.jpg';
import designerImage from '../assets/designer.jpg';
import zavhozImage from '../assets/zavhoz.jpg';
import anketaImage from '../assets/anketa.jpg';

/**
 * Оформление блока. Все поля необязательны: пустой объект — оформление
 * по умолчанию из CSS. Редактор сохраняет здесь цвет, размер шрифта и т. п.
 */
export interface BlockStyle {
  /** Цвет текста, например `#c0392b` или `rebeccapurple`. */
  color?: string;
  /** Цвет подложки блока. */
  backgroundColor?: string;
  /** Размер шрифта в пикселях. */
  fontSize?: number;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  /** Внутренние отступы блока в пикселях. */
  padding?: number;
  /** Скругление углов подложки в пикселях. */
  borderRadius?: number;
}

/**
 * Часть строки внутри блока `rich`: обычный текст, жирный текст или ссылка.
 * Поля оформления необязательны и применяются только к этой части строки.
 */
export type InlineNode =
  | {
      type: 'text';
      value: string;
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      color?: string;
      fontSize?: number;
    }
  | {
      type: 'link';
      value: string;
      href: string;
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      color?: string;
      fontSize?: number;
    };

/** Прикреплённый файл. `url` — ссылка или data URL загруженного файла. */
export interface Attachment {
  id: string;
  name: string;
  url: string;
  /** Размер файла в байтах (для подписи). */
  size?: number;
}

/** Карточка сотрудника: фото, должность и имя со ссылкой. */
export interface StaffCard {
  src: string;
  alt: string;
  /** Должность — выводится жирным шрифтом */
  role: string;
  name: string;
  href: string;
}

/** Изображение в строке таблицы раздела «Придира». */
export interface SectionImage {
  src: string;
  alt?: string;
  /** Подпись под изображением. */
  caption?: string;
  /** Ссылка, открывающаяся по клику на изображение. */
  href?: string;
}

/**
 * Строка таблицы: до двух изображений в ряд и текст под ними.
 * Если `right` не задано, изображение слева занимает одну колонку.
 */
export interface SectionRow {
  id: string;
  left: SectionImage;
  right?: SectionImage;
  text?: string;
}

/**
 * Раздел «Придиры» — узел вложенного списка.
 *
 * Клик по строке раскрывает содержимое: подразделы (`children`),
 * таблицу с картинками (`rows`) и прикреплённые файлы (`attachments`).
 * Вложенность не ограничена: подраздел сам может содержать подразделы.
 */
export interface SectionNode {
  id: string;
  title: string;
  /** Текст, который показывается сразу под заголовком раздела. */
  text?: string;
  children?: SectionNode[];
  rows?: SectionRow[];
  attachments?: Attachment[];
}

export type ModalBlock =
  | { type: 'lead'; value: string; style?: BlockStyle }
  | { type: 'heading'; value: string; style?: BlockStyle }
  | { type: 'text'; value: string; style?: BlockStyle }
  /**
   * Произвольный HTML из визуального редактора админки: сплошной текст,
   * в котором уже размечены жирный, курсив, ссылки, картинки и т.д.
   * Перед выводом HTML очищается (см. `sanitizeHtml` в `data/html.ts`).
   */
  | { type: 'html'; html: string; style?: BlockStyle }
  | { type: 'rich'; parts: InlineNode[]; style?: BlockStyle }
  | {
      type: 'image';
      src: string;
      alt: string;
      href?: string;
      caption?: string;
      style?: BlockStyle;
    }
  | { type: 'note'; value: string; label?: string; style?: BlockStyle }
  | { type: 'list'; items: string[]; style?: BlockStyle }
  | { type: 'facts'; items: { label: string; value: string }[]; style?: BlockStyle }
  | {
      type: 'contacts';
      items: { label: string; value: string; href?: string }[];
      style?: BlockStyle;
    }
  /** Ряд карточек: один элемент — по центру, два — в две колонки. */
  | { type: 'staff'; items: StaffCard[]; style?: BlockStyle }
  /** Список прикреплённых файлов. */
  | { type: 'attachments'; items: Attachment[]; style?: BlockStyle }
  /** Вложенный список разделов (используется в окне «Придира»). */
  | { type: 'sections'; items: SectionNode[]; style?: BlockStyle };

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
  /** Подпись кнопки закрытия окна (по умолчанию «Закрыть»). */
  closeLabel?: string;
}

/** Плитка, открывающая другое мини-приложение VK */
export interface LinkMenuItem extends MenuItemBase {
  kind: 'app';
  /** id приложения из ссылки vk.ru/app<id> */
  appId: number;
  /** Запасная ссылка, если bridge недоступен */
  url: string;
}

/** Плитка, открывающая внешнюю ссылку: обсуждение, статья и т. п. */
export interface UrlMenuItem extends MenuItemBase {
  kind: 'link';
  url: string;
}

export type MenuItem = ModalMenuItem | LinkMenuItem | UrlMenuItem;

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
    closeLabel: '↩ ВЕРНУТЬСЯ В МЕНЮ',
    blocks: [
      { type: 'heading', value: 'Добро пожаловать в Хогвартс!' },
      {
        type: 'rich',
        parts: [
          {
            type: 'text',
            value: 'Школа Чародейства и Волшебства Хогвартс',
            bold: true,
          },
          {
            type: 'text',
            value:
              ' — ролевая игра по вселенной Гарри Поттера, где Вы сможете создать собственного персонажа, пройти обучение магии, обрести друзей и написать свою уникальную историю в стенах легендарной школы.',
          },
        ],
      },
      {
        type: 'text',
        value:
          'Ролевая игра носит не только развлекательный, но и обучающий характер. Обучение проходит на русском языке, по московскому времени (GMT+3).',
      },
      {
        type: 'rich',
        parts: [
          {
            type: 'text',
            value: 'Для участия необходимо быть подписанным на две группы:',
            bold: true,
          },
        ],
      },
      {
        type: 'rich',
        parts: [
          { type: 'text', value: '➤ ' },
          {
            type: 'link',
            value: 'Мир Гарри Поттера',
            href: 'https://vk.ru/magichogwarts_school',
            bold: true,
          },
          { type: 'text', value: ' — основная группа проекта.' },
        ],
      },
      {
        type: 'image',
        src: hpworldImage,
        alt: 'Мир Гарри Поттера',
        href: 'https://vk.ru/magichogwarts_school',
      },
      {
        type: 'rich',
        parts: [
          { type: 'text', value: '➤ ' },
          {
            type: 'link',
            value: 'Школа Чародейства и Волшебства Хогвартс',
            href: 'https://vk.ru/magichogwarts_rp',
            bold: true,
          },
          { type: 'text', value: ' — непосредственно игровая площадка.' },
        ],
      },
      {
        type: 'image',
        src: hpschoolImage,
        alt: 'Школа Чародейства и Волшебства Хогвартс',
        href: 'https://vk.ru/magichogwarts_rp',
      },
      {
        type: 'heading',
        value: 'Чтобы стать частью волшебного мира, Вам предстоит:',
      },
      {
        type: 'rich',
        parts: [
          { type: 'text', value: '➤ Получить собственную волшебную палочку в ' },
          {
            type: 'link',
            value: 'Лавке Олливандера',
            href: 'https://vk.ru/app54660044',
          },
          { type: 'text', value: '.' },
        ],
      },
      {
        type: 'rich',
        parts: [
          { type: 'text', value: '➤ Пройти ' },
          {
            type: 'link',
            value: 'Распределение',
            href: 'https://vk.ru/topic-127125958_46837734',
          },
          { type: 'text', value: ' на факультет.' },
        ],
      },
      {
        type: 'text',
        value: '➤ Создать и продумать историю своего персонажа.',
      },
      {
        type: 'text',
        value:
          'После прохождения всех необходимых этапов с Вами свяжется декан факультета и добавит в игру.',
      },
      {
        type: 'rich',
        parts: [
          { type: 'text', value: 'Создатель и директор школы — ' },
          {
            type: 'link',
            value: 'Лана МакДауэл',
            href: 'https://vk.ru/lanamcdowel',
          },
          { type: 'text', value: '.' },
        ],
      },
      {
        type: 'rich',
        parts: [
          {
            type: 'text',
            value:
              'После успешного окончания семи курсов Вы получите аттестат и сможете продолжить свою магическую историю в ',
          },
          {
            type: 'link',
            value: 'Магических деревнях',
            href: 'https://vk.ru/magicalvillages',
          },
          {
            type: 'text',
            value:
              ', развивая персонажа и внося личный вклад в мир магических профессий.',
          },
        ],
      },
      {
        type: 'note',
        label: 'Примечание.',
        value:
          'Администрация школы может по своему усмотрению не принять вас в игру, не сообщая причины.',
      },
    ],
  },
  {
    kind: 'link',
    id: 'distribution',
    title: 'Распределение',
    image: hatImage,
    widgetImage: hatWidgetImage,
    accent: '#2D3343',
    url: 'https://vk.ru/topic-127125958_46837734',
  },
  {
    kind: 'app',
    id: 'stick',
    title: 'Получить палочку',
    image: wandImage,
    widgetImage: wandWidgetImage,
    accent: '#262322',
    appId: 54660044,
    url: 'https://vk.ru/app54660044',
  },
  {
    kind: 'modal',
    id: 'administration',
    title: 'Администрация',
    image: adminImage,
    widgetImage: adminWidgetImage,
    accent: '#27253A',
    modalTitle: 'Администрация',
    closeLabel: '↩ ВЕРНУТЬСЯ В МЕНЮ',
    blocks: [
      {
        type: 'staff',
        items: [
          {
            src: lanaImage,
            alt: 'Лана МакДауэл',
            role: 'Основатель и директор Хогвартса:',
            name: 'Лана МакДауэл',
            href: 'https://vk.ru/lanamcdowel',
          },
        ],
      },
      {
        type: 'staff',
        items: [
          {
            src: grifImage,
            alt: 'Минерва МакГонагалл',
            role: 'Декан Гриффиндора:',
            name: 'Минерва МакГонагалл',
            href: 'https://vk.ru/id1086084509',
          },
          {
            src: ravenImage,
            alt: 'Филиус Флитвик',
            role: 'Декан Когтеврана:',
            name: 'Филиус Флитвик',
            href: 'https://vk.ru/id778667265',
          },
        ],
      },
      {
        type: 'staff',
        items: [
          {
            src: pufImage,
            alt: 'Помона Стебель',
            role: 'Декан Пуффендуя:',
            name: 'Помона Стебель',
            href: 'https://vk.ru/id1124252902',
          },
          {
            src: slyImage,
            alt: 'Северус Снейп',
            role: 'Декан Слизерина:',
            name: 'Северус Снейп',
            href: 'https://vk.ru/sevssnape',
          },
        ],
      },
      {
        type: 'staff',
        items: [
          {
            src: designerImage,
            alt: 'Одетте Линчевски',
            role: 'Контент-мейкер группы:',
            name: 'Одетте Линчевски',
            href: 'https://vk.ru/id522479471',
          },
        ],
      },
      {
        type: 'staff',
        items: [
          {
            src: zavhozImage,
            alt: 'Гаррик Олливандер',
            role: 'Заведующий учебной частью:',
            name: 'Гаррик Олливандер',
            href: 'https://vk.ru/id816701694',
          },
          {
            src: anketaImage,
            alt: 'Рейчел Агирре',
            role: 'Анкетолог Хогвартса:',
            name: 'Рейчел Агирре',
            href: 'https://vk.ru/id1116628747',
          },
        ],
      },
    ],
  },
  {
    kind: 'modal',
    id: 'pridira',
    title: 'Придира',
    image: quibblerImage,
    widgetImage: quibblerWidgetImage,
    accent: '#591919',
    modalTitle: 'Придира',
    closeLabel: '↩ ВЕРНУТЬСЯ В МЕНЮ',
    blocks: [{ type: 'text', value: 'привет мир' }],
  },
];
