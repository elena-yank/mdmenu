import type {
  InlineNode,
  ModalBlock,
  StaffCard,
} from '../data/menu';
import {
  Field,
  ImageField,
  StyleControls,
  TextArea,
  TextInput,
} from './AdminFields';
import { AttachmentsEditor, createAttachment } from './AttachmentsEditor';
import { SectionsEditor, createSectionNode } from './SectionsEditor';
import { RichTextEditor } from './RichTextEditor';

export const BLOCK_LABELS: Record<ModalBlock['type'], string> = {
  lead: 'Вводный абзац',
  heading: 'Подзаголовок',
  text: 'Абзац текста',
  html: 'Текст с форматированием',
  rich: 'Строка со ссылками',
  image: 'Изображение',
  note: 'Примечание',
  list: 'Список',
  facts: 'Мини-карточки',
  contacts: 'Контакты',
  staff: 'Карточки сотрудников',
  attachments: 'Прикреплённые файлы',
  sections: 'Разделы (вложенный список)',
};

export const BLOCK_TYPES = Object.keys(BLOCK_LABELS) as ModalBlock['type'][];

const createStaffCard = (): StaffCard => ({
  src: '',
  alt: '',
  role: '',
  name: '',
  href: '',
});

/** Создаёт пустой блок выбранного типа. */
export const createBlock = (type: ModalBlock['type']): ModalBlock => {
  switch (type) {
    case 'lead':
      return { type, value: '' };
    case 'heading':
      return { type, value: '' };
    case 'text':
      return { type, value: '' };
    case 'html':
      return { type, html: '' };
    case 'rich':
      return { type, parts: [{ type: 'text', value: '' }] };
    case 'image':
      return { type, src: '', alt: '' };
    case 'note':
      return { type, value: '', label: '' };
    case 'list':
      return { type, items: [''] };
    case 'facts':
      return { type, items: [{ label: '', value: '' }] };
    case 'contacts':
      return { type, items: [{ label: '', value: '', href: '' }] };
    case 'staff':
      return { type, items: [createStaffCard()] };
    case 'attachments':
      return { type, items: [createAttachment()] };
    case 'sections':
      return { type, items: [createSectionNode('Новый раздел')] };
  }
};

const InlinePartsEditor = ({
  parts,
  onChange,
}: {
  parts: InlineNode[];
  onChange: (parts: InlineNode[]) => void;
}) => {
  const updatePart = (index: number, patch: Record<string, unknown>) => {
    onChange(
      parts.map((part, i) =>
        i === index ? ({ ...part, ...patch } as InlineNode) : part,
      ),
    );
  };

  const changeType = (index: number, nextType: 'text' | 'link') => {
    const part = parts[index];
    const base = {
      value: part.value,
      bold: part.bold,
      italic: part.italic,
      underline: part.underline,
      color: part.color,
      fontSize: part.fontSize,
    };
    const next: InlineNode =
      nextType === 'link'
        ? {
            ...base,
            type: 'link',
            href: part.type === 'link' ? part.href : '',
          }
        : { ...base, type: 'text' };
    onChange(parts.map((part2, i) => (i === index ? next : part2)));
  };

  return (
    <div className="admin-parts">
      {parts.map((part, index) => (
        <div key={index} className="admin-part">
          <div className="admin-part__head">
            <select
              className="admin-select"
              value={part.type}
              onChange={(event) =>
                changeType(index, event.target.value as 'text' | 'link')
              }
            >
              <option value="text">Текст</option>
              <option value="link">Ссылка</option>
            </select>
            <button
              type="button"
              className="admin-btn admin-btn--ghost admin-btn--small"
              onClick={() => onChange(parts.filter((_, i) => i !== index))}
            >
              ✕
            </button>
          </div>

          <TextInput
            value={part.value}
            onChange={(value) => updatePart(index, { value })}
            placeholder={part.type === 'link' ? 'Текст ссылки' : 'Текст'}
          />

          {part.type === 'link' ? (
            <TextInput
              type="url"
              value={part.href}
              onChange={(href) => updatePart(index, { href })}
              placeholder="https://vk.ru/..."
            />
          ) : null}

          <div className="admin-part__format">
            <label className="admin-check">
              <input
                type="checkbox"
                checked={Boolean(part.bold)}
                onChange={(event) =>
                  updatePart(index, { bold: event.target.checked })
                }
              />
              жирный
            </label>
            <label className="admin-check">
              <input
                type="checkbox"
                checked={Boolean(part.italic)}
                onChange={(event) =>
                  updatePart(index, { italic: event.target.checked })
                }
              />
              курсив
            </label>
            <label className="admin-check">
              <input
                type="checkbox"
                checked={Boolean(part.underline)}
                onChange={(event) =>
                  updatePart(index, { underline: event.target.checked })
                }
              />
              подчёркнутый
            </label>
            <label className="admin-check">
              цвет
              <input
                type="color"
                className="admin-color admin-color--small"
                value={part.color ?? '#000000'}
                onChange={(event) =>
                  updatePart(index, { color: event.target.value })
                }
              />
            </label>
            <input
              type="number"
              className="admin-input admin-input--tiny"
              min={8}
              max={72}
              value={part.fontSize ?? ''}
              placeholder="px"
              onChange={(event) =>
                updatePart(index, {
                  fontSize: event.target.value
                    ? Number(event.target.value)
                    : undefined,
                })
              }
            />
          </div>
        </div>
      ))}

      <div className="admin-parts__actions">
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() =>
            onChange([...parts, { type: 'text', value: '' }])
          }
        >
          + Текст
        </button>
        <button
          type="button"
          className="admin-btn admin-btn--small"
          onClick={() =>
            onChange([
              ...parts,
              { type: 'link', value: '', href: 'https://' },
            ])
          }
        >
          + Ссылка
        </button>
      </div>
    </div>
  );
};

const BlockFields = ({
  block,
  onChange,
}: {
  block: ModalBlock;
  onChange: (block: ModalBlock) => void;
}) => {
  switch (block.type) {
    case 'html':
      return (
        <>
          <RichTextEditor
            value={block.html}
            onChange={(html) => onChange({ ...block, html })}
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'lead':
    case 'heading':
    case 'text':
      return (
        <>
          <TextArea
            value={block.value}
            onChange={(value) => onChange({ ...block, value })}
            placeholder="Текст"
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'note':
      return (
        <>
          <Field label="Жирная пометка в начале">
            <TextInput
              value={block.label ?? ''}
              onChange={(label) => onChange({ ...block, label })}
              placeholder="Например: Примечание."
            />
          </Field>
          <TextArea
            value={block.value}
            onChange={(value) => onChange({ ...block, value })}
            placeholder="Текст примечания"
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'rich':
      return (
        <>
          <InlinePartsEditor
            parts={block.parts}
            onChange={(parts) => onChange({ ...block, parts })}
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'image':
      return (
        <>
          <ImageField
            value={block.src}
            onChange={(src) => onChange({ ...block, src })}
          />
          <Field label="Alt-текст (для доступности)">
            <TextInput
              value={block.alt}
              onChange={(alt) => onChange({ ...block, alt })}
              placeholder="Описание картинки"
            />
          </Field>
          <Field label="Подпись под картинкой">
            <TextInput
              value={block.caption ?? ''}
              onChange={(caption) => onChange({ ...block, caption })}
              placeholder="Необязательно"
            />
          </Field>
          <Field label="Ссылка при клике">
            <TextInput
              type="url"
              value={block.href ?? ''}
              onChange={(href) => onChange({ ...block, href })}
              placeholder="https://vk.ru/..."
            />
          </Field>
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'list':
      return (
        <>
          {block.items.map((item, index) => (
            <div key={index} className="admin-line">
              <TextInput
                value={item}
                onChange={(value) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? value : entry,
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
                    items: block.items.filter((_, i) => i !== index),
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
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'facts':
      return (
        <>
          {block.items.map((fact, index) => (
            <div key={index} className="admin-line admin-line--pair">
              <TextInput
                value={fact.value}
                onChange={(value) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? { ...entry, value } : entry,
                    ),
                  })
                }
                placeholder="Значение"
              />
              <TextInput
                value={fact.label}
                onChange={(label) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? { ...entry, label } : entry,
                    ),
                  })
                }
                placeholder="Подпись"
              />
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() =>
                  onChange({
                    ...block,
                    items: block.items.filter((_, i) => i !== index),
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
            onClick={() =>
              onChange({
                ...block,
                items: [...block.items, { label: '', value: '' }],
              })
            }
          >
            + Карточка
          </button>
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'contacts':
      return (
        <>
          {block.items.map((contact, index) => (
            <div key={index} className="admin-line admin-line--triple">
              <TextInput
                value={contact.label}
                onChange={(label) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? { ...entry, label } : entry,
                    ),
                  })
                }
                placeholder="Подпись"
              />
              <TextInput
                value={contact.value}
                onChange={(value) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? { ...entry, value } : entry,
                    ),
                  })
                }
                placeholder="Контакт"
              />
              <TextInput
                type="url"
                value={contact.href ?? ''}
                onChange={(href) =>
                  onChange({
                    ...block,
                    items: block.items.map((entry, i) =>
                      i === index ? { ...entry, href } : entry,
                    ),
                  })
                }
                placeholder="Ссылка"
              />
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() =>
                  onChange({
                    ...block,
                    items: block.items.filter((_, i) => i !== index),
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
            onClick={() =>
              onChange({
                ...block,
                items: [...block.items, { label: '', value: '', href: '' }],
              })
            }
          >
            + Контакт
          </button>
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'staff':
      return (
        <>
          {block.items.map((person, index) => {
            const updatePerson = (patch: Partial<StaffCard>) =>
              onChange({
                ...block,
                items: block.items.map((entry, i) =>
                  i === index ? { ...entry, ...patch } : entry,
                ),
              });

            return (
              <div key={index} className="admin-card">
                <div className="admin-card__head">
                  <span className="admin-card__title">
                    Сотрудник {index + 1}
                  </span>
                  <button
                    type="button"
                    className="admin-btn admin-btn--ghost admin-btn--small"
                    onClick={() =>
                      onChange({
                        ...block,
                        items: block.items.filter((_, i) => i !== index),
                      })
                    }
                  >
                    ✕
                  </button>
                </div>
                <ImageField
                  value={person.src}
                  onChange={(src) => updatePerson({ src })}
                  label="Фотография"
                />
                <Field label="Alt-текст">
                  <TextInput
                    value={person.alt}
                    onChange={(alt) => updatePerson({ alt })}
                  />
                </Field>
                <Field label="Должность">
                  <TextInput
                    value={person.role}
                    onChange={(role) => updatePerson({ role })}
                  />
                </Field>
                <Field label="Имя">
                  <TextInput
                    value={person.name}
                    onChange={(name) => updatePerson({ name })}
                  />
                </Field>
                <Field label="Ссылка на профиль">
                  <TextInput
                    type="url"
                    value={person.href}
                    onChange={(href) => updatePerson({ href })}
                    placeholder="https://vk.ru/..."
                  />
                </Field>
              </div>
            );
          })}
          <button
            type="button"
            className="admin-btn admin-btn--small"
            onClick={() =>
              onChange({ ...block, items: [...block.items, createStaffCard()] })
            }
          >
            + Сотрудник
          </button>
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'attachments':
      return (
        <>
          <AttachmentsEditor
            items={block.items}
            onChange={(items) => onChange({ ...block, items })}
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    case 'sections':
      return (
        <>
          <p className="admin-hint">
            Нажмите «+ Подраздел», чтобы добавить следующий уровень списка.
            Внутрь любого раздела и подраздела можно добавить абзацы текста,
            заголовки, списки, цитаты, изображения и разделители — блок
            «Содержимое раздела» с кнопками находится сразу под заголовком.
            Там же можно вставить отдельные изображения, собрать таблицу с
            двумя картинками в ряд и прикрепить файлы. Строк в таблице можно
            добавить сколько угодно — кнопки «+ Добавить строку» и
            «Дублировать» находятся у каждого раздела.
          </p>
          <SectionsEditor
            items={block.items}
            onChange={(items) => onChange({ ...block, items })}
          />
          <StyleControls
            style={block.style}
            onChange={(style) => onChange({ ...block, style })}
          />
        </>
      );

    default:
      return null;
  }
};

/** Редактор списка блоков одного модального окна. */
export const BlockEditor = ({
  blocks,
  onChange,
}: {
  blocks: ModalBlock[];
  onChange: (blocks: ModalBlock[]) => void;
}) => {
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) {
      return;
    }
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="admin-blocks">
      {blocks.map((block, index) => (
        <div key={index} className="admin-block">
          <div className="admin-block__head">
            <span className="admin-block__title">
              {index + 1}. {BLOCK_LABELS[block.type]}
            </span>
            <div className="admin-block__tools">
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                title="Выше"
              >
                ↑
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                disabled={index === blocks.length - 1}
                onClick={() => move(index, 1)}
                title="Ниже"
              >
                ↓
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() =>
                  onChange([
                    ...blocks.slice(0, index + 1),
                    JSON.parse(JSON.stringify(block)) as ModalBlock,
                    ...blocks.slice(index + 1),
                  ])
                }
                title="Дублировать"
              >
                ⧉
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() => onChange(blocks.filter((_, i) => i !== index))}
                title="Удалить"
              >
                ✕
              </button>
            </div>
          </div>
          <div className="admin-block__body">
            <BlockFields
              block={block}
              onChange={(next) =>
                onChange(blocks.map((entry, i) => (i === index ? next : entry)))
              }
            />
          </div>
        </div>
      ))}

      <div className="admin-add">
        <span className="admin-add__title">Добавить блок:</span>
        <div className="admin-add__buttons">
          {BLOCK_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="admin-btn admin-btn--small"
              onClick={() => onChange([...blocks, createBlock(type)])}
            >
              + {BLOCK_LABELS[type]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
