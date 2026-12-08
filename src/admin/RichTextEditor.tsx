import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClipboardEvent,
  KeyboardEvent,
  MouseEvent,
  ReactNode,
} from 'react';
import { CONTENT_ASSETS } from '../data/assets';
import { escapeHtml, sanitizeHtml } from '../data/html';
import { uploadFile, useUploads } from '../data/uploads';
import { readFileAsDataUrl } from './AdminFields';

interface RichTextEditorProps {
  /** HTML-содержимое. */
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  /** Минимальная высота области редактирования в пикселях. */
  minHeight?: number;
  /**
   * Сокращённая панель инструментов: только базовое форматирование
   * (жирный, курсив, подчёркнутый), ссылки, цвет и размер. Нужна для
   * небольших полей — например, подписи под картинкой.
   */
  compact?: boolean;
}

const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32];

/** Быстрые цвета текста: надёжнее системного color-picker в WebView. */
const TEXT_COLORS = [
  { value: '#111111', label: 'Чёрный' },
  { value: '#c0392b', label: 'Красный' },
  { value: '#2f6fed', label: 'Синий' },
  { value: '#2e7d32', label: 'Зелёный' },
  { value: '#8e44ad', label: 'Фиолетовый' },
  { value: '#b8860b', label: 'Золотой' },
  { value: '#7c8899', label: 'Серый' },
];

const IMAGE_WIDTHS = [25, 50, 75, 100];

/**
 * Атрибут-маркер выделенной картинки. Перед чтением HTML он временно
 * снимается, поэтому в сохраняемую разметку не попадает.
 */
const SELECTED_ATTR = 'data-rte-selected';

type ImageAlign = 'left' | 'center' | 'right';

/** Элемент, который двигается вместе с картинкой (figure/ссылка/сама картинка). */
const getImageContainer = (img: HTMLImageElement): HTMLElement => {
  const figure = img.closest('figure');
  if (figure) {
    return figure as HTMLElement;
  }
  const link = img.closest('a');
  if (link) {
    return link as HTMLElement;
  }
  return img;
};

/** Блок, внутри которого выравнивается картинка. */
const getAlignTarget = (img: HTMLImageElement): HTMLElement => {
  const container = getImageContainer(img);
  const tag = container.tagName.toLowerCase();
  if (['figure', 'div', 'p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'].includes(tag)) {
    return container;
  }
  return container.parentElement ?? container;
};

/**
 * Простой визуальный редактор без внешних зависимостей: сплошное поле,
 * в котором текст сразу размечен — жирный, курсив, ссылки, картинки и т.д.
 * Основан на `contentEditable` и `document.execCommand` (работает и в
 * WebView приложения ВК).
 */
export const RichTextEditor = ({
  value,
  onChange,
  placeholder,
  minHeight = 320,
  compact = false,
}: RichTextEditorProps) => {
  const uploads = useUploads();
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastValueRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const onChangeRef = useRef(onChange);
  const [selectedImage, setSelectedImage] = useState<HTMLImageElement | null>(
    null,
  );
  const [imageWidth, setImageWidth] = useState('');
  const [imageAlign, setImageAlign] = useState<ImageAlign | ''>('');
  // Курсор стоит внутри ячейки таблицы — показываем панель работы с ней.
  const [inTableCell, setInTableCell] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  /**
   * Читает HTML из поля и сообщает наружу. Служебный атрибут выделения
   * снимается на время чтения, чтобы не попасть в сохраняемые данные.
   */
  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    const marked = Array.from(editor.querySelectorAll(`[${SELECTED_ATTR}]`));
    marked.forEach((element) => element.removeAttribute(SELECTED_ATTR));
    const html = editor.innerHTML;
    marked.forEach((element) =>
      element.setAttribute(SELECTED_ATTR, 'true'),
    );
    lastValueRef.current = html;
    onChangeRef.current(html);
  }, []);

  // Синхронизируем внешнее значение с DOM. Если пользователь печатает,
  // DOM уже актуален — ничего не перезаписываем, чтобы не прыгал курсор.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    if (value === lastValueRef.current) {
      return;
    }
    editor.innerHTML = value;
    lastValueRef.current = value;
    setSelectedImage(null);
    setImageWidth('');
    setImageAlign('');
  }, [value]);

  const rememberSelection = useCallback(() => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      return;
    }
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  /** Ячейка таблицы, в которой сейчас стоит курсор (или `null`). */
  const findCell = useCallback((): HTMLTableCellElement | null => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      return null;
    }
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) {
      return null;
    }
    const start =
      range.startContainer.nodeType === 1
        ? (range.startContainer as Element)
        : range.startContainer.parentElement;
    const cell = start?.closest('td, th') as HTMLTableCellElement | null;
    return cell && editor.contains(cell) ? cell : null;
  }, []);

  /** Показывает или прячет панель работы с таблицей. */
  const syncTableState = useCallback(() => {
    setInTableCell(Boolean(findCell()));
  }, [findCell]);

  useEffect(() => {
    const handleSelection = () => {
      rememberSelection();
      syncTableState();
    };
    document.addEventListener('selectionchange', handleSelection);
    return () => {
      document.removeEventListener('selectionchange', handleSelection);
    };
  }, [rememberSelection, syncTableState]);

  /** Возвращает фокус и выделение в поле перед выполнением команды. */
  const restoreSelection = () => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    editor.focus();
    const range = savedRangeRef.current;
    if (range) {
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  };

  /**
   * Выполняет команду форматирования. Для подчёркивания и зачёркивания
   * просим браузер создать семантические теги `<u>`/`<s>`: инлайн-стиль
   * `text-decoration-line`, который появляется в Chromium, понимают не все
   * клиенты, а теги переживают любую очистку HTML.
   */
  const exec = (command: string, argument?: string, useCss = true) => {
    restoreSelection();
    document.execCommand('styleWithCSS', false, useCss ? 'true' : 'false');
    document.execCommand(command, false, argument);
    emitChange();
    rememberSelection();
  };

  /**
   * Превращает текущий абзац в заголовок (или обратно в обычный текст).
   * Аргумент в угловых скобках понимают и Chromium, и WebKit/Gecko.
   */
  const applyFormatBlock = (tag: 'h2' | 'h3' | 'p') => {
    restoreSelection();
    document.execCommand('styleWithCSS', false, 'false');
    const applied = document.execCommand('formatBlock', false, `<${tag}>`);
    if (!applied) {
      document.execCommand('formatBlock', false, tag);
    }
    emitChange();
    rememberSelection();
  };

  /**
   * Ссылка без адреса (или ведущая на текущую страницу) появляется
   * случайно: браузер делает из неё ссылку на эту же страницу. Настоящие
   * ссылки, которые администратор задал сам, не трогаем.
   */
  const isAccidentalLink = (link: Element): boolean => {
    const href = (link.getAttribute('href') ?? '').trim();
    if (!href) {
      return true;
    }
    try {
      const target = new URL(href, window.location.href);
      const current = new URL(window.location.href);
      return (
        target.origin === current.origin &&
        target.pathname === current.pathname &&
        target.search === current.search
      );
    } catch {
      return false;
    }
  };

  /**
   * Убирает случайную ссылку, которая после превращения текста в список
   * обернула весь пункт целиком. Настоящие ссылки внутри пункта
   * (часть текста) остаются нетронутыми.
   */
  const unwrapListItemLinks = (): boolean => {
    const editor = editorRef.current;
    if (!editor) {
      return false;
    }
    let changed = false;
    editor.querySelectorAll('li a').forEach((link) => {
      const item = link.closest('li');
      if (!item) {
        return;
      }
      const linkText = (link.textContent ?? '').replace(/\s+/g, ' ').trim();
      const itemText = (item.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (linkText && linkText === itemText && isAccidentalLink(link)) {
        link.replaceWith(...Array.from(link.childNodes));
        changed = true;
      }
    });
    return changed;
  };

  const applyList = (command: 'insertUnorderedList' | 'insertOrderedList') => {
    exec(command);
    // exec уже сообщил об изменении; если ссылки были сняты — сообщаем ещё
    // раз, чтобы блоки сохранились без «ссылочных» пунктов списка.
    if (unwrapListItemLinks()) {
      emitChange();
      rememberSelection();
    }
  };

  const applyFontSize = (size: number) => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    restoreSelection();
    // styleWithCSS=false → браузер создаёт <font size="7">, который
    // затем заменяем на <span style="font-size: Npx">.
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand('fontSize', false, '7');
    editor.querySelectorAll('font[size="7"]').forEach((font) => {
      const span = document.createElement('span');
      span.style.fontSize = `${size}px`;
      while (font.firstChild) {
        span.appendChild(font.firstChild);
      }
      font.replaceWith(span);
    });
    emitChange();
    rememberSelection();
  };

  /** Вставляет простую текстовую таблицу 2×2 — ячейки можно заполнять сразу. */
  const insertTable = () => {
    restoreSelection();
    const cell = '<td><br></td>';
    const row = `<tr>${cell}${cell}</tr>`;
    document.execCommand(
      'insertHTML',
      false,
      `<table><tbody>${row}${row}</tbody></table><p><br></p>`,
    );
    emitChange();
    rememberSelection();
  };

  /** Обновляет состояние после правки структуры таблицы. */
  const afterTableChange = () => {
    emitChange();
    rememberSelection();
    syncTableState();
  };

  /** Создаёт пустую ячейку таблицы с готовой строкой для ввода. */
  const createTableCell = (tag: 'td' | 'th'): HTMLTableCellElement => {
    const cell = document.createElement(tag);
    cell.appendChild(document.createElement('br'));
    return cell;
  };

  /** Ячейки строки (без учёта служебных узлов). */
  const tableCellsOf = (row: HTMLTableRowElement): HTMLTableCellElement[] =>
    Array.from(row.children).filter(
      (child): child is HTMLTableCellElement =>
        child.tagName === 'TD' || child.tagName === 'TH',
    );

  /** Удаляет всю таблицу вместе с содержимым. */
  const deleteTable = () => {
    restoreSelection();
    const cell = findCell();
    const table = cell?.closest('table');
    if (!table) {
      return;
    }
    table.remove();
    setInTableCell(false);
    emitChange();
  };

  /** Вставляет строку выше или ниже текущей. */
  const addTableRow = (where: 'above' | 'below') => {
    restoreSelection();
    const cell = findCell();
    const row = cell?.closest('tr') as HTMLTableRowElement | null;
    if (!row || !row.parentElement) {
      return;
    }
    const inHeader = Boolean(row.closest('thead'));
    const newRow = document.createElement('tr');
    const count = tableCellsOf(row).length;
    for (let i = 0; i < count; i += 1) {
      newRow.appendChild(createTableCell(inHeader ? 'th' : 'td'));
    }
    row.parentElement.insertBefore(
      newRow,
      where === 'above' ? row : row.nextSibling,
    );
    afterTableChange();
  };

  /** Удаляет строку с курсором; единственную строку заменяет удалением таблицы. */
  const deleteTableRow = () => {
    restoreSelection();
    const cell = findCell();
    const row = cell?.closest('tr') as HTMLTableRowElement | null;
    const table = row?.closest('table');
    if (!row || !table) {
      return;
    }
    if (table.querySelectorAll('tr').length <= 1) {
      deleteTable();
      return;
    }
    row.remove();
    afterTableChange();
  };

  /** Вставляет столбец слева или справа от текущего. */
  const addTableColumn = (where: 'left' | 'right') => {
    restoreSelection();
    const cell = findCell();
    const row = cell?.closest('tr') as HTMLTableRowElement | null;
    const table = row?.closest('table');
    if (!cell || !row || !table) {
      return;
    }
    const index = tableCellsOf(row).indexOf(cell);
    table.querySelectorAll('tr').forEach((tableRow) => {
      const cells = tableCellsOf(tableRow);
      const reference = cells[index];
      const isHeader = reference ? reference.tagName === 'TH' : false;
      const newCell = createTableCell(isHeader ? 'th' : 'td');
      if (reference) {
        tableRow.insertBefore(
          newCell,
          where === 'left' ? reference : reference.nextSibling,
        );
      } else {
        tableRow.appendChild(newCell);
      }
    });
    afterTableChange();
  };

  /** Удаляет столбец с курсором; если столбцов не осталось — таблицу. */
  const deleteTableColumn = () => {
    restoreSelection();
    const cell = findCell();
    const row = cell?.closest('tr') as HTMLTableRowElement | null;
    const table = row?.closest('table');
    if (!cell || !row || !table) {
      return;
    }
    const index = tableCellsOf(row).indexOf(cell);
    table.querySelectorAll('tr').forEach((tableRow) => {
      tableCellsOf(tableRow)[index]?.remove();
    });
    if (!table.querySelector('td, th')) {
      deleteTable();
      return;
    }
    afterTableChange();
  };

  const insertImage = (src: string) => {
    if (!src) {
      return;
    }
    restoreSelection();
    document.execCommand(
      'insertHTML',
      false,
      `<img src="${escapeHtml(src)}" alt="">`,
    );
    emitChange();
    rememberSelection();
  };

  const insertLink = () => {
    const selected = window.getSelection()?.toString() ?? '';
    const url = window.prompt(
      'Адрес ссылки. Для перехода внутри приложения введите ' +
        '#страница/якорь, например #lists/news-january',
      'https://',
    );
    if (!url) {
      return;
    }
    restoreSelection();
    if (selected.trim()) {
      document.execCommand('createLink', false, url);
      editorRef.current
        ?.querySelectorAll('a[href]')
        .forEach((link) => {
          link.setAttribute('target', '_blank');
          link.setAttribute('rel', 'noreferrer');
        });
      emitChange();
    } else {
      document.execCommand(
        'insertHTML',
        false,
        `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(url)}</a>`,
      );
      emitChange();
    }
    rememberSelection();
  };

  /**
   * Вставляет простой текст, превращая переносы строк в `<br>`. Служит для
   * ячеек таблиц: туда нельзя переносить исходное форматирование текста из
   * источника (шрифты, цвета, размеры, ссылки), но многострочность сохраняем.
   */
  const insertPlainText = (text: string) => {
    if (!text) {
      return;
    }
    const html = text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => escapeHtml(line))
      .join('<br>');
    document.execCommand('insertHTML', false, html);
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    const text = event.clipboardData.getData('text/plain');

    // Внутри ячейки текстовой таблицы исходное форматирование не копируем —
    // вставляем только чистый текст.
    if (findCell()) {
      insertPlainText(text);
      emitChange();
      rememberSelection();
      return;
    }

    if (html) {
      document.execCommand('insertHTML', false, sanitizeHtml(html));
    } else {
      document.execCommand('insertText', false, text);
    }
    emitChange();
  };

  /** Снимает маркер выделения со всех картинок. */
  const markSelectedImage = (img: HTMLImageElement | null) => {
    const editor = editorRef.current;
    editor
      ?.querySelectorAll(`[${SELECTED_ATTR}]`)
      .forEach((element) => element.removeAttribute(SELECTED_ATTR));
    if (img) {
      img.setAttribute(SELECTED_ATTR, 'true');
    }
  };

  const clearImageSelection = () => {
    markSelectedImage(null);
    setSelectedImage(null);
    setImageWidth('');
    setImageAlign('');
  };

  const selectImage = (img: HTMLImageElement) => {
    markSelectedImage(img);
    setSelectedImage(img);

    const width = img.style.width;
    setImageWidth(width.endsWith('%') ? width.replace('%', '') : '');

    const align = getAlignTarget(img).style.textAlign;
    setImageAlign(
      align === 'left' || align === 'center' || align === 'right'
        ? align
        : '',
    );
  };

  /** Удаляет выделенную картинку вместе с пустой ссылкой/подписью. */
  const deleteSelectedImage = () => {
    const img = selectedImage;
    if (!img) {
      return;
    }

    const figure = img.closest('figure');
    if (figure) {
      figure.remove();
    } else {
      const link = img.closest('a');
      const onlyImage =
        link &&
        link.querySelectorAll('img').length === 1 &&
        !(link.textContent ?? '').trim();
      if (onlyImage && link) {
        link.remove();
      } else {
        img.remove();
      }
    }

    setSelectedImage(null);
    setImageWidth('');
    setImageAlign('');
    emitChange();
  };

  /** Меняет ширину картинки в процентах; пустое значение — сброс. */
  const applyImageWidth = (raw: string) => {
    const img = selectedImage;
    if (!img) {
      return;
    }

    if (!raw.trim()) {
      img.style.removeProperty('width');
      img.style.removeProperty('height');
      img.style.removeProperty('max-width');
      setImageWidth('');
      emitChange();
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      return;
    }

    const percent = Math.min(100, Math.max(5, Math.round(parsed)));
    img.style.width = `${percent}%`;
    img.style.height = 'auto';
    img.style.maxWidth = '100%';
    setImageWidth(String(percent));
    emitChange();
  };

  const applyImageAlign = (align: ImageAlign) => {
    const img = selectedImage;
    if (!img) {
      return;
    }

    const editor = editorRef.current;
    let target = getAlignTarget(img);

    // Картинка лежит прямо в корне редактора — оборачиваем её в блок,
    // чтобы выравнивание не применялось ко всему содержимому сразу.
    if (editor && target === editor) {
      const container = getImageContainer(img);
      const wrapper = document.createElement('div');
      container.replaceWith(wrapper);
      wrapper.appendChild(container);
      target = wrapper;
    }

    // text-align выравнивает картинку в обычном блоке (редактор),
    // align-items — когда блок стал flex-контейнером (figure в публикации).
    target.style.textAlign = align;
    target.style.alignItems =
      align === 'center'
        ? 'center'
        : align === 'right'
          ? 'flex-end'
          : 'flex-start';

    setImageAlign(align);
    emitChange();
  };

  /** Перемещает картинку (или блок с ней) выше/ниже среди соседних блоков. */
  const moveSelectedImage = (direction: -1 | 1) => {
    const img = selectedImage;
    if (!img) {
      return;
    }

    const editor = editorRef.current;
    // Поднимаемся до блока, который лежит прямо в редакторе: так картинка
    // перемещается относительно соседних абзацев/блоков, а не внутри них.
    let block = getImageContainer(img);
    while (editor && block.parentElement && block.parentElement !== editor) {
      block = block.parentElement;
    }
    const parent = block.parentElement;
    if (!parent) {
      return;
    }

    if (direction === -1) {
      const previous = block.previousElementSibling;
      if (previous) {
        parent.insertBefore(block, previous);
      }
    } else {
      const next = block.nextElementSibling;
      if (next) {
        parent.insertBefore(next, block);
      }
    }

    emitChange();
  };

  const handleEditorClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.tagName === 'IMG') {
      event.preventDefault();
      selectImage(target as HTMLImageElement);
      return;
    }
    if (selectedImage) {
      clearImageSelection();
    }
    syncTableState();
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Enter внутри ячейки — мягкий перенос строки: в одной ячейке
    // помещается несколько строк, и таблица при этом не ломается.
    if (
      event.key === 'Enter' &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      findCell()
    ) {
      event.preventDefault();
      const inserted = document.execCommand('insertLineBreak');
      if (!inserted) {
        document.execCommand('insertHTML', false, '<br>');
      }
      emitChange();
      rememberSelection();
      return;
    }
    if (!selectedImage) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      deleteSelectedImage();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      clearImageSelection();
    }
  };

  const tool = (
    label: ReactNode,
    title: string,
    onClick: () => void,
    className = '',
  ) => (
    <button
      type="button"
      className={`admin-rte__btn ${className}`.trim()}
      title={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <div className="admin-rte">
      <div className="admin-rte__toolbar">
        <div className="admin-rte__group">
          {tool('↶', 'Отменить', () => exec('undo'))}
          {tool('↷', 'Повторить', () => exec('redo'))}
        </div>

        <div className="admin-rte__group">
          {tool('B', 'Жирный', () => exec('bold', undefined, false), 'admin-rte__btn--bold')}
          {tool('I', 'Курсив', () => exec('italic', undefined, false), 'admin-rte__btn--italic')}
          {tool(
            'U',
            'Подчёркнутый',
            () => exec('underline', undefined, false),
            'admin-rte__btn--underline',
          )}
          {tool('S', 'Зачёркнутый', () =>
            exec('strikeThrough', undefined, false),
          )}
        </div>

        {!compact ? (
          <>
            <div className="admin-rte__group">
              {tool('H2', 'Заголовок', () => applyFormatBlock('h2'))}
              {tool('H3', 'Подзаголовок', () => applyFormatBlock('h3'))}
              {tool('¶', 'Обычный текст', () => applyFormatBlock('p'))}
            </div>

            <div className="admin-rte__group">
              {tool('• Список', 'Маркированный список', () =>
                applyList('insertUnorderedList'),
              )}
              {tool('1. Список', 'Нумерованный список', () =>
                applyList('insertOrderedList'),
              )}
              {tool('▦ Таблица', 'Вставить текстовую таблицу', insertTable)}
            </div>
          </>
        ) : null}

        <div className="admin-rte__group">
          {tool('🔗 Ссылка', 'Вставить ссылку', insertLink)}
          {tool('⛓ Убрать', 'Убрать ссылку', () => exec('unlink'))}
        </div>

        {!compact ? (
          <div className="admin-rte__group">
            {tool(
              'Слева',
              'Выровнять текст по левому краю',
              () => exec('justifyLeft'),
            )}
            {tool(
              'По центру',
              'Выровнять текст по центру',
              () => exec('justifyCenter'),
            )}
            {tool(
              'Справа',
              'Выровнять текст по правому краю',
              () => exec('justifyRight'),
            )}
          </div>
        ) : null}

        {!compact ? (
          <div className="admin-rte__group">
            <label
              className="admin-rte__btn"
              title="Вставить картинку"
              onMouseDown={(event) => event.preventDefault()}
            >
              🖼 Картинка
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) {
                    // Картинка уходит в хранилище сервера, в HTML — ссылка.
                    const uploaded = await uploadFile(file);
                    insertImage(uploaded?.url ?? (await readFileAsDataUrl(file)));
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="admin-rte__btn"
              title="Вставить картинку по ссылке"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const url = window.prompt(
                  'Адрес картинки',
                  'https://',
                );
                if (url) {
                  insertImage(url);
                }
              }}
            >
              URL картинки
            </button>
            <select
              className="admin-rte__select"
              title="Картинка из галереи"
              value=""
              onChange={(event) => {
                if (event.target.value) {
                  insertImage(event.target.value);
                }
              }}
            >
              <option value="">Галерея…</option>
              {uploads.length > 0 ? (
                <optgroup label="Загруженные на сервер">
                  {uploads.map((file) => (
                    <option key={file.id} value={file.url}>
                      {file.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              <optgroup label="Готовые картинки">
                {CONTENT_ASSETS.map((asset) => (
                  <option key={asset.url} value={asset.url}>
                    {asset.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
        ) : null}

        <div className="admin-rte__group">
          <span className="admin-rte__label">Цвет</span>
          {TEXT_COLORS.map((color) => (
            <button
              key={color.value}
              type="button"
              className="admin-rte__swatch"
              title={color.label}
              style={{ background: color.value }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => exec('foreColor', color.value)}
            />
          ))}
          <select
            className="admin-rte__select"
            title="Размер шрифта"
            value=""
            onChange={(event) => {
              const size = Number(event.target.value);
              if (size) {
                applyFontSize(size);
              }
            }}
          >
            <option value="">Размер…</option>
            {FONT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size} px
              </option>
            ))}
          </select>
          {tool('Очистить', 'Убрать форматирование', () =>
            exec('removeFormat'),
          )}
        </div>
      </div>

      {selectedImage ? (
        <div className="admin-rte__image-panel">
          <span className="admin-rte__image-title">Картинка</span>

          <div className="admin-rte__image-row">
            <span className="admin-rte__label">Ширина</span>
            {IMAGE_WIDTHS.map((percent) => (
              <button
                key={percent}
                type="button"
                className={`admin-rte__btn admin-rte__btn--small${
                  imageWidth === String(percent)
                    ? ' admin-rte__btn--active'
                    : ''
                }`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => applyImageWidth(String(percent))}
              >
                {percent}%
              </button>
            ))}
            <input
              type="number"
              className="admin-input admin-input--tiny"
              min={5}
              max={100}
              value={imageWidth}
              placeholder="100"
              title="Ширина картинки в процентах"
              onChange={(event) => setImageWidth(event.target.value)}
              onBlur={() => applyImageWidth(imageWidth)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyImageWidth(imageWidth);
                }
              }}
            />
            <span className="admin-rte__label">%</span>
          </div>

          <div className="admin-rte__image-row">
            <span className="admin-rte__label">Положение</span>
            {tool(
              '←',
              'Прижать влево',
              () => applyImageAlign('left'),
              imageAlign === 'left' ? 'admin-rte__btn--active' : '',
            )}
            {tool(
              '↔',
              'По центру',
              () => applyImageAlign('center'),
              imageAlign === 'center' ? 'admin-rte__btn--active' : '',
            )}
            {tool(
              '→',
              'Прижать вправо',
              () => applyImageAlign('right'),
              imageAlign === 'right' ? 'admin-rte__btn--active' : '',
            )}
            {tool('↑', 'Переместить выше', () => moveSelectedImage(-1))}
            {tool('↓', 'Переместить ниже', () => moveSelectedImage(1))}
            <button
              type="button"
              className="admin-rte__btn admin-rte__btn--danger"
              onMouseDown={(event) => event.preventDefault()}
              onClick={deleteSelectedImage}
            >
              🗑 Удалить
            </button>
            <button
              type="button"
              className="admin-rte__btn"
              onMouseDown={(event) => event.preventDefault()}
              onClick={clearImageSelection}
            >
              Готово
            </button>
          </div>
        </div>
      ) : null}

      {inTableCell ? (
        <div className="admin-rte__table-panel">
          <span className="admin-rte__image-title">Таблица</span>

          <div className="admin-rte__image-row">
            <span className="admin-rte__label">Строка</span>
            {tool('↑ Добавить', 'Вставить строку выше', () =>
              addTableRow('above'),
            )}
            {tool('↓ Добавить', 'Вставить строку ниже', () =>
              addTableRow('below'),
            )}
            {tool('✕ Удалить', 'Удалить строку', deleteTableRow)}
          </div>

          <div className="admin-rte__image-row">
            <span className="admin-rte__label">Столбец</span>
            {tool('← Добавить', 'Вставить столбец слева', () =>
              addTableColumn('left'),
            )}
            {tool('→ Добавить', 'Вставить столбец справа', () =>
              addTableColumn('right'),
            )}
            {tool('✕ Удалить', 'Удалить столбец', deleteTableColumn)}
          </div>

          <div className="admin-rte__image-row">
            <span className="admin-rte__label">Текст в ячейке</span>
            {tool('Слева', 'Выровнять по левому краю', () =>
              exec('justifyLeft'),
            )}
            {tool('По центру', 'Выровнять по центру', () =>
              exec('justifyCenter'),
            )}
            {tool('Справа', 'Выровнять по правому краю', () =>
              exec('justifyRight'),
            )}
          </div>

          <div className="admin-rte__image-row">
            <span className="admin-rte__hint">
              Enter внутри ячейки переносит строку, не выходя из неё.
            </span>
            <button
              type="button"
              className="admin-rte__btn admin-rte__btn--danger"
              onMouseDown={(event) => event.preventDefault()}
              onClick={deleteTable}
            >
              🗑 Удалить таблицу
            </button>
          </div>
        </div>
      ) : null}

      <div
        ref={editorRef}
        className="admin-rte__area"
        style={{ minHeight }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder ?? 'Начните печатать текст…'}
        onInput={() => {
          emitChange();
          syncTableState();
        }}
        onPaste={handlePaste}
        onClick={handleEditorClick}
        onKeyDown={handleEditorKeyDown}
        onBlur={() => {
          rememberSelection();
          setInTableCell(false);
          // Сообщаем об изменении только если содержимое действительно
          // поменялось: клик по пустому редактору не должен превращать
          // блоки и разделы в один HTML-блок.
          const editor = editorRef.current;
          if (editor && editor.innerHTML !== lastValueRef.current) {
            emitChange();
          }
        }}
        onKeyUp={() => {
          rememberSelection();
          syncTableState();
        }}
        onMouseUp={() => {
          rememberSelection();
          syncTableState();
        }}
      />
    </div>
  );
};
