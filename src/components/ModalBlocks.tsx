import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, MouseEvent, TouchEvent } from 'react';
import type {
  Attachment,
  BlockStyle,
  InlineNode,
  ModalBlock,
  SectionContent,
  SectionImage,
  SectionNode,
  SectionRow,
} from '../data/menu';
import { sanitizeHtml } from '../data/html';
import { parseSectionTarget } from '../widget';

/** Превращает объект оформления из редактора в инлайн-стили React. */
export const styleToCss = (style?: BlockStyle): CSSProperties | undefined => {
  if (!style) {
    return undefined;
  }
  const css: CSSProperties = {};
  if (style.color) css.color = style.color;
  if (style.backgroundColor) css.backgroundColor = style.backgroundColor;
  if (style.fontSize) css.fontSize = `${style.fontSize}px`;
  if (style.fontWeight) css.fontWeight = style.fontWeight;
  if (style.fontStyle) css.fontStyle = style.fontStyle;
  if (style.textAlign) css.textAlign = style.textAlign;
  if (style.padding !== undefined) css.padding = style.padding;
  if (style.borderRadius !== undefined) css.borderRadius = style.borderRadius;
  return css;
};

/**
 * Контекст навигации по разделам окна: позволяет ссылкам внутри текста
 * открывать другое окно и раскрывать конкретный блок, а разделу — узнать,
 * что именно его нужно раскрыть.
 */
interface SectionNavValue {
  /** Якорь блока, который нужно раскрыть (часть ссылки после «/»). */
  activeAnchor: string | null;
  /** Переход по внутренней ссылке; в предпросмотре админки не задан. */
  onNavigate?: (section: string, anchor?: string) => void;
}

const SectionNavContext = createContext<SectionNavValue>({
  activeAnchor: null,
});

/** Картинка, которую можно показать на весь экран. */
interface ImageViewItem {
  src: string;
  alt?: string;
}

/**
 * Контекст полноэкранного просмотра картинок. Любая картинка в таблице,
 * помеченная как кликабельная, обращается к `openImageViewer`, а сам оверлей
 * рисуется один раз в `ModalBlocks`. Список `images` и индекс позволяют
 * листать картинки одной строки (вперёд/назад), не закрывая просмотр.
 */
interface ImageViewerValue {
  openImageViewer?: (images: ImageViewItem[], index: number) => void;
}

const ImageViewerContext = createContext<ImageViewerValue>({});

const inlineCss = (part: InlineNode): CSSProperties => {
  const css: CSSProperties = {};
  if (part.color) css.color = part.color;
  if (part.fontSize) css.fontSize = `${part.fontSize}px`;
  if (part.italic) css.fontStyle = 'italic';
  if (part.underline) css.textDecoration = 'underline';
  return css;
};

const formatSize = (bytes?: number): string => {
  if (!bytes || bytes <= 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
};

const AttachmentsView = ({ items }: { items: Attachment[] }) => (
  <ul className="modal-attachments">
    {items.map((file) => (
      <li key={file.id} className="modal-attachment">
        {file.url ? (
          <a
            className="modal-attachment__link"
            href={file.url}
            download={file.name}
            target="_blank"
            rel="noreferrer"
          >
            📎 {file.name}
          </a>
        ) : (
          // Без адреса файл не должен становиться ссылкой на текущую страницу.
          <span className="modal-attachment__link">📎 {file.name}</span>
        )}
        {file.size ? (
          <span className="modal-attachment__size">{formatSize(file.size)}</span>
        ) : null}
      </li>
    ))}
  </ul>
);

const SectionImageView = ({
  image,
  zoomable,
  zoomImages,
  zoomIndex,
}: {
  image: SectionImage;
  zoomable?: boolean;
  /** Картинки строки — для листания в полноэкранном просмотре. */
  zoomImages?: ImageViewItem[];
  /** Индекс этой картинки в `zoomImages`. */
  zoomIndex?: number;
}) => {
  const { openImageViewer } = useContext(ImageViewerContext);
  const picture = image.src ? (
    <img src={image.src} alt={image.alt ?? ''} loading="lazy" />
  ) : (
    <div className="modal-section__placeholder" aria-hidden="true" />
  );

  // Клик по картинке открывает её на весь экран, если это включено для
  // таблицы. Когда картинка кликабельна для увеличения, ссылка `href`
  // не используется — иначе клик уводил бы по адресу вместо просмотра.
  const canZoom = Boolean(zoomable && image.src && openImageViewer);

  const openZoom = () => {
    if (!openImageViewer || !image.src) {
      return;
    }
    // Если известен весь ряд картинок, передаём его целиком, чтобы в
    // полноэкранном просмотре можно было листать вперёд и назад.
    const images =
      zoomImages && zoomImages.length > 0
        ? zoomImages
        : [{ src: image.src, alt: image.alt }];
    const start =
      zoomIndex !== undefined && zoomIndex >= 0 && zoomIndex < images.length
        ? zoomIndex
        : 0;
    openImageViewer(images, start);
  };

  return (
    <figure className="modal-section__cell">
      {canZoom ? (
        <button
          type="button"
          className="modal-section__photo-zoom"
          onClick={openZoom}
          title="Открыть картинку на весь экран"
          aria-label="Открыть картинку на весь экран"
        >
          {picture}
        </button>
      ) : image.href && image.src ? (
        <a
          className="modal-section__photo-link"
          href={image.href}
          target="_blank"
          rel="noreferrer"
        >
          {picture}
        </a>
      ) : (
        picture
      )}
      {image.caption || image.captionHtml ? (
        <figcaption className="modal-section__caption">
          {image.captionHtml ? (
            image.captionHref && !/<a[\s>]/i.test(image.captionHtml) ? (
              <a
                className="modal-section__caption-link"
                href={image.captionHref}
                {...(image.captionHref.startsWith('#')
                  ? {}
                  : { target: '_blank', rel: 'noreferrer' })}
              >
                <span
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(image.captionHtml),
                  }}
                />
              </a>
            ) : (
              <span
                dangerouslySetInnerHTML={{
                  __html: sanitizeHtml(image.captionHtml),
                }}
              />
            )
          ) : image.captionHref ? (
            <a
              className="modal-section__caption-link"
              href={image.captionHref}
              {...(image.captionHref.startsWith('#')
                ? {}
                : { target: '_blank', rel: 'noreferrer' })}
            >
              {image.caption}
            </a>
          ) : (
            image.caption
          )}
        </figcaption>
      ) : null}
    </figure>
  );
};

/**
 * Кнопка-ссылка: визуально та же строка, что и заголовок раздела
 * (`.modal-section__summary`), но не раскрывается, а ведёт по ссылке.
 * Внутренние ссылки (`#…`) открываются в приложении, внешние — в новой
 * вкладке.
 */
const SectionButtonView = ({
  title,
  titleHtml,
  href,
  style,
}: {
  title: string;
  titleHtml?: string;
  href: string;
  style?: BlockStyle;
}) => {
  const internal = href.startsWith('#');
  return (
    <div className="modal-section" style={styleToCss(style)}>
      <a
        className={
          'modal-section__summary modal-section__summary--link' +
          (internal ? '' : ' modal-section__summary--external')
        }
        href={href || undefined}
        {...(internal ? {} : { target: '_blank', rel: 'noreferrer' })}
      >
        {titleHtml ? (
          <span
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(titleHtml) }}
          />
        ) : (
          title || 'Кнопка'
        )}
      </a>
    </div>
  );
};

/**
 * Строка таблицы с картинками: одно или два изображения в ряд и текст под
 * ними. Если картинка одна, её можно выровнять по центру или по правому
 * краю — тогда ячейка занимает всю ширину, а картинка сохраняет прежний
 * размер и не растягивается.
 */
const SectionRowView = ({
  row,
  zoomable,
}: {
  row: SectionRow;
  zoomable?: boolean;
}) => {
  const singleAlign = row.right ? undefined : row.singleAlign;
  const rowRef = useRef<HTMLDivElement | null>(null);
  // Уравнивание по высоте имеет смысл только когда в строке две картинки.
  const equalMedia = Boolean(row.right && row.left.src && row.right.src);

  useEffect(() => {
    const element = rowRef.current;
    if (!element || !equalMedia) {
      return;
    }

    const applyHeight = () => {
      const images = Array.from(
        element.querySelectorAll<HTMLImageElement>('.modal-section__cell img'),
      );
      if (images.length < 2) {
        return;
      }
      // Без натуральных размеров общую высоту не посчитать — ждём загрузку.
      if (
        images.some(
          (img) => !img.complete || !img.naturalWidth || !img.naturalHeight,
        )
      ) {
        return;
      }
      const width = images[0].clientWidth;
      // При равной ширине ячейки самая «широкая» картинка самая низкая —
      // по ней и выравниваем ряд, остальные масштабируются под её высоту.
      const maxAspect = images.reduce(
        (max, img) => Math.max(max, img.naturalWidth / img.naturalHeight),
        0,
      );
      if (!width || !maxAspect) {
        return;
      }
      const height = `${width / maxAspect}px`;
      if (element.style.getPropertyValue('--row-media-h') !== height) {
        element.style.setProperty('--row-media-h', height);
      }
    };

    applyHeight();

    const onLoad = () => applyHeight();
    element.addEventListener('load', onLoad, true);
    element.addEventListener('error', onLoad, true);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(applyHeight);
      observer.observe(element);
    }

    return () => {
      element.removeEventListener('load', onLoad, true);
      element.removeEventListener('error', onLoad, true);
      observer?.disconnect();
      element.style.removeProperty('--row-media-h');
    };
  }, [equalMedia, row.left.src, row.right?.src]);

  // Картинки строки — чтобы в полноэкранном просмотре листать обе.
  const zoomImages: ImageViewItem[] = zoomable
    ? [
        ...(row.left.src ? [{ src: row.left.src, alt: row.left.alt }] : []),
        ...(row.right?.src
          ? [{ src: row.right.src, alt: row.right.alt }]
          : []),
      ]
    : [];

  return (
    <div
      ref={rowRef}
      className={
        'modal-section__row' +
        (singleAlign ? ` modal-section__row--single-${singleAlign}` : '') +
        (equalMedia ? ' modal-section__row--equal-media' : '')
      }
    >
      <SectionImageView
        image={row.left}
        zoomable={zoomable}
        zoomImages={zoomImages}
        zoomIndex={row.left.src ? 0 : -1}
      />
      {row.right ? (
        <SectionImageView
          image={row.right}
          zoomable={zoomable}
          zoomImages={zoomImages}
          zoomIndex={row.left.src ? 1 : 0}
        />
      ) : singleAlign ? null : (
        <div className="modal-section__cell modal-section__cell--empty" />
      )}
      {row.textHtml ? (
        <div
          className="modal-section__rowtext"
          style={styleToCss(row.style)}
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(row.textHtml) }}
        />
      ) : row.text ? (
        <div className="modal-section__rowtext" style={styleToCss(row.style)}>
          {row.textHref ? (
            <a
              className="modal-section__rowtext-link"
              href={row.textHref}
              {...(row.textHref.startsWith('#')
                ? {}
                : { target: '_blank', rel: 'noreferrer' })}
            >
              {row.text}
            </a>
          ) : (
            row.text
          )}
        </div>
      ) : null}
    </div>
  );
};

/** Пункт списка с сохранённым форматированием. */
const SectionListItem = ({
  text,
  html,
}: {
  text: string;
  html?: string;
}) =>
  html ? (
    <li dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />
  ) : (
    <li>{text}</li>
  );

/** Один элемент потока кнопок при раскладке в две колонки. */
interface ButtonRunItem {
  title: string;
  titleHtml?: string;
  href: string;
  style?: BlockStyle;
}

/** Группа потока: одиночный элемент или ряд кнопок в две колонки. */
type ButtonGroup<T> =
  | { type: 'single'; block: T; index: number }
  | { type: 'buttons'; startIndex: number; items: ButtonRunItem[] };

/** true, если кнопка должна стоять в ряду из двух колонок. */
const isTwoColumnButton = (block: {
  type: string;
  columns?: 1 | 2;
}): boolean => block.type === 'button' && block.columns === 2;

/**
 * Объединяет соседние кнопки с раскладкой «две в ряд» в одну группу, чтобы
 * вывести их сеткой. Остальные блоки идут по одному; одиночная кнопка во
 * всю ширину, даже если у неё включена раскладка в две колонки.
 */
const groupButtons = <T extends { type: string; columns?: 1 | 2 }>(
  blocks: T[],
): ButtonGroup<T>[] => {
  const groups: ButtonGroup<T>[] = [];
  let i = 0;
  while (i < blocks.length) {
    if (isTwoColumnButton(blocks[i])) {
      const startIndex = i;
      const items: ButtonRunItem[] = [];
      while (i < blocks.length && isTwoColumnButton(blocks[i])) {
        const button = blocks[i] as unknown as ButtonRunItem;
        items.push({
          title: button.title,
          titleHtml: button.titleHtml,
          href: button.href,
          style: button.style,
        });
        i += 1;
      }
      if (items.length >= 2) {
        groups.push({ type: 'buttons', startIndex, items });
      } else {
        groups.push({
          type: 'single',
          block: blocks[startIndex],
          index: startIndex,
        });
      }
      continue;
    }
    groups.push({ type: 'single', block: blocks[i], index: i });
    i += 1;
  }
  return groups;
};

/**
 * Элементы раздела в том порядке, в котором их набрали или добавили
 * в редакторе: абзацы, заголовки, списки, картинки, цитаты, разделители,
 * таблицы, файлы и вложенные подразделы.
 */
const SectionContentView = ({
  content,
  depth,
}: {
  content: SectionContent[];
  depth: number;
}) => (
  <div className="modal-section__content">
    {groupButtons(content).map((group) => {
      if (group.type === 'buttons') {
        return (
          <div
            key={`buttons-${group.startIndex}`}
            className="modal-buttons modal-buttons--cols-2"
          >
            {group.items.map((item, itemIndex) => (
              <SectionButtonView
                key={itemIndex}
                title={item.title}
                titleHtml={item.titleHtml}
                href={item.href}
                style={item.style}
              />
            ))}
          </div>
        );
      }
      const block = group.block;
      const index = group.index;
      switch (block.type) {
        case 'text':
          return block.html ? (
            <p
              key={index}
              className="modal-section__text"
              style={styleToCss(block.style)}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.html) }}
            />
          ) : (
            <p
              key={index}
              className="modal-section__text"
              style={styleToCss(block.style)}
            >
              {block.text}
            </p>
          );
        case 'heading': {
          const HeadingTag =
            block.level === 3 ? 'h3' : block.level === 4 ? 'h4' : 'h2';
          return block.html ? (
            <HeadingTag
              key={index}
              className="modal-section__heading"
              style={styleToCss(block.style)}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.html) }}
            />
          ) : (
            <HeadingTag
              key={index}
              className="modal-section__heading"
              style={styleToCss(block.style)}
            >
              {block.text}
            </HeadingTag>
          );
        }
        case 'quote':
          return block.html ? (
            <blockquote
              key={index}
              className="modal-section__quote"
              style={styleToCss(block.style)}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.html) }}
            />
          ) : (
            <blockquote
              key={index}
              className="modal-section__quote"
              style={styleToCss(block.style)}
            >
              {block.text}
            </blockquote>
          );
        case 'image':
          return (
            <SectionImageView
              key={index}
              image={{
                src: block.src,
                alt: block.alt,
                caption: block.caption,
                href: block.href,
              }}
            />
          );
        case 'divider':
          return <hr key={index} className="modal-section__divider" />;
        case 'list': {
          const items = block.items.map((item, itemIndex) => (
            <SectionListItem
              key={itemIndex}
              text={item}
              html={block.itemsHtml?.[itemIndex]}
            />
          ));
          return block.ordered ? (
            <ol key={index} style={styleToCss(block.style)}>
              {items}
            </ol>
          ) : (
            <ul key={index} style={styleToCss(block.style)}>
              {items}
            </ul>
          );
        }
        case 'textTable': {
          const headRow = block.header ? block.rows[0] : undefined;
          const bodyRows = block.header ? block.rows.slice(1) : block.rows;
          // Ячейка со ссылкой хранится в cellsHtml; без неё — обычный текст.
          const renderCell = (
            cell: string,
            rowIndex: number,
            cellIndex: number,
            Cell: 'th' | 'td',
          ) => {
            const cellHtml = block.cellsHtml?.[rowIndex]?.[cellIndex];
            return cellHtml ? (
              <Cell
                key={cellIndex}
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(cellHtml) }}
              />
            ) : (
              <Cell key={cellIndex}>{cell}</Cell>
            );
          };
          return (
            <div key={index} className="modal-section__texttable-wrap">
              <table
                className="modal-section__texttable"
                style={styleToCss(block.style)}
              >
                {headRow ? (
                  <thead>
                    <tr>
                      {headRow.map((cell, cellIndex) =>
                        renderCell(cell, 0, cellIndex, 'th'),
                      )}
                    </tr>
                  </thead>
                ) : null}
                <tbody>
                  {bodyRows.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) =>
                        renderCell(
                          cell,
                          block.header ? rowIndex + 1 : rowIndex,
                          cellIndex,
                          'td',
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        case 'table':
          return (
            <div key={index} className="modal-section__table">
              {block.rows.map((row) => (
                <SectionRowView
                  key={row.id}
                  row={row}
                  zoomable={block.zoomable}
                />
              ))}
            </div>
          );
        case 'attachments':
          return <AttachmentsView key={index} items={block.items} />;
        case 'button':
          return (
            <SectionButtonView
              key={index}
              title={block.title}
              titleHtml={block.titleHtml}
              href={block.href}
              style={block.style}
            />
          );
        case 'section':
          return (
            <SectionView key={index} node={block.section} depth={depth + 1} />
          );
        default:
          return null;
      }
    })}
  </div>
);

/** true, если в поддереве раздела есть узел с указанным якорем. */
const subtreeHasAnchor = (node: SectionNode, anchor: string): boolean => {
  if (node.anchor === anchor) {
    return true;
  }
  if ((node.children ?? []).some((child) => subtreeHasAnchor(child, anchor))) {
    return true;
  }
  return (node.content ?? []).some(
    (item) => item.type === 'section' && subtreeHasAnchor(item.section, anchor),
  );
};

/**
 * Вложенный раздел «Персонажей»: строка-заголовок раскрывает содержимое —
 * подразделы, таблицу «два изображения в ряд + текст под ними» и файлы.
 */
const SectionView = ({ node, depth }: { node: SectionNode; depth: number }) => {
  const { activeAnchor } = useContext(SectionNavContext);
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  // Якорь может быть путём (`раздел/подраздел`) — берём последний сегмент,
  // чтобы ссылки `#news/roleplay-basics/orm-dc` и `#news/orm-dc` обе
  // приводили к подразделу `orm-dc`.
  const targetAnchor = activeAnchor?.split('/').filter(Boolean).pop() ?? null;
  const isExact = Boolean(node.anchor) && node.anchor === targetAnchor;
  // Раздел раскрываем и когда цель — вложенный подраздел: иначе подраздел
  // остаётся скрытым внутри закрытого родительского `<details>`.
  const isAncestor =
    targetAnchor !== null && !isExact && subtreeHasAnchor(node, targetAnchor);
  const shouldOpen = isExact || isAncestor;

  const hasOrdered = Boolean(node.content?.length);
  const hasContent =
    Boolean(node.text) ||
    Boolean(node.textHtml) ||
    hasOrdered ||
    Boolean(node.images?.length) ||
    Boolean(node.children?.length) ||
    Boolean(node.rows?.length) ||
    Boolean(node.attachments?.length);

  // Когда по ссылке пришли на этот раздел (или на его подраздел) —
  // раскрываем его; прокручиваем только к самому целевому разделу.
  // `open` ставим через ref, а не проп: иначе раздел нельзя было бы
  // снова свернуть вручную.
  useEffect(() => {
    const element = detailsRef.current;
    if (!element || !shouldOpen) {
      return;
    }
    element.open = true;
    if (!isExact) {
      return;
    }
    const timer = window.setTimeout(() => {
      element.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [shouldOpen, isExact]);

  return (
    <details
      ref={detailsRef}
      id={node.anchor}
      className={`modal-section modal-section--depth-${Math.min(depth, 3)}`}
    >
      <summary className="modal-section__summary">
        {node.titleHtml ? (
          <span
            dangerouslySetInnerHTML={{
              __html: sanitizeHtml(node.titleHtml),
            }}
          />
        ) : (
          node.title || 'Без названия'
        )}
      </summary>
      {hasContent ? (
        <div className="modal-section__body">
          {hasOrdered && node.content ? (
            <SectionContentView content={node.content} depth={depth} />
          ) : (
            <>
              {node.textHtml ? (
                <p
                  className="modal-section__text"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeHtml(node.textHtml),
                  }}
                />
              ) : node.text ? (
                <p className="modal-section__text">{node.text}</p>
              ) : null}

              {node.images && node.images.length > 0 ? (
                <div className="modal-section__images">
                  {node.images.map((image, index) => (
                    <SectionImageView key={index} image={image} />
                  ))}
                </div>
              ) : null}

              {node.rows && node.rows.length > 0 ? (
                <div className="modal-section__table">
                  {node.rows.map((row) => (
                    <SectionRowView key={row.id} row={row} />
                  ))}
                </div>
              ) : null}

              {/*
                Ключи — индексы, а не id: при каждом изменении в редакторе
                разделы разбираются заново и получают новые id. Если ключ
                меняется, React пересоздаёт <details>, и раскрытый раздел
                в предпросмотре мгновенно сворачивается. С индексом узел
                переиспользуется, поэтому раскрытие сохраняется.
              */}
              {node.children?.map((child, index) => (
                <SectionView key={index} node={child} depth={depth + 1} />
              ))}

              {node.attachments && node.attachments.length > 0 ? (
                <AttachmentsView items={node.attachments} />
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </details>
  );
};

const renderInline = (part: InlineNode, index: number) => {
  const style = inlineCss(part);
  if (part.type === 'link') {
    // Внутренние ссылки (на раздел приложения) открываются в самом
    // приложении, а не в новой вкладке.
    const internal = part.href.startsWith('#');
    return (
      <a
        key={index}
        className={part.bold ? 'modal-link modal-link--bold' : 'modal-link'}
        href={part.href}
        {...(internal ? {} : { target: '_blank', rel: 'noreferrer' })}
        style={style}
      >
        {part.value}
      </a>
    );
  }
  return (
    <span key={index} style={style}>
      {part.bold ? <strong>{part.value}</strong> : part.value}
    </span>
  );
};

/**
 * Универсальный рендерер содержимого модального окна.
 * Используется и на публичной странице, и в предпросмотре редактора.
 */
export const ModalBlocks = ({
  blocks,
  activeAnchor,
  onNavigate,
}: {
  blocks: ModalBlock[];
  /** Якорь блока, который нужно раскрыть при открытии окна. */
  activeAnchor?: string | null;
  /** Переход по внутренней ссылке из текста. */
  onNavigate?: (section: string, anchor?: string) => void;
}) => {
  // Картинки, открытые на весь экран, и индекс текущей (или `null`).
  const [viewer, setViewer] = useState<{
    images: ImageViewItem[];
    index: number;
  } | null>(null);

  // Закрытие по Esc и листание картинок стрелками ←/→.
  useEffect(() => {
    if (!viewer) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewer(null);
      } else if (event.key === 'ArrowLeft') {
        setViewer((current) =>
          current && current.index > 0
            ? { ...current, index: current.index - 1 }
            : current,
        );
      } else if (event.key === 'ArrowRight') {
        setViewer((current) =>
          current && current.index < current.images.length - 1
            ? { ...current, index: current.index + 1 }
            : current,
        );
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [viewer]);

  /**
   * Перехватываем клики по внутренним ссылкам (начинаются с `#`).
   * Делегирование работает и для блоков `html`, которые вставляются
   * через `dangerouslySetInnerHTML`, и для ссылок из `rich`.
   */
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as Element).closest('a');
    const href = link?.getAttribute('href') ?? '';
    if (!href.startsWith('#')) {
      return;
    }
    const target = parseSectionTarget(href);
    if (!target) {
      return;
    }
    // Внутренняя ссылка не должна менять адрес браузера как обычный якорь.
    event.preventDefault();
    onNavigate?.(target.section, target.anchor);
  };

  // Листание картинок строки без закрытия просмотра.
  const stepViewer = (delta: number) =>
    setViewer((current) => {
      if (!current) {
        return current;
      }
      const next = current.index + delta;
      if (next < 0 || next >= current.images.length) {
        return current;
      }
      return { ...current, index: next };
    });

  // Свайп влево/вправо по картинке на телефоне листает строку, не закрывая
  // просмотр. Клик, который браузер шлёт после свайпа, подавляем, иначе он
  // закрыл бы просмотр.
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeHandledRef = useRef(false);

  const onViewerTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) {
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    swipeHandledRef.current = false;
  };

  const onViewerTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || !viewer || viewer.images.length < 2) {
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) {
      return;
    }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    // Свайпом считаем только заметное горизонтальное движение.
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) {
      return;
    }
    swipeHandledRef.current = true;
    stepViewer(dx < 0 ? 1 : -1);
  };

  const handleOverlayClick = () => {
    if (swipeHandledRef.current) {
      swipeHandledRef.current = false;
      return;
    }
    setViewer(null);
  };

  // Полноэкранный просмотр рендерим порталом в `body`: так оверлей не
  // зависит от трансформаций и `overflow` модального окна VKUI.
  const viewerImage = viewer ? viewer.images[viewer.index] : undefined;
  const canStep = Boolean(viewer && viewer.images.length > 1);
  const viewerOverlay =
    viewer && viewerImage && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="image-lightbox"
            role="dialog"
            aria-modal="true"
            onClick={handleOverlayClick}
            onTouchStart={onViewerTouchStart}
            onTouchEnd={onViewerTouchEnd}
          >
            {canStep ? (
              <button
                type="button"
                className="image-lightbox__nav image-lightbox__nav--prev"
                onClick={(event) => {
                  event.stopPropagation();
                  stepViewer(-1);
                }}
                disabled={viewer.index === 0}
                aria-label="Предыдущая картинка"
              >
                ‹
              </button>
            ) : null}
            <img
              className="image-lightbox__image"
              src={viewerImage.src}
              alt={viewerImage.alt ?? ''}
              onClick={(event) => event.stopPropagation()}
            />
            {canStep ? (
              <button
                type="button"
                className="image-lightbox__nav image-lightbox__nav--next"
                onClick={(event) => {
                  event.stopPropagation();
                  stepViewer(1);
                }}
                disabled={viewer.index === viewer.images.length - 1}
                aria-label="Следующая картинка"
              >
                ›
              </button>
            ) : null}
            {canStep ? (
              <div className="image-lightbox__counter">
                {viewer.index + 1} / {viewer.images.length}
              </div>
            ) : null}
            <button
              type="button"
              className="image-lightbox__close"
              onClick={() => setViewer(null)}
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <SectionNavContext.Provider
      value={{ activeAnchor: activeAnchor ?? null, onNavigate }}
    >
      <ImageViewerContext.Provider
        value={{
          openImageViewer: (images, index) => setViewer({ images, index }),
        }}
      >
      <div className="modal-body" onClick={handleClick}>
    {groupButtons(blocks).map((group) => {
      if (group.type === 'buttons') {
        return (
          <div
            key={`buttons-${group.startIndex}`}
            className="modal-buttons modal-buttons--cols-2"
          >
            {group.items.map((item, itemIndex) => (
              <SectionButtonView
                key={itemIndex}
                title={item.title}
                href={item.href}
                style={item.style}
              />
            ))}
          </div>
        );
      }
      const block = group.block;
      const index = group.index;
      const css = styleToCss(block.style);

      switch (block.type) {
        case 'lead':
          return (
            <p key={index} className="modal-lead" style={css}>
              {block.value}
            </p>
          );
        case 'heading':
          return (
            <h2 key={index} className="modal-heading" style={css}>
              {block.value}
            </h2>
          );
        case 'text':
          return (
            <p key={index} style={css}>
              {block.value}
            </p>
          );
        case 'rich':
          return (
            <p key={index} className="modal-rich" style={css}>
              {block.parts.map(renderInline)}
            </p>
          );
        case 'html': {
          // Оборачиваем таблицы в скроллируемый контейнер: на телефоне широкая
          // таблица прокручивается по горизонтали, а не растягивает всё окно.
          const html = sanitizeHtml(block.html).replace(
            /<table\b[\s\S]*?<\/table>/gi,
            (table) => `<div class="modal-html__table-wrap">${table}</div>`,
          );
          return (
            <div
              key={index}
              className="modal-html"
              style={css}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        }
        case 'image':
          return (
            <figure key={index} className="modal-image" style={css}>
              {block.href ? (
                <a
                  className="modal-image__link"
                  href={block.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img src={block.src} alt={block.alt} loading="lazy" />
                </a>
              ) : (
                <img src={block.src} alt={block.alt} loading="lazy" />
              )}
              {block.caption ? (
                <figcaption className="modal-image__caption">
                  {block.caption}
                </figcaption>
              ) : null}
            </figure>
          );
        case 'note':
          return (
            <p key={index} className="modal-note" style={css}>
              {block.label ? <strong>{block.label} </strong> : null}
              {block.value}
            </p>
          );
        case 'list':
          return (
            <ul key={index} className="modal-list" style={css}>
              {block.items.map((line, lineIndex) => (
                <li key={lineIndex}>{line}</li>
              ))}
            </ul>
          );
        case 'facts':
          return (
            <div key={index} className="modal-facts" style={css}>
              {block.items.map((fact, factIndex) => (
                <div key={factIndex} className="modal-fact">
                  <div className="modal-fact__value">{fact.value}</div>
                  <div className="modal-fact__label">{fact.label}</div>
                </div>
              ))}
            </div>
          );
        case 'contacts':
          return (
            <div key={index} className="modal-contacts" style={css}>
              {block.items.map((contact, contactIndex) => (
                <div key={contactIndex} className="modal-contact">
                  <span className="modal-contact__label">{contact.label}</span>
                  {contact.href ? (
                    <a className="modal-contact__value" href={contact.href}>
                      {contact.value}
                    </a>
                  ) : (
                    <span className="modal-contact__value">
                      {contact.value}
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        case 'staff':
          return (
            <div
              key={index}
              className={
                block.items.length === 1
                  ? 'modal-staff modal-staff--single'
                  : 'modal-staff'
              }
              style={css}
            >
              {block.items.map((person, personIndex) => (
                <figure key={personIndex} className="modal-staff__card">
                  <a
                    className="modal-staff__photo-link"
                    href={person.href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={person.name}
                  >
                    <img
                      className="modal-staff__photo"
                      src={person.src}
                      alt={person.alt}
                      loading="lazy"
                    />
                  </a>
                  <figcaption className="modal-staff__caption">
                    <span className="modal-staff__role">{person.role}</span>
                    <a
                      className="modal-link modal-staff__name"
                      href={person.href}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {person.name}
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
          );
        case 'attachments':
          return (
            <div key={index} style={css}>
              <AttachmentsView items={block.items} />
            </div>
          );
        case 'sections':
          return (
            <div key={index} className="modal-sections" style={css}>
              {/* Ключ-индекс сохраняет раскрытие раздела при перерисовке. */}
              {block.items.map((section, sectionIndex) => (
                <SectionView
                  key={sectionIndex}
                  node={section}
                  depth={0}
                />
              ))}
            </div>
          );
        case 'button':
          return (
            <div key={index} className="modal-sections" style={css}>
              <SectionButtonView title={block.title} href={block.href} />
            </div>
          );
        default:
          return null;
      }
    })}
      </div>
      {viewerOverlay}
      </ImageViewerContext.Provider>
    </SectionNavContext.Provider>
  );
};
