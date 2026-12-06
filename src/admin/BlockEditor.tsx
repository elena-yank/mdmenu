import { useState } from 'react';
import type {
  InlineNode,
  ModalBlock,
  SectionNode,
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
import {
  SectionsEditor,
  createSectionNode,
  findSection,
  insertSectionInto,
} from './SectionsEditor';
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
  button: 'Кнопка-ссылка',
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
    case 'button':
      return { type, title: '', href: '' };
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

    case 'button':
      return (
        <>
          <Field label="Надпись на кнопке">
            <TextInput
              value={block.title}
              onChange={(title) => onChange({ ...block, title })}
              placeholder="Например: Перейти в сообщество"
            />
          </Field>
          <Field label="Ссылка">
            <TextInput
              type="url"
              value={block.href}
              onChange={(href) => onChange({ ...block, href })}
              placeholder="https://… или #страница/якорь"
            />
          </Field>
          <Field label="Расположение кнопок">
            <select
              className="admin-select"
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
          </Field>
          <p className="admin-hint">
            Кнопка выглядит как строка раздела, но не раскрывается, а ведёт по
            ссылке. Внутренние ссылки вида #страница/якорь открывают нужный
            раздел приложения. Соседние кнопки с раскладкой «Две кнопки в ряд»
            выводятся сеткой в две колонки.
          </p>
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
            Внутри раздела и любого подраздела есть единый список элементов.
            Добавляйте их кнопками внизу списка в любом порядке: абзац,
            заголовок, список, изображение, цитата, разделитель, таблица,
            прикреплённые файлы и вложенный подраздел. Каждый элемент можно
            поднять, опустить или удалить — поэтому после подраздела снова
            можно добавить абзац текста или таблицу.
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

/**
 * Собирает все разделы и подразделы всех блоков «Разделы» с подписями вида
 * «Блок 2: Новости / Январь». Нужно, чтобы целиком перенести один блок
 * разделов внутрь раздела другого блока.
 */
const collectBlockSectionOptions = (
  blocks: ModalBlock[],
): { blockIndex: number; sectionId: string; label: string }[] => {
  const options: { blockIndex: number; sectionId: string; label: string }[] = [];
  blocks.forEach((block, blockIndex) => {
    if (block.type !== 'sections') {
      return;
    }
    const walk = (nodes: SectionNode[], path: string[]) => {
      for (const node of nodes) {
        const title = node.title || 'Без названия';
        options.push({
          blockIndex,
          sectionId: node.id,
          label: `Блок ${blockIndex + 1}: ${[...path, title].join(' / ')}`,
        });
        const nested: SectionNode[] = [];
        if (node.children) {
          nested.push(...node.children);
        }
        for (const item of node.content ?? []) {
          if (item.type === 'section') {
            nested.push(item.section);
          }
        }
        walk(nested, [...path, title]);
      }
    };
    walk(block.items, []);
  });
  return options;
};

/** Редактор списка блоков одного модального окна. */
export const BlockEditor = ({
  blocks,
  onChange,
}: {
  blocks: ModalBlock[];
  onChange: (blocks: ModalBlock[]) => void;
}) => {
  // Свёрнутые блоки держат список компактным: разворачивается только нужный.
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggle = (index: number) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= blocks.length) {
      return;
    }
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
    // Раскрытие следует за блоком при перемещении.
    setExpanded((current) => {
      const hasIndex = current.has(index);
      const hasTarget = current.has(target);
      if (hasIndex === hasTarget) {
        return current;
      }
      const set = new Set(current);
      if (hasTarget) {
        set.add(index);
      } else {
        set.delete(index);
      }
      if (hasIndex) {
        set.add(target);
      } else {
        set.delete(target);
      }
      return set;
    });
  };

  const duplicate = (index: number) => {
    const block = blocks[index];
    onChange([
      ...blocks.slice(0, index + 1),
      JSON.parse(JSON.stringify(block)) as ModalBlock,
      ...blocks.slice(index + 1),
    ]);
    setExpanded((current) => {
      const set = new Set<number>();
      current.forEach((i) => set.add(i > index ? i + 1 : i));
      set.add(index + 1);
      return set;
    });
  };

  const removeBlock = (index: number) => {
    onChange(blocks.filter((_, i) => i !== index));
    setExpanded((current) => {
      const set = new Set<number>();
      current.forEach((i) => {
        if (i < index) {
          set.add(i);
        } else if (i > index) {
          set.add(i - 1);
        }
      });
      return set;
    });
  };

  const addBlock = (type: ModalBlock['type']) => {
    onChange([...blocks, createBlock(type)]);
    setExpanded((current) => new Set(current).add(blocks.length));
  };

  /** Раскладывает все существующие кнопки в две колонки или по одной. */
  const setAllButtonColumns = (columns: 1 | 2 | undefined) => {
    onChange(
      blocks.map((block) =>
        block.type === 'button' ? { ...block, columns } : block,
      ),
    );
  };

  /** Все разделы во всех блоках — для переноса блока в раздел другого блока. */
  const sectionOptions = collectBlockSectionOptions(blocks);

  /**
   * Переносит весь блок разделов `sourceIndex` внутрь раздела с id
   * `targetSectionId` другого блока: разделы источника становятся
   * подразделами выбранного раздела, а сам блок исчезает из списка.
   */
  const nestBlockInto = (sourceIndex: number, targetSectionId: string) => {
    const source = blocks[sourceIndex];
    if (source.type !== 'sections' || source.items.length === 0) {
      return;
    }

    // Ищем блок, которому принадлежит выбранный раздел-родитель.
    let targetIndex = -1;
    for (let i = 0; i < blocks.length; i += 1) {
      const candidate = blocks[i];
      if (
        i !== sourceIndex &&
        candidate.type === 'sections' &&
        findSection(candidate.items, targetSectionId)
      ) {
        targetIndex = i;
        break;
      }
    }
    if (targetIndex === -1) {
      return;
    }

    const target = blocks[targetIndex];
    if (target.type !== 'sections') {
      return;
    }

    // Каждый раздел переносимого блока вкладываем в выбранный раздел.
    let items = target.items;
    for (const node of source.items) {
      items = insertSectionInto(items, targetSectionId, node);
    }

    onChange(
      blocks
        .map((entry, i) => (i === targetIndex ? { ...target, items } : entry))
        .filter((_, i) => i !== sourceIndex),
    );

    // Раскрытие следует за блоками после удаления источника.
    setExpanded((current) => {
      const set = new Set<number>();
      current.forEach((i) => {
        if (i === sourceIndex) {
          return;
        }
        set.add(i > sourceIndex ? i - 1 : i);
      });
      set.add(targetIndex > sourceIndex ? targetIndex - 1 : targetIndex);
      return set;
    });
  };

  return (
    <div className="admin-blocks">
      <div className="admin-blocks__bar">
        <span className="admin-hint">
          Разверните только те блоки, которые нужно отредактировать — так список
          не придётся листать целиком.
        </span>
        <div className="admin-blocks__bar-buttons">
          <button
            type="button"
            className="admin-btn admin-btn--ghost admin-btn--small"
            onClick={() => setExpanded(new Set(blocks.map((_, i) => i)))}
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
          {blocks.filter((block) => block.type === 'button').length >= 2 ? (
            <>
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() => setAllButtonColumns(2)}
              >
                Кнопки в 2 столбца
              </button>
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-btn--small"
                onClick={() => setAllButtonColumns(undefined)}
              >
                Кнопки по одной
              </button>
            </>
          ) : null}
        </div>
      </div>

      {blocks.map((block, index) => {
        const isExpanded = expanded.has(index);
        // Разделы всех остальных блоков — возможные родители для этого блока.
        const nestOptions = sectionOptions.filter(
          (option) => option.blockIndex !== index,
        );
        return (
          <div key={index} className="admin-block">
            <div className="admin-block__head">
              <div className="admin-block__head-left">
                <button
                  type="button"
                  className="admin-collapse-toggle"
                  onClick={() => toggle(index)}
                  title={isExpanded ? 'Свернуть блок' : 'Развернуть блок'}
                  aria-expanded={isExpanded}
                >
                  {isExpanded ? '▾' : '▸'}
                </button>
                <span className="admin-block__title">
                  {index + 1}. {BLOCK_LABELS[block.type]}
                </span>
              </div>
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
                  onClick={() => duplicate(index)}
                  title="Дублировать"
                >
                  ⧉
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn--ghost admin-btn--small"
                  onClick={() => removeBlock(index)}
                  title="Удалить"
                >
                  ✕
                </button>
              </div>
            </div>
            {isExpanded ? (
              <div className="admin-block__body">
                {block.type === 'sections' && nestOptions.length > 0 ? (
                  <div className="admin-field">
                    <span className="admin-field__label">
                      Сделать этот блок подразделом другого
                    </span>
                    <select
                      className="admin-select"
                      value=""
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value) {
                          nestBlockInto(index, value);
                        }
                      }}
                    >
                      <option value="">Выберите раздел другого блока…</option>
                      {nestOptions.map((option) => (
                        <option key={option.sectionId} value={option.sectionId}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <span className="admin-field__hint">
                      Все разделы этого блока переедут внутрь выбранного раздела
                      другого блока как подразделы, а сам блок исчезнет из
                      списка.
                    </span>
                  </div>
                ) : null}
                <BlockFields
                  block={block}
                  onChange={(next) =>
                    onChange(
                      blocks.map((entry, i) => (i === index ? next : entry)),
                    )
                  }
                />
              </div>
            ) : null}
          </div>
        );
      })}

      <div className="admin-add">
        <span className="admin-add__title">Добавить блок:</span>
        <div className="admin-add__buttons">
          {BLOCK_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              className="admin-btn admin-btn--small"
              onClick={() => addBlock(type)}
            >
              + {BLOCK_LABELS[type]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
