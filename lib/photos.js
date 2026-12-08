'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const run = promisify(execFile);
const GAP_MS = 3 * 60 * 1000;
const MAX_PER_CARD = 8;

/** Снимки из папки камеры, которые ещё не попали ни в одну карточку, по времени съёмки. */
function freshPhotos(dir, cards) {
  if (!fs.existsSync(dir)) throw new Error(`Нет папки с фото: ${dir}. Перезапустите агента`);
  const used = new Set(cards.flatMap(card => [...card.photos.map(photo => photo.source), ...(card.skipped || [])]));
  return fs.readdirSync(dir)
    .filter(name => /^[^.].*\.(jpe?g|png)$/i.test(name) && !used.has(name))
    .map(name => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => a.time - b.time || a.name.localeCompare(b.name));
}

/** Делит снимки на серии: пауза больше трёх минут обычно означает другую деталь. */
function groupPhotos(photos) {
  const groups = [];
  photos.forEach((photo, index) => {
    if (index === 0 || photo.time - photos[index - 1].time > GAP_MS) groups.push([]);
    groups[groups.length - 1].push(photo);
  });
  return groups;
}

/** 1600 px, JPEG 60, без EXIF: в нём могут быть координаты съёмки. */
async function compress(source, target) {
  await run('convert', [source, '-auto-orient', '-resize', '1600x1600>', '-strip', '-quality', '60', `jpg:${target}`], { timeout: 60000 });
}

module.exports = { MAX_PER_CARD, compress, freshPhotos, groupPhotos };
