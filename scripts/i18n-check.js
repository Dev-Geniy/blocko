#!/usr/bin/env node
// Поиск русских строк сайта без перевода: HTML (текст и атрибуты) + JS (строки и шаблоны).
// Запуск: npm i --no-save acorn acorn-walk parse5 && node scripts/i18n-check.js
// Печатает строки, которых нет в i18n/src/en.json и uk.json. Служебные строки (CSS, регулярки,
// куски слов) перечислены в i18n/src/ignore.json. Добавьте перевод в оба словаря и запустите
// node scripts/i18n-build.js.
'use strict';
const fs = require('fs'), path = require('path');
let acorn, walk, parse5;
try { acorn = require('acorn'); walk = require('acorn-walk'); parse5 = require('parse5'); }
catch (e) { console.error('Нужны пакеты: npm i --no-save acorn acorn-walk parse5'); process.exit(2); }
const ROOT = path.join(__dirname, '..');
const CYR = /[А-Яа-яЁё]/;
const out = new Map();
const add = (s, file, kind) => {
  s = s.replace(/\s+/g, ' ').trim();
  if (!s || !CYR.test(s)) return;
  const e = out.get(s) || { n: 0, files: new Set(), kind };
  e.n++; e.files.add(file); out.set(s, e);
};
const TAGRE = /<[^>]*>/g;
function fromTemplate(quasis, file) {
  // ${…} → {0}; режем по тегам, каждый кусок текста — отдельная строка
  let s = '';
  quasis.forEach((q, i) => { s += q.value.cooked == null ? q.value.raw : q.value.cooked; if (i < quasis.length - 1) s += `\u0001${i}\u0001`; });
  // атрибуты с текстом внутри тегов
  for (const m of s.matchAll(/(?:title|placeholder|aria-label|alt|data-tip|label)="([^"]*)"/g)) piece(m[1], file);
  for (const part of s.split(TAGRE)) piece(part, file);
}
function piece(part, file) {
  if (!CYR.test(part)) return;
  let k = 0; const map = new Map();
  const t = part.replace(/\u0001(\d+)\u0001/g, (m, i) => { if (!map.has(i)) map.set(i, k++); return `{${map.get(i)}}`; });
  add(t, file, 'tpl');
}
function scanJs(code, file) {
  let ast;
  try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true, allowReturnOutsideFunction: true }); }
  catch (e) { try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowReturnOutsideFunction: true }); } catch (e2) { console.error('parse fail', file, e2.message); return; } }
  // строки внутри console.* и new Error(...) пользователь не видит
  const skip = [];
  walk.full(ast, (node) => {
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.object.name === 'console') skip.push([node.start, node.end]);
    if ((node.type === 'NewExpression' || node.type === 'CallExpression') && node.callee.name === 'Error') skip.push([node.start, node.end]);
  });
  const skipped = (n) => skip.some(([a, b]) => n.start >= a && n.end <= b);
  walk.full(ast, (node) => {
    if (skipped(node)) return;
    if (node.type === 'Literal' && typeof node.value === 'string' && CYR.test(node.value)) {
      if (/<[a-z][^>]*>/i.test(node.value)) { for (const part of node.value.split(TAGRE)) add(part, file, 'str'); for (const m of node.value.matchAll(/(?:title|placeholder|aria-label|alt)="([^"]*)"/g)) add(m[1], file, 'str'); }
      else add(node.value, file, 'str');
    }
    if (node.type === 'TemplateLiteral') fromTemplate(node.quasis, file);
  });
}
function scanHtml(html, file) {
  const doc = parse5.parse(html);
  const rec = (n) => {
    if (n.nodeName === 'script') {
      const t = (n.childNodes || []).map((c) => c.value || '').join('');
      const type = (n.attrs || []).find((a) => a.name === 'type');
      if (!type || /javascript|module/.test(type.value)) scanJs(t, file);
      return;
    }
    if (n.nodeName === 'style') return;
    if (n.nodeName === '#text') add(n.value, file, 'html');
    for (const a of n.attrs || []) if (['title', 'placeholder', 'aria-label', 'alt', 'content', 'value', 'data-tip', 'label'].includes(a.name)) add(a.value, file, 'attr');
    for (const c of n.childNodes || []) rec(c);
    if (n.content) rec(n.content);
  };
  rec(doc);
}
const files = [];
for (const f of fs.readdirSync(ROOT)) if (/\.(html|js)$/.test(f)) files.push(f);
for (const f of fs.readdirSync(path.join(ROOT, 'city'))) if (/\.js$/.test(f)) files.push('city/' + f);
const SKIP = new Set(['qrcode.js', 'sw.js', 'i18n.js', 'googlefebc7416aedeb62f.html', 'admin.html']);
for (const f of files) {
  if (SKIP.has(f)) continue;
  const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (f.endsWith('.html')) scanHtml(code, f); else scanJs(code, f);
}
const load = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'src', n), 'utf8'));
const en = load('en.json'), uk = load('uk.json');
const ignore = new Set(load('ignore.json'));
const miss = [...out.entries()].filter(([k]) => !ignore.has(k) && !(k in en && k in uk));
for (const [k, v] of miss) console.log(`${[...v.files].join(',')}\t${k}`);
console.log(`Строк: ${out.size}, без перевода: ${miss.length}`);
process.exit(miss.length ? 1 : 0);
