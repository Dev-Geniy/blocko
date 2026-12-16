// План Blocko Office в PDF: node scripts/office-plan-pdf.js [выход.pdf]
// Источник — docs/office-plan.md (заголовки, списки, [x] — готово). Нужен Playwright.
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'office-plan.md'), 'utf8');
const out = process.argv[2] || path.join(__dirname, '..', 'docs', 'office-plan.pdf');
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

const lines = src.split('\n');
const stages = lines.filter((l) => /^- \[[ x]\] \d+\./.test(l));
const done = stages.filter((l) => l.startsWith('- [x]')).length;
const next = (stages.find((l) => l.startsWith('- [ ]')) || '').replace(/^- \[ \] /, '');
const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/ г\.$/, '');

let html = '';
let inList = false, inSub = false;
const close = () => { if (inSub) { html += '</ul>'; inSub = false; } if (inList) { html += '</li></ul>'; inList = false; } };
for (const l of lines) {
  if (/^# /.test(l)) { html += `<h1>${inline(l.slice(2))}</h1><p class="sub">${date}. Галочка — этап слит и выложен на сайт.</p><div class="sum"><b>Готово этапов: ${done} из ${stages.length}</b>${next ? ` · следующий: ${inline(next)}` : ''}</div>`; continue; }
  if (/^## /.test(l)) { close(); html += `<h2>${inline(l.slice(3))}</h2>`; continue; }
  const m = l.match(/^- \[([ x])\] (.*)$/);
  if (m) {
    if (inSub) { html += '</ul>'; inSub = false; }
    if (inList) html += '</li>'; else { html += '<ul class="stages">'; inList = true; }
    html += `<li class="${m[1] === 'x' ? 'ok' : ''}"><span class="box">${m[1] === 'x' ? '✓' : ''}</span><b>${inline(m[2])}</b>`;
    continue;
  }
  const sub = l.match(/^\s{2,}- (.*)$/);
  if (sub && inList) { if (!inSub) { html += '<ul class="sub">'; inSub = true; } html += `<li>${inline(sub[1])}</li>`; continue; }
  const b = l.match(/^- (.*)$/);
  if (b) { close(); html += `<ul class="plain"><li>${inline(b[1])}</li></ul>`; continue; }
  if (l.trim() && !/^#|^<!--/.test(l)) { close(); html += `<p>${inline(l)}</p>`; }
}
close();

const page = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
  body { font-family: 'DejaVu Sans', Inter, system-ui, sans-serif; color: #111827; font-size: 11.5px; line-height: 1.45; margin: 0; }
  h1 { font-size: 26px; margin: 0 0 4px; } h2 { color: #2563eb; font-size: 17px; margin: 18px 0 8px; }
  .sub { color: #6b7280; margin: 0 0 10px; } p { margin: 4px 0; }
  .sum { border: 1px solid #2563eb; background: #eff6ff; padding: 8px 12px; margin: 8px 0 4px; }
  ul { margin: 0; padding: 0; list-style: none; } ul.plain li, ul.sub li { padding-left: 14px; position: relative; margin: 2px 0; }
  ul.plain li::before, ul.sub li::before { content: '•'; position: absolute; left: 2px; }
  ul.stages > li { padding: 7px 0 7px 0; border-bottom: 1px solid #e5e7eb; break-inside: avoid; }
  ul.stages > li > b { font-size: 13px; }
  .box { display: inline-flex; width: 16px; height: 16px; border: 1.5px solid #9ca3af; border-radius: 3px; margin-right: 8px; vertical-align: -3px; align-items: center; justify-content: center; color: #fff; font-size: 12px; font-weight: 700; }
  li.ok .box { background: #16a34a; border-color: #16a34a; }
  ul.sub { margin: 4px 0 0 24px; }
  code { font-size: 10.5px; background: #f3f4f6; padding: 0 3px; }
</style></head><body>${html}</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage();
  await p.setContent(page);
  await p.pdf({ path: out, format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '16mm', right: '16mm' }, displayHeaderFooter: true,
    headerTemplate: '<span></span>', footerTemplate: `<div style="font-size:8px;color:#6b7280;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>Blocko Office: план работ · ${date}</span><span>стр. <span class="pageNumber"></span></span></div>` });
  await browser.close();
  console.log(out);
})();
