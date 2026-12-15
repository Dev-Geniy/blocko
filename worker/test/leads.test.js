import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { mapLead, HOURLY_LIMIT, siteHost } from '../src/leads.js';

const B = 'b1';
const C = 'crm_1';

function seed(t) {
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2', 'u3'], title: 'Агентство' });
  t.g.put(`boards/${B}/crms/${C}`, {
    name: 'Продажи', createdBy: 'u1', access: { u1: 'admin', u2: 'edit' }, members: ['u1', 'u2'],
    stages: [{ id: 'st_new', name: 'Новая заявка', color: 'slate' }, { id: 'st_won', name: 'Успех', color: 'emerald', kind: 'won' }],
  });
}

async function enable(t) {
  const r = await t.call('crmLeadsSave', { boardId: B, crmId: C, enabled: true }, 'u1');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.result;
}
const pathOf = (url) => new URL(url).pathname;
const clients = (t) => t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/`) && !p.includes('/events/'));

test('приём заявок выключен, пока администратор CRM его не включит', async () => {
  const t = setup(); seed(t);
  const r = await t.call('crmLeadsGet', { boardId: B, crmId: C }, 'u1');
  assert.equal(r.status, 200);
  assert.deepEqual({ enabled: r.body.result.enabled, url: r.body.result.url }, { enabled: false, url: null });
});

test('включает только администратор CRM или владелец проекта', async () => {
  const t = setup(); seed(t);
  const r = await t.call('crmLeadsSave', { boardId: B, crmId: C, enabled: true }, 'u2');
  assert.equal(r.status, 403);
  const r3 = await t.call('crmLeadsGet', { boardId: B, crmId: C }, 'u3');
  assert.equal(r3.status, 403);
  const miss = await t.call('crmLeadsGet', { boardId: B, crmId: 'crm_x' }, 'u1');
  assert.equal(miss.status, 404);
});

test('JSON-заявка становится клиентом на первом рабочем этапе', async () => {
  const t = setup(); seed(t);
  const { url, enabled } = await enable(t);
  assert.equal(enabled, true);
  assert.match(url, /^https:\/\/api\.test\/lead\/lk_[A-Za-z0-9_-]{32}$/);
  const r = await t.req(pathOf(url), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://shop.example' },
    body: JSON.stringify({ name: 'Ирина', phone: '+380 67 000 00 00', email: 'i@ex.com', message: 'Нужен сайт', budget: '1500', city: 'Киев' }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ok, true);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), '*');
  const c = t.g.read(`boards/${B}/crms/${C}/clients/${r.body.id}`);
  assert.equal(c.name, 'Ирина');
  assert.equal(c.phone, '+380 67 000 00 00');
  assert.equal(c.email, 'i@ex.com');
  assert.equal(c.amount, 1500);
  assert.equal(c.stage, 'st_new');
  assert.equal(c.ownerId, 'u1');
  assert.equal(c.source, 'Сайт');
  assert.equal(c.note, 'Нужен сайт\ncity: Киев');
  const ev = t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/${r.body.id}/events/`));
  assert.equal(ev.length, 1);
  assert.match(t.g.read(ev[0]).text, /Заявка с сайта shop\.example/);
  const st = await t.call('crmLeadsGet', { boardId: B, crmId: C }, 'u1');
  assert.equal(st.body.result.count, 1);
});

test('обычная HTML-форма получает страницу «Спасибо»', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const r = await t.req(pathOf(url), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' },
    body: new URLSearchParams({ first_name: 'Олег', last_name: 'Ким', tel: '0501112233' }).toString(),
  });
  assert.equal(r.status, 200);
  assert.match(r.body, /Спасибо/);
  const list = clients(t);
  assert.equal(list.length, 1);
  assert.equal(t.g.read(list[0]).name, 'Олег Ким');
});

test('пустая заявка, ловушка для ботов, неверный ключ', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const empty = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'привет' }) });
  assert.equal(empty.status, 400);
  const bot = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Bot', _gotcha: 'x' }) });
  assert.equal(bot.status, 200);
  assert.equal(clients(t).length, 0);
  const bad = await t.req(`/lead/lk_${'a'.repeat(32)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'X' }) });
  assert.equal(bad.status, 404);
  const pre = await t.req(pathOf(url), { method: 'OPTIONS', headers: { Origin: 'https://any.site' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), '*');
});

test('выключение и смена ключа закрывают старый адрес', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const post = (u) => t.req(pathOf(u), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '123' }) });
  await t.call('crmLeadsSave', { boardId: B, crmId: C, enabled: false }, 'u1');
  assert.equal((await post(url)).status, 404);
  const on = await t.call('crmLeadsSave', { boardId: B, crmId: C, enabled: true }, 'u1');
  assert.equal(on.body.result.url, url, 'повторное включение сохраняет адрес');
  const rot = await t.call('crmLeadsSave', { boardId: B, crmId: C, rotate: true }, 'u1');
  assert.notEqual(rot.body.result.url, url);
  assert.equal((await post(url)).status, 404);
  assert.equal((await post(rot.body.result.url)).status, 200);
});

test('лимит заявок в час', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const key = t.g.paths().find((p) => p.startsWith('crm_leads/'));
  const rec = t.g.read(key);
  t.g.put(key, { ...rec, rate: { hour: Math.floor(Date.now() / 3600000), n: HOURLY_LIMIT } });
  const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '1' }) });
  assert.equal(r.status, 429);
});

test('удаление проекта закрывает адрес заявок', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const d = await t.call('deleteBoard', { boardId: B }, 'u1');
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(t.g.paths().filter((p) => p.startsWith('lead_keys/') || p.startsWith('crm_leads/')).length, 0);
  const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '1' }) });
  assert.equal(r.status, 404);
});

test('поля сервисов: синонимы и служебные поля', () => {
  const lead = mapLead({ 'Full Name': 'Анна', 'E-mail': 'a@b.c', Telegram: '@anna', Сумма: '2 500,50', _redirect: 'x' });
  assert.equal(lead.name, 'Анна');
  assert.equal(lead.email, 'a@b.c');
  assert.equal(lead.messenger, '@anna');
  assert.equal(lead.amount, 2500.5);
  assert.equal(lead.note, '');
  assert.equal(mapLead({ phone: '+1' }).name, '+1');
});

test('после HTML-формы переход на страницу «спасибо» своего сайта', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const form = (redirect, origin) => t.req(pathOf(url), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html', Origin: origin },
    body: new URLSearchParams({ name: 'Ann', phone: '1', _redirect: redirect }).toString(),
  });
  const ok = await form('https://shop.example/thanks', 'https://shop.example');
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('Location'), 'https://shop.example/thanks');
  const evil = await form('https://evil.example/', 'https://shop.example');
  assert.equal(evil.status, 200, 'чужой сайт — обычная страница «Спасибо»');
  assert.match(evil.body, /Спасибо/);
  const js = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://shop.example' }, body: JSON.stringify({ name: 'B', _redirect: 'https://shop.example/thanks' }) });
  assert.equal(js.status, 200, 'fetch получает JSON, не переход');
  assert.equal(clients(t).length, 3);
});

test('проверочный запрос Tilda не создаёт клиента', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'test=test' });
  assert.equal(r.status, 200);
  assert.equal(r.body, 'ok');
  assert.equal(clients(t).length, 0);
});

test('метки UTM: источник, теги и одна строка в заметке', () => {
  const lead = mapLead({ name: 'A', phone: '1', utm_source: 'instagram', utm_medium: 'cpc', utm_campaign: 'newyear', fbclid: 'x'.repeat(80), _page: 'https://shop.example/promo' });
  assert.equal(lead.source, 'Instagram');
  assert.deepEqual(lead.tags, ['instagram', 'newyear']);
  assert.equal(lead.note, 'UTM: source=instagram, medium=cpc, campaign=newyear\nСтраница: https://shop.example/promo');
  assert.equal(mapLead({ phone: '1', gclid: 'abc' }).source, 'Реклама');
  assert.equal(mapLead({ phone: '1', source: 'Рекомендация', utm_source: 'google' }).source, 'Рекомендация', 'явный источник важнее меток');
  assert.equal(mapLead({ phone: '1' }).source, 'Сайт');
});

test('повторная заявка с тем же телефоном идёт в историю открытой сделки', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const post = (body) => t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const a = await post({ name: 'Ира', phone: '+380 67 123 45 67', message: 'Сайт' });
  const b = await post({ name: 'Ира', phone: '067-123-45-67', email: 'ira@ex.com', message: 'Ещё вопрос' });
  assert.equal(b.body.duplicate, true);
  assert.equal(b.body.id, a.body.id);
  assert.equal(clients(t).length, 1);
  const c = t.g.read(`boards/${B}/crms/${C}/clients/${a.body.id}`);
  assert.equal(c.email, 'ira@ex.com', 'пустое поле дополнено');
  const evs = t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/${a.body.id}/events/`)).map((p) => t.g.read(p));
  assert.ok(evs.some((e) => e.type === 'note' && /Повторная заявка/.test(e.text) && /Ещё вопрос/.test(e.text)));
  // По email тоже узнаём
  const byMail = await post({ name: 'И', email: 'IRA@ex.com' });
  assert.equal(byMail.body.id, a.body.id);
  // Сделка закрыта — новая заявка становится новым клиентом
  t.g.put(`boards/${B}/crms/${C}/clients/${a.body.id}`, { ...c, stage: 'st_won' });
  const d = await post({ name: 'Ира', phone: '0671234567' });
  assert.notEqual(d.body.id, a.body.id);
  assert.equal(clients(t).length, 2);
});

test('правила: этап, ответственный по очереди, источник по умолчанию', async () => {
  const t = setup(); seed(t);
  t.g.put(`boards/${B}/crms/${C}`, {
    name: 'Продажи', createdBy: 'u1', access: { u1: 'admin', u2: 'edit', u3: 'view' }, members: ['u1', 'u2', 'u3'],
    stages: [{ id: 'st_new', name: 'Новая' }, { id: 'st_call', name: 'Звонок' }, { id: 'st_won', name: 'Успех', kind: 'won' }],
  });
  const { url } = await enable(t);
  const bad = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { stage: 'st_won' } }, 'u1');
  assert.equal(bad.status, 400);
  const badOwner = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { ownerId: 'u3' } }, 'u1');
  assert.equal(badOwner.status, 400, 'наблюдатель не ведёт клиентов');
  const ok = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { stage: 'st_call', round: true, source: 'Реклама' } }, 'u1');
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.result.rules, { stage: 'st_call', ownerId: '', round: true, source: 'Реклама', sites: [], notify: true });
  const owners = [];
  for (const p of ['1111111', '2222222', '3333333']) {
    const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: p }) });
    const c = t.g.read(`boards/${B}/crms/${C}/clients/${r.body.id}`);
    assert.equal(c.stage, 'st_call');
    assert.equal(c.source, 'Реклама');
    owners.push(c.ownerId);
  }
  assert.deepEqual(owners, ['u1', 'u2', 'u1']);
  await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { round: false, ownerId: 'u2' } }, 'u1');
  const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '4444444', source: 'Telegram' }) });
  const c = t.g.read(`boards/${B}/crms/${C}/clients/${r.body.id}`);
  assert.equal(c.ownerId, 'u2');
  assert.equal(c.source, 'Telegram', 'источник из формы важнее правила');
});

test('разрешённые сайты: браузер только с них, сервисы без Origin — как раньше', async () => {
  const t = setup(); seed(t);
  const { url } = await enable(t);
  const bad = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { sites: 'shop.com, это не сайт' } }, 'u1');
  assert.equal(bad.status, 400);
  const ok = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { sites: 'https://www.Shop.com/landing\nland.example.org' } }, 'u1');
  assert.deepEqual(ok.body.result.rules.sites, ['shop.com', 'land.example.org']);
  const post = (headers, phone) => t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ phone }) });
  assert.equal((await post({ Origin: 'https://shop.com' }, '1000001')).status, 200);
  assert.equal((await post({ Origin: 'https://promo.shop.com' }, '1000002')).status, 200, 'поддомен');
  assert.equal((await post({ Origin: 'https://evil.com' }, '1000003')).status, 403);
  assert.equal((await post({ Referer: 'https://evil.com/x' }, '1000004')).status, 403);
  assert.equal((await post({}, '1000005')).status, 200, 'Tilda, Make, Zapier шлют без Origin');
  assert.equal(siteHost('localhost:8080'), 'localhost');
  assert.equal(siteHost('shop'), '');
});

test('ответственному приходит сообщение о новой и повторной заявке, его можно выключить', async () => {
  const sent = [];
  const t = setup({
    extraFetch: async (url, init) => {
      if (!url.startsWith('https://api.telegram.org/')) return null;
      if (url.endsWith('/sendMessage')) sent.push(JSON.parse(init.body));
      return new Response('{"ok":true,"result":{}}', { status: 200 });
    },
  });
  seed(t);
  t.env.TELEGRAM_BOT_TOKEN = '123:TEST';
  t.g.put('reminders/u2', { tg: { chatId: '42' } });
  const { url } = await enable(t);
  await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { ownerId: 'u2' } }, 'u1');
  const post = (body) => t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const r = await post({ name: 'Олег', phone: '+380501112233', utm_source: 'instagram' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, '42');
  assert.match(sent[0].text, /Новая заявка: Олег/);
  assert.match(sent[0].text, /\+380501112233/);
  assert.match(sent[0].text, /Instagram/);
  assert.match(sent[0].text, /Продажи · Агентство/);
  const btn = sent[0].reply_markup.inline_keyboard[0][0];
  assert.equal(btn.text, 'Открыть клиента');
  assert.equal(btn.url, `https://blocko.cloud/crm.html?b=${B}&crm=${C}&client=${r.body.id}`);

  const again = await post({ name: 'Олег', phone: '0501112233' });
  assert.equal(again.body.duplicate, true);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /Повторная заявка: Олег/);

  const off = await t.call('crmLeadsSave', { boardId: B, crmId: C, rules: { notify: false } }, 'u1');
  assert.equal(off.body.result.rules.notify, false);
  await post({ name: 'Нина', email: 'n@ex.com' });
  assert.equal(sent.length, 2);
});

test('без включённых уведомлений у ответственного заявка всё равно сохраняется', async () => {
  const t = setup({ extraFetch: async (url) => (url.startsWith('https://api.telegram.org/') ? new Response('boom', { status: 500 }) : null) });
  seed(t);
  t.env.TELEGRAM_BOT_TOKEN = '123:TEST';
  t.g.put('reminders/u1', { tg: { chatId: '7' } });
  const { url } = await enable(t);
  const r = await t.req(pathOf(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ира' }) });
  assert.equal(r.status, 200);
  assert.ok(t.g.read(`boards/${B}/crms/${C}/clients/${r.body.id}`));
});
