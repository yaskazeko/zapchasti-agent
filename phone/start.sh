#!/usr/bin/env bash
# Запуск агента внутри Ubuntu на телефоне.
set -euo pipefail
cd "$(dirname "$0")/.."

DEEPSEEK_API_KEY="$(cat "$HOME/.config/bamper/deepseek-key")"
export DEEPSEEK_API_KEY CHAT_LOGIN=1

echo "Запускаю помощника, подождите..."
# Если учёта на телефоне нет, он вернётся из Google Drive. При ошибке запуск остановится.
node app.js --restore || { echo "Проверьте интернет, закройте Termux и откройте снова."; exit 1; }
opencode service stop >/dev/null 2>&1 || true
opencode service start >/dev/null
echo
echo "ПОМОЩНИК РАБОТАЕТ"
echo "Откройте: http://127.0.0.1:14380"
echo "Termux не закрывайте, просто сверните."
echo
# Когда этот скрипт завершится, Android остановит и агента.
exec node app.js
