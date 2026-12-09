// Профиль компании: очистка блоков, статистика без деталей, публикация, заявки на доступ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { cleanBlocks, cleanStyle, computeStats, refreshPublicProfiles } from '../src/company.js';
import { FirestoreRest } from '../src/firestore.js';

const DAY = 86400000;

function seed(t) {
  t.g.put('boards/b1', {
    title: 'Агентство', company: 'Chernov Agency', owner: 'u1', members: ['u1', 'u2', 'u3'],
    users: { u1: { name: 'Анна', role: 'owner', customAvatar: 'https://img.test/a.png' }, u2: { name: 'Борис', role: 'editor' }, u3: { name: 'Клиент', role: 'viewer' } },
    columns: [{ id: 1, name: 'Бэклог' }, { id: 2, name: 'В работе' }, { id: 3, name: 'Готово' }],
    look: { bg: 'https://img.test/bg.jpg', logo: 'https://img.test/logo.png' },
  });
  const now = Date.now();
  t.g.put('boards/b1/cards/c1', { title: 'Секретная задача клиента', columnId: 1, createdAt: now - 2 * DAY });
  t.g.put('boards/b1/cards/c2', { title: 'Отчёт', columnId: 2, createdAt: now - 3 * DAY });
  t.g.put('boards/b1/cards/c3', { title: 'Сайт', columnId: 3, createdAt: now - 10 * DAY, updatedAt: now - DAY });
  t.g.put('boards/b1/cards/c4', { title: 'Старое', columnId: 3, createdAt: now - 40 * DAY, archived: true });
}

const BLOCKS = [
  { id: 'about_1', type: 'about', w: 'half', data: { title: 'О нас', text: 'Делаем сайты', evil: '<script>' } },
  { id: 'hero_1', type: 'hero', data: { name: 'Chernov', logo: 'javascript:alert(1)', cover: 'https://img.test/c.jpg' } },
  { id: 'kpi_1', type: 'kpis', data: { items: ['total', 'done', 'hack'] } },
  { id: 'team_1', type: 'team', data: {} },
  { id: 'c_1', type: 'contacts', data: { email: 'hi@chernov.agency', phone: '+380 (67) 123-45-67<b>', site: 'http://insecure.test' } },
  { id: 'soc_1', type: 'socials', data: { items: [{ kind: 'instagram', url: 'https://instagram.com/x' }, { kind: 'bad', url: 'https://t.me/x' }, { kind: 'x', url: 'ftp://nope' }] } },
  { id: 'x_1', type: 'unknown', data: {} },
  { id: 'acc_1', type: 'access', data: {} },
  { id: 'acc_2', type: 'access', data: {} },
];

test('cleanBlocks: известные типы, https, шапка первая, один блок доступа', () => {
  const b = cleanBlocks(BLOCKS);
  assert.deepEqual(b.map((x) => x.type), ['hero', 'about', 'kpis', 'team', 'contacts', 'socials', 'access']);
  assert.equal(b[0].w, 'full');
  assert.equal(b[0].data.logo, undefined);
  assert.equal(b[0].data.cover, 'https://img.test/c.jpg');
  assert.equal(b[1].w, 'half');
  assert.equal(b[1].data.evil, undefined);
  assert.deepEqual(b[2].data.items, ['total', 'done']);
  assert.equal(b[4].data.site, undefined);
  assert.equal(b[4].data.phone, '+380 (67) 123-45-67');
  assert.deepEqual(b[5].data.items, [{ kind: 'instagram', url: 'https://instagram.com/x' }, { kind: 'website', url: 'https://t.me/x' }]);
  assert.throws(() => cleanBlocks('nope'));
});

test('стиль, услуги, выделение и вид шапки', () => {
  const b = cleanBlocks([
    { type: 'hero', data: { layout: 'overlay', cta: 'Обсудить проект', hl: true } },
    { type: 'services', data: { hl: true, items: [{ icon: 'rocket', title: 'Сайты', price: 'от $500' }, { icon: 'evil', title: 'SEO' }, { title: '' }] } },
    { type: 'kpis', data: { hl: 'yes' } },
  ]);
  assert.equal(b[0].data.layout, 'overlay');
  assert.equal(b[0].data.cta, 'Обсудить проект');
  assert.equal(b[0].data.hl, undefined);
  assert.equal(b[1].data.hl, true);
  assert.deepEqual(b[1].data.items, [{ icon: 'rocket', title: 'Сайты', text: '', price: 'от $500' }, { icon: 'sparkles', title: 'SEO', text: '', price: '' }]);
  assert.equal(b[2].data.hl, undefined);
  assert.deepEqual(cleanStyle({ bg: 'mesh', cards: 'glass', radius: 'x', font: 'serif', motion: 'off', evil: 1 }), { bg: 'mesh', cards: 'glass', radius: 'soft', font: 'serif', motion: 'off' });
});

test('computeStats: только числа, готово — последняя колонка, архив не считается', () => {
  const now = Date.now();
  const s = computeStats({ columns: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }], members: ['a', 'b'], users: {} }, [
    { id: 'x1', columnId: 1, createdAt: now - DAY },
    { id: 'x2', columnId: 2, createdAt: now - DAY },
    { id: 'x3', columnId: 3, createdAt: now - 2 * DAY, updatedAt: now },
    { id: 'x4', columnId: 3, archived: true, createdAt: now - DAY },
  ], now);
  assert.deepEqual([s.total, s.done, s.fresh, s.inProgress, s.rate, s.members], [3, 1, 1, 1, 33, 2]);
  assert.equal(s.created30, 4);
  assert.equal(s.done30, 1);
  assert.equal(s.weeksCreated.length, 12);
  assert.ok(s.activeDays >= 2);
  assert.ok(!JSON.stringify(s).includes('title'));
});

test('профиль: только владелец, публикация без названий задач, заявка и одобрение', async () => {
  const t = setup();
  seed(t);

  // Не владелец — нельзя
  let r = await t.call('getCompanyProfile', { boardId: 'b1' }, 'u2');
  assert.equal(r.status, 403);
  r = await t.call('saveCompanyProfile', { boardId: 'b1', profile: { blocks: BLOCKS } }, 'u2');
  assert.equal(r.status, 403);

  // Публиковать пустой профиль нельзя
  r = await t.call('setCompanyProfilePublic', { boardId: 'b1', public: true }, 'u1');
  assert.equal(r.status, 400);

  r = await t.call('saveCompanyProfile', { boardId: 'b1', profile: { theme: 'glass', accent: '#FF8800', style: { bg: 'grid' }, blocks: BLOCKS } }, 'u1');
  assert.equal(r.body.result.accent, '#ff8800');
  r = await t.call('saveCompanyProfile', { boardId: 'b1', profile: { theme: 'classic', accent: 'pink', style: { bg: 'grid', cards: 'elevated' }, blocks: BLOCKS } }, 'u1');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.publicUrl, null);
  const saved = t.g.read('company_profiles/b1');
  assert.deepEqual([saved.theme, saved.accent, saved.public, saved.blocks.length], ['classic', 'blue', false, 7]);
  assert.deepEqual(saved.style, { bg: 'grid', cards: 'elevated', radius: 'soft', font: 'sans', motion: 'on' });

  r = await t.call('getCompanyProfile', { boardId: 'b1' }, 'u1');
  assert.equal(r.status, 200);
  const g = r.body.result;
  assert.equal(g.stats.total, 3);
  assert.equal(g.stats.done, 1);
  assert.deepEqual(g.team.map((m) => m.name), ['Анна', 'Борис']); // зрители-клиенты не показываются
  assert.equal(g.defaults.logo, 'https://img.test/logo.png');
  assert.match(g.joinUrl, /\?join=b1&r=viewer$/);

  r = await t.call('setCompanyProfilePublic', { boardId: 'b1', public: true }, 'u1');
  assert.equal(r.status, 200);
  const url = r.body.result.url;
  const publicId = new URL(url).searchParams.get('p');
  assert.match(publicId, /^[a-f0-9]{24}$/);
  const pub = t.g.read(`public_profiles/${publicId}`);
  const raw = JSON.stringify(pub);
  assert.ok(!raw.includes('Секретная'), 'названия задач не попадают в публичную копию');
  assert.ok(!raw.includes('В работе'), 'названия колонок тоже');
  assert.ok(!raw.includes('join='), 'ссылки на доску нет без блока');
  assert.equal(pub.boardId, 'b1'); // есть блок «Запрос доступа»
  assert.equal(pub.team.length, 2);
  assert.equal(pub.stats.total, 3);
  assert.equal(pub.style.cards, 'elevated');

  // Блок «Ссылка на доску» — добавляет ссылку для зрителя
  r = await t.call('saveCompanyProfile', { boardId: 'b1', profile: { blocks: [...BLOCKS, { type: 'boardlink', data: { title: 'Ход работ' } }] } }, 'u1');
  assert.equal(r.status, 200);
  assert.ok(JSON.stringify(t.g.read(`public_profiles/${publicId}`)).includes('?join=b1&r=viewer'));

  // Заявка гостя → повтор → одобрение → гость стал зрителем
  r = await t.call('requestProfileAccess', { publicId, message: 'Хочу видеть ход работ' }, 'g1', { email: 'g@x.test' });
  assert.deepEqual(r.body.result, { status: 'pending' });
  r = await t.call('requestProfileAccess', { publicId }, 'g1');
  assert.deepEqual(r.body.result, { status: 'pending' });
  r = await t.call('requestProfileAccess', { publicId }, 'u2');
  assert.equal(r.body.result.status, 'member');
  r = await t.call('getCompanyProfile', { boardId: 'b1' }, 'u1');
  assert.equal(r.body.result.requests.length, 1);
  assert.equal(r.body.result.requests[0].message, 'Хочу видеть ход работ');
  r = await t.call('decideProfileAccess', { boardId: 'b1', uid: 'g1', approve: true }, 'u2');
  assert.equal(r.status, 403);
  r = await t.call('decideProfileAccess', { boardId: 'b1', uid: 'g1', approve: true }, 'u1');
  assert.equal(r.status, 200);
  const board = t.g.read('boards/b1');
  assert.ok(board.members.includes('g1'));
  assert.equal(board.users.g1.role, 'viewer');
  r = await t.call('decideProfileAccess', { boardId: 'b1', uid: 'g1', approve: true }, 'u1');
  assert.equal(r.status, 404);

  // Отклонение: повторная заявка не раньше чем через сутки
  await t.call('requestProfileAccess', { publicId }, 'g2');
  await t.call('decideProfileAccess', { boardId: 'b1', uid: 'g2', approve: false }, 'u1');
  r = await t.call('requestProfileAccess', { publicId }, 'g2');
  assert.equal(r.status, 429);

  // Ежедневное обновление статистики
  t.g.put('boards/b1/cards/c5', { title: 'Новая', columnId: 3, createdAt: Date.now() });
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  assert.equal(await refreshPublicProfiles(db, t.env), 1);
  assert.equal(t.g.read(`public_profiles/${publicId}`).stats.total, 4);

  // Скрыть ссылку → копия удалена, заявки больше не принимаются
  r = await t.call('setCompanyProfilePublic', { boardId: 'b1', public: false }, 'u1');
  assert.equal(r.body.result.public, false);
  assert.equal(t.g.has(`public_profiles/${publicId}`), false);
  r = await t.call('requestProfileAccess', { publicId }, 'g3');
  assert.equal(r.status, 404);

  // Удаление проекта убирает профиль и заявки
  await t.call('setCompanyProfilePublic', { boardId: 'b1', public: true }, 'u1');
  r = await t.call('deleteBoard', { boardId: 'b1' }, 'u1');
  assert.equal(r.status, 200);
  assert.ok(!t.g.paths().some((p) => p.startsWith('company_profiles/') || p.startsWith('public_profiles/') || p.startsWith('access_requests/')));
});
