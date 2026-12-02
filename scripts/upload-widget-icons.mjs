#!/usr/bin/env node
/**
 * Загружает картинки плиток в коллекцию изображений сообщества
 * и записывает их идентификаторы в `src/data/widgetIcons.json`.
 *
 * Зачем: виджет сообщества VK принимает картинку только как `icon_id` —
 * идентификатор изображения 160×240 px из коллекции (загружать нужно
 * в тройном размере, 480×720 px). URL и SVG VK не принимает.
 *
 * Запуск (нужен ключ сообщества с правом `app_widget`):
 *
 *   PowerShell:
 *     $env:VK_GROUP_TOKEN="vk1.a...."; npm run widget:icons
 *   cmd.exe:
 *     set VK_GROUP_TOKEN=vk1.a.... && npm run widget:icons
 *   bash:
 *     VK_GROUP_TOKEN=vk1.a.... npm run widget:icons
 *
 * Ключ сообщества можно получить в настройках сообщества:
 * «Управление» → «Работа с API» → «Ключи доступа» → создать ключ с правом
 * «Управление виджетами сообщества» (app_widget).
 *
 * После загрузки пересоберите приложение (`npm run build`) и переустановите
 * виджет в сообществе — VK не обновляет `code` существующего виджета сам.
 *
 * ВАЖНО: `icon_id` из коллекции сообщества работает только в том сообществе,
 * которому принадлежит ключ (его id — префикс до `_`). Для другого сообщества
 * запустите скрипт с его ключом: приложение само подставит идентификаторы
 * только совпадающего сообщества, а для остальных загрузит картинки заново.
 *
 * @see https://dev.vk.com/ru/api/community-apps-widgets/getting-started
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ICONS_OUTPUT = path.join(ROOT, 'src', 'data', 'widgetIcons.json');

const API_URL = 'https://api.vk.com/method';
const API_VERSION = '5.199';

/** Итоговый размер картинки в виджете. */
const TILE_WIDTH = 160;
const TILE_HEIGHT = 240;
/** VK требует загружать изображение в тройном размере. */
const SCALE = 3;

/**
 * Пункты меню и их иллюстрации.
 * `id` должен совпадать с `id` плитки в `src/data/menu.ts`,
 * `accent` — с её полем `accent` (цвет фона под иллюстрацией).
 * `fit: 'cover'` — для иллюстраций «во весь кадр» (фон заливает всю карточку),
 * `contain` (по умолчанию) — картинка вписывается в карточку с полями цвета `accent`.
 */
const ICONS = [
  { id: 'info', file: 'info1.png', accent: '#10151B', fit: 'cover' },
  { id: 'distribution', file: 'hat1.png', accent: '#20232B', fit: 'cover' },
  { id: 'stick', file: 'wand1.png', accent: '#1D1C1B', fit: 'cover' },
  { id: 'administration', file: 'admin1.png', accent: '#242237', fit: 'cover' },
  { id: 'pridira', file: 'quibbler1.png', accent: '#571A19', fit: 'cover' },
];

const token = process.env.VK_GROUP_TOKEN?.trim();

if (!token) {
  console.error(
    [
      'Не задан ключ доступа сообщества.',
      '',
      'Укажите его в переменной окружения VK_GROUP_TOKEN:',
      '  PowerShell:  $env:VK_GROUP_TOKEN="vk1.a...."; npm run widget:icons',
      '  cmd.exe:     set VK_GROUP_TOKEN=vk1.a.... && npm run widget:icons',
      '  bash:        VK_GROUP_TOKEN=vk1.a.... npm run widget:icons',
    ].join('\n'),
  );
  process.exit(1);
}

/** Подсказки для типичных ошибок авторизации ключом сообщества. */
const TOKEN_HINTS = {
  5: 'Ключ недействителен или истёк. Создайте новый ключ сообщества.',
  15: 'Нет доступа: ключ должен быть создан в этом сообществе с правом app_widget.',
  27: [
    'Сообщество отозвало доступ для этого ключа (ключ удалён, истёк или выпущен',
    'для другого сообщества). Создайте новый ключ: «Управление» → «Работа с API» →',
    '«Ключи доступа» → создать с правом «Управление виджетами сообщества» (app_widget).',
  ].join('\n'),
};

/**
 * Достаёт id приложения из ссылки загрузки: VK кладёт его в JWT-параметр
 * `token`. Нужен, чтобы записать в `widgetIcons.json`, каким приложением
 * загружены картинки: `icon_id` одного приложения не работает в виджете
 * другого.
 */
const readAppIdFromUploadUrl = (uploadUrl) => {
  try {
    const token = new URL(uploadUrl).searchParams.get('token');
    const payload = token?.split('.')[1];
    if (!payload) {
      return null;
    }
    const json = Buffer.from(
      payload.replace(/-/g, '+').replace(/_/g, '/'),
      'base64',
    ).toString('utf8');
    const appId = Number(JSON.parse(json).vk_app_id);
    return Number.isInteger(appId) && appId > 0 ? appId : null;
  } catch {
    return null;
  }
};

/** Вызов метода VK API ключом сообщества. */
const callApi = async (method, params) => {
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
    throw new Error(`${method}: ${message} (код ${code})${hint ? `\n${hint}` : ''}`);
  }

  return payload.response;
};

/**
 * Рисует SVG в PNG нужного размера: иллюстрация вписывается в карточку
 * 480×720, свободное место заливается цветом плитки.
 */
const renderIcon = async ({ file, accent, fit = 'contain' }) => {
  const svg = await readFile(path.join(ROOT, 'src', 'assets', file));

  return sharp(svg, { density: 300 })
    .resize(TILE_WIDTH * SCALE, TILE_HEIGHT * SCALE, {
      fit,
      background: accent,
    })
    .png()
    .toBuffer();
};

/** Загружает PNG на сервер VK и сохраняет его в коллекцию сообщества. */
const uploadIcon = async (png, fileName) => {
  const { upload_url: uploadUrl } = await callApi(
    'appWidgets.getGroupImageUploadServer',
    { image_type: `${TILE_WIDTH}x${TILE_HEIGHT}` },
  );
  const appId = readAppIdFromUploadUrl(uploadUrl);

  const form = new FormData();
  form.append('file', new Blob([png], { type: 'image/png' }), fileName);

  const uploadResponse = await fetch(uploadUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const uploadText = await uploadResponse.text();

  let uploadResult;
  try {
    uploadResult = JSON.parse(uploadText);
  } catch {
    throw new Error(`Сервер загрузки вернул не JSON: ${uploadText.slice(0, 200)}`);
  }

  if (!uploadResponse.ok) {
    throw new Error(`Загрузка не удалась: ${uploadText.slice(0, 200)}`);
  }

  const saved = await callApi('appWidgets.saveGroupImage', {
    image: Buffer.from(JSON.stringify(uploadResult)).toString('base64'),
  });

  return { id: saved.id, appId };
};

const main = async () => {
  const iconIds = {};
  let appId = null;

  for (const icon of ICONS) {
    process.stdout.write(`→ ${icon.id} (${icon.file})… `);

    try {
      const png = await renderIcon(icon);
      const uploaded = await uploadIcon(png, `${icon.id}.png`);
      iconIds[icon.id] = uploaded.id;
      appId = appId ?? uploaded.appId;
      console.log(uploaded.id);
    } catch (error) {
      console.log('ошибка');
      throw error;
    }
  }

  // Новый формат: id приложения + картинки. Так приложение отличает свои
  // `icon_id` от чужих и не подставляет картинки другого приложения.
  const output = appId ? { appId, icons: iconIds } : iconIds;
  await writeFile(ICONS_OUTPUT, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

  console.log(`\nГотово. Идентификаторы записаны в ${path.relative(ROOT, ICONS_OUTPUT)}:`);
  console.log(JSON.stringify(output, null, 2));
  console.log('\nДальше: npm run build → переустановить виджет в сообществе.');
};

main().catch((error) => {
  console.error(`\n${error.message}`);
  // Не process.exit(): он обрывает незакрытые сокеты и на Windows роняет libuv
  // с «Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)».
  process.exitCode = 1;
});
