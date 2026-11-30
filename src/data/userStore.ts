import { useSyncExternalStore } from 'react';
import type { VkUser } from '../vkBridge';

/**
 * Текущий пользователь ВКонтакте.
 *
 * `initVk()` получает его при запуске мини-приложения (см. `main.tsx`).
 * Храним отдельно от React-состояния, чтобы данные были доступны любому
 * компоненту (например, таблице рейтинга) без проброса пропсов.
 */
let currentUser: VkUser | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  listeners.forEach((listener) => listener());
};

export const setCurrentUser = (user: VkUser | null): void => {
  currentUser = user;
  emit();
};

export const getCurrentUser = (): VkUser | null => currentUser;

export const subscribeCurrentUser = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Хук для React-компонентов: текущий пользователь VK или `null`. */
export const useCurrentUser = (): VkUser | null =>
  useSyncExternalStore(subscribeCurrentUser, getCurrentUser, getCurrentUser);
