import type {
  SectionContent,
  SectionImage,
  SectionNode,
  SectionRow,
} from '../data/menu';
import {
  ImageField,
  TextArea,
  TextInput,
  uid,
} from './AdminFields';
import { AttachmentsEditor } from './AttachmentsEditor';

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

/** Названия элементов, которые можно добавить внутрь раздела. */
const CONTENT_LABELS: Record<SectionContent['type'], string> = {
  text: 'Абзац текста',
  heading: 'Заголовок',
  list: 'Список',
  image: 'Изображение',
  quote: 'Цитата',
  divider: 'Разделитель',
};

const CONTENT_TYPES: SectionContent['type'][] = [
  'text',
  'heading',
  'list',
  'image',
  'quote',
  'divider',
];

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
  }
};

interface SectionNodeEditorProps {
  node: SectionNode;
  depth: number;
  onChange: (node: SectionNode) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

const SectionRowEditor = ({
  row,
  index,
  total,
  onChange,
  onDelete,
  onDuplicate,
  onMoveUp,
  onMoveDown,
}: {
  row: SectionRow;
  index: number;
  total: number;
  onChange: (row: SectionRow) => void;
  onDelete: () => void;
  onDuplicate: () => void;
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
          <TextInput
            value={row.left.caption ?? ''}
            onChange={(value) => updateLeft({ caption: value })}
            placeholder="Подпись под картинкой"
          />
          <TextInput
            value={row.left.href ?? ''}
            onChange={(value) => updateLeft({ href: value })}
            placeholder="Ссылка при клике (необязательно)"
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
              <TextInput
                value={row.right.caption ?? ''}
                onChange={(value) => updateRight({ caption: value })}
                placeholder="Подпись под картинкой"
              />
              <TextInput
                value={row.right.href ?? ''}
                onChange={(value) => updateRight({ href: value })}
                placeholder="Ссылка при клике (необязательно)"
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

      <TextArea
        value={row.text ?? ''}
        onChange={(value) => update({ text: value, textHtml: undefined })}
        placeholder="Текст под изображениями (на всю ширину таблицы)"
      />
    </div>
  );
};

const SectionImageEditor = ({
  image,
  index,
  total,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: {
  image: SectionImage;
  index: number;
  total: number;
  onChange: (image: SectionImage) => void;
  onDelete: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) => (
  <div className="admin-row">
    <div className="admin-row__head">
      <span className="admin-row__badge">
        Изображение {index + 1} из {total}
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

    <ImageField
      value={image.src}
      onChange={(src) => onChange({ ...image, src })}
      label="Картинка"
    />
    <TextInput
      value={image.alt ?? ''}
      onChange={(alt) => onChange({ ...image, alt })}
      placeholder="Alt-текст"
    />
    <TextInput
      value={image.caption ?? ''}
      onChange={(caption) => onChange({ ...image, caption })}
      placeholder="Подпись под картинкой"
    />
    <TextInput
      type="url"
      value={image.href ?? ''}
      onChange={(href) => onChange({ ...image, href })}
      placeholder="Ссылка при клике (необязательно)"
    />
  </div>
);

/**
 * Редактор одного элемента содержимого раздела: абзаца, заголовка, списка,
 * картинки, цитаты или разделителя. Элементы можно двигать и удалять.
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
    <div className="admin-row__head">
      <span className="admin-row__badge">
        {CONTENT_LABELS[block.type]} {index + 1} из {total}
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

    {block.type === 'text' ? (
      <TextArea
        value={block.text}
        onChange={(text) => onChange({ type: 'text', text })}
        placeholder="Текст абзаца"
      />
    ) : null}

    {block.type === 'quote' ? (
      <TextArea
        value={block.text}
        onChange={(text) => onChange({ type: 'quote', text })}
        placeholder="Текст цитаты"
      />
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

    {block.type === 'divider' ? (
      <p className="admin-hint">Горизонтальная линия-разделитель.</p>
    ) : null}
  </div>
);

const SectionNodeEditor = ({
  node,
  depth,
  onChange,
  onDelete,
  onMoveUp,
  onMoveDown,
}: SectionNodeEditorProps) => {
  const children = node.children ?? [];
  const rows = node.rows ?? [];
  const images = node.images ?? [];
  const attachments = node.attachments ?? [];

  const update = (patch: Partial<SectionNode>) => onChange({ ...node, ...patch });

  // Содержимое раздела: сохранённые элементы по порядку или старый текст,
  // который показываем как первый абзац. При любом редактировании элементы
  // переносятся в `content`, поэтому текст и списки больше не конфликтуют.
  const storedContent = node.content ?? [];
  const contentItems: SectionContent[] =
    storedContent.length > 0
      ? storedContent
      : node.text
        ? [
            {
              type: 'text',
              text: node.text,
              ...(node.textHtml ? { html: node.textHtml } : {}),
            },
          ]
        : [];

  const setContent = (items: SectionContent[]) =>
    update({
      content: items.length > 0 ? items : undefined,
      text: undefined,
      textHtml: undefined,
    });

  return (
    <div
      className={`admin-section-node admin-section-node--depth-${Math.min(
        depth,
        4,
      )}`}
    >
      <div className="admin-section-node__head">
        <span className="admin-section-node__badge">
          {depth === 0 ? 'Раздел' : `Подраздел · уровень ${depth + 1}`}
        </span>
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

      <TextInput
        value={node.title}
        onChange={(value) => update({ title: value, titleHtml: undefined })}
        placeholder="Заголовок строки, по которому нажимают"
      />
      <div className="admin-rows">
        <div className="admin-rows__head">
          <span className="admin-rows__title">
            Содержимое раздела · {contentItems.length}
          </span>
        </div>

        {contentItems.map((block, index) => (
          <SectionContentItemEditor
            key={index}
            block={block}
            index={index}
            total={contentItems.length}
            onChange={(next) =>
              setContent(
                contentItems.map((item, i) => (i === index ? next : item)),
              )
            }
            onDelete={() =>
              setContent(contentItems.filter((_, i) => i !== index))
            }
            onMoveUp={
              index > 0
                ? () => setContent(swap(contentItems, index, index - 1))
                : undefined
            }
            onMoveDown={
              index < contentItems.length - 1
                ? () => setContent(swap(contentItems, index, index + 1))
                : undefined
            }
          />
        ))}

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

      <div className="admin-section-node__actions">
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() => update({ children: [...children, createSectionNode()] })}
        >
          + Подраздел
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() => update({ images: [...images, { src: '', alt: '' }] })}
        >
          + Изображение
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() => update({ rows: [...rows, createSectionRow()] })}
        >
          + Строка таблицы
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() =>
            update({
              attachments: [
                ...attachments,
                { id: uid(), name: '', url: '' },
              ],
            })
          }
        >
          + Файл
        </button>
      </div>

      {images.length > 0 ? (
        <div className="admin-rows">
          <div className="admin-rows__head">
            <span className="admin-rows__title">
              Изображения · {images.length}
            </span>
            <button
              type="button"
              className="admin-btn admin-btn--small"
              onClick={() =>
                update({ images: [...images, { src: '', alt: '' }] })
              }
            >
              + Добавить изображение
            </button>
          </div>

          {images.map((image, index) => (
            <SectionImageEditor
              key={index}
              image={image}
              index={index}
              total={images.length}
              onChange={(next) =>
                update({
                  images: images.map((item, i) =>
                    i === index ? next : item,
                  ),
                })
              }
              onDelete={() =>
                update({ images: images.filter((_, i) => i !== index) })
              }
              onMoveUp={
                index > 0
                  ? () => update({ images: swap(images, index, index - 1) })
                  : undefined
              }
              onMoveDown={
                index < images.length - 1
                  ? () => update({ images: swap(images, index, index + 1) })
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      <div className="admin-rows">
        <div className="admin-rows__head">
          <span className="admin-rows__title">
            Таблица · строк: {rows.length}
          </span>
          <button
            type="button"
            className="admin-btn admin-btn--small"
            onClick={() => update({ rows: [...rows, createSectionRow()] })}
          >
            + Добавить строку
          </button>
        </div>

        {rows.map((row, index) => (
          <SectionRowEditor
            key={row.id}
            row={row}
            index={index}
            total={rows.length}
            onChange={(next) =>
              update({ rows: rows.map((item, i) => (i === index ? next : item)) })
            }
            onDuplicate={() =>
              update({
                rows: [
                  ...rows.slice(0, index + 1),
                  cloneSectionRow(row),
                  ...rows.slice(index + 1),
                ],
              })
            }
            onMoveUp={
              index > 0
                ? () => update({ rows: swap(rows, index, index - 1) })
                : undefined
            }
            onMoveDown={
              index < rows.length - 1
                ? () => update({ rows: swap(rows, index, index + 1) })
                : undefined
            }
            onDelete={() =>
              update({ rows: rows.filter((_, i) => i !== index) })
            }
          />
        ))}

        <button
          type="button"
          className="admin-btn admin-btn--small admin-rows__add"
          onClick={() => update({ rows: [...rows, createSectionRow()] })}
        >
          + Добавить ещё строку
        </button>
      </div>

      {children.length > 0 ? (
        <div className="admin-section-children">
          {children.map((child, index) => (
            <SectionNodeEditor
              key={child.id}
              node={child}
              depth={depth + 1}
              onChange={(next) =>
                update({
                  children: children.map((item, i) =>
                    i === index ? next : item,
                  ),
                })
              }
              onDelete={() =>
                update({ children: children.filter((_, i) => i !== index) })
              }
              onMoveUp={
                index > 0
                  ? () =>
                      update({
                        children: swap(children, index, index - 1),
                      })
                  : undefined
              }
              onMoveDown={
                index < children.length - 1
                  ? () =>
                      update({
                        children: swap(children, index, index + 1),
                      })
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}

      {attachments.length > 0 ? (
        <AttachmentsEditor
          items={attachments}
          onChange={(items) => update({ attachments: items })}
        />
      ) : null}
    </div>
  );
};

const swap = <T,>(items: T[], a: number, b: number): T[] => {
  const next = [...items];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
};

/** Редактор вложенного списка разделов окна «Придира». */
export const SectionsEditor = ({
  items,
  onChange,
}: {
  items: SectionNode[];
  onChange: (items: SectionNode[]) => void;
}) => (
  <div className="admin-sections">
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
          index > 0 ? () => onChange(swap(items, index, index - 1)) : undefined
        }
        onMoveDown={
          index < items.length - 1
            ? () => onChange(swap(items, index, index + 1))
            : undefined
        }
      />
    ))}
    <button
      type="button"
      className="admin-btn"
      onClick={() => onChange([...items, createSectionNode()])}
    >
      + Добавить раздел
    </button>
  </div>
);
