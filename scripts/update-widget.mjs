#!/usr/bin/env node
/**
 * Принудительно обновляет уже установленный виджет сообщества.
 *
 * Зачем это нужно: VK хранит `type` и `code` виджета с момента установки и
 * сам их не меняет. Правки в приложении (например, ссылки плиток) попадают
 * в сообщество только после `appWidgets.update`. Если обновить виджет из
 * приложения на телефоне не удалось, плитки остаются со старыми ссылками —
 * на телефоне такая плитка открывается во встроенном браузере по URL сайта
 * (`https://<домен>/schoolmenu`) вместо запуска мини-приложения.
 *
 * Скрипт собирает `code` тем же кодом, что и приложение
 * ([`buildWidgetCode()`](../src/widget.ts)), и вызывает `appWidgets.update`
 * ключом сообщества — это документированный серверный способ обновления.
 *
 * Запуск (нужен ключ сообщества с правом `app_widget`):
 *
 *   PowerShell:
 *     $env:VK_GROUP_TOKEN="vk1.a...."; npm run widget:update
 *   cmd.exe:
 *     set VK_GROUP_TOKEN=vk1.a.... && npm run widget:update
 *   bash:
 *     VK_GROUP_TOKEN=vk1.a.... npm run widget:update
 *
 * Необязательные переменные:
 *   VK_APP_ID   — id мини-приложения. По умолчанию берётся из
 *                 `src/data/widgetIcons.json` (`appId`).
 *   VK_GROUP_ID — id сообщества. Нужен для ссылок в контексте сообщества
 *                 (`vk.com/app<id>_-<group>`) в десктопной версии. Если не
 *                 задан, скрипт попробует узнать его у VK, а при неудаче
 *                 соберёт виджет с прямыми ссылками (`vk.com/app<id>`) —
 *                 они работают и на телефоне, и на компьютере.
 *
 * Ключ сообщества: «Управление» → «Работа с API» → «Ключи доступа» →
 * создать ключ с правом «Управление виджетами сообщества» (app_widget).
 *
 * @see https://dev.vk.com/ru/api/community-apps-widgets/getting-started
 * @see https://dev.vk.com/ru/method/appWidgets.update
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICONS_FILE = path.join(ROOT, 'src', 'data', 'widgetIcons.json');

const API_URL = 'https://api.vk.com/method';
const API_VERSION = '5.199';

const token = process.env.VK_GROUP_TOKEN?.trim();

if (!token) {
  console.error(
    [
      'Не задан ключ доступа сообщества.',
      '',
      'Укажите его в переменной окружения VK_GROUP_TOKEN:',
      '  PowerShell:  $env:VK_GROUP_TOKEN="vk1.a...."; npm run widget:update',
      '  cmd.exe:     set VK_GROUP_TOKEN=vk1.a.... && npm run widget:update',
      '  bash:        VK_GROUP_TOKEN=vk1.a.... npm run widget:update',
      '',
      'Ключ создаётся в сообществе: «Управление» → «Работа с API» →',
      '«Ключи доступа» → право «Управление виджетами сообщества» (app_widget).',
    ].join('\n'),
  );
  process.exit(1);
}

/** Подсказки для типичных ошибок ключа сообщества. */
const TOKEN_HINTS = {
  5: 'Ключ недействителен или истёк. Создайте новый ключ сообщества.',
  15: 'Нет доступа: ключ должен быть создан в этом сообществе с правом app_widget.',
  27: [
    'Сообщество отозвало доступ для этого ключа (ключ удалён, истёк или выпущен',
    'для другого сообщества). Создайте новый ключ: «Управление» → «Работа с API» →',
    '«Ключи доступа» → право «Управление виджетами сообщества» (app_widget).',
  ].join('\n'),
};

/** Вызов метода VK API ключом сообщества. */
const callApi = async (method, params = {}) => {
  const body = new URLSearchParams({
    ...params,
    access_token: token,
    v: API_VERSION,
  });

  const response = await fetch(`${API_URL}/${method}`, { method: 'POST', body });
  const payload = await response.json();

  if (payload.error) {
    const { error_code: code, error_msg: message } = payload.error;
    const hint = TOKEN_HINTS[code];
    const extra =
      code === 12
        ? '\nVK не смог скомпилировать код виджета — проверьте `src/widget.ts`.'
        : '';
    throw new Error(
      `${method}: ${message} (код ${code})${hint ? `\n${hint}` : ''}${extra}`,
    );
  }

  return payload.response;
};

/** id приложения из `widgetIcons.json` (или null). */
const readConfiguredAppId = async () => {
  try {
    const data = JSON.parse(await readFile(ICONS_FILE, 'utf8'));
    return Number.isInteger(data.appId) && data.appId > 0 ? data.appId : null;
  } catch {
    return null;
  }
};

/** id сообщества: из окружения или у VK (ключ сообщества его знает). */
const resolveGroupId = async () => {
  const fromEnv = Number(process.env.VK_GROUP_ID);
  if (Number.isInteger(fromEnv) && fromEnv > 0) {
    return fromEnv;
  }

  try {
    const response = await callApi('groups.getById');
    const groups = Array.isArray(response) ? response : response?.groups;
    const id = Number(groups?.[0]?.id);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    // Ключ сообщества не умеет читать группы — соберём прямые ссылки.
    return null;
  }
};

/**
 * Собирает код виджета настоящим кодом приложения.
 *
 * `vite` в режиме SSR позволяет импортировать TypeScript-модуль
 * [`src/widget.ts`](../src/widget.ts) в Node: так скрипт не дублирует
 * меню, картинки и логику ссылок.
 */
const buildCode = async (appId, groupId) => {
  const server = await createServer({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.ts'),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true },
  });

  try {
    const { buildWidgetCode } = await server.ssrLoadModule('/src/widget.ts');
    return buildWidgetCode(appId, 'tiles', undefined, groupId ?? undefined);
  } finally {
    await server.close();
  }
};

const main = async () => {
  const envAppId = Number(process.env.VK_APP_ID);
  const appId =
    (Number.isInteger(envAppId) && envAppId > 0 ? envAppId : null) ??
    (await readConfiguredAppId());

  if (!appId) {
    throw new Error(
      [
        'Не удалось определить id мини-приложения.',
        'Укажите его в VK_APP_ID или заполните `appId` в src/data/widgetIcons.json',
        '(его пишет `npm run widget:icons`).',
      ].join('\n'),
    );
  }

  const groupId = await resolveGroupId();
  console.log(`Приложение: ${appId}`);
  console.log(`Сообщество: ${groupId ?? 'неизвестно (прямые ссылки)'}`);

  const code = await buildCode(appId, groupId);
  console.log(`Код виджета (${code.length} символов):`);
  console.log(code);

  await callApi('appWidgets.update', { type: 'tiles', code });

  console.log(
    [
      '',
      'Готово: виджет обновлён.',
      'VK обновляет данные виджета не чаще одного раза в 30 секунд — если',
      'старые ссылки ещё видны, подождите полминуты и обновите страницу',
      'сообщества (в мобильном клиенте — закройте и снова откройте сообщество).',
    ].join('\n'),
  );
};

main().catch((error) => {
  console.error(`\n${error.message}`);
  // Не process.exit(): он обрывает незакрытые сокеты и на Windows роняет libuv.
  process.exitCode = 1;
});
