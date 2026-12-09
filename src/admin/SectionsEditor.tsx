import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type {
  BlockStyle,
  SectionContent,
  SectionNode,
  SectionRow,
} from '../data/menu';
import { escapeHtml, readTextWithBreaks } from '../data/html';
import {
  ImageField,
  TextArea,
  TextInput,
  uid,
} from './AdminFields';
import { AttachmentsEditor } from './AttachmentsEditor';
import { RichTextEditor } from './RichTextEditor';

export const createSectionNode = (title = ''): SectionNode => ({
  id: uid(),
  title,
  children: [],
});

export const createSectionRow = (): SectionRow => ({
  id: uid(),
  left: { src: '', alt: '' },
});

/** Копия строки с новым id — для кнопки «Дублировать». */
const cloneSectionRow = (row: SectionRow): SectionRow => ({
  ...row,
  id: uid(),
  left: { ...row.left },
  right: row.right ? { ...row.right } : undefined,
});

/**
 * HTML для визуального редактора: сохранённый HTML или экранированный
 * обычный текст (переносы строк → `<br>`).
 */
const toEditorHtml = (text?: string, html?: string): string =>
  html ?? (text ? escapeHtml(text).replace(/\n/g, '<br>') : '');

/**
 * Разбирает HTML из визуального редактора на HTML-вариант и обычный текст.
 * Пустое содержимое (один `<br>` и т. п.) очищает оба поля, чтобы не
 * накапливать мусор в сохранённых данных.
 */
const parseRichText = (html: string): { html?: string; text?: string } => {
  if (typeof document === 'undefined') {
    const text = html.trim();
    return text ? { html, text } : {};
  }
  const container = document.createElement('div');
  container.innerHTML = html;
  container.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  const text = (container.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
  const hasMedia = Boolean(container.querySelector('img, hr, table, figure'));
  if (!text && !hasMedia) {
    return {};
  }
  return { html, text: text || undefined };
};

type TableContent = Extract<SectionContent, { type: 'table' }>;
type AttachmentsContent = Extract<SectionContent, { type: 'attachments' }>;
type TextTableContent = Extract<SectionContent, { type: 'textTable' }>;

/** Названия элементов, которые можно добавить внутрь раздела. */
const CONTENT_LABELS: Record<SectionContent['type'], string> = {
  text: 'Абзац текста',
  heading: 'Заголовок',
  list: 'Список',
  image: 'Изображение',
  quote: 'Цитата',
  divider: 'Разделитель',
  table: 'Таблица с картинками',
  textTable: 'Текстовая таблица',
  attachments: 'Прикреплённые файлы',
  button: 'Кнопка-ссылка',
  section: 'Подраздел',
};

const CONTENT_TYPES: SectionContent['type'][] = [
  'text',
  'heading',
  'list',
  'image',
  'quote',
  'divider',
  'table',
  'textTable',
  'attachments',
  'button',
  'section',
];

type TextAlign = NonNullable<BlockStyle['textAlign']>;

/** Обновляет выравнивание, не теряя остальное оформление блока. */
const withAlign = (
  style: BlockStyle | undefined,
  textAlign?: TextAlign,
): BlockStyle | undefined => {
  const next: BlockStyle = { ...(style ?? {}) };
  if (textAlign) {
    next.textAlign = textAlign;
  } else {
    delete next.textAlign;
  }
  return Object.keys(next).length > 0 ? next : undefined;
};

/** Выбор выравнивания текста для абзаца, заголовка или цитаты. */
const AlignField = ({
  value,
  onChange,
}: {
  value?: TextAlign;
  onChange: (value?: TextAlign) => void;
}) => (
  <select
    className="admin-select"
    title="Выравнивание текста"
    value={value ?? ''}
    onChange={(event) => {
      const next = event.target.value;
      onChange(
        next === 'left' || next === 'center' || next === 'right'
          ? next
          : undefined,
      );
    }}
  >
    <option value="">Выравнивание: по умолчанию</option>
    <option value="left">Слева</option>
    <option value="center">По центру</option>
    <option value="right">Справа</option>
  </select>
);

/** Создаёт пустой элемент содержимого раздела. */
const createContentBlock = (type: SectionContent['type']): SectionContent => {
  switch (type) {
    case 'text':
      return { type: 'text', text: '' };
    case 'heading':
      return { type: 'heading', text: '', level: 2 };
    case 'list':
      return { type: 'list', items: [''] };
    case 'image':
      return { type: 'image', src: '', alt: '' };
    case 'quote':
      return { type: 'quote', text: '' };
    case 'divider':
      return { type: 'divider' };
    case 'table':
      return { type: 'table', rows: [createSectionRow()] };
    case 'textTable':
      return {
        type: 'textTable',
        rows: [
          ['', ''],
          ['', ''],
        ],
        header: true,
      };
    case 'attachments':
      return { type: 'attachments', items: [{ id: uid(), name: '', url: '' }] };
    case 'button':
      return { type: 'button', title: '', href: '' };
    case 'section':
      return { type: 'section', section: createSectionNode() };
  }
};

/**
 * Приводит раздел к единому упорядоченному списку элементов. Новые данные
 * уже лежат в `content`; старые раскладываем по местам, сохраняя прежний
 * порядок вывода (текст, картинки, таблица, подразделы, файлы).
 */
const sectionContentItems = (node: SectionNode): SectionContent[] => {
  if (node.content && node.content.length > 0) {
    return node.content;
  }
  const items: SectionContent[] = [];
  if (node.text) {
    items.push({
      type: 'text',
      text: node.text,
      ...(node.textHtml ? { html: node.textHtml } : {}),
    });
  }
  for (const image of node.images ?? []) {
    items.push({ type: 'image', ...image });
  }
  if (node.rows && node.rows.length > 0) {
    items.push({ type: 'table', rows: node.rows });
  }
  for (const child of node.children ?? []) {
    items.push({ type: 'section', section: child });
  }
  if (node.attachments && node.attachments.length > 0) {
    items.push({ type: 'attachments', items: node.attachments });
  }
  return items;
};

/** Находит раздел по id в дереве, учитывая и `content`, и устаревшие `children`. */
export const findSection = (
  nodes: SectionNode[],
  id: string,
): SectionNode | null => {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    if (node.children) {
      const inChildren = findSection(node.children, id);
      if (inChildren) {
        return inChildren;
      }
    }
    for (const item of node.content ?? []) {
      if (item.type === 'section') {
        const inContent = findSection([item.section], id);
        if (inContent) {
          return inContent;
        }
      }
    }
  }
  return null;
};

/** true, если `id` — сам узел или один из его подразделов. */
const containsSection = (node: SectionNode, id: string): boolean => {
  if (node.id === id) {
    return true;
  }
  if (node.children?.some((child) => containsSection(child, id))) {
    return true;
  }
  return (node.content ?? []).some(
    (item) => item.type === 'section' && containsSection(item.section, id),
  );
};

/** Удаляет раздел с указанным id из дерева, возвращая его отдельно. */
const removeSection = (
  nodes: SectionNode[],
  id: string,
): { nodes: SectionNode[]; removed: SectionNode | null } => {
  const holder: { removed: SectionNode | null } = { removed: null };

  const recurse = (list: SectionNode[]): SectionNode[] => {
    const result: SectionNode[] = [];
    for (const node of list) {
      if (node.id === id) {
        holder.removed = node;
        continue;
      }
      const next: SectionNode = { ...node };
      if (next.children && next.children.length > 0) {
        next.children = recurse(next.children);
      }
      if (next.content && next.content.length > 0) {
        const content: SectionContent[] = [];
        for (const item of next.content) {
          if (item.type === 'section') {
            const inner = recurse([item.section]);
            if (inner.length > 0) {
              content.push({ type: 'section', section: inner[0] });
            }
          } else {
            content.push(item);
          }
        }
        next.content = content;
      }
      result.push(next);
    }
    return result;
  };

  return { nodes: recurse(nodes), removed: holder.removed };
};

/** Вкладывает раздел `nodeToInsert` внутрь раздела с id `targetId`. */
export const insertSectionInto = (
  nodes: SectionNode[],
  targetId: string,
  nodeToInsert: SectionNode,
): SectionNode[] =>
  nodes.map((node) => {
    if (node.id === targetId) {
      return {
        ...node,
        text: undefined,
        textHtml: undefined,
        images: undefined,
        rows: undefined,
        children: undefined,
        attachments: undefined,
        content: [
          ...sectionContentItems(node),
          { type: 'section' as const, section: nodeToInsert },
        ],
      };
    }
    const next: SectionNode = { ...node };
    if (next.children && next.children.length > 0) {
      next.children = insertSectionInto(next.children, targetId, nodeToInsert);
    }
    if (next.content && next.content.length > 0) {
      const content: SectionContent[] = [];
      for (const item of next.content) {
        if (item.type === 'section') {
          const inner = insertSectionInto(
            [item.section],
            targetId,
            nodeToInsert,
          )[0];
          content.push({ type: 'section', section: inner });
        } else {
          content.push(item);
        }
      }
      next.content = content;
    }
    return next;
  });

/**
 * Переносит раздел `dragId` внутрь раздела `targetId`, превращая его в
 * подраздел. Защищает от вложения раздела в самого себя или в свой подраздел.
 */
const moveSectionInto = (
  items: SectionNode[],
  dragId: string,
  targetId: string,
): SectionNode[] => {
  if (dragId === targetId) {
    return items;
  }
  const dragged = findSection(items, dragId);
  if (!dragged || containsSection(dragged, targetId)) {
    return items;
  }
  const { nodes, removed } = removeSection(items, dragId);
  if (!removed) {
    return items;
  }
  return insertSectionInto(nodes, targetId, removed);
};

/** Значение пункта «на верхний уровень» в списке выбора родителя. */
const ROOT_PARENT_VALUE = '__root__';

/**
 * Вынимает раздел из дерева и возвращает его на верхний уровень — обратное
 * к `moveSectionInto` действие.
 */
const moveSectionToRoot = (items: SectionNode[], id: string): SectionNode[] => {
  if (items.some((node) => node.id === id)) {
    return items;
  }
  const { nodes, removed } = removeSection(items, id);
  if (!removed) {
    return items;
  }
  return [...nodes, removed];
};

/**
 * Собирает все разделы дерева с подписями-путями («Раздел / Подраздел»).
 * Нужен для выбора родителя при превращении раздела в подраздел.
 */
const collectSectionOptions = (
  nodes: SectionNode[],
  path: string[] = [],
  acc: { id: string; label: string }[] = [],
): { id: string; label: string }[] => {
  for (const node of nodes) {
    const title = node.title || 'Без названия';
    acc.push({ id: node.id, label: [...path, title].join(' / ') });
    const nested: SectionNode[] = [];
    if (node.children) {
      nested.push(...node.children);
    }
    for (const item of node.content ?? []) {
      if (item.type === 'section') {
        nested.push(item.section);
      }
    }
    collectSectionOptions(nested, [...path, title], acc);
  }
  return acc;
};

/** Общее состояние редактора разделов: раскрытие, перетаскивание, вложение. */
interface SectionsUi {
  expanded: Set<string>;
  toggleExpanded: (id: string) => void;
  dragId: string | null;
  beginDrag: (id: string) => void;
  endDrag: () => void;
  canDropInto: (targetId: string) => boolean;
  dropInto: (targetId: string) => void;
  /** Разделы, в которые можно вложить указанный раздел. */
  parentOptions: (childId: string) => { id: string; label: string }[];
  /** Превращает раздел в подраздел выбранного раздела. */
  moveInto: (childId: string, parentId: string) => void;
  /** Возвращает раздел на верхний уровень. */
  moveToRoot: (childId: string) => void;
}

const SectionsUiContext = createContext<SectionsUi | null>(null);

const useSectionsUi = () => useContext(SectionsUiContext);

interface SectionNodeEditorProps {
  node: SectionNode;
  depth: number;
  onChange: (node: SectionNode) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

interface ItemToolsProps {
  label: string;
  index: number;
  total: number;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

/** Общая шапка элемента раздела: подпись и кнопки перемещения/удаления. */
const ItemHead = ({
  label,
  index,
  total,
  onDelete,
  onMoveUp,
  onMoveDown,
}: ItemToolsProps) => (
  <div className="admin-row__head">
    <span className="admin-row__badge">
      {label} {index + 1} из {total}
    </span>
    <div className="admin-row__tools">
      {onMoveUp ? (
        <button
          type="button"
          className="admin-btn admin-btn--ghost admin-btn--small"
          onClick={onMoveUp}
          title="Переместить выше"
        >
          ↑
        </button>
      ) : null}
      {onMoveDown ? (
        <button
          type="button"
          className="admin-btn admin-btn--ghost admin-btn--small"
          onClick={onMoveDown}
          title="Переместить ниже"
        >
          ↓
        </button>
      ) : null}
      <button
        type="button"
        className="admin-btn admin-btn--ghost admin-btn--small"
        onClick={onDelete}
      >
        Удалить
      </button>
    </div>
  </div>
);

const SectionRowEditor = ({
  row,
  index,
  total,
  onChange,
  onDelete,
  onDuplicate,
  onAddAbove,
  onAddBelow,
  onMoveUp,
  onMoveDown,
}: {
  row: SectionRow;
  index: number;
  total: number;
  onChange: (row: SectionRow) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onAddAbove?: () => void;
  onAddBelow?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => {
  const update = (patch: Partial<SectionRow>) => onChange({ ...row, ...patch });
  const updateLeft = (patch: Partial<SectionRow['left']>) =>
    onChange({ ...row, left: { ...row.left, ...patch } });
  const updateRight = (patch: Partial<NonNullable<SectionRow['right']>>) =>
    onChange({
      ...row,
      right: { src: '', alt: '', ...(row.right ?? {}), ...patch },
    });

  return (
    <div className="admin-row">
      <div className="admin-row__head">
        <span className="admin-row__badge">
          Строка {index + 1} из {total}
        </span>
        <div className="admin-row__tools">
          {onAddAbove ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onAddAbove}
              title="Вставить пустую строку выше"
            >
              + выше
            </button>
          ) : null}
          {onAddBelow ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onAddBelow}
              title="Вставить пустую строку ниже"
            >
              + ниже
            </button>
          ) : null}
          {onMoveUp ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onMoveUp}
              title="Переместить выше"
            >
              ↑
            </button>
          ) : null}
          {onMoveDown ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onMoveDown}
              title="Переместить ниже"
            >
              ↓
            </button>
          ) : null}
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            onClick={onDuplicate}
            title="Добавить копию этой строки"
          >
            Дублировать
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            onClick={onDelete}
          >
            Удалить
          </button>
        </div>
      </div>

      <div className="admin-row__grid">
        <div className="admin-row__cell">
          <span className="admin-row__cell-title">Левая колонка</span>
          <ImageField
            value={row.left.src}
            onChange={(value) => updateLeft({ src: value })}
            label="Картинка"
          />
          <TextInput
            value={row.left.alt ?? ''}
            onChange={(value) => updateLeft({ alt: value })}
            placeholder="Alt-текст"
          />
          <div className="admin-field">
            <span className="admin-field__label">Подпись под картинкой</span>
            <RichTextEditor
              compact
              minHeight={72}
              value={toEditorHtml(row.left.caption, row.left.captionHtml)}
              onChange={(html) => {
                const rich = parseRichText(html);
                updateLeft({ captionHtml: rich.html, caption: rich.text });
              }}
              placeholder="Подпись под картинкой"
            />
          </div>
          <TextInput
            value={row.left.captionHref ?? ''}
            onChange={(value) => updateLeft({ captionHref: value })}
            placeholder="Ссылка на всю подпись (необязательно)"
            type="url"
          />
          <TextInput
            value={row.left.href ?? ''}
            onChange={(value) => updateLeft({ href: value })}
            placeholder="Ссылка при клике на картинку (необязательно)"
            type="url"
          />
        </div>

        <div className="admin-row__cell">
          <div className="admin-row__cell-head">
            <span className="admin-row__cell-title">Правая колонка</span>
            {row.right ? (
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() => update({ right: undefined })}
              >
                Убрать
              </button>
            ) : null}
          </div>
          {row.right ? (
            <>
              <ImageField
                value={row.right.src}
                onChange={(value) => updateRight({ src: value })}
                label="Картинка"
              />
              <TextInput
                value={row.right.alt ?? ''}
                onChange={(value) => updateRight({ alt: value })}
                placeholder="Alt-текст"
              />
              <div className="admin-field">
                <span className="admin-field__label">Подпись под картинкой</span>
                <RichTextEditor
                  compact
                  minHeight={72}
                  value={toEditorHtml(row.right.caption, row.right.captionHtml)}
                  onChange={(html) => {
                    const rich = parseRichText(html);
                    updateRight({ captionHtml: rich.html, caption: rich.text });
                  }}
                  placeholder="Подпись под картинкой"
                />
              </div>
              <TextInput
                value={row.right.captionHref ?? ''}
                onChange={(value) => updateRight({ captionHref: value })}
                placeholder="Ссылка на всю подпись (необязательно)"
                type="url"
              />
              <TextInput
                value={row.right.href ?? ''}
                onChange={(value) => updateRight({ href: value })}
                placeholder="Ссылка при клике на картинку (необязательно)"
                type="url"
              />
            </>
          ) : (
            <button
              type="button"
              className="admin-btn admin-btn--small"
              onClick={() => update({ right: { src: '', alt: '' } })}
            >
              + Второе изображение
            </button>
          )}
        </div>
      </div>

      {!row.right ? (
        <div className="admin-field">
          <span className="admin-field__label">Одна картинка</span>
          <select
            className="admin-select"
            title="Положение единственной картинки"
            value={row.singleAlign ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              update({
                singleAlign:
                  next === 'center' || next === 'right' ? next : undefined,
              });
            }}
          >
            <option value="">Слева (по умолчанию)</option>
            <option value="center">По центру</option>
            <option value="right">Справа</option>
          </select>
        </div>
      ) : null}

      <div className="admin-field">
        <span className="admin-field__label">
          Текст под изображениями (на всю ширину таблицы)
        </span>
        <RichTextEditor
          minHeight={140}
          value={toEditorHtml(row.text, row.textHtml)}
          onChange={(html) => {
            const rich = parseRichText(html);
            update({ textHtml: rich.html, text: rich.text });
          }}
          placeholder="Текст под изображениями"
        />
      </div>
      <TextInput
        value={row.textHref ?? ''}
        onChange={(value) => update({ textHref: value })}
        placeholder="Ссылка для текста под изображениями (необязательно)"
        type="url"
      />
      <AlignField
        value={row.style?.textAlign}
        onChange={(textAlign) =>
          update({ style: withAlign(row.style, textAlign) })
        }
      />
    </div>
  );
};

/**
 * Редактор простого элемента содержимого раздела: абзаца, заголовка,
 * списка, картинки, цитаты или разделителя.
 */
const SectionContentItemEditor = ({
  block,
  index,
  total,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  block: SectionContent;
  index: number;
  total: number;
  onChange: (block: SectionContent) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => (
  <div className="admin-row">
    <ItemHead
      label={CONTENT_LABELS[block.type]}
      index={index}
      total={total}
      onDelete={onDelete}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
    />

    {block.type === 'text' ? (
      <>
        <TextArea
          value={block.text}
          onChange={(text) => onChange({ ...block, text, html: undefined })}
          placeholder="Текст абзаца"
        />
        <AlignField
          value={block.style?.textAlign}
          onChange={(textAlign) =>
            onChange({ ...block, style: withAlign(block.style, textAlign) })
          }
        />
      </>
    ) : null}

    {block.type === 'quote' ? (
      <>
        <TextArea
          value={block.text}
          onChange={(text) => onChange({ ...block, text, html: undefined })}
          placeholder="Текст цитаты"
        />
        <AlignField
          value={block.style?.textAlign}
          onChange={(textAlign) =>
            onChange({ ...block, style: withAlign(block.style, textAlign) })
          }
        />
      </>
    ) : null}

    {block.type === 'heading' ? (
      <>
        <TextInput
          value={block.text}
          onChange={(text) => onChange({ ...block, text, html: undefined })}
          placeholder="Текст заголовка"
        />
        <select
          className="admin-select"
          value={String(block.level ?? 2)}
          onChange={(event) =>
            onChange({
              ...block,
              level: Number(event.target.value) as 2 | 3 | 4,
            })
          }
        >
          <option value="2">Заголовок 2 уровня</option>
          <option value="3">Заголовок 3 уровня</option>
          <option value="4">Заголовок 4 уровня</option>
        </select>
        <AlignField
          value={block.style?.textAlign}
          onChange={(textAlign) =>
            onChange({ ...block, style: withAlign(block.style, textAlign) })
          }
        />
      </>
    ) : null}

    {block.type === 'list' ? (
      <div className="admin-parts">
        <select
          className="admin-select"
          value={block.ordered ? '1' : '0'}
          onChange={(event) =>
            onChange({ ...block, ordered: event.target.value === '1' })
          }
        >
          <option value="0">Маркированный список</option>
          <option value="1">Нумерованный список</option>
        </select>
        {block.items.map((item, itemIndex) => (
          <div key={itemIndex} className="admin-line">
            <TextInput
              value={item}
              onChange={(value) =>
                onChange({
                  ...block,
                  items: block.items.map((entry, i) =>
                    i === itemIndex ? value : entry,
                  ),
                })
              }
              placeholder="Пункт списка"
            />
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() =>
                onChange({
                  ...block,
                  items: block.items.filter((_, i) => i !== itemIndex),
                })
              }
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() => onChange({ ...block, items: [...block.items, ''] })}
        >
          + Пункт
        </button>
      </div>
    ) : null}

    {block.type === 'image' ? (
      <>
        <ImageField
          value={block.src}
          onChange={(src) => onChange({ ...block, src })}
          label="Картинка"
        />
        <TextInput
          value={block.alt ?? ''}
          onChange={(alt) => onChange({ ...block, alt })}
          placeholder="Alt-текст"
        />
        <TextInput
          value={block.caption ?? ''}
          onChange={(caption) => onChange({ ...block, caption })}
          placeholder="Подпись под картинкой"
        />
        <TextInput
          type="url"
          value={block.href ?? ''}
          onChange={(href) => onChange({ ...block, href })}
          placeholder="Ссылка при клике (необязательно)"
        />
      </>
    ) : null}

    {block.type === 'button' ? (
      <>
        <TextInput
          value={block.title}
          onChange={(title) => onChange({ ...block, title })}
          placeholder="Надпись на кнопке"
        />
        <TextInput
          type="url"
          value={block.href}
          onChange={(href) => onChange({ ...block, href })}
          placeholder="Ссылка: https://… или #раздел/якорь"
        />
        <select
          className="admin-select"
          title="Расположение кнопок"
          value={String(block.columns ?? 1)}
          onChange={(event) =>
            onChange({
              ...block,
              columns: event.target.value === '2' ? 2 : undefined,
            })
          }
        >
          <option value="1">По одной в ряд</option>
          <option value="2">Две кнопки в ряд</option>
        </select>
        <p className="admin-hint">
          Кнопка выглядит как строка раздела, но не раскрывается, а ведёт по
          ссылке. Внутренние ссылки вида #страница/якорь открывают нужный
          раздел приложения.
        </p>
      </>
    ) : null}

    {block.type === 'divider' ? (
      <p className="admin-hint">Горизонтальная линия-разделитель.</p>
    ) : null}
  </div>
);

/** Редактор таблицы как отдельного элемента в общем потоке раздела. */
const SectionTableItemEditor = ({
  block,
  index,
  total,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  block: TableContent;
  index: number;
  total: number;
  onChange: (block: TableContent) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => {
  const rows = block.rows;
  // Сохраняем остальные поля блока (например, `zoomable`), меняя только строки.
  const setRows = (next: SectionRow[]) => onChange({ ...block, rows: next });

  return (
    <div className="admin-row">
      <ItemHead
        label="Таблица"
        index={index}
        total={total}
        onDelete={onDelete}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
      />

      <label className="admin-check">
        <input
          type="checkbox"
          checked={Boolean(block.zoomable)}
          onChange={(event) =>
            onChange({ ...block, zoomable: event.target.checked || undefined })
          }
        />
        Картинки открываются на весь экран по клику
      </label>
      <p className="admin-hint">
        Если включено, при клике по любой картинке таблицы она откроется на весь
        экран для просмотра. Если выключено, клик по картинке ничего не делает
        (если у неё не задана ссылка).
      </p>

      <div className="admin-rows">
        {rows.map((row, rowIndex) => (
          <SectionRowEditor
            key={row.id}
            row={row}
            index={rowIndex}
            total={rows.length}
            onChange={(next) =>
              setRows(rows.map((item, i) => (i === rowIndex ? next : item)))
            }
            onDuplicate={() =>
              setRows([
                ...rows.slice(0, rowIndex + 1),
                cloneSectionRow(row),
                ...rows.slice(rowIndex + 1),
              ])
            }
            onAddAbove={() =>
              setRows([
                ...rows.slice(0, rowIndex),
                createSectionRow(),
                ...rows.slice(rowIndex),
              ])
            }
            onAddBelow={() =>
              setRows([
                ...rows.slice(0, rowIndex + 1),
                createSectionRow(),
                ...rows.slice(rowIndex + 1),
              ])
            }
            onMoveUp={
              rowIndex > 0
                ? () => setRows(swap(rows, rowIndex, rowIndex - 1))
                : undefined
            }
            onMoveDown={
              rowIndex < rows.length - 1
                ? () => setRows(swap(rows, rowIndex, rowIndex + 1))
                : undefined
            }
            onDelete={() =>
              setRows(rows.filter((_, i) => i !== rowIndex))
            }
          />
        ))}
        <button
          type="button"
          className="admin-btn admin-btn--small admin-rows__add"
          onClick={() => setRows([...rows, createSectionRow()])}
        >
          + Добавить строку
        </button>
      </div>
    </div>
  );
};

/** Редактор прикреплённых файлов как элемента общего потока. */
const SectionAttachmentsItemEditor = ({
  block,
  index,
  total,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  block: AttachmentsContent;
  index: number;
  total: number;
  onChange: (block: AttachmentsContent) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => (
  <div className="admin-row">
    <ItemHead
      label="Прикреплённые файлы"
      index={index}
      total={total}
      onDelete={onDelete}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
    />
    <AttachmentsEditor
      items={block.items}
      onChange={(items) => onChange({ type: 'attachments', items })}
    />
  </div>
);

/** Приводит строки таблицы к одинаковому числу столбцов. */
const normalizeTableRows = (rows: string[][]): string[][] => {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return rows.map((row) =>
    Array.from({ length: columns }, (_, index) => row[index] ?? ''),
  );
};

/**
 * Ячейка текстовой таблицы: текст со ссылками. При выделении фрагмента над
 * ним появляется панель, которой можно привязать ссылку к тексту или снять
 * её. Содержимое хранится и как обычный текст, и как HTML (ссылки).
 */
const TableCellEditor = ({
  text,
  html,
  placeholder,
  onChange,
}: {
  text: string;
  html?: string;
  placeholder?: string;
  onChange: (text: string, html?: string) => void;
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastValueRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const onChangeRef = useRef(onChange);
  const [toolbar, setToolbar] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [linkActive, setLinkActive] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const value = html ?? (text ? escapeHtml(text).replace(/\n/g, '<br>') : '');

  // Внешнее значение переносим в DOM только когда оно реально изменилось:
  // при наборе текста DOM уже актуален, перезапись сбила бы курсор.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || value === lastValueRef.current) {
      return;
    }
    editor.innerHTML = value;
    lastValueRef.current = value;
  }, [value]);

  /** Читает содержимое ячейки и сообщает его наружу (текст + HTML). */
  const emitChange = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    // Текст с переносами строк: границы блоков (<div>, <p>) и <br>
    // превращаются в «\n», поэтому строки не «склеиваются» в одну.
    const plain = readTextWithBreaks(editor)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const rawHtml = editor.innerHTML;
    // HTML сохраняем при любой разметке (ссылки, переносы строк, жирный,
    // списки), а не только при наличии ссылки — иначе многострочный текст
    // и оформление терялись бы при каждой правке ячейки.
    const hasMarkup = /<(?!\/?br\b)[a-z!/]/i.test(rawHtml);
    const nextHtml = hasMarkup ? rawHtml : undefined;
    // Каноническое значение сравниваем с DOM при следующей отрисовке,
    // чтобы не сбрасывать курсор во время набора текста.
    lastValueRef.current =
      nextHtml ?? escapeHtml(plain).replace(/\n/g, '<br>');
    onChangeRef.current(plain, nextHtml);
  }, []);

  /** Показывает панель форматирования рядом с курсором внутри ячейки. */
  const updateToolbar = useCallback(() => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) {
      setToolbar(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) {
      setToolbar(null);
      return;
    }
    savedRangeRef.current = range.cloneRange();
    const node =
      range.commonAncestorContainer.nodeType === 1
        ? (range.commonAncestorContainer as Element)
        : range.commonAncestorContainer.parentElement;
    setLinkActive(Boolean(node?.closest('a')));
    let rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      // Курсор в пустой ячейке: ставим панель по самой ячейке.
      rect = editor.getBoundingClientRect();
    }
    setToolbar({
      top: rect.top,
      left: rect.left + Math.min(rect.width / 2, 140),
    });
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', updateToolbar);
    return () => document.removeEventListener('selectionchange', updateToolbar);
  }, [updateToolbar]);

  /** Возвращает фокус и выделение в ячейку перед командой. */
  const restoreSelection = () => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    editor.focus();
    const range = savedRangeRef.current;
    const selection = window.getSelection();
    if (range && selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
  };

  /** Выполняет команду форматирования внутри ячейки. */
  const exec = (command: string, argument?: string) => {
    restoreSelection();
    document.execCommand(command, false, argument);
    emitChange();
    updateToolbar();
  };

  /** Привязывает ссылку к выделенному тексту. */
  const applyLink = () => {
    const url = window.prompt(
      'Адрес ссылки. Для перехода внутри приложения введите ' +
        '#страница/якорь, например #lists/news-january',
      'https://',
    );
    if (!url) {
      return;
    }
    restoreSelection();
    document.execCommand('createLink', false, url);
    editorRef.current?.querySelectorAll('a[href]').forEach((link) => {
      const href = link.getAttribute('href') ?? '';
      if (href.startsWith('#')) {
        link.removeAttribute('target');
        link.removeAttribute('rel');
      } else {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noreferrer');
      }
    });
    emitChange();
    updateToolbar();
  };

  /** Снимает ссылку с выделенного текста. */
  const removeLink = () => {
    restoreSelection();
    document.execCommand('unlink');
    emitChange();
    updateToolbar();
  };

  return (
    <>
      <div
        ref={editorRef}
        className="admin-cell-editor"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        data-placeholder={placeholder ?? 'Ячейка'}
        onInput={emitChange}
        onMouseUp={updateToolbar}
        onKeyUp={updateToolbar}
        onBlur={() => {
          emitChange();
          setToolbar(null);
        }}
      />
      {toolbar ? (
        <div
          className="admin-cell-toolbar"
          style={{ top: toolbar.top, left: toolbar.left }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <button
            type="button"
            className="admin-btn admin-btn--small admin-cell-toolbar__fmt"
            title="Жирный"
            onClick={() => exec('bold')}
          >
            Ж
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--small admin-cell-toolbar__fmt admin-cell-toolbar__fmt--i"
            title="Курсив"
            onClick={() => exec('italic')}
          >
            К
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--small admin-cell-toolbar__fmt admin-cell-toolbar__fmt--u"
            title="Подчёркнутый"
            onClick={() => exec('underline')}
          >
            П
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            title="Выровнять по левому краю"
            onClick={() => exec('justifyLeft')}
          >
            Слева
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            title="Выровнять по центру"
            onClick={() => exec('justifyCenter')}
          >
            Центр
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            title="Выровнять по правому краю"
            onClick={() => exec('justifyRight')}
          >
            Справа
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            title="Маркированный список"
            onClick={() => exec('insertUnorderedList')}
          >
            • Список
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            title="Нумерованный список"
            onClick={() => exec('insertOrderedList')}
          >
            1. Список
          </button>
          <button
            type="button"
            className="admin-btn admin-btn--small"
            title="Привязать ссылку к выделенному тексту"
            onClick={applyLink}
          >
            🔗 Ссылка
          </button>
          {linkActive ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              title="Убрать ссылку с выделенного текста"
              onClick={removeLink}
            >
              ⛓ Убрать
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
};

/** Редактор текстовой таблицы: ячейки, строки, столбцы и выравнивание. */
const TextTableItemEditor = ({
  block,
  index,
  total,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  block: TextTableContent;
  index: number;
  total: number;
  onChange: (block: TextTableContent) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => {
  const rows = normalizeTableRows(block.rows);
  const columns = rows[0]?.length ?? 1;

  // Сетка ячеек: обычный текст и HTML-вариант (ссылки) каждой ячейки.
  const grid = rows.map((row, rowIndex) =>
    row.map((cell, columnIndex) => ({
      text: cell,
      html: block.cellsHtml?.[rowIndex]?.[columnIndex] ?? '',
    })),
  );

  /** Записывает сетку обратно, выравнивая размеры и очищая пустой HTML. */
  const commit = (next: { text: string; html: string }[][]) => {
    const nextRows = normalizeTableRows(
      next.map((row) => row.map((cell) => cell.text)),
    );
    const nextColumns = nextRows[0]?.length ?? 1;
    const cellsHtml = nextRows.map((_, rowIndex) =>
      Array.from(
        { length: nextColumns },
        (_, columnIndex) => next[rowIndex]?.[columnIndex]?.html ?? '',
      ),
    );
    const hasHtml = cellsHtml.some((row) =>
      row.some((cell) => cell.trim() !== ''),
    );
    onChange({
      ...block,
      rows: nextRows,
      cellsHtml: hasHtml ? cellsHtml : undefined,
    });
  };

  const updateCell = (
    rowIndex: number,
    columnIndex: number,
    text: string,
    html: string,
  ) =>
    commit(
      grid.map((row, rowIndex_) =>
        rowIndex_ === rowIndex
          ? row.map((cell, columnIndex_) =>
              columnIndex_ === columnIndex ? { text, html } : cell,
            )
          : row,
      ),
    );

  return (
    <div className="admin-row">
      <ItemHead
        label="Текстовая таблица"
        index={index}
        total={total}
        onDelete={onDelete}
        onMoveUp={onMoveUp}
        onMoveDown={onMoveDown}
      />

      <label className="admin-check">
        <input
          type="checkbox"
          checked={Boolean(block.header)}
          onChange={(event) =>
            onChange({ ...block, header: event.target.checked || undefined })
          }
        />
        Первая строка — заголовок
      </label>

      <div className="admin-field">
        <span className="admin-field__label">
          Выравнивание текста в таблице
        </span>
        <AlignField
          value={block.style?.textAlign}
          onChange={(textAlign) =>
            onChange({ ...block, style: withAlign(block.style, textAlign) })
          }
        />
      </div>

      <p className="admin-hint">
        Выделите текст в ячейке — появится кнопка, чтобы привязать или убрать
        ссылку.
      </p>

      <div className="admin-parts">
        {grid.map((row, rowIndex) => (
          <div key={rowIndex} className="admin-line admin-line--pair">
            {row.map((cell, columnIndex) => (
              <TableCellEditor
                key={columnIndex}
                text={cell.text}
                html={cell.html || undefined}
                placeholder={
                  block.header && rowIndex === 0 ? 'Заголовок' : 'Ячейка'
                }
                onChange={(text, html) =>
                  updateCell(rowIndex, columnIndex, text, html ?? '')
                }
              />
            ))}
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() =>
                commit([
                  ...grid.slice(0, rowIndex),
                  Array.from({ length: columns }, () => ({
                    text: '',
                    html: '',
                  })),
                  ...grid.slice(rowIndex),
                ])
              }
              title="Вставить пустую строку выше"
            >
              + выше
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() =>
                commit([
                  ...grid.slice(0, rowIndex + 1),
                  Array.from({ length: columns }, () => ({
                    text: '',
                    html: '',
                  })),
                  ...grid.slice(rowIndex + 1),
                ])
              }
              title="Вставить пустую строку ниже"
            >
              + ниже
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() =>
                commit(grid.filter((_, i) => i !== rowIndex))
              }
              title="Удалить строку"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className="admin-add__buttons">
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() =>
            commit([
              ...grid,
              Array.from({ length: columns }, () => ({ text: '', html: '' })),
            ])
          }
        >
          + Строка
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() =>
            commit(grid.map((row) => [...row, { text: '', html: '' }]))
          }
        >
          + Столбец
        </button>
        {columns > 1 ? (
          <button
            type="button"
            className="admin-btn admin-btn--small"
            onClick={() => commit(grid.map((row) => row.slice(0, -1)))}
          >
            − Столбец
          </button>
        ) : null}
      </div>
    </div>
  );
};

const SectionNodeEditor = ({
  node,
  depth,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: SectionNodeEditorProps) => {
  const ui = useSectionsUi();
  const isExpanded = ui ? ui.expanded.has(node.id) : false;
  const canDrop = ui ? ui.canDropInto(node.id) : false;
  const moveOptions = ui ? ui.parentOptions(node.id) : [];
  const [dragOver, setDragOver] = useState(false);

  const update = (patch: Partial<SectionNode>) => onChange({ ...node, ...patch });

  const contentItems = sectionContentItems(node);

  // Любое редактирование переносит всё содержимое в единый список `content`
  // и очищает старые отдельные поля, чтобы элементы не дублировались.
  const setContent = (items: SectionContent[]) =>
    update({
      content: items.length > 0 ? items : undefined,
      text: undefined,
      textHtml: undefined,
      images: undefined,
      rows: undefined,
      children: undefined,
      attachments: undefined,
    });

  const renderItem = (block: SectionContent, index: number) => {
    const total = contentItems.length;
    const onChangeItem = (next: SectionContent) =>
      setContent(
        contentItems.map((item, i) => (i === index ? next : item)),
      );
    const onDeleteItem = () =>
      setContent(contentItems.filter((_, i) => i !== index));
    const onMoveUpItem =
      index > 0
        ? () => setContent(swap(contentItems, index, index - 1))
        : undefined;
    const onMoveDownItem =
      index < total - 1
        ? () => setContent(swap(contentItems, index, index + 1))
        : undefined;

    if (block.type === 'section') {
      return (
        <SectionNodeEditor
          key={block.section.id}
          node={block.section}
          depth={depth + 1}
          onChange={(next) => onChangeItem({ type: 'section', section: next })}
          onDelete={onDeleteItem}
          onMoveUp={onMoveUpItem}
          onMoveDown={onMoveDownItem}
        />
      );
    }

    if (block.type === 'table') {
      return (
        <SectionTableItemEditor
          key={index}
          block={block}
          index={index}
          total={total}
          onChange={onChangeItem}
          onDelete={onDeleteItem}
          onMoveUp={onMoveUpItem}
          onMoveDown={onMoveDownItem}
        />
      );
    }

    if (block.type === 'textTable') {
      return (
        <TextTableItemEditor
          key={index}
          block={block}
          index={index}
          total={total}
          onChange={onChangeItem}
          onDelete={onDeleteItem}
          onMoveUp={onMoveUpItem}
          onMoveDown={onMoveDownItem}
        />
      );
    }

    if (block.type === 'attachments') {
      return (
        <SectionAttachmentsItemEditor
          key={index}
          block={block}
          index={index}
          total={total}
          onChange={onChangeItem}
          onDelete={onDeleteItem}
          onMoveUp={onMoveUpItem}
          onMoveDown={onMoveDownItem}
        />
      );
    }

    return (
      <SectionContentItemEditor
        key={index}
        block={block}
        index={index}
        total={total}
        onChange={onChangeItem}
        onDelete={onDeleteItem}
        onMoveUp={onMoveUpItem}
        onMoveDown={onMoveDownItem}
      />
    );
  };

  return (
    <div
      className={`admin-section-node admin-section-node--depth-${Math.min(
        depth,
        4,
      )}${dragOver ? ' admin-section-node--drop-target' : ''}`}
      onDragOver={(event) => {
        if (!canDrop) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (!dragOver) {
          setDragOver(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setDragOver(false);
        }
      }}
      onDrop={(event) => {
        if (!canDrop) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        setDragOver(false);
        ui?.dropInto(node.id);
      }}
    >
      <div className="admin-section-node__head">
        <button
          type="button"
          className="admin-collapse-toggle"
          onClick={() => ui?.toggleExpanded(node.id)}
          title={isExpanded ? 'Свернуть раздел' : 'Развернуть раздел'}
          aria-expanded={isExpanded}
        >
          {isExpanded ? '▾' : '▸'}
        </button>
        <span
          className="admin-drag-handle"
          draggable
          onDragStart={(event) => {
            event.stopPropagation();
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', node.id);
            ui?.beginDrag(node.id);
          }}
          onDragEnd={() => ui?.endDrag()}
          title="Перетащите на другой раздел, чтобы сделать его подразделом"
        >
          ⠿
        </span>
        <span className="admin-section-node__badge">
          {depth === 0 ? 'Раздел' : `Подраздел · уровень ${depth + 1}`}
        </span>
        {!isExpanded ? (
          <span className="admin-section-node__summary">
            {node.title || 'Без названия'}
          </span>
        ) : null}
        <div className="admin-section-node__head-tools">
          {onMoveUp ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onMoveUp}
              title="Выше"
            >
              ↑
            </button>
          ) : null}
          {onMoveDown ? (
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={onMoveDown}
              title="Ниже"
            >
              ↓
            </button>
          ) : null}
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            onClick={onDelete}
            title="Удалить"
          >
            ✕
          </button>
        </div>
      </div>

      {isExpanded ? (
        <>
          <TextInput
            value={node.title}
            onChange={(value) => update({ title: value, titleHtml: undefined })}
            placeholder="Заголовок строки, по которому нажимают"
          />

          <TextInput
            value={node.anchor ?? ''}
            onChange={(value) => update({ anchor: value.trim() || undefined })}
            placeholder="Якорь ссылки (латиницей, например news-january)"
          />

          {moveOptions.length > 0 || depth > 0 ? (
            <div className="admin-field">
              <span className="admin-field__label">Сделать подразделом</span>
              <select
                className="admin-select"
                value=""
                title="Превратить этот раздел в подраздел другого раздела"
                onChange={(event) => {
                  const value = event.target.value;
                  if (!value || !ui) {
                    return;
                  }
                  if (value === ROOT_PARENT_VALUE) {
                    ui.moveToRoot(node.id);
                  } else {
                    ui.moveInto(node.id, value);
                  }
                }}
              >
                <option value="">Выберите раздел-родитель…</option>
                {moveOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
                {depth > 0 ? (
                  <option value={ROOT_PARENT_VALUE}>
                    — Выйти на верхний уровень —
                  </option>
                ) : null}
              </select>
              <span className="admin-field__hint">
                Раздел станет подразделом выбранного и будет показан внутри него.
              </span>
            </div>
          ) : null}

          <div className="admin-rows">
            <div className="admin-rows__head">
              <span className="admin-rows__title">
                Содержимое раздела · {contentItems.length}
              </span>
            </div>

            {contentItems.map(renderItem)}

            <div className="admin-add__buttons">
              {CONTENT_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  className="admin-btn admin-btn--small"
                  onClick={() =>
                    setContent([...contentItems, createContentBlock(type)])
                  }
                >
                  + {CONTENT_LABELS[type]}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

const swap = <T,>(items: T[], a: number, b: number): T[] => {
  const next = [...items];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
};

/** Редактор вложенного списка разделов окна «Персонажи». */
export const SectionsEditor = ({
  items,
  onChange,
}: {
  items: SectionNode[];
  onChange: (items: SectionNode[]) => void;
}) => {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);

  /** Собирает id всех разделов и подразделов, чтобы развернуть всё сразу. */
  const collectIds = (nodes: SectionNode[]): string[] => {
    const ids: string[] = [];
    const walk = (list: SectionNode[]) => {
      for (const node of list) {
        ids.push(node.id);
        if (node.children) {
          walk(node.children);
        }
        for (const item of node.content ?? []) {
          if (item.type === 'section') {
            walk([item.section]);
          }
        }
      }
    };
    walk(nodes);
    return ids;
  };

  const toggleExpanded = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  const canDropInto = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      return false;
    }
    const dragged = findSection(items, dragId);
    return dragged ? !containsSection(dragged, targetId) : false;
  };

  const dropInto = (targetId: string) => {
    if (!dragId) {
      return;
    }
    onChange(moveSectionInto(items, dragId, targetId));
    setDragId(null);
  };

  /** Разделы, в которые можно вложить указанный раздел. */
  const parentOptions = (childId: string) => {
    const child = findSection(items, childId);
    return collectSectionOptions(items).filter(
      (option) =>
        option.id !== childId && (!child || !containsSection(child, option.id)),
    );
  };

  /** Делает раздел подразделом выбранного раздела. */
  const moveInto = (childId: string, parentId: string) => {
    onChange(moveSectionInto(items, childId, parentId));
    setExpanded((current) => new Set(current).add(parentId).add(childId));
  };

  /** Возвращает подраздел на верхний уровень. */
  const moveToRoot = (childId: string) => {
    onChange(moveSectionToRoot(items, childId));
    setExpanded((current) => new Set(current).add(childId));
  };

  const ui: SectionsUi = {
    expanded,
    toggleExpanded,
    dragId,
    beginDrag: setDragId,
    endDrag: () => setDragId(null),
    canDropInto,
    dropInto,
    parentOptions,
    moveInto,
    moveToRoot,
  };

  const addSection = () => {
    const node = createSectionNode();
    onChange([...items, node]);
    setExpanded((current) => new Set(current).add(node.id));
  };

  return (
    <SectionsUiContext.Provider value={ui}>
      <div className="admin-sections">
        <div className="admin-sections__bar">
          <span className="admin-hint">
            Разверните нужный раздел и выберите «Сделать подразделом» — или
            перетащите раздел за ⠿ на другой раздел, чтобы вложить его.
          </span>
          <div className="admin-sections__bar-buttons">
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() => setExpanded(new Set(collectIds(items)))}
            >
              Развернуть всё
            </button>
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() => setExpanded(new Set())}
            >
              Свернуть всё
            </button>
          </div>
        </div>

        {items.map((node, index) => (
          <SectionNodeEditor
            key={node.id}
            node={node}
            depth={0}
            onChange={(next) =>
              onChange(items.map((item, i) => (i === index ? next : item)))
            }
            onDelete={() => onChange(items.filter((_, i) => i !== index))}
            onMoveUp={
              index > 0
                ? () => onChange(swap(items, index, index - 1))
                : undefined
            }
            onMoveDown={
              index < items.length - 1
                ? () => onChange(swap(items, index, index + 1))
                : undefined
            }
          />
        ))}
        <button type="button" className="admin-btn" onClick={addSection}>
          + Добавить раздел
        </button>
      </div>
    </SectionsUiContext.Provider>
  );
};
