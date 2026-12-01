#!/usr/bin/env bash
# Диагностика публикации /schoolmenu за nginx.
# Запуск на сервере из папки проекта:
#   chmod +x deploy/diagnose-schoolmenu.sh
#   ./deploy/diagnose-schoolmenu.sh
# Скрипт ничего не меняет — только печатает состояние.
set -u

echo "===== 1. nginx -t ====="
sudo nginx -t 2>&1 || true

echo
echo "===== 2. Сайты в sites-enabled ====="
ls -l /etc/nginx/sites-enabled/ 2>&1 || true

echo
echo "===== 3. Что nginx реально видит про /schoolmenu ====="
sudo nginx -T 2>/dev/null | grep -n -B3 -A25 "location /schoolmenu" || \
  echo "В итоговой конфигурации nginx НЕТ location /schoolmenu"

echo
echo "===== 4. Docker-контейнеры ====="
sudo docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' 2>&1 || true

echo
echo "===== 5. Логи контейнера quidditch-schoolmenu ====="
sudo docker logs --tail=40 quidditch-schoolmenu 2>&1 || \
  echo "Контейнер quidditch-schoolmenu не найден"

echo
echo "===== 6. Контейнер напрямую (127.0.0.1:8088) ====="
curl -sS -I --max-time 5 http://127.0.0.1:8088/schoolmenu/ 2>&1 || true

echo
echo "===== 7. Через nginx по HTTP с нужным Host ====="
curl -sS -I --max-time 5 -H 'Host: quidditch.aurorhq.ru' http://127.0.0.1/schoolmenu/ 2>&1 || true

echo
echo "===== 8. Публичный HTTPS ====="
curl -sS -I --max-time 10 https://quidditch.aurorhq.ru/schoolmenu/ 2>&1 || true

echo
echo "===== 9. Порт 8088 на хосте ====="
sudo ss -ltnp 2>/dev/null | grep -E ':8088|:80 |:443 ' || \
  sudo netstat -ltnp 2>/dev/null | grep -E ':8088|:80 |:443 ' || true
