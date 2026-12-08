'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');

const run = promisify(execFile);
const today = () => new Date().toISOString().slice(0, 10);

const chatUrl = (origin, id) => `${origin}/server/${Buffer.from(origin).toString('base64url')}/session/${id}`;

/**
 * Открывает чат одной кнопкой: сам получает одноразовую ссылку OpenCode и вход по ней.
 * Cookie действует на все порты одного адреса, поэтому её можно выдать со страницы съёмки.
 */
function createChat({ dataDir, projectDir, origin }, opencode = async args => (await run('opencode', args, { timeout: 60000 })).stdout) {
  const file = path.join(dataDir, 'chat.json');

  // Один чат на день: можно вернуться к съёмке и не потерять разговор.
  async function session() {
    const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    if (saved.day === today()) return saved.id;
    const data = JSON.stringify({ title: `Запчасти ${today()}`, location: { directory: projectDir } });
    const { id } = JSON.parse(await opencode(['api', 'post', '/api/session', '--data', data])).data;
    fs.writeFileSync(file, JSON.stringify({ day: today(), id }));
    return id;
  }

  return async function open(request = fetch) {
    const id = await session();
    const link = (await opencode(['pair'])).match(/http:\/\/127\.0\.0\.1:\d+\/auth\/connect\/[\w-]+/);
    if (!link) throw new Error('OpenCode не дал ссылку для входа');
    const response = await request(link[0], { redirect: 'manual', headers: { accept: 'text/html' } });
    const cookie = response.headers.get('set-cookie');
    if (!cookie) throw new Error('OpenCode не выполнил вход');
    return { cookie, location: chatUrl(origin, id) };
  };
}

module.exports = { chatUrl, createChat };
