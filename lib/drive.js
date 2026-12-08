'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const { photoUrl } = require('./card');

const run = promisify(execFile);
const feedUrl = id => `https://drive.google.com/uc?export=download&id=${id}`;

function driveIdFromLink(link) {
  const match = String(link).match(/[?&]id=([\w-]+)/) || String(link).match(/\/d\/([\w-]+)/);
  if (!match) throw new Error('Google Drive не вернул ссылку на файл');
  return match[1];
}

function createDrive(remote) {
  async function rclone(args) {
    try {
      return (await run('rclone', args, { timeout: 120000 })).stdout.trim();
    } catch (error) {
      // Полный текст ошибки rclone может содержать служебные данные, наружу его не отдаём.
      const known = /didn't find section/.test(error.stderr) ? 'Google Drive не подключён' : 'Нет связи с Google Drive';
      throw Object.assign(new Error(known), { exitCode: error.code });
    }
  }
  return {
    // copyto обновляет существующий файл, поэтому ссылка на него не меняется.
    upload: (file, name) => rclone(['copyto', file, `${remote}/${name}`]),
    download: (name, file) => rclone(['copyto', `${remote}/${name}`, file]),
    link: async name => driveIdFromLink(await rclone(['link', `${remote}/${name}`])),
    async list() {
      try {
        return (await rclone(['lsf', '--files-only', remote])).split('\n').filter(Boolean);
      } catch (error) {
        if (error.exitCode === 3) return []; // папки ещё нет
        throw error;
      }
    },
    async photoOpens(id) {
      const response = await fetch(photoUrl(id), { signal: AbortSignal.timeout(30000) });
      await response.body?.cancel();
      return response.ok && (response.headers.get('content-type') || '').startsWith('image/');
    },
    async feedMatches(id, text) {
      const response = await fetch(feedUrl(id), { signal: AbortSignal.timeout(30000), cache: 'no-store' });
      return response.ok && (await response.text()) === text;
    }
  };
}

module.exports = { createDrive, driveIdFromLink, feedUrl };
