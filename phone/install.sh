#!/data/data/com.termux/files/usr/bin/bash
# Установка помощника на Android. Запускать в Termux. Повторный запуск обновляет программу и не трогает учёт.
set -euo pipefail

archive="${ZAPCHASTI_ARCHIVE:-https://codeload.github.com/yaskazeko/zapchasti-agent/tar.gz/refs/heads/main}"
[ -n "${PREFIX:-}" ] && command -v pkg >/dev/null || { echo "Эту команду нужно запускать в приложении Termux."; exit 1; }

echo "Устанавливаю. Это займёт 10-30 минут, экран не выключайте."
termux-wake-lock 2>/dev/null || true
pkg update -y
DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confold full-upgrade
pkg install -y proot-distro curl

proot-distro login ubuntu -- true >/dev/null 2>&1 || proot-distro install ubuntu

# Сначала скачиваем целиком: обрыв связи не оставит половину программы.
curl -fL --retry 3 -o "$HOME/zapchasti.tar.gz" "$archive"
proot-distro login ubuntu -- bash -c 'rm -rf /root/bamper-parts.new && mkdir /root/bamper-parts.new && tar -xz --strip-components=1 -C /root/bamper-parts.new && rm -rf /root/bamper-parts && mv /root/bamper-parts.new /root/bamper-parts' < "$HOME/zapchasti.tar.gz"
rm "$HOME/zapchasti.tar.gz"
proot-distro login ubuntu -- bash /root/bamper-parts/phone/setup.sh

# Помощник запускается сам, когда открывают Termux. Во втором окне не запускается повторно.
cat > "$HOME/.zapchasti-start" <<'START'
if ! curl -s -m 2 -o /dev/null http://127.0.0.1:14380/; then
  termux-wake-lock 2>/dev/null || true
  proot-distro login ubuntu -- bash /root/bamper-parts/phone/start.sh
fi
START
touch "$HOME/.bashrc"
grep -q zapchasti-start "$HOME/.bashrc" || echo '. "$HOME/.zapchasti-start"' >> "$HOME/.bashrc"

echo
echo "ГОТОВО. Закройте Termux (команда exit) и откройте снова."
