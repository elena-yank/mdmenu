import { useSyncExternalStore } from 'react';
import { MENU_ITEMS, isModalItem } from './menu';
import type {
  Attachment,
  ModalBlock,
  ModalMenuItem,
  SectionContent,
  SectionNode,
} from './menu';

/**
 * Окна, содержимое которых можно редактировать в админке.
 * Здесь перечислены ВСЕ разделы меню: у каждого своя редактируемая страница.
 */
export type EditableModalId =
  | 'info'
  | 'news'
  | 'locations'
  | 'lists'
  | 'characters';

/** Содержимое одного модального окна. */
export interface ModalContent {
  modalTitle: string;
  closeLabel?: string;
  blocks: ModalBlock[];
}

export type ContentMap = Record<EditableModalId, ModalContent>;

export const EDITABLE_MODAL_IDS: EditableModalId[] = [
  'info',
  'news',
  'locations',
  'lists',
  'characters',
];

export const MODAL_LABELS: Record<EditableModalId, string> = {
  info: 'Информация',
  news: 'Новости',
  locations: 'Локации',
  lists: 'Реестры',
  characters: 'Персонажи',
};

/**
 * Прежние названия страниц → новые. Нужны, чтобы уже опубликованные
 * заголовки окон переименовывались автоматически, но заданные вручную
 * администратором названия не затрагивались.
 */
const MODAL_TITLE_RENAMES: Partial<Record<EditableModalId, Record<string, string>>> = {
  news: { Распределение: 'Новости', Учебники: 'Новости' },
  locations: { 'Получить палочку': 'Локации' },
  lists: { Администрация: 'Реестры', Новости: 'Реестры' },
  characters: { Придира: 'Персонажи' },
};

/**
 * Прежние id страниц → новые (список fallback-ключей, от свежего к старому).
 * Нужны, чтобы уже сохранённое содержимое (в localStorage и на сервере)
 * не потерялось после переименования id.
 */
const LEGACY_MODAL_IDS: Partial<Record<EditableModalId, string[]>> = {
  news: ['books', 'distribution'],
  lists: ['administration'],
  locations: ['stick'],
  characters: ['pridira'],
};

/** Ключ в localStorage, под которым лежат правки. */
const STORAGE_KEY = 'schoolmenu:content:v1';

const isEditableId = (id: string): id is EditableModalId =>
  (EDITABLE_MODAL_IDS as string[]).includes(id);

const deepClone = <T>(value: T): T =>
  typeof structuredClone === 'function'
    ? structuredClone(value)
    : (JSON.parse(JSON.stringify(value)) as T);

const findModal = (id: EditableModalId): ModalMenuItem | undefined => {
  const item = MENU_ITEMS.find((entry) => entry.id === id);
  return item && isModalItem(item) ? item : undefined;
};

/**
 * Делит «прикреплённые файлы» на настоящие файлы (со ссылкой) и пункты,
 * у которых адреса нет. Вторые раньше ошибочно появлялись из обычных
 * списков и превращались в ссылки на текущую страницу.
 */
const splitAttachments = (
  items: Attachment[],
): { keep: Attachment[]; names: string[] } => {
  const keep: Attachment[] = [];
  const names: string[] = [];
  for (const file of items) {
    const name = (file.name ?? '').trim();
    const url = (file.url ?? '').trim();
    if (!url && name) {
      names.push(name);
    } else if (name || url) {
      keep.push(file);
    }
  }
  return { keep, names };
};

/**
 * Чинит старые сохранённые данные внутри раздела и приводит их к единому
 * упорядоченному списку `content`. Раньше текст, картинки, таблицы,
 * подразделы и файлы лежали в отдельных массивах и выводились в жёстком
 * порядке — после подраздела нельзя было ничего добавить. Теперь всё это
 * элементы одного списка, поэтому порядок полностью свободный.
 */
const migrateSection = (node: SectionNode): SectionNode => {
  const next: SectionNode = { ...node };

  const content: SectionContent[] = [];
  if (node.content) {
    for (const item of node.content) {
      if (item.type === 'section') {
        content.push({
          type: 'section',
          section: migrateSection(item.section),
        });
      } else {
        content.push(item);
      }
    }
  }

  // Старый текст — только если в `content` ничего не было.
  if (content.length === 0 && node.text) {
    content.push({
      type: 'text',
      text: node.text,
      ...(node.textHtml ? { html: node.textHtml } : {}),
    });
  }

  if (node.images) {
    for (const image of node.images) {
      content.push({ type: 'image', ...image });
    }
  }

  if (node.rows && node.rows.length > 0) {
    content.push({ type: 'table', rows: node.rows });
  }

  if (node.children) {
    for (const child of node.children) {
      content.push({ type: 'section', section: migrateSection(child) });
    }
  }

  if (node.attachments && node.attachments.length > 0) {
    const { keep, names } = splitAttachments(node.attachments);
    if (keep.length > 0) {
      content.push({ type: 'attachments', items: keep });
    }
    if (names.length > 0) {
      // Пункты без ссылки не выбрасываем: показываем их обычным списком.
      content.push({ type: 'list', items: names });
    }
  }

  next.content = content.length > 0 ? content : undefined;
  next.text = undefined;
  next.textHtml = undefined;
  next.images = undefined;
  next.rows = undefined;
  next.children = undefined;
  next.attachments = undefined;
  return next;
};

/** Применяет миграцию к блокy «Разделы» и вложенным подразделам. */
const migrateBlock = (block: ModalBlock): ModalBlock[] => {
  if (block.type === 'sections') {
    return [{ ...block, items: block.items.map(migrateSection) }];
  }
  if (block.type === 'attachments') {
    const { keep, names } = splitAttachments(block.items);
    const result: ModalBlock[] = [];
    if (keep.length > 0) {
      result.push({ ...block, items: keep });
    }
    if (names.length > 0) {
      result.push({
        type: 'list',
        items: names,
        ...(block.style ? { style: block.style } : {}),
      });
    }
    return result;
  }
  return [block];
};

/** Содержимое по умолчанию — то, что описано в `src/data/menu.ts`. */
export const buildDefaultContent = (): ContentMap => {
  const result = {} as ContentMap;
  for (const id of EDITABLE_MODAL_IDS) {
    const item = findModal(id);
    result[id] = {
      modalTitle: item?.modalTitle ?? MODAL_LABELS[id],
      closeLabel: item?.closeLabel,
      blocks: deepClone(item?.blocks ?? []),
    };
  }
  return result;
};

/** Приводит произвольные данные (например, из импортированного JSON) к ContentMap. */
export const normalizeContent = (raw: unknown): ContentMap => {
  const defaults = buildDefaultContent();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const source = raw as Record<string, unknown>;
  const result = {} as ContentMap;

  for (const id of EDITABLE_MODAL_IDS) {
    let value = source[id];
    if (value === undefined) {
      for (const legacyId of LEGACY_MODAL_IDS[id] ?? []) {
        if (source[legacyId] !== undefined) {
          value = source[legacyId];
          break;
        }
      }
    }
    if (value && typeof value === 'object') {
      const entry = value as Partial<ModalContent>;
      result[id] = {
        modalTitle:
          typeof entry.modalTitle === 'string'
            ? entry.modalTitle
            : defaults[id].modalTitle,
        // Если в сохранённом содержимом подписи нет, берём её из `menu.ts`.
        closeLabel:
          typeof entry.closeLabel === 'string'
            ? entry.closeLabel
            : defaults[id].closeLabel,
        blocks: (
          Array.isArray(entry.blocks)
            ? deepClone(entry.blocks)
            : defaults[id].blocks
        ).flatMap(migrateBlock),
      };
    } else {
      result[id] = defaults[id];
    }

    // Миграция названий страниц (например, «Администрация» → «Новости»).
    // Старое сохранённое название меняем на новое, остальные заголовки,
    // которые администратор задал сам, не трогаем.
    const renamed = MODAL_TITLE_RENAMES[id]?.[result[id].modalTitle];
    if (renamed) {
      result[id].modalTitle = renamed;
    }
  }

  return result;
};

const readStorage = (): ContentMap => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return buildDefaultContent();
    }
    return normalizeContent(JSON.parse(raw));
  } catch {
    return buildDefaultContent();
  }
};

let current: ContentMap = readStorage();
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

export const subscribeContent = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Текущее опубликованное содержимое (стабильная ссылка до сохранения). */
export const getContentSnapshot = (): ContentMap => current;

/** Сохраняет содержимое в localStorage и оповещает подписчиков. */
export const saveContent = (
  next: ContentMap,
): { ok: boolean; error?: string } => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `Не удалось сохранить: ${error.message}`
          : 'Не удалось сохранить: хранилище браузера переполнено.',
    };
  }
  current = normalizeContent(next);
  emit();
  return { ok: true };
};

/**
 * Применяет содержимое, полученное с сервера: обновляет состояние и
 * локальный кеш. Если сервер недоступен при следующем запуске, приложение
 * покажет последнюю известную версию, а не значения из `menu.ts`.
 */
export const applyContent = (next: unknown): ContentMap => {
  const normalized = normalizeContent(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Кеш не критичен — продолжаем с данными в памяти.
  }
  current = normalized;
  emit();
  return current;
};

/** Сбрасывает правки и возвращает содержимое из `menu.ts`. */
export const resetContent = (): ContentMap => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage может быть недоступен — просто вернём значения по умолчанию.
  }
  current = buildDefaultContent();
  emit();
  return current;
};

/** Хук для React-компонентов: всегда отдаёт актуальное содержимое. */
export const useContent = (): ContentMap =>
  useSyncExternalStore(subscribeContent, getContentSnapshot, getContentSnapshot);

/**
 * Содержимое окна по id с учётом правок; для нередактируемых — из `menu.ts`.
 * `map` можно передать из React-хука, чтобы не зависеть от порядка обновлений.
 */
export const getModalContent = (
  item: ModalMenuItem,
  map: ContentMap = current,
): ModalContent => {
  if (isEditableId(item.id)) {
    return map[item.id];
  }
  return {
    modalTitle: item.modalTitle,
    closeLabel: item.closeLabel,
    blocks: item.blocks,
  };
};

/** Сериализует содержимое для скачивания. */
export const serializeContent = (map: ContentMap): string =>
  JSON.stringify(map, null, 2);

/** Разбирает JSON из файла импорта. Бросает ошибку при некорректном JSON. */
export const parseContent = (text: string): ContentMap =>
  normalizeContent(JSON.parse(text));
