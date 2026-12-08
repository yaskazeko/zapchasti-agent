'use strict';

const fs = require('fs');
const path = require('path');
const { missingFields, toCsv } = require('./card');
const { feedUrl } = require('./drive');

const EMPTY = { rev: 0, photos: {}, feeds: {}, error: '', syncedAt: '' };

function readState(dataDir) {
  const file = path.join(dataDir, 'sync.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : structuredClone(EMPTY);
}

function writeState(dataDir, state) {
  const file = path.join(dataDir, 'sync.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** Состояние файла для bamper.by, которое агент может показать Евгению. */
function syncStatus(store) {
  const state = readState(store.dataDir);
  return {
    upToDate: state.rev === (store.load().rev || 0), error: state.error, syncedAt: state.syncedAt,
    links: Object.fromEntries(Object.entries(state.feeds).map(([name, id]) => [name, feedUrl(id)]))
  };
}

/**
 * Переносит учёт в Google Drive. Пишет только sync.json, карточки меняет лишь агент,
 * поэтому два процесса не портят файлы друг друга.
 */
function createSync({ store, photosDir, exportDir, drive }) {
  const { dataDir } = store;

  // На новом телефоне учёт пуст. Без этой проверки пустой CSV снял бы все объявления.
  async function restore() {
    if (fs.existsSync(store.file)) return 'Учёт на месте';
    const names = await drive.list();
    if (!names.includes('cards.json')) return 'Новый учёт';
    if (names.includes('sync.json')) await drive.download('sync.json', path.join(dataDir, 'sync.json'));
    await drive.download('cards.json', `${store.file}.restore`);
    JSON.parse(fs.readFileSync(`${store.file}.restore`, 'utf8'));
    fs.renameSync(`${store.file}.restore`, store.file);
    return 'Учёт восстановлен из Google Drive';
  }

  async function uploadPhotos(cards, state) {
    const failed = [];
    for (const card of cards) {
      for (const photo of card.photos.filter(item => !state.photos[item.file])) {
        const name = `photos/${card.id}-${photo.file}`;
        const local = path.join(dataDir, 'photos', photo.file);
        // Одно потерянное фото не должно мешать обновить цены и снять проданное.
        if (!fs.existsSync(local)) {
          failed.push(card.id);
          continue;
        }
        await drive.upload(local, name);
        const id = await drive.link(name);
        if (!(await drive.photoOpens(id))) {
          failed.push(card.id);
          continue;
        }
        state.photos[photo.file] = id;
        writeState(dataDir, state);
        // Сжатая копия уже в Drive и у агента, исходник со страницы съёмки больше не нужен.
        fs.rmSync(path.join(photosDir, photo.source), { force: true });
      }
    }
    return [...new Set(failed)];
  }

  async function publishFeeds(cards, accounts, state) {
    const notReady = [];
    for (const account of ['', ...accounts]) {
      const name = account ? `bamper-${account}.csv` : 'bamper.csv';
      const rows = cards.filter(card => (card.account || '') === account && card.photos.some(photo => state.photos[photo.file]));
      // Пустой файл нужен, только если раньше в нём были детали.
      if (!rows.length && !state.feeds[name]) continue;
      const text = toCsv(rows, state.photos);
      const file = path.join(exportDir, name);
      fs.writeFileSync(file, text);
      await drive.upload(file, name);
      state.feeds[name] = await drive.link(name);
      writeState(dataDir, state);
      if (!(await drive.feedMatches(state.feeds[name], text))) notReady.push(name);
    }
    return notReady;
  }

  async function syncOnce() {
    const db = store.load();
    const rev = db.rev || 0;
    const state = readState(dataDir);
    if (state.rev === rev) return false;
    try {
      const ready = db.cards.filter(card => card.status === 'ready' && !missingFields(card).length);
      const failed = await uploadPhotos(ready, state);
      const notReady = await publishFeeds(ready, db.accounts, state);
      writeState(dataDir, state);
      await drive.upload(path.join(dataDir, 'sync.json'), 'sync.json');
      await drive.upload(store.file, 'cards.json');
      if (failed.length) throw new Error(`Фото не загружены или не открываются по ссылке: ${failed.join(', ')}`);
      if (notReady.length) throw new Error(`По ссылке пока старая версия: ${notReady.join(', ')}`);
      writeState(dataDir, { ...state, rev, error: '', syncedAt: new Date().toISOString() });
    } catch (error) {
      writeState(dataDir, { ...state, error: error.message });
      throw error;
    }
    return true;
  }

  return { restore, syncOnce };
}

module.exports = { createSync, readState, syncStatus };
