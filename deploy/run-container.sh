#!/usr/bin/env sh
# ============================================================================
#  Безопасный перезапуск контейнера с ПОСТОЯННЫМ томом данных.
#
#  Зачем: если запускать `docker run` без `-v`, Docker из-за `VOLUME` в
#  Dockerfile создаёт АНОНИМНЫЙ том. При `docker rm` контейнера такой том
#  остаётся «висячим», а новый контейнер получает пустой — правки админки
#  «сбрасываются». Этот скрипт всегда монтирует именованный том.
#
#  Использование (на сервере, из папки проекта):
#    chmod +x deploy/run-container.sh
#    sudo IMAGE=quidditch-schoolmenu ./deploy/run-container.sh
#
#  Переменные (все необязательные):
#    IMAGE            — имя образа (по умолчанию quidditch-schoolmenu)
#    CONTAINER_NAME   — имя контейнера (по умолчанию quidditch-schoolmenu)
#    PORT             — порт внутри контейнера (по умолчанию 8088)
#    DATA_VOLUME      — имя тома с данными (по умолчанию schoolmenu-data)
#    DATABASE_URL     — строка подключения PostgreSQL (можно пустую)
#    DATA_DIR_HOST    — если задана, вместо тома монтируется папка хоста
#                       (например /opt/schoolmenu/data — удобно для бэкапов)
# ============================================================================
set -eu

IMAGE="${IMAGE:-quidditch-schoolmenu}"
CONTAINER_NAME="${CONTAINER_NAME:-quidditch-schoolmenu}"
PORT="${PORT:-8088}"
DATA_VOLUME="${DATA_VOLUME:-schoolmenu-data}"
DATABASE_URL="${DATABASE_URL:-}"
DATA_DIR_HOST="${DATA_DIR_HOST:-}"

if [ -n "$DATA_DIR_HOST" ]; then
  mkdir -p "$DATA_DIR_HOST"
  VOLUME_ARGS="-v ${DATA_DIR_HOST}:/app/data"
  STORAGE_LABEL="папка хоста ${DATA_DIR_HOST}"
else
  VOLUME_ARGS="-v ${DATA_VOLUME}:/app/data"
  STORAGE_LABEL="том ${DATA_VOLUME}"
fi

# `docker rm` БЕЗ `-v`: анонимные тома старых контейнеров сохраняются.
# Если данные когда-то потерялись, их можно достать из такого тома
# (см. deploy/find-lost-data.sh).
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

# shellcheck disable=SC2086
docker run -d \
  --restart=always \
  --name "$CONTAINER_NAME" \
  --network=host \
  -e PORT="$PORT" \
  -e DATABASE_URL="$DATABASE_URL" \
  $VOLUME_ARGS \
  "$IMAGE"

echo "Контейнер ${CONTAINER_NAME} запущен (порт ${PORT})."
echo "Данные: ${STORAGE_LABEL} -> /app/data"
echo
echo "Проверка API:"
echo "  curl -s http://127.0.0.1:${PORT}/schoolmenu/api/content | head -c 300"
echo "В ответе должно быть \"storage\":\"postgres\" или \"file\","
echo "а \"persistent\":true — значит правки переживут пересоздание контейнера."
