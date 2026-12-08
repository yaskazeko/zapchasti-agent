'use strict';

const fs = require('fs');
const path = require('path');
const { CURRENCIES, TEXT_FIELDS, applyFields, missingFields } = require('./card');
const { MAX_PER_CARD, freshPhotos, groupPhotos } = require('./photos');
const { syncStatus } = require('./sync');

const STATUSES = ['draft', 'sold', 'removed'];

const object = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const string = description => ({ type: 'string', description });
const bool = description => ({ type: 'boolean', description });
const ID = string('Номер карточки, например P000001');

const FIELD_SCHEMA = {
  ...Object.fromEntries(TEXT_FIELDS.map(name => [name, { type: 'string' }])),
  year: string('Один год, 4 цифры. Период выпуска пишется в version'),
  price: { type: 'number' }, discount: { type: 'number' }, currency: { type: 'string', enum: CURRENCIES },
  numbers: { type: 'array', items: { type: 'string' } },
  numberAbsent: bool('true, только если Евгений сказал, что номера нет'),
  isNew: bool('Новая деталь'), onOrder: bool('Под заказ'), account: string('Аккаунт bamper.by, латиница и цифры')
};

function createTools({ store, photosDir, compress, readPhoto }) {
  const view = card => ({ ...card, photos: card.photos.map(photo => photo.file), missing: missingFields(card) });

  async function readCard(card) {
    return Promise.all(card.photos.map(async photo => {
      try {
        return { photo: photo.file, ...(await readPhoto(path.join(store.dataDir, 'photos', photo.file))) };
      } catch (error) {
        return { photo: photo.file, error: error.message };
      }
    }));
  }

  async function takePhotos({ id, names }) {
    const fresh = freshPhotos(photosDir, store.load().cards);
    const unknown = (names || []).filter(name => !fresh.some(photo => photo.name === name));
    if (unknown.length) throw new Error(`Нет таких новых фото: ${unknown.join(', ')}`);
    const chosen = names?.length ? fresh.filter(photo => names.includes(photo.name)) : fresh;
    if (!chosen.length) return { result: 'Новых фото нет' };
    const groups = groupPhotos(chosen);
    if (!names?.length && (groups.length > 1 || chosen.length > MAX_PER_CARD)) {
      return {
        result: 'Похоже, здесь несколько деталей. Спроси, какие фото взять, и передай их в names',
        groups: groups.map(group => ({ from: new Date(group[0].time).toISOString(), names: group.map(photo => photo.name) }))
      };
    }
    if (id) store.get(id);
    const ready = [];
    for (const photo of chosen) {
      const file = `${Date.now()}-${ready.length}-${process.pid}.jpg`;
      await compress(path.join(photosDir, photo.name), path.join(store.dataDir, 'photos', file));
      ready.push({ file, source: photo.name });
    }
    const card = id ? store.get(id) : store.create();
    const saved = store.put({ ...card, photos: [...card.photos, ...ready] });
    return { card: view(saved), readings: await readCard({ photos: ready }) };
  }

  function saveCard({ id, ...fields }) {
    // Сначала проверка: ошибка в поле не должна оставлять пустую карточку.
    applyFields({ numbers: [], photos: [] }, fields);
    const card = applyFields(id ? store.get(id) : store.create(), fields);
    // Неполная карточка не должна уйти на сайт, даже если раньше была готова.
    const status = card.status === 'ready' && missingFields(card).length ? 'draft' : card.status;
    return view(store.put({ ...card, status }));
  }

  function removePhoto({ id, file, reuse = false }) {
    const card = store.get(id);
    const photo = card.photos.find(item => item.file === file);
    if (!photo) throw new Error(`В карточке ${id} нет фото ${file}`);
    const photos = card.photos.filter(item => item !== photo);
    const source = path.join(photosDir, photo.source);
    // После загрузки в Drive исходник удаляется, тогда возвращаем сжатую копию.
    if (reuse && !fs.existsSync(source)) fs.copyFileSync(path.join(store.dataDir, 'photos', file), source);
    const skipped = reuse ? card.skipped : [...(card.skipped || []), photo.source];
    return view(store.put({ ...card, photos, skipped, status: photos.length ? card.status : 'draft' }));
  }

  function confirmCard({ id }) {
    const card = store.get(id);
    const missing = missingFields(card);
    if (missing.length) throw new Error(`Не хватает: ${missing.join(', ')}`);
    return view(store.put({ ...card, status: 'ready' }));
  }

  function setStatus({ id, status }) {
    if (!STATUSES.includes(status)) throw new Error(`Статус: ${STATUSES.join(', ')}`);
    return view(store.put({ ...store.get(id), status }));
  }

  function findCards({ query = '', status }) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const found = store.load().cards.filter(card => {
      const text = [card.id, card.brand, card.model, card.version, card.year, card.part, card.place, ...card.numbers].join(' ').toLowerCase();
      return (!status || card.status === status) && words.every(word => text.includes(word));
    });
    return { total: found.length, cards: found.slice(-20).map(view) };
  }

  return [
    { name: 'take_photos', description: 'Взять новые фото со страницы съёмки, сжать и прочитать номера. Без id создаёт карточку, с id добавляет фото в неё.', inputSchema: object({ id: ID, names: { type: 'array', items: { type: 'string' } } }), run: takePhotos },
    { name: 'read_numbers', description: 'Ещё раз прочитать номера на фото карточки.', inputSchema: object({ id: ID }, ['id']), run: async ({ id }) => ({ readings: await readCard(store.get(id)) }) },
    { name: 'save_card', description: 'Записать или изменить поля карточки. Возвращает missing: что спросить у Евгения.', inputSchema: object({ id: ID, ...FIELD_SCHEMA }), run: saveCard },
    { name: 'remove_photo', description: 'Убрать фото из карточки. reuse: true, если фото относится к другой детали.', inputSchema: object({ id: ID, file: { type: 'string' }, reuse: bool('Вернуть в новые фото') }, ['id', 'file']), run: removePhoto },
    { name: 'confirm_card', description: 'Разрешить выгрузку. Только после явного согласия Евгения с показанной карточкой.', inputSchema: object({ id: ID }, ['id']), run: confirmCard },
    { name: 'set_status', description: 'sold - продано, removed - снято, draft - вернуть в черновики.', inputSchema: object({ id: ID, status: { type: 'string', enum: STATUSES } }, ['id', 'status']), run: setStatus },
    { name: 'find_cards', description: 'Найти карточки по словам, номеру, месту или статусу (draft, ready, sold, removed). Без условий возвращает последние 20.', inputSchema: object({ query: { type: 'string' }, status: { type: 'string' } }), run: findCards },
    { name: 'sync_status', description: 'Обновлён ли CSV на Google Drive, последняя ошибка и ссылка для bamper.by.', inputSchema: object({}), run: () => syncStatus(store) }
  ];
}

module.exports = { createTools };
