'use strict';
// Языки сайта (i18n.js, i18n/src/*.json): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../i18n.js');
const src = (l) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'src', l + '.json'), 'utf8'));

test('язык: адрес → выбор человека → браузер → английский', () => {
  assert.equal(I.detect('?lang=uk', 'en', ['en-US']), 'uk');
  assert.equal(I.detect('?a=1&lang=en', 'ru', []), 'en');
  assert.equal(I.detect('', 'ru', ['en-US']), 'ru');
  assert.equal(I.detect('', null, ['uk-UA', 'en']), 'uk');
  assert.equal(I.detect('', null, ['be-BY']), 'ru');
  assert.equal(I.detect('', null, ['de-DE', 'en-GB']), 'en');
  assert.equal(I.detect('', null, ['de-DE', 'fr']), 'en');
  assert.equal(I.detect('?lang=de', 'xx', []), 'en');
});

test('перевод: точное совпадение, шаблоны, куски, пробелы по краям', () => {
  I._load({ 'Этаж {0}': 'Floor {0}', 'Задачи': 'Tasks', 'сегодня': 'today', '{0} из {1}': '{0} of {1}', 'Привет': 'Hi' });
  assert.equal(I.t('Задачи'), 'Tasks');
  assert.equal(I.t('  Привет \n'), '  Hi \n');
  assert.equal(I.t('Этаж 3'), 'Floor 3');
  assert.equal(I.t('2 из 5'), '2 of 5');
  assert.equal(I.t('Задачи · сегодня'), 'Tasks · today');
  assert.equal(I.t('Неизвестно'), 'Неизвестно');
  assert.equal(I.t('Hello'), 'Hello');
});

test('словари полные и подстановки {n} совпадают', () => {
  const en = src('en'), uk = src('uk');
  assert.deepStrictEqual(Object.keys(en).sort(), Object.keys(uk).sort());
  const ph = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  for (const [k, v] of Object.entries(en)) {
    assert.ok(v && v.trim(), `en пусто: ${k}`);
    assert.equal(ph(v), ph(k), `en {n}: ${k}`);
    assert.equal(ph(uk[k]), ph(k), `uk {n}: ${k}`);
  }
});

test('украинский перевод не переводится второй раз (нет круга)', () => {
  I._load({ 'Задача': 'Завдання', 'Завдання': 'Не то', 'Этаж {0}': 'Поверх {0}' });
  assert.equal(I.t('Задача'), 'Завдання');
  assert.equal(I.t('Завдання'), 'Завдання');
  assert.equal(I.t('Этаж 2'), 'Поверх 2');
  assert.equal(I.t('Поверх 2'), 'Поверх 2');
});
