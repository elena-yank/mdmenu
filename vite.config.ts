import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VK Mini App должен открываться по HTTPS.
// Для локальной разработки удобно использовать `npm run dev -- --host`
// и туннель (ngrok / cloudpub), либо VK Tunnel.
//
// Приложение опубликовано по адресу https://quidditch.aurorhq.ru/schoolmenu,
// поэтому все ссылки на ассеты в сборке должны начинаться с /schoolmenu/.
// API содержимого живёт в `server/index.mjs` (порт 8080 по умолчанию).
// В dev/preview проксируем его, чтобы админка могла публиковать правки
// так же, как в production за внешним nginx.
const apiProxy = {
  '/schoolmenu/api': {
    target: 'http://127.0.0.1:8080',
    changeOrigin: true,
  },
};

export default defineConfig({
  base: '/schoolmenu/',
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: apiProxy,
  },
});
