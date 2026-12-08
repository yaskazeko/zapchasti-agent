'use strict';

// Страница съёмки для браузера телефона. Доступна только на самом телефоне, в тесте ещё и через Tailscale.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const MAX_BYTES = 20 * 1024 * 1024;
const PAGE = path.join(__dirname, 'camera.html');

function createCamera({ photosDir, exportDir, openChat }) {
  const csvFiles = () => fs.readdirSync(exportDir).filter(name => /^bamper(-[\w-]+)?\.csv$/.test(name));

  function reply(res, status, body, type = 'application/json; charset=utf-8') {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
  }

  async function savePhoto(req, res) {
    // Этот тип не даёт чужому сайту отправить сюда файл без разрешения браузера.
    if (req.headers['content-type'] !== 'image/jpeg') return reply(res, 415, { error: 'Нужен JPEG' });
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BYTES) return reply(res, 413, { error: 'Фото слишком большое' });
      chunks.push(chunk);
    }
    const photo = Buffer.concat(chunks);
    if (photo.length < 3 || photo.readUIntBE(0, 3) !== 0xffd8ff) return reply(res, 415, { error: 'Нужен JPEG' });
    const name = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
    // Сначала имя с точкой: агент такие файлы пропускает и не возьмёт половину фото.
    fs.writeFileSync(path.join(photosDir, `.${name}`), photo);
    fs.renameSync(path.join(photosDir, `.${name}`), path.join(photosDir, name));
    return reply(res, 201, { name });
  }

  async function handle(req, res) {
    const url = req.url.split('?')[0];
    if (req.method === 'POST' && url === '/photo') return savePhoto(req, res);
    if (req.method !== 'GET') return reply(res, 405, { error: 'Не поддерживается' });
    if (url === '/') return reply(res, 200, fs.readFileSync(PAGE), 'text/html; charset=utf-8');
    if (url === '/chat' && openChat) {
      const { cookie, location } = await openChat();
      res.writeHead(302, { location, 'set-cookie': cookie, 'cache-control': 'no-store' });
      return res.end();
    }
    if (url === '/files') return reply(res, 200, csvFiles());
    const name = csvFiles().find(file => url === `/files/${file}`);
    if (name) return reply(res, 200, fs.readFileSync(path.join(exportDir, name)), 'text/csv; charset=utf-8');
    return reply(res, 404, { error: 'Не найдено' });
  }

  return http.createServer((req, res) => handle(req, res).catch(error => {
    console.error('[camera]', error.message);
    if (!res.headersSent) reply(res, 500, { error: 'Не получилось. Попробуйте ещё раз' });
  }));
}

module.exports = { createCamera };
