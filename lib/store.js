'use strict';

const fs = require('fs');
const path = require('path');

const EMPTY = { rev: 0, nextId: 1, accounts: [], cards: [] };

function createStore(dataDir) {
  const file = path.join(dataDir, 'cards.json');
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });

  // Испорченный файл должен вызвать ошибку: начать с пустого учёта опаснее.
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : structuredClone(EMPTY));

  // rev растёт при каждом изменении: по нему видно, что CSV пора обновить.
  function save(db) {
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ ...db, rev: (db.rev || 0) + 1 }, null, 2));
    if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`);
    fs.renameSync(temp, file);
  }

  function get(id) {
    const card = load().cards.find(item => item.id === id);
    if (!card) throw new Error(`Карточка ${id} не найдена`);
    return card;
  }

  function create() {
    const db = load();
    const card = {
      id: `P${String(db.nextId).padStart(6, '0')}`, status: 'draft', createdAt: new Date().toISOString(),
      numbers: [], numberAbsent: false, currency: 'BYN', isNew: false, onOrder: false, photos: []
    };
    save({ ...db, nextId: db.nextId + 1, cards: [...db.cards, card] });
    return card;
  }

  function put(card) {
    const db = load();
    const accounts = card.account ? [...new Set([...db.accounts, card.account])] : db.accounts;
    save({ ...db, accounts, cards: db.cards.map(item => (item.id === card.id ? card : item)) });
    return card;
  }

  return { create, dataDir, file, get, load, put };
}

module.exports = { createStore };
