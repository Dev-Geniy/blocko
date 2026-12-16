#!/usr/bin/env node
// Сборка словарей сайта: i18n/src/{uk,en}.json → i18n/{uk,en}.js (их грузит i18n.js).
// Запуск: node scripts/i18n-build.js — после правки словарей. Затем поднимите VERSION в i18n.js.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PH = /\{\d\}/g;
let bad = 0;
for (const lang of ['uk', 'en']) {
  const src = path.join(ROOT, 'i18n', 'src', `${lang}.json`);
  const dict = JSON.parse(fs.readFileSync(src, 'utf8'));
  for (const [ru, tr] of Object.entries(dict)) {
    const a = (ru.match(PH) || []).sort().join('');
    const b = (String(tr).match(PH) || []).sort().join('');
    if (a !== b) { bad++; console.error(`${lang}: подстановки не совпадают: «${ru}» → «${tr}»`); }
  }
  const body = `/* Blocko: словарь ${lang}. Собран scripts/i18n-build.js из i18n/src/${lang}.json, руками не править. */\n`
    + `window.__blockoI18nDict(${JSON.stringify(dict)});\n`;
  fs.writeFileSync(path.join(ROOT, 'i18n', `${lang}.js`), body);
  console.log(`i18n/${lang}.js: ${Object.keys(dict).length} строк, ${(body.length / 1024).toFixed(0)} КБ`);
}
if (bad) process.exit(1);
