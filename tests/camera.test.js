'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');
const { createCamera } = require('../camera');
const { createChat } = require('../lib/chat');

test('съёмка: принимает только JPEG, отдаёт только CSV', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-'));
  const server = createCamera({ photosDir: dir, exportDir: dir });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (type, body) => fetch(`${base}/photo`, { method: 'POST', headers: { 'content-type': type }, body });
  assert.strictEqual((await post('text/plain', 'x')).status, 415);
  assert.strictEqual((await post('image/jpeg', 'not a photo')).status, 415);
  assert.strictEqual((await post('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 1]))).status, 201);
  assert.strictEqual(fs.readdirSync(dir).length, 1);
  fs.writeFileSync(path.join(dir, 'bamper.csv'), 'a');
  fs.writeFileSync(path.join(dir, 'cards.json'), '{}');
  assert.deepStrictEqual(await (await fetch(`${base}/files`)).json(), ['bamper.csv']);
  assert.strictEqual((await fetch(`${base}/files/cards.json`)).status, 404);
  assert.strictEqual(await (await fetch(`${base}/files/bamper.csv`)).text(), 'a');
});

test('чат: один на день, вход и адрес выдаются одной кнопкой', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const calls = [];
  const opencode = async args => {
    calls.push(args[0]);
    return args[0] === 'api' ? '{"data":{"id":"ses_1"}}' : 'http://127.0.0.1:49374/auth/connect/a-b';
  };
  const open = createChat({ dataDir, projectDir: '/p', origin: 'http://127.0.0.1:49374' }, opencode);
  const request = async () => new Response(null, { headers: { 'set-cookie': 's=1' } });
  await open(request);
  const { cookie, location } = await open(request);
  assert.strictEqual(cookie, 's=1');
  assert.ok(location.endsWith('/session/ses_1'));
  assert.deepStrictEqual(calls, ['api', 'pair', 'pair']);
});
