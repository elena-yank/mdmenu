import type {
  Attachment,
  BlockStyle,
  InlineNode,
  ModalBlock,
  SectionContent,
  SectionImage,
  SectionNode,
  SectionRow,
} from './menu';

/**
 * Утилиты для визуального редактора: превращение структурированных блоков
 * в HTML (чтобы открыть их в WYSIWYG) и очистка HTML перед выводом.
 */

/**
 * Возвращает HTML-сущность для символа. Собираем её из частей, чтобы
 * исходник не содержал готовых сущностей (их может «съесть» редактор).
 */
const escapeChar = (char: string): string => {
  switch (char) {
    case '&':
      return '&' + 'amp;';
    case '<':
      return '&' + 'lt;';
    case '>':
      return '&' + 'gt;';
    case '"':
      return '&' + '#34;';
    case "'":
      return '&' + '#39;';
    default:
      return char;
  }
};

/** Экранирует текст, чтобы вставить его в HTML-разметку. */
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, escapeChar);

/* ------------------------------------------------------------------ */
/* Очистка HTML                                                        */
/* ------------------------------------------------------------------ */

const ALLOWED_TAGS = new Set([
  'p',
  'div',
  'br',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'sub',
  'sup',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'a',
  'img',
  'figure',
  'figcaption',
  'hr',
  'pre',
  'code',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'details',
  'summary',
  'small',
  'font',
]);

/** Теги, которые удаляются вместе с содержимым. */
const DROP_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'svg',
  'math',
  'video',
  'audio',
  'source',
  'canvas',
]);

const ALLOWED_ATTRS = new Set([
  'style',
  'class',
  'id',
  'data-anchor',
  'title',
  'href',
  'src',
  'alt',
  'target',
  'rel',
  'width',
  'height',
  'colspan',
  'rowspan',
  'open',
  'download',
  'color',
  'size',
]);

const ALLOWED_STYLE_PROPS = new Set([
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration',
  // Chromium для кнопки «Подчёркнутый» создаёт именно `text-decoration-line`
  // (а не `text-decoration`), поэтому без этих свойств форматирование
  // пропадало при очистке HTML на публичной странице.
  'text-decoration-line',
  'text-decoration-color',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-underline-offset',
  'text-align',
  'padding',
  'border-radius',
  // Размер и выравнивание картинок из визуального редактора.
  'width',
  'height',
  'max-width',
  'min-width',
  'object-fit',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'display',
  'align-items',
]);

const UNSAFE_STYLE = /(url\s*\(|expression|javascript:|behavior\s*:)/i;

const isSafeUrl = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  if (
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('../')
  ) {
    return true;
  }
  return /^(https?:|mailto:|tel:|data:image\/)/i.test(trimmed);
};

const sanitizeStyle = (style: string): string => {
  const kept: string[] = [];
  for (const declaration of style.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator === -1) {
      continue;
    }
    const property = declaration.slice(0, separator).trim().toLowerCase();
    const value = declaration.slice(separator + 1).trim();
    if (!ALLOWED_STYLE_PROPS.has(property) || !value) {
      continue;
    }
    if (UNSAFE_STYLE.test(value)) {
      continue;
    }
    kept.push(`${property}: ${value}`);
  }
  return kept.join('; ');
};

const unwrap = (element: Element): void => {
  const parent = element.parentNode;
  if (!parent) {
    element.remove();
    return;
  }
  while (element.firstChild) {
    parent.insertBefore(element.firstChild, element);
  }
  element.remove();
};

const sanitizeElement = (element: Element): void => {
  const tag = element.tagName.toLowerCase();

  if (DROP_TAGS.has(tag)) {
    element.remove();
    return;
  }

  // Устаревший <font color="..."> из execCommand превращаем в <span style>.
  if (tag === 'font') {
    const span = element.ownerDocument.createElement('span');
    const color = element.getAttribute('color');
    const styles: string[] = [];
    if (color && /^#[0-9a-f]{3,8}$/i.test(color)) {
      styles.push(`color: ${color}`);
    }
    const existing = element.getAttribute('style');
    if (existing) {
      styles.push(existing);
    }
    const cleaned = sanitizeStyle(styles.join('; '));
    if (cleaned) {
      span.setAttribute('style', cleaned);
    }
    while (element.firstChild) {
      span.appendChild(element.firstChild);
    }
    element.replaceWith(span);
    sanitizeElement(span);
    return;
  }

  if (!ALLOWED_TAGS.has(tag)) {
    unwrap(element);
    return;
  }

  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();
    if (!ALLOWED_ATTRS.has(name)) {
      element.removeAttribute(attribute.name);
      continue;
    }
    if (name === 'style') {
      const cleaned = sanitizeStyle(attribute.value);
      if (cleaned) {
        element.setAttribute('style', cleaned);
      } else {
        element.removeAttribute('style');
      }
      continue;
    }
    if (
      (name === 'href' || name === 'src') &&
      !isSafeUrl(attribute.value)
    ) {
      element.removeAttribute(attribute.name);
    }
  }

  if (tag === 'a') {
    const href = element.getAttribute('href') ?? '';
    if (!href) {
      unwrap(element);
      return;
    }
    // Внутренние ссылки (на раздел приложения) открываются в самом
    // приложении: не заставляем их открываться в новой вкладке.
    if (href.startsWith('#')) {
      element.removeAttribute('target');
      element.removeAttribute('rel');
    } else {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noreferrer noopener');
    }
  }

  if (tag === 'img' && !element.getAttribute('src')) {
    element.remove();
    return;
  }

  for (const child of Array.from(element.children)) {
    sanitizeElement(child);
  }
};

/**
 * Очищает HTML: оставляет только безопасные теги и атрибуты, убирает
 * скрипты, обработчики событий и опасные ссылки.
 */
export const sanitizeHtml = (html: string): string => {
  if (!html) {
    return '';
  }
  if (typeof document === 'undefined') {
    return html;
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const child of Array.from(template.content.children)) {
    sanitizeElement(child);
  }
  return template.innerHTML;
};

/* ------------------------------------------------------------------ */
/* Оформление блока → CSS                                              */
/* ------------------------------------------------------------------ */

/** Превращает оформление блока в строку инлайн-стилей для HTML. */
export const styleToCssText = (style?: BlockStyle): string => {
  if (!style) {
    return '';
  }
  const css: string[] = [];
  if (style.color) {
    css.push(`color: ${style.color}`);
  }
  if (style.backgroundColor) {
    css.push(`background-color: ${style.backgroundColor}`);
  }
  if (style.fontSize) {
    css.push(`font-size: ${style.fontSize}px`);
  }
  if (style.fontWeight) {
    css.push(`font-weight: ${style.fontWeight}`);
  }
  if (style.fontStyle) {
    css.push(`font-style: ${style.fontStyle}`);
  }
  if (style.textAlign) {
    css.push(`text-align: ${style.textAlign}`);
  }
  if (style.padding !== undefined) {
    css.push(`padding: ${style.padding}px`);
  }
  if (style.borderRadius !== undefined) {
    css.push(`border-radius: ${style.borderRadius}px`);
  }
  return css.join('; ');
};

const styleAttr = (style?: BlockStyle): string => {
  const css = styleToCssText(style);
  return css ? ` style="${escapeHtml(css)}"` : '';
};

/* ------------------------------------------------------------------ */
/* Структурированные блоки → HTML                                      */
/* ------------------------------------------------------------------ */

const inlineToHtml = (part: InlineNode): string => {
  let content = escapeHtml(part.value);
  if (part.bold) {
    content = `<strong>${content}</strong>`;
  }
  if (part.italic) {
    content = `<em>${content}</em>`;
  }
  if (part.underline) {
    content = `<u>${content}</u>`;
  }
  const styles: string[] = [];
  if (part.color) {
    styles.push(`color: ${part.color}`);
  }
  if (part.fontSize) {
    styles.push(`font-size: ${part.fontSize}px`);
  }
  if (styles.length > 0) {
    content = `<span style="${styles.join('; ')}">${content}</span>`;
  }
  if (part.type === 'link') {
    return `<a href="${escapeHtml(part.href)}" target="_blank" rel="noreferrer">${content}</a>`;
  }
  return content;
};

const imageToHtml = (
  src: string,
  alt: string | undefined,
  caption?: string,
  href?: string,
  captionHref?: string,
  captionHtml?: string,
  style?: BlockStyle,
): string => {
  const img = `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt ?? '')}">`;
  const linked = href
    ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${img}</a>`
    : img;
  // Подпись может быть в несколько строк, содержать форматирование из
  // визуального редактора и сама быть ссылкой (если внутри нет своей ссылки).
  const captionInner =
    captionHtml ?? (caption ? multilineToHtml(caption) : '');
  const captionMarkup =
    captionInner && captionHref && !/<a[\s>]/i.test(captionInner)
      ? `<a href="${escapeHtml(captionHref)}" target="_blank" rel="noreferrer">${captionInner}</a>`
      : captionInner;
  const figcaption = captionMarkup
    ? `<figcaption>${captionMarkup}</figcaption>`
    : '';
  return `<figure class="modal-image"${styleAttr(style)}>${linked}${figcaption}</figure>`;
};

const attachmentsToHtml = (items: Attachment[]): string => {
  if (items.length === 0) {
    return '';
  }
  const lines = items
    .map((file) => {
      const name = escapeHtml(file.name);
      // Без адреса файл не должен превращаться в ссылку на текущую страницу.
      const label = file.url
        ? `<a href="${escapeHtml(file.url)}" target="_blank" rel="noreferrer">${name}</a>`
        : name;
      return `<li>📎 ${label}</li>`;
    })
    .join('');
  return `<ul>${lines}</ul>`;
};

/**
 * Кнопка-ссылка в HTML: та же разметка, что у заголовка раздела, но без
 * `<details>` — при разборе обратно превращается в блок/элемент `button`.
 */
const buttonToHtml = (
  inner: string,
  href: string,
  style?: BlockStyle,
  columns?: 1 | 2,
): string => {
  const external = href ? !href.startsWith('#') : false;
  const target = external ? ' target="_blank" rel="noreferrer"' : '';
  // Раскладку «две в ряд» храним классом — он переживает сохранение и разбор.
  const colsClass = columns === 2 ? ' modal-section__summary--cols-2' : '';
  return `<a class="modal-section__summary modal-section__summary--link${colsClass}" href="${escapeHtml(href)}"${target}${styleAttr(style)}>${inner}</a>`;
};

/** Экранирует многострочный текст и превращает переносы в `<br>`. */
const multilineToHtml = (value: string): string =>
  escapeHtml(value).replace(/\n/g, '<br>');

const sectionCellToHtml = (image: SectionImage): string => {
  if (!image.src) {
    return '';
  }
  return imageToHtml(
    image.src,
    image.alt,
    image.caption,
    image.href,
    image.captionHref,
    image.captionHtml,
  );
};

/**
 * Класс строки с единственной картинкой, выровненной не слева. Используем
 * класс, а не инлайн-стиль: он не путается с оформлением текста и переживает
 * очистку HTML, поэтому выравнивание сохраняется при правках в визуальном
 * редакторе.
 */
const singleRowClass = (row: SectionRow): string => {
  if (row.right || !row.singleAlign) {
    return '';
  }
  return row.singleAlign === 'right'
    ? 'section-row--single-right'
    : 'section-row--single-center';
};

/** Строки таблицы раздела: картинки в ряд и текст под ними. */
const sectionRowsToHtml = (rows: SectionRow[]): string =>
  rows
    .map((row) => {
      const cells = `${sectionCellToHtml(row.left)}${row.right ? sectionCellToHtml(row.right) : ''}`;
      const rowText =
        row.textHtml ?? (row.text ? multilineToHtml(row.text) : '');
      // Текст под изображениями может сам быть ссылкой (если внутри уже
      // нет собственных ссылок из визуального редактора).
      const linkedText =
        row.textHref && rowText && !/<a[\s>]/i.test(rowText)
          ? `<a href="${escapeHtml(row.textHref)}" target="_blank" rel="noreferrer">${rowText}</a>`
          : rowText;
      const text = linkedText
        ? `<p${styleAttr(row.style)}>${linkedText}</p>`
        : '';
      const cls = singleRowClass(row);
      return `<div${cls ? ` class="${cls}"` : ''}>${cells}${text}</div>`;
    })
    .join('');

/** Уровень заголовка внутри раздела: только 2, 3 или 4. */
const headingLevel = (level?: number): 2 | 3 | 4 =>
  level === 3 ? 3 : level === 4 ? 4 : 2;

/** Превращает элемент содержимого раздела в HTML. */
const sectionContentToHtml = (block: SectionContent): string => {
  switch (block.type) {
    case 'text': {
      const html = block.html ?? multilineToHtml(block.text);
      return html ? `<p${styleAttr(block.style)}>${html}</p>` : '';
    }
    case 'heading': {
      const level = headingLevel(block.level);
      const html = block.html ?? multilineToHtml(block.text);
      return html ? `<h${level}${styleAttr(block.style)}>${html}</h${level}>` : '';
    }
    case 'quote': {
      const html = block.html ?? multilineToHtml(block.text);
      return html ? `<blockquote${styleAttr(block.style)}>${html}</blockquote>` : '';
    }
    case 'image':
      return imageToHtml(block.src, block.alt, block.caption, block.href);
    case 'divider':
      return '<hr>';
    case 'list': {
      const items = block.items
        .map((item, index) => {
          const html = block.itemsHtml?.[index] ?? escapeHtml(item);
          return `<li>${html}</li>`;
        })
        .join('');
      if (!items) {
        return '';
      }
      const style = styleAttr(block.style);
      return block.ordered ? `<ol${style}>${items}</ol>` : `<ul${style}>${items}</ul>`;
    }
    case 'textTable': {
      const headRow = block.header ? block.rows[0] : undefined;
      const bodyRows = block.header ? block.rows.slice(1) : block.rows;
      // Ячейка со ссылкой хранится в cellsHtml; без неё — обычный текст.
      // Пустую строку в `cellsHtml` нельзя подставлять вместо текста: у
      // таблицы, где хотя бы одна ячейка с разметкой, `cellsHtml` хранит по
      // всем ячейкам, и у обычных там пустая строка. Из-за `?? ` (пустая
      // строка — не null) такие ячейки выводились пустыми, а при следующем
      // разборе HTML их текст терялся навсегда. Поэтому проверяем на
      // непустоту и сохраняем переносы строк.
      const cellToHtml = (
        cell: string,
        rowIndex: number,
        cellIndex: number,
        tag: 'th' | 'td',
      ) => {
        const html = block.cellsHtml?.[rowIndex]?.[cellIndex];
        const inner = html ? html : multilineToHtml(cell);
        return `<${tag}>${inner}</${tag}>`;
      };
      const head = headRow
        ? `<thead><tr>${headRow
            .map((cell, cellIndex) => cellToHtml(cell, 0, cellIndex, 'th'))
            .join('')}</tr></thead>`
        : '';
      const body = bodyRows
        .map((row, rowIndex) => {
          const sourceIndex = block.header ? rowIndex + 1 : rowIndex;
          return `<tr>${row
            .map((cell, cellIndex) =>
              cellToHtml(cell, sourceIndex, cellIndex, 'td'),
            )
            .join('')}</tr>`;
        })
        .join('');
      return `<table${styleAttr(block.style)}>${head}<tbody>${body}</tbody></table>`;
    }
    case 'table':
      return sectionRowsToHtml(block.rows);
    case 'attachments':
      return attachmentsToHtml(block.items);
    case 'button':
      return buttonToHtml(
        block.titleHtml ?? escapeHtml(block.title),
        block.href,
        block.style,
        block.columns,
      );
    case 'section':
      return sectionToHtml(block.section);
    default:
      return '';
  }
};

const sectionToHtml = (node: SectionNode): string => {
  const summary = node.titleHtml ?? escapeHtml(node.title);
  // Якорь ссылки пишем в `id`, чтобы он пережил сохранение и разбор HTML.
  const anchorAttr = node.anchor ? ` id="${escapeHtml(node.anchor)}"` : '';
  // Новый формат: всё содержимое уже лежит в едином списке `content`,
  // включая таблицы, файлы и вложенные подразделы.
  if (node.content && node.content.length > 0) {
    const content = node.content.map(sectionContentToHtml).join('');
    return `<details${anchorAttr}><summary>${summary}</summary><div>${content}</div></details>`;
  }
  // Старый формат с отдельными массивами — только для совместимости.
  const images = (node.images ?? [])
    .map((image) => sectionCellToHtml(image))
    .join('');
  const rows = sectionRowsToHtml(node.rows ?? []);
  const children = (node.children ?? []).map(sectionToHtml).join('');
  const nodeTextContent =
    node.textHtml ?? (node.text ? multilineToHtml(node.text) : '');
  const content = nodeTextContent ? `<p>${nodeTextContent}</p>` : '';
  const files = node.attachments ? attachmentsToHtml(node.attachments) : '';
  return `<details${anchorAttr}><summary>${summary}</summary><div>${content}${images}${rows}${children}${files}</div></details>`;
};

const blockToHtml = (block: ModalBlock): string => {
  switch (block.type) {
    case 'lead':
      return `<p class="modal-lead"${styleAttr(block.style)}>${escapeHtml(block.value)}</p>`;
    case 'heading':
      return `<h2 class="modal-heading"${styleAttr(block.style)}>${escapeHtml(block.value)}</h2>`;
    case 'text':
      return `<p${styleAttr(block.style)}>${escapeHtml(block.value)}</p>`;
    case 'rich':
      return `<p${styleAttr(block.style)}>${block.parts.map(inlineToHtml).join('')}</p>`;
    case 'html':
      return block.html;
    case 'image':
      return imageToHtml(
        block.src,
        block.alt,
        block.caption,
        block.href,
        undefined,
        undefined,
        block.style,
      );
    case 'note': {
      const label = block.label
        ? `<strong>${escapeHtml(block.label)}</strong> `
        : '';
      return `<p class="modal-note"${styleAttr(block.style)}>${label}${escapeHtml(block.value)}</p>`;
    }
    case 'list':
      return `<ul${styleAttr(block.style)}>${block.items
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join('')}</ul>`;
    case 'facts':
      return `<div class="modal-facts"${styleAttr(block.style)}>${block.items
        .map(
          (fact) =>
            `<div class="modal-fact"><div class="modal-fact__value">${escapeHtml(fact.value)}</div><div class="modal-fact__label">${escapeHtml(fact.label)}</div></div>`,
        )
        .join('')}</div>`;
    case 'contacts':
      return `<div class="modal-contacts"${styleAttr(block.style)}>${block.items
        .map((contact) => {
          const value = contact.href
            ? `<a href="${escapeHtml(contact.href)}" target="_blank" rel="noreferrer">${escapeHtml(contact.value)}</a>`
            : escapeHtml(contact.value);
          return `<div class="modal-contact"><span class="modal-contact__label">${escapeHtml(contact.label)}</span><span class="modal-contact__value">${value}</span></div>`;
        })
        .join('')}</div>`;
    case 'staff':
      return `<div class="modal-staff"${styleAttr(block.style)}>${block.items
        .map(
          (person) =>
            `<figure class="modal-staff__card"><a href="${escapeHtml(person.href)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(person.src)}" alt="${escapeHtml(person.alt)}"></a><figcaption><strong>${escapeHtml(person.role)}</strong><br><a href="${escapeHtml(person.href)}" target="_blank" rel="noreferrer">${escapeHtml(person.name)}</a></figcaption></figure>`,
        )
        .join('')}</div>`;
    case 'attachments': {
      const list = attachmentsToHtml(block.items);
      const style = styleAttr(block.style);
      return style ? `<div${style}>${list}</div>` : list;
    }
    case 'sections':
      return `<div class="modal-sections"${styleAttr(block.style)}>${block.items
        .map(sectionToHtml)
        .join('')}</div>`;
    case 'button':
      return buttonToHtml(
        escapeHtml(block.title),
        block.href,
        block.style,
        block.columns,
      );
    default:
      return '';
  }
};

/**
 * Превращает массив блоков в один HTML-фрагмент — им заполняется
 * визуальный редактор при первом открытии вкладки.
 */
export const blocksToHtml = (blocks: ModalBlock[]): string =>
  blocks.map(blockToHtml).filter(Boolean).join('\n');

/* ------------------------------------------------------------------ */
/* HTML → структурированные блоки                                      */
/* ------------------------------------------------------------------ */

let idSeed = 0;
const createId = (): string =>
  `b${Date.now().toString(36)}${(idSeed++).toString(36)}`;

/**
 * Блочные теги. Их границы превращаем в перенос строки, иначе текст из
 * нескольких строк «склеивался» бы в одну строку при чтении ячеек таблиц
 * и абзацев (браузер при нажатии Enter создаёт `<div>`/`<p>`, а не `<br>`).
 */
const BLOCK_TEXT_TAGS = new Set([
  'p',
  'div',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'blockquote',
  'pre',
  'figure',
  'figcaption',
  'summary',
  'details',
  'table',
  'tr',
  'section',
  'article',
  'header',
  'footer',
]);

/** Текст узла с переносами строк вместо `<br>` и границ блоков. */
const nodeText = (node: Node): string => {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (tag === 'br' || tag === 'hr') {
    return '\n';
  }
  const inner = Array.from(element.childNodes).map(nodeText).join('');
  return BLOCK_TEXT_TAGS.has(tag) ? `${inner}\n` : inner;
};

/**
 * Читает текст элемента, превращая границы блоков и `<br>` в переносы
 * строк. Нужно редактору ячеек таблиц, чтобы многострочный текст не терялся.
 */
export const readTextWithBreaks = (element: Element): string =>
  nodeText(element).replace(/\u00a0/g, ' ');

const textOf = (element: Element | null): string =>
  element ? nodeText(element).trim() : '';

const hasInlineMarkup = (element: Element): boolean =>
  Array.from(element.children).some(
    (child) => child.tagName.toLowerCase() !== 'br',
  );

/** Читает оформление блока из инлайн-стилей элемента. */
const readStyle = (element: Element): BlockStyle | undefined => {
  const inline = (element as HTMLElement).style;
  if (!inline) {
    return undefined;
  }
  const style: BlockStyle = {};
  if (inline.color) {
    style.color = inline.color;
  }
  if (inline.backgroundColor) {
    style.backgroundColor = inline.backgroundColor;
  }
  const fontSize = Number.parseFloat(inline.fontSize);
  if (Number.isFinite(fontSize)) {
    style.fontSize = Math.round(fontSize);
  }
  const weight = inline.fontWeight;
  if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) {
    style.fontWeight = 'bold';
  } else if (weight === 'normal') {
    style.fontWeight = 'normal';
  }
  if (inline.fontStyle === 'italic') {
    style.fontStyle = 'italic';
  } else if (inline.fontStyle === 'normal') {
    style.fontStyle = 'normal';
  }
  if (
    inline.textAlign === 'left' ||
    inline.textAlign === 'center' ||
    inline.textAlign === 'right'
  ) {
    style.textAlign = inline.textAlign;
  }
  const padding = Number.parseFloat(inline.padding);
  if (Number.isFinite(padding)) {
    style.padding = Math.round(padding);
  }
  const radius = Number.parseFloat(inline.borderRadius);
  if (Number.isFinite(radius)) {
    style.borderRadius = Math.round(radius);
  }
  return Object.keys(style).length > 0 ? style : undefined;
};

const parseSectionImage = (figure: Element): SectionImage | null => {
  const img = figure.querySelector('img');
  if (!img) {
    return null;
  }
  const link = img.closest('a');
  const caption = figure.querySelector('figcaption');
  const captionLink = caption?.querySelector('a');
  const image: SectionImage = {
    src: img.getAttribute('src') ?? '',
    alt: img.getAttribute('alt') ?? '',
    caption: textOf(caption) || undefined,
    href: link?.getAttribute('href') ?? undefined,
    captionHref: captionLink?.getAttribute('href') ?? undefined,
  };
  // Форматирование подписи (жирный, цвет, ссылки) сохраняем как HTML.
  if (caption && hasInlineMarkup(caption)) {
    image.captionHtml = caption.innerHTML;
  }
  return image;
};

/** Кнопку-ссылку узнаём по классу, который проставляет `buttonToHtml`. */
const isButtonLink = (element: Element): boolean =>
  element.tagName.toLowerCase() === 'a' &&
  (element.getAttribute('class') ?? '').includes('modal-section__summary--link');

const parseButtonLink = (element: Element): SectionContent => {
  const style = readStyle(element);
  const columns: 1 | 2 | undefined = (
    element.getAttribute('class') ?? ''
  ).includes('modal-section__summary--cols-2')
    ? 2
    : undefined;
  return {
    type: 'button',
    title: nodeText(element).trim(),
    href: element.getAttribute('href') ?? '',
    ...(hasInlineMarkup(element) ? { titleHtml: element.innerHTML } : {}),
    ...(columns ? { columns } : {}),
    ...(style ? { style } : {}),
  };
};

const parseAttachments = (list: Element): Attachment[] =>
  Array.from(list.querySelectorAll(':scope > li')).map((item) => {
    const link = item.querySelector('a');
    return {
      id: createId(),
      name: link
        ? textOf(link)
        : nodeText(item).replace('📎', '').trim(),
      url: link?.getAttribute('href') ?? '',
    };
  });

const parseSection = (details: Element): SectionNode => {
  const summary = Array.from(details.children).find(
    (child) => child.tagName.toLowerCase() === 'summary',
  );
  const node: SectionNode = {
    id: createId(),
    title: summary ? textOf(summary) : '',
  };
  // Якорь ссылки храним в атрибуте `id` элемента <details>.
  const anchor =
    details.getAttribute('id') ?? details.getAttribute('data-anchor');
  if (anchor) {
    node.anchor = anchor;
  }
  if (summary && hasInlineMarkup(summary)) {
    node.titleHtml = summary.innerHTML;
  }
  const body = Array.from(details.children).find(
    (child) => child.tagName.toLowerCase() !== 'summary',
  );
  if (!body) {
    return node;
  }

  // Содержимое в порядке следования: абзацы и обычные списки. Это нужно,
  // чтобы список не превращался в «прикреплённые файлы», а текст до и
  // после него не терялся и не менялся местами.
  const content: SectionContent[] = [];

  const addText = (text: string, html?: string, style?: BlockStyle) => {
    if (!text) {
      return;
    }
    const block: SectionContent = {
      type: 'text',
      text,
      ...(html ? { html } : {}),
      ...(style ? { style } : {}),
    };
    content.push(block);
    node.text = node.text ? `${node.text}\n${text}` : text;
    // Форматирование (жирный, курсив, ссылки) сохраняем отдельно:
    // в поле `text` остаётся чистый текст для редактора блоков.
    if (html) {
      node.textHtml = node.textHtml ? `${node.textHtml}<br>${html}` : html;
    }
  };

  const addHeading = (element: Element) => {
    const text = nodeText(element).trim();
    if (!text) {
      return;
    }
    const level = Number(element.tagName.slice(1));
    const style = readStyle(element);
    content.push({
      type: 'heading',
      text,
      level: headingLevel(level),
      ...(hasInlineMarkup(element) ? { html: element.innerHTML } : {}),
      ...(style ? { style } : {}),
    });
  };

  const addQuote = (element: Element) => {
    const text = nodeText(element).trim();
    if (!text) {
      return;
    }
    const style = readStyle(element);
    content.push({
      type: 'quote',
      text,
      ...(hasInlineMarkup(element) ? { html: element.innerHTML } : {}),
      ...(style ? { style } : {}),
    });
  };

  const addDivider = () => {
    content.push({ type: 'divider' });
  };

  /** Разбирает обычную HTML-таблицу в текстовую таблицу раздела. */
  const parseTextTable = (table: Element): SectionContent | null => {
    const rowElements = Array.from(table.querySelectorAll('tr')).filter(
      (row) => row.closest('table') === table,
    );
    const entries = rowElements
      .map((row) => {
        const cells = Array.from(row.children).filter((cell) =>
          ['td', 'th'].includes(cell.tagName.toLowerCase()),
        );
        return {
          texts: cells.map((cell) => nodeText(cell).trim()),
          // Ссылки и форматирование внутри ячейки сохраняем как HTML.
          html: cells.map((cell) =>
            hasInlineMarkup(cell) ? cell.innerHTML : '',
          ),
        };
      })
      .filter((entry) => entry.texts.length > 0);
    if (entries.length === 0) {
      return null;
    }
    const rows = entries.map((entry) => entry.texts);
    const cellsHtml = entries.map((entry) => entry.html);
    const hasCellHtml = cellsHtml.some((row) =>
      row.some((cell) => cell !== ''),
    );
    const header = Array.from(rowElements[0]?.children ?? []).some(
      (cell) => cell.tagName.toLowerCase() === 'th',
    );
    const style = readStyle(table);
    return {
      type: 'textTable',
      rows,
      ...(hasCellHtml ? { cellsHtml } : {}),
      ...(header ? { header: true } : {}),
      ...(style ? { style } : {}),
    };
  };

  /** Разбирает заголовок, цитату, разделитель или таблицу. */
  const addElementContent = (element: Element): boolean => {
    const tag = element.tagName.toLowerCase();
    if (tag === 'a') {
      if (isButtonLink(element)) {
        content.push(parseButtonLink(element));
        return true;
      }
      return false;
    }
    if (/^h[1-6]$/.test(tag)) {
      addHeading(element);
      return true;
    }
    if (tag === 'blockquote') {
      addQuote(element);
      return true;
    }
    if (tag === 'hr') {
      addDivider();
      return true;
    }
    if (tag === 'table') {
      const table = parseTextTable(element);
      if (table) {
        content.push(table);
      }
      return true;
    }
    return false;
  };

  const addList = (list: Element) => {
    const items = Array.from(list.children).filter(
      (entry) => entry.tagName.toLowerCase() === 'li',
    );
    if (items.length === 0) {
      return;
    }
    const markup = items.some((item) => hasInlineMarkup(item));
    const style = readStyle(list);
    const block: SectionContent = {
      type: 'list',
      items: items.map((item) => nodeText(item).trim()),
      ...(list.tagName.toLowerCase() === 'ol' ? { ordered: true } : {}),
      ...(markup ? { itemsHtml: items.map((item) => item.innerHTML) } : {}),
      ...(style ? { style } : {}),
    };
    content.push(block);
    // Текст, оказавшийся внутри списка вне пунктов, не теряем.
    for (const childNode of Array.from(list.childNodes)) {
      if (childNode.nodeType === 3) {
        const text = (childNode.textContent ?? '').trim();
        if (text) {
          addText(text);
        }
      } else if (
        childNode.nodeType === 1 &&
        (childNode as Element).tagName.toLowerCase() !== 'li'
      ) {
        const text = nodeText(childNode).trim();
        if (text) {
          addText(text);
        }
      }
    }
  };

  // Прикреплённые файлы отличаются от обычного списка: у каждого пункта
  // есть ссылка и значок 📎. Остальные списки сохраняем как списки.
  const addListOrFiles = (list: Element) => {
    if (looksLikeAttachments(list)) {
      const items = parseAttachments(list);
      if (items.length > 0) {
        content.push({ type: 'attachments', items });
      }
      return;
    }
    addList(list);
  };

  // Обычно содержимое раздела лежит в <div>, но редактор иногда оставляет
  // список или абзац прямо внутри <details> — это тоже обрабатываем.
  // Берём все узлы, включая текстовые: браузер часто оставляет текст после
  // списка «голым» текстовым узлом, и раньше он пропадал.
  const bodyTag = body.tagName.toLowerCase();
  const bodyChildren =
    ['ul', 'ol', 'p', 'figure', 'blockquote', 'hr', 'table'].includes(
      bodyTag,
    ) || /^h[1-6]$/.test(bodyTag)
      ? [body]
      : Array.from(body.childNodes);

  for (const childNode of bodyChildren) {
    if (childNode.nodeType === 3) {
      const text = (childNode.textContent ?? '').trim();
      if (text) {
        addText(text);
      }
      continue;
    }
    if (childNode.nodeType !== 1) {
      continue;
    }
    const child = childNode as Element;
    const tag = child.tagName.toLowerCase();
    if (tag === 'details') {
      content.push({ type: 'section', section: parseSection(child) });
      continue;
    }
    if (tag === 'ul' || tag === 'ol') {
      addListOrFiles(child);
      continue;
    }
    if (tag === 'p') {
      addText(
        nodeText(child).trim(),
        hasInlineMarkup(child) ? child.innerHTML : undefined,
        readStyle(child),
      );
      continue;
    }
    if (tag === 'figure') {
      const image = parseSectionImage(child);
      if (image) {
        content.push({ type: 'image', ...image });
      }
      continue;
    }
    if (addElementContent(child)) {
      continue;
    }
    if (tag !== 'div') {
      const text = nodeText(child).trim();
      if (text) {
        addText(text, undefined, readStyle(child));
      }
      continue;
    }

    // Браузер оборачивает выровненный текст в <div style="text-align: …">.
    // Это обычный абзац, а не строка таблицы: сохраняем текст и оформление.
    if (child.children.length === 0) {
      const text = nodeText(child).trim();
      if (text) {
        addText(text, undefined, readStyle(child));
      }
      continue;
    }

    // Оформление самого <div> (например, выравнивание) переносим на
    // вложенные абзацы, если у них нет собственных стилей.
    const containerStyle = readStyle(child);

    const figures = Array.from(child.children).filter(
      (entry) => entry.tagName.toLowerCase() === 'figure',
    );
    const paragraphs = Array.from(child.children).filter(
      (entry) => entry.tagName.toLowerCase() === 'p',
    );
    const nestedSections = Array.from(child.children).filter(
      (entry) => entry.tagName.toLowerCase() === 'details',
    );
    const hasLists = Array.from(child.children).some((entry) =>
      ['ul', 'ol'].includes(entry.tagName.toLowerCase()),
    );
    if (nestedSections.length > 0 && figures.length === 0 && !hasLists) {
      for (const entry of nestedSections) {
        content.push({ type: 'section', section: parseSection(entry) });
      }
      continue;
    }
    if (
      figures.length > 0 ||
      paragraphs.length > 0 ||
      child.children.length === 0
    ) {
      const images = figures
        .map(parseSectionImage)
        .filter((image): image is SectionImage => image !== null);
      const textElement = paragraphs[0];
      // Строку таблицы создаём только если в ней есть картинки или она
      // пустая; иначе это обычный блок текста, и его обработаем ниже.
      const rowCreated = images.length > 0 || child.children.length === 0;
      if (rowCreated) {
        const row: SectionRow = {
          id: createId(),
          left: images[0] ?? { src: '', alt: '' },
        };
        if (images[1]) {
          row.right = images[1];
        } else {
          // Выравнивание единственной картинки храним классом строки.
          const rowClass = child.getAttribute('class') ?? '';
          if (rowClass.includes('section-row--single-center')) {
            row.singleAlign = 'center';
          } else if (rowClass.includes('section-row--single-right')) {
            row.singleAlign = 'right';
          }
        }
        const text = textOf(textElement ?? null);
        if (text) {
          row.text = text;
        }
        // Если весь текст обёрнут в одну ссылку — это ссылка текста строки.
        const rowLink =
          textElement &&
          textElement.children.length === 1 &&
          textElement.children[0].tagName.toLowerCase() === 'a'
            ? (textElement.children[0] as Element)
            : null;
        if (rowLink) {
          row.textHref = rowLink.getAttribute('href') ?? undefined;
          if (hasInlineMarkup(rowLink)) {
            row.textHtml = rowLink.innerHTML;
          }
        } else if (textElement && hasInlineMarkup(textElement)) {
          row.textHtml = textElement.innerHTML;
        }
        const textStyle = textElement ? readStyle(textElement) : undefined;
        if (textStyle) {
          row.style = textStyle;
        }
        content.push({ type: 'table', rows: [row] });
      }
      // Дополнительные картинки, абзацы и списки внутри того же блока
      // сохраняем, чтобы содержимое после списка не пропадало.
      images.slice(2).forEach((image) =>
        content.push({ type: 'image', ...image }),
      );
      for (const entryNode of Array.from(child.childNodes)) {
        if (entryNode.nodeType === 3) {
          const text = (entryNode.textContent ?? '').trim();
          if (text) {
            addText(text, undefined, containerStyle);
          }
          continue;
        }
        if (entryNode.nodeType !== 1) {
          continue;
        }
        const entry = entryNode as Element;
        const entryTag = entry.tagName.toLowerCase();
        if ((rowCreated && entry === textElement) || entryTag === 'figure') {
          continue;
        }
        if (entryTag === 'p') {
          addText(
            nodeText(entry).trim(),
            hasInlineMarkup(entry) ? entry.innerHTML : undefined,
            readStyle(entry) ?? containerStyle,
          );
        } else if (entryTag === 'ul' || entryTag === 'ol') {
          addListOrFiles(entry);
        } else if (entryTag === 'details') {
          content.push({ type: 'section', section: parseSection(entry) });
        } else if (!addElementContent(entry)) {
          const entryText = nodeText(entry).trim();
          if (entryText) {
            addText(entryText, undefined, readStyle(entry) ?? containerStyle);
          }
        }
      }
      continue;
    }

    // Неизвестный блок внутри раздела — сохраняем всё, что в нём есть.
    for (const entryNode of Array.from(child.childNodes)) {
      if (entryNode.nodeType === 3) {
        const text = (entryNode.textContent ?? '').trim();
        if (text) {
          addText(text, undefined, containerStyle);
        }
        continue;
      }
      if (entryNode.nodeType !== 1) {
        continue;
      }
      const entry = entryNode as Element;
      const entryTag = entry.tagName.toLowerCase();
      if (entryTag === 'details') {
        content.push({ type: 'section', section: parseSection(entry) });
      } else if (entryTag === 'ul' || entryTag === 'ol') {
        addListOrFiles(entry);
      } else if (entryTag === 'p') {
        addText(
          nodeText(entry).trim(),
          hasInlineMarkup(entry) ? entry.innerHTML : undefined,
          readStyle(entry) ?? containerStyle,
        );
      } else if (!addElementContent(entry)) {
        const entryText = nodeText(entry).trim();
        if (entryText) {
          addText(entryText, undefined, readStyle(entry) ?? containerStyle);
        }
      }
    }
  }

  // Сохраняем порядок всех элементов раздела: абзацы, заголовки, списки,
  // цитаты и разделители. Если содержимое пустое, остаются `text`/`textHtml`.
  if (content.length > 0) {
    node.content = content;
  }
  return node;
};

const parseSections = (container: Element): SectionNode[] =>
  Array.from(container.children)
    .filter((child) => child.tagName.toLowerCase() === 'details')
    .map(parseSection);

const parseParagraph = (element: Element): ModalBlock[] => {
  const className = element.getAttribute('class') ?? '';
  const style = readStyle(element);
  if (className.includes('modal-lead')) {
    const block: ModalBlock = { type: 'lead', value: nodeText(element).trim() };
    if (style) {
      block.style = style;
    }
    return [block];
  }
  if (className.includes('modal-note')) {
    const strong = Array.from(element.children).find(
      (child) => child.tagName.toLowerCase() === 'strong',
    );
    const label = textOf(strong ?? null);
    const full = nodeText(element).trim();
    const value =
      label && full.startsWith(label)
        ? full.slice(label.length).trim()
        : full;
    const block: ModalBlock = {
      type: 'note',
      value,
      ...(label ? { label } : {}),
      ...(style ? { style } : {}),
    };
    return [block];
  }
  if (hasInlineMarkup(element)) {
    return [{ type: 'html', html: element.outerHTML }];
  }
  const block: ModalBlock = { type: 'text', value: nodeText(element) };
  if (style) {
    block.style = style;
  }
  return [block];
};

const parseHeading = (element: Element): ModalBlock[] => {
  if (hasInlineMarkup(element)) {
    return [{ type: 'html', html: element.outerHTML }];
  }
  const style = readStyle(element);
  const block: ModalBlock = {
    type: 'heading',
    value: nodeText(element).trim(),
    ...(style ? { style } : {}),
  };
  return [block];
};

const looksLikeAttachments = (list: Element): boolean => {
  const items = Array.from(list.children).filter(
    (child) => child.tagName.toLowerCase() === 'li',
  );
  if (items.length === 0) {
    return false;
  }
  return items.every((item) => {
    const link = item.querySelector('a[href]');
    return Boolean(link) && nodeText(item).trim().startsWith('📎');
  });
};

const parseList = (element: Element): ModalBlock[] => {
  const style = readStyle(element);
  if (looksLikeAttachments(element)) {
    return [
      {
        type: 'attachments',
        items: parseAttachments(element),
        ...(style ? { style } : {}),
      },
    ];
  }
  const listItems = Array.from(element.children).filter(
    (child) => child.tagName.toLowerCase() === 'li',
  );
  // Пункты с форматированием/ссылками нельзя уложить в список строк —
  // сохраняем такой список как HTML, чтобы не потерять оформление.
  if (listItems.some((item) => hasInlineMarkup(item))) {
    return [{ type: 'html', html: element.outerHTML }];
  }
  const items = listItems.map((item) => nodeText(item).trim());
  const blocks: ModalBlock[] = [
    {
      type: 'list',
      items,
      ...(style ? { style } : {}),
    },
  ];
  // Текст, оказавшийся внутри <ul>/<ol> вне пунктов, не теряем.
  const stray = Array.from(element.childNodes)
    .filter(
      (childNode) =>
        childNode.nodeType === 3 ||
        (childNode.nodeType === 1 &&
          (childNode as Element).tagName.toLowerCase() !== 'li'),
    )
    .map((childNode) => nodeText(childNode).trim())
    .filter(Boolean)
    .join('\n');
  if (stray) {
    blocks.push({ type: 'text', value: stray });
  }
  return blocks;
};

const parseFacts = (element: Element): ModalBlock => {
  const items = Array.from(element.querySelectorAll('.modal-fact')).map(
    (fact) => ({
      value: textOf(fact.querySelector('.modal-fact__value') ?? fact),
      label: textOf(fact.querySelector('.modal-fact__label')),
    }),
  );
  const style = readStyle(element);
  return {
    type: 'facts',
    items,
    ...(style ? { style } : {}),
  };
};

const parseContacts = (element: Element): ModalBlock => {
  const items = Array.from(element.querySelectorAll('.modal-contact')).map(
    (contact) => {
      const link = contact.querySelector('a');
      return {
        label: textOf(contact.querySelector('.modal-contact__label')),
        value: textOf(contact.querySelector('.modal-contact__value') ?? contact),
        href: link?.getAttribute('href') ?? '',
      };
    },
  );
  const style = readStyle(element);
  return {
    type: 'contacts',
    items,
    ...(style ? { style } : {}),
  };
};

const parseStaff = (element: Element): ModalBlock => {
  const items = Array.from(
    element.querySelectorAll('.modal-staff__card'),
  ).map((card) => {
    const img = card.querySelector('img');
    const link =
      card.querySelector('figcaption a') ?? card.querySelector('a');
    return {
      src: img?.getAttribute('src') ?? '',
      alt: img?.getAttribute('alt') ?? '',
      role: textOf(card.querySelector('strong')),
      name: textOf(link),
      href: link?.getAttribute('href') ?? '',
    };
  });
  const style = readStyle(element);
  return {
    type: 'staff',
    items,
    ...(style ? { style } : {}),
  };
};

const parseImageFigure = (figure: Element): ModalBlock[] => {
  const image = parseSectionImage(figure);
  if (!image) {
    return [{ type: 'html', html: figure.outerHTML }];
  }
  const style = readStyle(figure);
  return [
    {
      type: 'image',
      src: image.src,
      alt: image.alt ?? '',
      ...(image.caption ? { caption: image.caption } : {}),
      ...(image.href ? { href: image.href } : {}),
      ...(style ? { style } : {}),
    },
  ];
};

const elementToBlocks = (element: Element): ModalBlock[] => {
  const tag = element.tagName.toLowerCase();
  const className = element.getAttribute('class') ?? '';
  const style = readStyle(element);

  // Кнопка-ссылка, сохранённая как <a class="modal-section__summary--link">.
  if (tag === 'a' && className.includes('modal-section__summary--link')) {
    const columns: 1 | 2 | undefined = className.includes(
      'modal-section__summary--cols-2',
    )
      ? 2
      : undefined;
    const block: ModalBlock = {
      type: 'button',
      title: nodeText(element).trim(),
      href: element.getAttribute('href') ?? '',
      ...(columns ? { columns } : {}),
      ...(style ? { style } : {}),
    };
    return [block];
  }
  if (tag === 'details') {
    return [
      {
        type: 'sections',
        items: [parseSection(element)],
        ...(style ? { style } : {}),
      },
    ];
  }
  if (className.includes('modal-sections')) {
    return [
      {
        type: 'sections',
        items: parseSections(element),
        ...(style ? { style } : {}),
      },
    ];
  }
  if (className.includes('modal-facts')) {
    return [parseFacts(element)];
  }
  if (className.includes('modal-contacts')) {
    return [parseContacts(element)];
  }
  if (className.includes('modal-staff')) {
    return [parseStaff(element)];
  }
  if (className.includes('modal-html')) {
    return [
      {
        type: 'html',
        html: element.innerHTML,
        ...(style ? { style } : {}),
      },
    ];
  }
  if (className.includes('modal-image') || tag === 'figure') {
    return parseImageFigure(element);
  }
  if (tag === 'p') {
    return parseParagraph(element);
  }
  if (/^h[1-6]$/.test(tag)) {
    return parseHeading(element);
  }
  if (tag === 'ul' || tag === 'ol') {
    return parseList(element);
  }
  if (tag === 'img') {
    return [
      {
        type: 'image',
        src: element.getAttribute('src') ?? '',
        alt: element.getAttribute('alt') ?? '',
        ...(style ? { style } : {}),
      },
    ];
  }
  if (tag === 'div') {
    const children = Array.from(element.children);
    const details = children.filter(
      (child) => child.tagName.toLowerCase() === 'details',
    );
    if (details.length > 0) {
      return [
        {
          type: 'sections',
          items: details.map(parseSection),
          ...(style ? { style } : {}),
        },
      ];
    }
    const onlyList =
      children.length === 1 &&
      ['ul', 'ol'].includes(children[0].tagName.toLowerCase())
        ? children[0]
        : null;
    if (onlyList && looksLikeAttachments(onlyList)) {
      return [
        {
          type: 'attachments',
          items: parseAttachments(onlyList),
          ...(style ? { style } : {}),
        },
      ];
    }
  }

  // Всё остальное сохраняем как HTML-блок, чтобы ничего не потерять.
  return [
    {
      type: 'html',
      html: element.outerHTML,
      ...(style ? { style } : {}),
    },
  ];
};

/**
 * Разбирает HTML из визуального редактора обратно в структурированные
 * блоки. Благодаря этому переход «Блоки и разделы» ↔ «Визуальный
 * редактор» не теряет настройки блоков и раскрывающихся разделов:
 * `<details>` снова становятся блоком `sections` с подразделами,
 * таблицами строк и файлами.
 */
export const htmlToBlocks = (html: string): ModalBlock[] => {
  if (!html || !html.trim()) {
    return [];
  }
  if (typeof document === 'undefined') {
    return [{ type: 'html', html }];
  }
  const template = document.createElement('template');
  template.innerHTML = html;
  const blocks: ModalBlock[] = [];
  for (const node of Array.from(template.content.childNodes)) {
    if (node.nodeType === 3) {
      const text = node.textContent ?? '';
      if (text.trim()) {
        blocks.push({ type: 'text', value: text });
      }
      continue;
    }
    if (node.nodeType !== 1) {
      continue;
    }
    blocks.push(...elementToBlocks(node as Element));
  }
  return blocks;
};
