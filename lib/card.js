'use strict';

// Порядок и названия колонок из описания bamper.by.
const COLUMNS = [
  ['ID_EXT', 'id'], ['МАРКА', 'brand'], ['МОДЕЛЬ', 'model'], ['ГОД', 'year'], ['ЗАПЧАСТЬ', 'part'],
  ['ВЕРСИЯ', 'version'], ['ТОПЛИВО', 'fuel'], ['ОБЪЕМ', 'engineVolume'], ['ТИП ДВИГАТЕЛЯ', 'engineType'],
  ['КОРОБКА', 'gearbox'], ['ТИП КУЗОВА', 'body'], ['R ДИАМЕТР', 'wheelDiameter'], ['J ШИРИНА', 'wheelWidth'],
  ['КОЛ ОТВЕРСТИЙ', 'wheelHoles'], ['ET ВЫЛЕТ', 'wheelOffset'], ['DIA', 'wheelDia'], ['PCD', 'wheelPcd'],
  ['НОМЕР', 'numbers'], ['ОПИСАНИЕ', 'description'], ['НОВАЯ', 'isNew'], ['ПОД ЗАКАЗ', 'onOrder'],
  ['СКЛАДСКАЯ ИНФОРМАЦИЯ', 'place'], ['ЦЕНА', 'price'], ['ВАЛЮТА', 'currency'], ['СКИДКА', 'discount'],
  ['АДРЕС', ''], ['ТЕЛЕФОНЫ', ''], ['EMAIL', ''], ['ИМЯ', ''], ['ФОТО', 'photos']
];

const TEXT_FIELDS = ['brand', 'model', 'part', 'version', 'fuel', 'engineVolume', 'engineType', 'gearbox', 'body',
  'wheelDiameter', 'wheelWidth', 'wheelHoles', 'wheelOffset', 'wheelDia', 'wheelPcd', 'description', 'place'];
const CURRENCIES = ['BYN', 'USD', 'EUR', 'RUB'];
const LOOKALIKES = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y' };

const cleanText = value => String(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// «А210 880 04 29» с русской А и «A2108800429» должны стать одним номером.
function cleanNumber(value) {
  const number = String(value).toUpperCase().replace(/[АВСЕНКМОРТХУ]/g, letter => LOOKALIKES[letter]).replace(/\s+/g, '');
  if (!/^[A-Z0-9][A-Z0-9./-]*$/.test(number)) throw new Error(`Номер «${value}» содержит недопустимые символы`);
  return number;
}

function amount(value, name, min) {
  const number = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.') || NaN);
  if (!Number.isFinite(number) || number < min) throw new Error(`${name}: неверное значение «${value}»`);
  return number;
}

/** Возвращает новую карточку с проверенными изменениями. Пустое значение очищает поле. */
function applyFields(card, fields) {
  const next = { ...card };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const empty = value === null || value === '';
    if (TEXT_FIELDS.includes(key)) next[key] = empty ? '' : cleanText(value);
    else if (key === 'year') {
      const year = String(value ?? '').trim();
      const max = new Date().getFullYear() + 1;
      if (!empty && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > max)) {
        throw new Error('Год: нужны 4 цифры, один год. Период выпуска пишется в version');
      }
      next.year = year;
    } else if (key === 'price') next.price = empty ? null : amount(value, 'Цена', 0.01);
    else if (key === 'discount') next.discount = empty ? null : amount(value, 'Скидка', 0);
    else if (key === 'currency') {
      if (!CURRENCIES.includes(value)) throw new Error(`Валюта: ${CURRENCIES.join(', ')}`);
      next.currency = value;
    } else if (key === 'numbers') {
      if (!Array.isArray(value)) throw new Error('numbers: нужен список номеров');
      next.numbers = [...new Set(value.map(cleanNumber))];
      if (next.numbers.length) next.numberAbsent = false;
    } else if (key === 'account') {
      if (!empty && !/^[A-Za-z0-9_-]{1,30}$/.test(value)) throw new Error('Аккаунт: только латиница и цифры');
      next.account = value || '';
    } else if (['isNew', 'onOrder', 'numberAbsent'].includes(key)) {
      if (typeof value !== 'boolean') throw new Error(`${key}: нужно true или false`);
      next[key] = value;
    } else throw new Error(`Неизвестное поле: ${key}`);
  }
  if (next.numberAbsent) next.numbers = [];
  return next;
}

/** Что ещё спросить у Евгения, прежде чем карточку можно подтвердить. */
function missingFields(card) {
  const missing = [];
  if (!card.brand) missing.push('марка');
  if (!card.model) missing.push('модель');
  if (!card.year) missing.push('год выпуска (4 цифры)');
  if (!card.part) missing.push('название запчасти');
  if (!card.price) missing.push('цена');
  if (!card.numbers.length && !card.numberAbsent) missing.push('номер детали или ответ, что номера нет');
  if (!card.description) missing.push('состояние и дефекты');
  if (!card.photos.length) missing.push('фото');
  return missing;
}

const photoUrl = driveId => `https://lh3.googleusercontent.com/d/${driveId}=w1600`;

function cell(card, key, driveIds) {
  if (!key) return '';
  if (key === 'numbers') return card.numbers.join(',');
  if (key === 'photos') return card.photos.filter(photo => driveIds[photo.file]).map(photo => photoUrl(driveIds[photo.file])).join(',');
  if (key === 'isNew' || key === 'onOrder') return card[key] ? '1' : '0';
  return card[key] ?? '';
}

const quote = value => (value === '' ? '' : `"${String(value).replace(/"/g, '""')}"`);

function toCsv(cards, driveIds) {
  const rows = cards.map(card => COLUMNS.map(([, key]) => cell(card, key, driveIds)));
  return [COLUMNS.map(([title]) => title), ...rows].map(row => row.map(quote).join(';')).join('\n') + '\n';
}

module.exports = { COLUMNS, CURRENCIES, TEXT_FIELDS, applyFields, cleanNumber, missingFields, photoUrl, toCsv };
