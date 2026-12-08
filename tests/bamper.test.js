'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test } = require('node:test');
const { applyFields, cleanNumber, toCsv } = require('../lib/card');
const { driveIdFromLink } = require('../lib/drive');
const { parseReading, readPhoto } = require('../lib/vision');
const { createStore } = require('../lib/store');
const { createSync, syncStatus } = require('../lib/sync');
const { createTools } = require('../lib/tools');

const FULL = { brand: 'Audi', model: 'A4', year: '2013', part: 'поддон', price: 50, numbers: ['06L 103 598 C'], description: 'целый' };

function fakeDrive() {
  const files = new Map();
  const online = () => { if (cloud.offline) throw new Error('Нет связи с Google Drive'); };
  const cloud = {
    files, offline: false, photosOpen: true,
    upload: async (file, name) => { online(); files.set(name, fs.readFileSync(file, 'utf8')); },
    download: async (name, file) => { online(); fs.writeFileSync(file, files.get(name)); },
    link: async name => { online(); return `id-${name.replace(/\W/g, '_')}`; },
    list: async () => { online(); return [...files.keys()]; },
    photoOpens: async () => cloud.photosOpen,
    feedMatches: async () => true
  };
  return cloud;
}

async function addReady({ call, shoot }, name, fields = {}) {
  shoot(name);
  const { card } = await call('take_photos');
  await call('save_card', { id: card.id, ...FULL, ...fields });
  return call('confirm_card', { id: card.id });
}

function setup(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bamper-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirs = { photosDir: path.join(root, 'inbox'), exportDir: path.join(root, 'out') };
  Object.values(dirs).forEach(dir => fs.mkdirSync(dir));
  const store = createStore(path.join(root, 'data'));
  const cloud = overrides.cloud || fakeDrive();
  const sync = createSync({ store, ...dirs, drive: cloud });
  const tools = createTools({
    store, ...dirs,
    compress: async (from, to) => fs.copyFileSync(from, to),
    readPhoto: overrides.readPhoto || (async () => ({ numbers: [], brandLogo: '', note: '' }))
  });
  const call = async (name, args = {}) => tools.find(tool => tool.name === name).run(args);
  const shoot = (name, minute = 0) => {
    const file = path.join(dirs.photosDir, name);
    fs.writeFileSync(file, name);
    const time = new Date(Date.UTC(2026, 0, 1, 10, minute));
    fs.utimesSync(file, time, time);
  };
  return { call, cloud, shoot, store, sync, ...dirs };
}

test('русские буквы в номере заменяются латинскими', () => {
  assert.strictEqual(cleanNumber('А210 880 04 29'), 'A2108800429');
  assert.throws(() => cleanNumber('06L1?3'));
});

test('период вместо года, нулевая цена и чужая валюта отклоняются', () => {
  const card = { numbers: [], photos: [] };
  for (const bad of [{ year: '2000-2005' }, { price: 0 }, { price: ' ' }, { currency: 'руб' }, { account: '../x' }, { status: 'ready' }]) {
    assert.throws(() => applyFields(card, bad), undefined, JSON.stringify(bad));
  }
});

test('CSV: кавычки, пустые поля, валюта, без BOM', () => {
  const card = { id: 'P000001', currency: 'BYN', photos: [{ file: '1' }, { file: 'x' }, { file: '2' }], ...applyFields({ numbers: [] }, { ...FULL, description: 'скол "R"; <b>цел</b>' }) };
  const [head, row] = toCsv([card], { 1: 'a', 2: 'b' }).split('\n');
  assert.ok(head.startsWith('"ID_EXT";"МАРКА";"МОДЕЛЬ";"ГОД";"ЗАПЧАСТЬ"'));
  assert.ok(row.startsWith('"P000001";"Audi";"A4";"2013";"поддон";;;'));
  assert.ok(row.includes('"06L103598C";"скол ""R""; цел";"0";"0";;"50";"BYN"'));
  assert.ok(row.endsWith('d/a=w1600,https://lh3.googleusercontent.com/d/b=w1600"'));
});

test('ответ DeepSeek: знак вопроса снимает уверенность', () => {
  const { numbers } = parseReading('```json\n{"numbers":[{"text":"06H?","kind":"part","sure":true}]}\n```');
  assert.deepStrictEqual(numbers, [{ text: '06H?', kind: 'part', sure: false }]);
  assert.throws(() => parseReading('не вижу'));
});

test('запрос к DeepSeek содержит фото, ошибка не раскрывает ключ', async t => {
  const { photosDir, shoot } = setup(t);
  shoot('a.jpg');
  const env = { DEEPSEEK_API_KEY: 'test-value' };
  let body;
  const ok = async (url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: '{"numbers":[]}' } }] }) };
  };
  await readPhoto(path.join(photosDir, 'a.jpg'), env, ok);
  assert.ok(body.messages[0].content[1].image_url.url.startsWith('data:image/jpeg;base64,'));
  await assert.rejects(readPhoto(path.join(photosDir, 'a.jpg'), env, async () => ({ ok: false, status: 401 })), { message: 'DeepSeek ответил 401' });
});

test('ссылка Drive разбирается в двух видах', () => {
  assert.strictEqual(driveIdFromLink('https://drive.google.com/open?id=ab_C-1'), 'ab_C-1');
  assert.strictEqual(driveIdFromLink('https://drive.google.com/file/d/ab_C-1/view'), 'ab_C-1');
});

test('путь детали: фото, вопросы, подтверждение', async t => {
  const { call, shoot } = setup(t);
  shoot('1.jpg');
  shoot('2.jpg', 1);
  const { card } = await call('take_photos');
  assert.strictEqual(card.photos.length, 2);
  const partial = await call('save_card', { id: card.id, brand: 'Audi', model: 'A4', part: 'поддон' });
  assert.deepStrictEqual(partial.missing, ['год выпуска (4 цифры)', 'цена', 'номер детали или ответ, что номера нет', 'состояние и дефекты']);
  await assert.rejects(call('confirm_card', { id: card.id }));
  await call('save_card', { id: card.id, ...FULL });
  await call('confirm_card', { id: card.id });
  assert.strictEqual((await call('take_photos')).result, 'Новых фото нет');
});

test('фото двух деталей не смешиваются', async t => {
  const { call, shoot, store } = setup(t);
  shoot('1.jpg');
  shoot('2.jpg', 10);
  assert.strictEqual((await call('take_photos')).groups.length, 2);
  assert.strictEqual(store.load().cards.length, 0);
  const { card } = await call('take_photos', { names: ['1.jpg'] });
  await call('remove_photo', { id: card.id, file: card.photos[0], reuse: true });
  assert.strictEqual((await call('take_photos', { names: ['1.jpg', '2.jpg'] })).card.photos.length, 2);
});

test('сбой распознавания не теряет фото, ошибка поля не создаёт карточку', async t => {
  const { call, shoot, store } = setup(t, { readPhoto: async () => { throw new Error('нет сети'); } });
  shoot('1.jpg');
  const result = await call('take_photos');
  assert.strictEqual(result.readings[0].error, 'нет сети');
  assert.strictEqual(result.card.photos.length, 1);
  await assert.rejects(call('save_card', { year: '13' }));
  assert.strictEqual(store.load().cards.length, 1);
});

test('CSV на Drive сам следует за карточками: новая, цена, продажа', async t => {
  const env = setup(t);
  const { call, cloud, photosDir, store, sync } = env;
  const csv = () => cloud.files.get('bamper.csv');
  const card = await addReady(env, '1.jpg');
  assert.strictEqual(syncStatus(store).upToDate, false);
  assert.strictEqual(await sync.syncOnce(), true);
  assert.ok(csv().includes(card.id) && csv().includes('"50";"BYN"'));
  assert.strictEqual(syncStatus(store).upToDate, true);
  assert.deepStrictEqual(fs.readdirSync(photosDir), []);
  assert.strictEqual(await sync.syncOnce(), false);
  await call('save_card', { id: card.id, price: 40 });
  await sync.syncOnce();
  assert.ok(csv().includes('"40";"BYN"'));
  await call('set_status', { id: card.id, status: 'sold' });
  await sync.syncOnce();
  assert.ok(!csv().includes(card.id));
});

test('черновик в CSV не попадает', async t => {
  const { call, cloud, shoot, sync } = setup(t);
  shoot('1.jpg');
  await call('take_photos');
  await sync.syncOnce();
  assert.ok(!cloud.files.has('bamper.csv') && cloud.files.has('cards.json'));
});

test('без интернета изменение ждёт и уходит позже', async t => {
  const env = setup(t);
  env.cloud.offline = true;
  await addReady(env, '1.jpg');
  await assert.rejects(env.sync.syncOnce());
  assert.strictEqual(syncStatus(env.store).error, 'Нет связи с Google Drive');
  env.cloud.offline = false;
  await env.sync.syncOnce();
  assert.deepStrictEqual([syncStatus(env.store).upToDate, syncStatus(env.store).error], [true, '']);
});

test('новый телефон восстанавливает учёт, а не снимает объявления', async t => {
  const old = setup(t);
  await addReady(old, '1.jpg');
  await old.sync.syncOnce();
  const fresh = setup(t, { cloud: old.cloud });
  old.cloud.offline = true;
  await assert.rejects(fresh.sync.restore());
  old.cloud.offline = false;
  assert.strictEqual(await fresh.sync.restore(), 'Учёт восстановлен из Google Drive');
  const second = await addReady(fresh, '2.jpg');
  assert.strictEqual(second.id, 'P000002');
  await fresh.sync.syncOnce();
  assert.ok(old.cloud.files.get('bamper.csv').includes('P000001') && old.cloud.files.get('bamper.csv').includes('P000002'));
});

test('плохое фото новой детали не мешает снять проданную; аккаунты раздельно', async t => {
  const env = setup(t);
  const first = await addReady(env, '1.jpg', { account: '2' });
  await env.sync.syncOnce();
  env.cloud.photosOpen = false;
  const second = await addReady(env, '2.jpg', { account: '2' });
  await env.call('set_status', { id: first.id, status: 'sold' });
  await assert.rejects(env.sync.syncOnce(), new RegExp(second.id));
  assert.ok(!env.cloud.files.has('bamper.csv'));
  assert.strictEqual(env.cloud.files.get('bamper-2.csv').trim().split('\n').length, 1);
});

test('готовая карточка без цены возвращается в черновики', async t => {
  const { call, shoot } = setup(t);
  shoot('1.jpg');
  const { card } = await call('take_photos');
  await call('save_card', { id: card.id, ...FULL });
  await call('confirm_card', { id: card.id });
  assert.strictEqual((await call('save_card', { id: card.id, price: null })).status, 'draft');
});
