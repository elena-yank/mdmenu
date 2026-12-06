import { useSyncExternalStore } from 'react';
import { MENU_ITEMS } from './menu';
import type { MenuItem } from './menu';

/** Плитки, у которых можно менять ссылку из редактора. */
export type EditableTileId = 'news' | 'locations';

export const EDITABLE_TILE_IDS: EditableTileId[] = ['news', 'locations'];

export const TILE_LABELS: Record<EditableTileId, string> = {
  news: 'Новости',
  locations: 'Локации',
};

/** Прежние id плиток → новые (список fallback-ключей): ссылки не теряются. */
const LEGACY_TILE_IDS: Partial<Record<EditableTileId, string[]>> = {
  news: ['books', 'distribution'],
  locations: ['stick'],
};

export interface TileLink {
  /** Ссылка, по которой открывается плитка. */
  url: string;
  /** id мини-приложения — только для плитки «Локации». */
  appId?: number;
}

export type TileLinksMap = Record<EditableTileId, TileLink>;

/** Ключ в localStorage, под которым лежат правки ссылок. */
const STORAGE_KEY = 'schoolmenu:links:v1';

export const isEditableTileId = (id: string): id is EditableTileId =>
  (EDITABLE_TILE_IDS as string[]).includes(id);

const findItem = (id: EditableTileId): MenuItem | undefined =>
  MENU_ITEMS.find((item) => item.id === id);

const defaultLink = (id: EditableTileId): TileLink => {
  const item = findItem(id);
  if (!item) {
    return { url: '' };
  }
  if (item.kind === 'app') {
    return { url: item.url, appId: item.appId };
  }
  if (item.kind === 'link') {
    return { url: item.url };
  }
  return { url: '' };
};

/** Ссылки по умолчанию — из `src/data/menu.ts`. */
export const buildDefaultLinks = (): TileLinksMap => {
  const result = {} as TileLinksMap;
  for (const id of EDITABLE_TILE_IDS) {
    result[id] = defaultLink(id);
  }
  return result;
};

const toPositiveInt = (value: unknown): number | undefined => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
};

/** Приводит произвольные данные к TileLinksMap. */
export const normalizeLinks = (raw: unknown): TileLinksMap => {
  const defaults = buildDefaultLinks();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const source = raw as Record<string, unknown>;
  const result = {} as TileLinksMap;

  for (const id of EDITABLE_TILE_IDS) {
    let value = source[id];
    if (value === undefined) {
      for (const legacyId of LEGACY_TILE_IDS[id] ?? []) {
        if (source[legacyId] !== undefined) {
          value = source[legacyId];
          break;
        }
      }
    }
    if (value && typeof value === 'object') {
      const entry = value as Partial<TileLink>;
      const base = defaults[id];
      result[id] = {
        url: typeof entry.url === 'string' ? entry.url : base.url,
        ...(base.appId !== undefined
          ? { appId: toPositiveInt(entry.appId) ?? base.appId }
          : {}),
      };
    } else {
      result[id] = defaults[id];
    }
  }

  return result;
};

const readStorage = (): TileLinksMap => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return buildDefaultLinks();
    }
    return normalizeLinks(JSON.parse(raw));
  } catch {
    return buildDefaultLinks();
  }
};

let current: TileLinksMap = readStorage();
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

export const subscribeLinks = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getLinksSnapshot = (): TileLinksMap => current;

/** Ссылка плитки с учётом правок; undefined — плитка не редактируется. */
export const getTileLinkOverride = (id: string): TileLink | undefined =>
  isEditableTileId(id) ? current[id] : undefined;

export const saveLinks = (
  next: TileLinksMap,
): { ok: boolean; error?: string } => {
  const normalized = normalizeLinks(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? `Не удалось сохранить ссылки: ${error.message}`
          : 'Не удалось сохранить ссылки.',
    };
  }
  current = normalized;
  emit();
  return { ok: true };
};

/**
 * Применяет ссылки, полученные с сервера: обновляет состояние и локальный кеш.
 */
export const applyLinks = (next: unknown): TileLinksMap => {
  const normalized = normalizeLinks(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Кеш не критичен — продолжаем с данными в памяти.
  }
  current = normalized;
  emit();
  return current;
};

/** Сбрасывает ссылки к значениям из `menu.ts`. */
export const resetLinks = (): TileLinksMap => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage может быть недоступен — просто вернём значения по умолчанию.
  }
  current = buildDefaultLinks();
  emit();
  return current;
};

/** Хук для React: всегда отдаёт актуальные ссылки. */
export const useTileLinks = (): TileLinksMap =>
  useSyncExternalStore(subscribeLinks, getLinksSnapshot, getLinksSnapshot);
