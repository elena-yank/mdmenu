#!/usr/bin/env sh
# ============================================================================
#  Поиск правок админки в «брошенных» анонимных томах Docker.
#
#  Когда контейнер запускали через `docker run` без `-v`, Docker создавал
#  анонимный том для /app/data. После `docker rm` контейнера том остаётся,
#  но новый контейнер его уже не видит. Здесь мы находим такие тома и
#  показываем, что в них лежит.
#
#  Использование (на сервере, из папки проекта):
#    sudo ./deploy/find-lost-data.sh
#    sudo ./deploy/find-lost-data.sh ./restore.json   # сразу сохранить копию
#
#  Второй аргумент — куда скопировать самый свежий снимок (content.json или
#  последний файл из backups). Полученный файл затем импортируется в админке
#  кнопкой «Импорт JSON» → «Сохранить».
# ============================================================================
set -eu

OUTPUT="${1:-}"
IMAGE="${IMAGE:-quidditch-schoolmenu}"

# Проверяем, что образ есть локально (чтобы не тянуть его из сети зря).
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Образ ${IMAGE} не найден локально. Соберите его: sudo docker build -t ${IMAGE} ." >&2
  exit 1
fi

found=0

for volume in $(docker volume ls -qf dangling=true); do
  if docker run --rm --entrypoint sh -v "$volume:/data:ro" "$IMAGE" \
      -c 'test -f /data/content.json' >/dev/null 2>&1; then
    found=1
    echo "=== ${volume} ==="
    docker run --rm --entrypoint sh -v "$volume:/data:ro" "$IMAGE" -c '
      echo "--- /data ---"
      ls -la /data
      echo
      echo "--- /data/backups ---"
      ls -la /data/backups 2>/dev/null || echo "резервных копий нет"
      echo
      echo "--- размеры снимков ---"
      for file in /data/content.json /data/backups/*.json; do
        [ -f "$file" ] && echo "$(wc -c < "$file") байт  $file"
      done
    '
    echo

    if [ -n "$OUTPUT" ]; then
      # Самый свежий файл: content.json или последний бэкап.
      docker run --rm --entrypoint sh \
        -v "$volume:/data:ro" \
        -v "$(cd "$(dirname "$OUTPUT")" && pwd):/out" \
        "$IMAGE" -c '
          newest=$(ls -t /data/content.json /data/backups/*.json 2>/dev/null | head -n1)
          if [ -n "$newest" ]; then
            cp "$newest" /out/'"$(basename "$OUTPUT")"'
            echo "Скопировано: $newest"
          else
            echo "Нечего копировать." >&2
            exit 1
          fi
        '
      echo "Файл для импорта: ${OUTPUT}"
    fi
  fi
done

if [ "$found" = 0 ]; then
  echo "Томов с /app/data/content.json не найдено."
  echo "Проверьте также PostgreSQL:"
  echo "  sudo -u postgres psql -d schoolmenu -c \"select updated_at, length(content::text) from app_content;\""
fi
