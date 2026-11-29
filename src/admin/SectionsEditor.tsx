import type { SectionNode, SectionRow } from '../data/menu';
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
  onChange,
  onDelete,
}: {
  row: SectionRow;
  onChange: (row: SectionRow) => void;
  onDelete: () => void;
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
        <span className="admin-row__badge">Строка таблицы: 2 колонки</span>
        <button
          type="button"
          className="admin-btn admin-btn--ghost admin-btn--small"
          onClick={onDelete}
        >
          Удалить строку
        </button>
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
        onChange={(value) => update({ text: value })}
        placeholder="Текст под изображениями (на всю ширину таблицы)"
      />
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
  const children = node.children ?? [];
  const rows = node.rows ?? [];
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
        onChange={(value) => update({ title: value })}
        placeholder="Заголовок строки, по которому нажимают"
      />
      <TextArea
        value={node.text ?? ''}
        onChange={(value) => update({ text: value })}
        placeholder="Текст под заголовком (необязательно)"
        rows={2}
      />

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

      {rows.length > 0 ? (
        <div className="admin-rows">
          {rows.map((row, index) => (
            <SectionRowEditor
              key={row.id}
              row={row}
              onChange={(next) =>
                update({ rows: rows.map((item, i) => (i === index ? next : item)) })
              }
              onDelete={() =>
                update({ rows: rows.filter((_, i) => i !== index) })
              }
            />
          ))}
        </div>
      ) : null}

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
