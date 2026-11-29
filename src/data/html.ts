import type {
  Attachment,
  InlineNode,
  ModalBlock,
  SectionImage,
  SectionNode,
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
  'text-align',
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
    if (!element.getAttribute('href')) {
      unwrap(element);
      return;
    }
    element.setAttribute('target', '_blank');
    element.setAttribute('rel', 'noreferrer noopener');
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
): string => {
  const img = `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt ?? '')}">`;
  const linked = href
    ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${img}</a>`
    : img;
  const captionHtml = caption
    ? `<figcaption>${escapeHtml(caption)}</figcaption>`
    : '';
  return `<figure class="modal-image">${linked}${captionHtml}</figure>`;
};

const attachmentsToHtml = (items: Attachment[]): string => {
  if (items.length === 0) {
    return '';
  }
  const lines = items
    .map(
      (file) =>
        `<li>📎 <a href="${escapeHtml(file.url)}" target="_blank" rel="noreferrer">${escapeHtml(file.name)}</a></li>`,
    )
    .join('');
  return `<ul>${lines}</ul>`;
};

const sectionCellToHtml = (image: SectionImage): string => {
  if (!image.src) {
    return '';
  }
  return imageToHtml(image.src, image.alt, image.caption, image.href);
};

const sectionToHtml = (node: SectionNode): string => {
  const rows = (node.rows ?? [])
    .map((row) => {
      const cells = `${sectionCellToHtml(row.left)}${row.right ? sectionCellToHtml(row.right) : ''}`;
      const text = row.text ? `<p>${escapeHtml(row.text)}</p>` : '';
      return `<div>${cells}${text}</div>`;
    })
    .join('');
  const children = (node.children ?? []).map(sectionToHtml).join('');
  const text = node.text ? `<p>${escapeHtml(node.text)}</p>` : '';
  const files = node.attachments ? attachmentsToHtml(node.attachments) : '';
  return `<details><summary>${escapeHtml(node.title)}</summary><div>${text}${rows}${children}${files}</div></details>`;
};

const blockToHtml = (block: ModalBlock): string => {
  switch (block.type) {
    case 'lead':
      return `<p class="modal-lead">${escapeHtml(block.value)}</p>`;
    case 'heading':
      return `<h2 class="modal-heading">${escapeHtml(block.value)}</h2>`;
    case 'text':
      return `<p>${escapeHtml(block.value)}</p>`;
    case 'rich':
      return `<p>${block.parts.map(inlineToHtml).join('')}</p>`;
    case 'html':
      return block.html;
    case 'image':
      return imageToHtml(block.src, block.alt, block.caption, block.href);
    case 'note': {
      const label = block.label
        ? `<strong>${escapeHtml(block.label)}</strong> `
        : '';
      return `<p class="modal-note">${label}${escapeHtml(block.value)}</p>`;
    }
    case 'list':
      return `<ul>${block.items
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join('')}</ul>`;
    case 'facts':
      return `<div class="modal-facts">${block.items
        .map(
          (fact) =>
            `<div class="modal-fact"><div class="modal-fact__value">${escapeHtml(fact.value)}</div><div class="modal-fact__label">${escapeHtml(fact.label)}</div></div>`,
        )
        .join('')}</div>`;
    case 'contacts':
      return `<div class="modal-contacts">${block.items
        .map((contact) => {
          const value = contact.href
            ? `<a href="${escapeHtml(contact.href)}" target="_blank" rel="noreferrer">${escapeHtml(contact.value)}</a>`
            : escapeHtml(contact.value);
          return `<div class="modal-contact"><span>${escapeHtml(contact.label)}</span><span>${value}</span></div>`;
        })
        .join('')}</div>`;
    case 'staff':
      return `<div class="modal-staff">${block.items
        .map(
          (person) =>
            `<figure class="modal-staff__card"><a href="${escapeHtml(person.href)}" target="_blank" rel="noreferrer"><img src="${escapeHtml(person.src)}" alt="${escapeHtml(person.alt)}"></a><figcaption><strong>${escapeHtml(person.role)}</strong><br><a href="${escapeHtml(person.href)}" target="_blank" rel="noreferrer">${escapeHtml(person.name)}</a></figcaption></figure>`,
        )
        .join('')}</div>`;
    case 'attachments':
      return attachmentsToHtml(block.items);
    case 'sections':
      return `<div class="modal-sections">${block.items.map(sectionToHtml).join('')}</div>`;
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
