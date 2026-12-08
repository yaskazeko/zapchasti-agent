#!/usr/bin/env bash
# Часть установки, которая идёт внутри Ubuntu. Запускает её install.sh.
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends ca-certificates nodejs npm imagemagick rclone
# Версия закреплена: именно с ней проверен проект.
npm install -g --no-fund --no-audit @opencode/cli@2.4.5

key_file="$HOME/.config/bamper/deepseek-key"
if [ ! -s "$key_file" ]; then
  echo
  echo "ШАГ 1 из 2. Ключ DeepSeek"
  echo "Вставьте ключ: долгое нажатие на экран, затем Paste."
  echo "Ключ на экране не появится, так и должно быть. Потом нажмите Enter."
  read -r -s key
  [ -n "$key" ] || { echo "Ключ не вставлен. Запустите установку ещё раз."; exit 1; }
  mkdir -p "$(dirname "$key_file")"
  (umask 077; printf '%s' "$key" > "$key_file")
  echo "Ключ сохранён."
fi

if ! rclone lsf gdrive: >/dev/null 2>&1; then
  echo
  echo "ШАГ 2 из 2. Google Диск"
  echo "Ниже появится ссылка http://127.0.0.1:53682/... Нажмите на неё и войдите в Google."
  echo "Когда браузер напишет Success, вернитесь сюда."
  rclone config delete gdrive >/dev/null 2>&1 || true
  # Доступ только к файлам, которые создаст сама программа.
  rclone config create gdrive drive scope drive.file >/dev/null
  rclone lsf gdrive: >/dev/null || { echo "Google Диск не подключился. Запустите установку ещё раз."; exit 1; }
  echo "Google Диск подключён."
fi
