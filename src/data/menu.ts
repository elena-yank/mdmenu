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

/** Изображение в строке таблицы раздела «Персонажи». */
export interface SectionImage {
  src: string;
  alt?: string;
  /** Подпись под изображением. */
  caption?: string;
  /** HTML-вариант подписи с форматированием из визуального редактора. */
  captionHtml?: string;
  /** Ссылка, открывающаяся по клику на изображение. */
  href?: string;
  /** Ссылка, открывающаяся по клику на саму подпись. */
  captionHref?: string;
}

/**
 * Строка таблицы: до двух изображений в ряд и текст под ними.
 * Если `right` не задано, изображение слева занимает одну колонку;
 * его положение можно изменить через `singleAlign`.
 */
export interface SectionRow {
  id: string;
  left: SectionImage;
  right?: SectionImage;
  text?: string;
  /** HTML-вариант текста с форматированием из визуального редактора. */
  textHtml?: string;
  /** Ссылка, открывающаяся по клику на текст под изображениями. */
  textHref?: string;
  /** Оформление текста строки (например, выравнивание). */
  style?: BlockStyle;
  /**
   * Положение единственной картинки, когда правая колонка пуста:
   * `center` — по центру строки, `right` — по правому краю. Если значение
   * не задано, картинка остаётся в левой ячейке (как раньше). Когда задано
   * `right`, свойство не действует.
   */
  singleAlign?: 'center' | 'right';
}

/**
 * Блок содержимого раздела в том порядке, в котором его набрали в
 * визуальном редакторе или добавили в редакторе разделов. Нужен, чтобы
 * внутри раздела и подраздела можно было держать абзацы, заголовки,
 * списки, картинки, цитаты, разделители, таблицы, файлы и даже вложенные
 * подразделы — в произвольном порядке.
 */
export type SectionContent =
  | { type: 'text'; text: string; html?: string; style?: BlockStyle }
  | {
      type: 'heading';
      text: string;
      /** Уровень заголовка: 2 — крупный, 3 — средний, 4 — мелкий. */
      level?: 2 | 3 | 4;
      html?: string;
      style?: BlockStyle;
    }
  | {
      type: 'list';
      ordered?: boolean;
      items: string[];
      /** HTML-варианты пунктов, если в них есть форматирование. */
      itemsHtml?: string[];
      style?: BlockStyle;
    }
  /**
   * Текстовая таблица без картинок: строки и ячейки с текстом.
   * Если `header` включён, первая строка выводится как заголовок.
   * `cellsHtml` хранит HTML-вариант ячеек (ссылки внутри текста) —
   * параллельно `rows`, тем же размером сетки.
   */
  | {
      type: 'textTable';
      rows: string[][];
      /** HTML-варианты ячеек: ссылки и форматирование внутри текста. */
      cellsHtml?: string[][];
      header?: boolean;
      style?: BlockStyle;
    }
  | {
      type: 'image';
      src: string;
      alt?: string;
      caption?: string;
      href?: string;
    }
  | { type: 'quote'; text: string; html?: string; style?: BlockStyle }
  | { type: 'divider' }
  /**
   * Таблица «картинки в ряд + текст» как отдельный элемент в общем потоке.
   * Если `zoomable` включено, картинки строк открываются на весь экран по
   * клику (в отдельном оверлее). Значение задаётся в редакторе таблицы.
   */
  | { type: 'table'; rows: SectionRow[]; zoomable?: boolean }
  /** Список прикреплённых файлов как отдельный элемент в общем потоке. */
  | { type: 'attachments'; items: Attachment[] }
  /**
   * Кнопка-ссылка: выглядит как строка раздела (та же плашка), но не
   * раскрывается, а ведёт по ссылке. `href` — внешний адрес (`https://…`)
   * или внутренняя ссылка на раздел приложения (`#страница/якорь`).
   */
  | {
      type: 'button';
      title: string;
      /** HTML-вариант надписи с форматированием (необязательно). */
      titleHtml?: string;
      href: string;
      /**
       * Раскладка кнопки: `2` — соседние кнопки с этим значением выводятся
       * сеткой в две колонки. Иначе кнопка идёт во всю ширину.
       */
      columns?: 1 | 2;
      style?: BlockStyle;
    }
  /** Вложенный подраздел — тоже элемент общего потока, а не отдельный блок. */
  | { type: 'section'; section: SectionNode };

/**
 * Раздел страницы — узел вложенного списка.
 *
 * Клик по строке раскрывает содержимое: подразделы (`children`),
 * таблицу с картинками (`rows`) и прикреплённые файлы (`attachments`).
 * Вложенность не ограничена: подраздел сам может содержать подразделы.
 */
export interface SectionNode {
  id: string;
  /**
   * Часть ссылки вида `#страница/якорь`, по которой окно открывается
   * сразу с раскрытым этим разделом. Задаётся в админке и переживает
   * сохранение (хранится в атрибуте `id` элемента `<details>`).
   */
  anchor?: string;
  title: string;
  /** HTML-вариант заголовка с форматированием из визуального редактора. */
  titleHtml?: string;
  /** Текст, который показывается сразу под заголовком раздела. */
  text?: string;
  /** HTML-вариант текста с форматированием из визуального редактора. */
  textHtml?: string;
  /**
   * Абзацы и списки в порядке следования. Если заполнено, показывается
   * вместо `text`/`textHtml`; используется, чтобы не терять списки и текст
   * после них при редактировании через визуальный редактор.
   */
  content?: SectionContent[];
  /** Отдельные изображения внутри раздела (не таблица со строками). */
  images?: SectionImage[];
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
  /** Вложенный список разделов с раскрывающимися подразделами. */
  | { type: 'sections'; items: SectionNode[]; style?: BlockStyle }
  /**
   * Кнопка-ссылка, оформленная как строка раздела: не раскрывается, а ведёт
   * по ссылке. `href` — внешний адрес или внутренняя ссылка (`#страница/якорь`).
   */
  | {
      type: 'button';
      title: string;
      href: string;
      /** `2` — соседние такие кнопки выводятся сеткой в две колонки. */
      columns?: 1 | 2;
      style?: BlockStyle;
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
  /** Подпись кнопки закрытия окна (по умолчанию «Закрыть»). */
  closeLabel?: string;
}

/** Плитка, открывающая другое мини-приложение VK */
export interface LinkMenuItem extends MenuItemBase {
  kind: 'app';
  /** id приложения из ссылки vk.com/app<id> */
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

/** Подпись кнопки закрытия по умолчанию для всех страниц. */
const CLOSE_LABEL = '↩ ВЕРНУТЬСЯ В МЕНЮ';

/** Начальный текст каждой страницы — его меняют в админке. */
const HELLO_BLOCKS: ModalBlock[] = [{ type: 'text', value: 'привет мир' }];

/**
 * Содержимое меню.
 *
 * Все пять разделов — редактируемые страницы (`kind: 'modal'`). Их текст,
 * разделы и подразделы со скрывающимися списками настраиваются в админке
 * `/mdmenu/admin/content/edit`. Значения ниже — только стартовые.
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
    closeLabel: CLOSE_LABEL,
    blocks: HELLO_BLOCKS,
  },
  {
    kind: 'modal',
    id: 'news',
    title: 'Новости',
    image: hatImage,
    widgetImage: hatWidgetImage,
    accent: '#2D3343',
    modalTitle: 'Новости',
    closeLabel: CLOSE_LABEL,
    blocks: HELLO_BLOCKS,
  },
  {
    kind: 'modal',
    id: 'locations',
    title: 'Локации',
    image: wandImage,
    widgetImage: wandWidgetImage,
    accent: '#262322',
    modalTitle: 'Локации',
    closeLabel: CLOSE_LABEL,
    blocks: HELLO_BLOCKS,
  },
  {
    kind: 'modal',
    id: 'lists',
    title: 'Реестры',
    image: adminImage,
    widgetImage: adminWidgetImage,
    accent: '#27253A',
    modalTitle: 'Реестры',
    closeLabel: CLOSE_LABEL,
    blocks: HELLO_BLOCKS,
  },
  {
    kind: 'modal',
    id: 'characters',
    title: 'Персонажи',
    image: quibblerImage,
    widgetImage: quibblerWidgetImage,
    accent: '#591919',
    modalTitle: 'Персонажи',
    closeLabel: CLOSE_LABEL,
    blocks: HELLO_BLOCKS,
  },
];
