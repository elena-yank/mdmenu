# ---------- 1. Сборка статики ----------
FROM node:20-alpine AS build

WORKDIR /app

# Сначала только манифесты — слой с зависимостями кешируется между сборками.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---------- 2. Сервер: статика + API содержимого ----------
# Раньше здесь был только nginx со статикой. Теперь нужен серверный API,
# иначе правки админки остаются в localStorage одного браузера и не попадают
# в приложение ВК. `server/index.mjs` использует только встроенные модули Node,
# поэтому дополнительные зависимости не нужны.
FROM node:20-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    PORT=80 \
    BASE_PATH=/schoolmenu \
    STATIC_DIR=/app/dist \
    DATA_DIR=/app/data

# Серверу нужен только пакет `pg` для PostgreSQL, но ставим все production-
# зависимости — так проще и надёжнее, чем собирать отдельный package.json.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Сборка Vite сделана с base: '/schoolmenu/' — сервер раздаёт её по этому подпути.
COPY --from=build /app/dist ./dist
COPY server ./server
COPY admin-password.json ./admin-password.json

# Опубликованное содержимое переживает перезапуск контейнера.
RUN mkdir -p /app/data
VOLUME ["/app/data"]

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null 2>&1 || exit 1

CMD ["node", "server/index.mjs"]
