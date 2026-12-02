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

/**
 * Обновляет текст раздела, не теряя списки, сохранённые из визуального
 * редактора: списки остаются на месте, текст заменяется одним абзацем.
 */
const textPatch = (node: SectionNode, value: string): Partial<SectionNode> => {
  const content = node.content;
  if (!content || !content.some((block) => block.type === 'list')) {
    return { text: value, textHtml: undefined };
  }
  const lists = content.filter(
    (block): block is Extract<SectionContent, { type: 'list' }> =>
      block.type === 'list',
  );
  const nextContent: SectionContent[] = value.trim()
    ? [{ type: 'text', text: value }, ...lists]
    : lists;
  return { text: value, textHtml: undefined, content: nextContent };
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
      <TextArea
        value={node.text ?? ''}
        onChange={(value) => update(textPatch(node, value))}
        placeholder="Текст под заголовком (необязательно)"
        rows={2}
      />
      {node.content && node.content.some((block) => block.type === 'list') ? (
        <p className="admin-hint">
          В разделе есть список из визуального редактора — он сохранится, а
          текст выше будет показан перед ним.
        </p>
      ) : null}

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
