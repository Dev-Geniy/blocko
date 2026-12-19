// Новогодний подарок: сезон, призы по весам (пробный +30 дней — только на пробном), один приз на аккаунт,
// действие призов (место, память, видео, скидка на счёт не больше $50), предпросмотр без записи.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { giftSeason, prizePool, pickPrize, prizeEffect, _clock } from '../src/gifts.js';
import { limitsFor, giftDiscount, priceInvoice } from '../src/billing.js';
import { videoAllowance } from '../src/calls.js';

const DAY = 864e5;
const SEASON = Date.parse('2026-12-25T12:00:00+02:00');
const EMAIL = { email: 'a@example.com', firebase: { sign_in_provider: 'google.com' } };

test('сезон: с 20 декабря по 15 января по Киеву', () => {
  assert.equal(giftSeason(Date.parse('2026-12-19T23:00:00+02:00')), 0);
  assert.equal(giftSeason(Date.parse('2026-12-20T00:10:00+02:00')), 2027);
  assert.equal(giftSeason(Date.parse('2027-01-15T22:00:00+02:00')), 2027);
  assert.equal(giftSeason(Date.parse('2027-01-16T00:10:00+02:00')), 0);
});

test('призы: +30 дней пробного только на пробном, веса работают', () => {
  const now = SEASON;
  assert.ok(!prizePool({ plan: 'free' }, now).some((p) => p.id === 'trial30'));
  assert.ok(!prizePool({ plan: 'team', paidUntil: now + 9 * DAY }, now).some((p) => p.id === 'trial30'));
  assert.ok(prizePool({ plan: 'trial', trialEndsAt: now + 5 * DAY }, now).some((p) => p.id === 'trial30'));
  const pool = prizePool({ plan: 'free' }, now);
  assert.equal(pool.reduce((s, p) => s + p.weight, 0), 100);
  assert.equal(pickPrize(pool, 0), 'storage270');
  assert.equal(pickPrize(pool, 0.999), 'santa');
  const count = {};
  for (let k = 0; k < 10000; k++) { const id = pickPrize(pool, k / 10000); count[id] = (count[id] || 0) + 1; }
  assert.equal(count.storage270, 3500);
  assert.equal(count.santa, 500);
});

test('действие призов: память и место поверх тарифа, видео, +30 дней пробного', () => {
  const now = SEASON;
  const s = prizeEffect('storage270', {}, 2027, now);
  assert.equal(new Date(s.until).toISOString(), '2027-12-31T22:00:00.000Z');
  assert.equal(limitsFor({ plan: 'free', ...s.patch }, now).storageLimit, (10 + 270) * 1048576);
  const seat = prizeEffect('seat1', {}, 2027, now);
  assert.equal(limitsFor({ plan: 'free', ...seat.patch }, now).editorsLimit, 3);
  assert.equal(limitsFor({ plan: 'free', ...seat.patch }, now + 92 * DAY).editorsLimit, 2);
  const v = prizeEffect('video20', {}, 2027, now);
  assert.equal(videoAllowance({ plan: 'free', ...v.patch }, now).limit, 60 + 300);
  assert.equal(videoAllowance({ plan: 'team', paidUntil: now + 30 * DAY, ...v.patch }, now).limit, 1200 + 1200);
  const tr = prizeEffect('trial30', { plan: 'trial', trialEndsAt: now + 5 * DAY }, 2027, now);
  assert.equal(tr.patch.trialEndsAt, now + 35 * DAY);
});

test('скидка-подарок: $27 или 27% не больше $50, только до конца марта и до оплаты', () => {
  const now = SEASON;
  const q = priceInvoice({ seats: 10, months: 12 }); // $400
  const usd = { giftOff: prizeEffect('off27usd', {}, 2027, now).patch.giftOff };
  assert.equal(giftDiscount(usd, q, now).giftOffUsd, 27);
  const pct = { giftOff: prizeEffect('off27pct', {}, 2027, now).patch.giftOff };
  assert.equal(giftDiscount(pct, q, now).giftOffUsd, 50);
  const small = priceInvoice({ seats: 2, months: 1 }); // $8
  assert.equal(giftDiscount(pct, small, now).giftOffUsd, 2.16);
  assert.equal(giftDiscount({ giftOff: { ...usd.giftOff, used: true } }, q, now), null);
  assert.equal(giftDiscount(usd, q, Date.parse('2027-04-01T01:00:00+03:00')), null);
});

test('giftOpen: один приз на аккаунт, повтор показывает тот же; без сезона и без входа — нельзя; предпросмотр ничего не пишет', async () => {
  const t = setup();
  const real = _clock.now;
  try {
    _clock.now = () => Date.parse('2026-12-19T12:00:00+02:00');
    let r = await t.call('giftOpen', {}, 'u1', EMAIL);
    assert.equal(r.body.error.status, 'failed-precondition');
    r = await t.call('giftOpen', { preview: true }, 'u1', EMAIL);
    assert.ok(r.body.result.prize);
    assert.equal(r.body.result.preview, true);
    assert.equal(t.g.read('gifts/u1_2027'), null);

    _clock.now = () => SEASON;
    r = await t.call('giftStatus', {}, 'u1', EMAIL);
    assert.equal(r.body.result.canOpen, true);
    assert.equal(r.body.result.promo.limit, 100);
    r = await t.call('giftOpen', {}, 'u1');
    assert.equal(r.body.error.status, 'permission-denied'); // без почты (аноним) — нельзя
    r = await t.call('giftOpen', {}, 'u1', EMAIL);
    const first = r.body.result;
    assert.equal(first.already, false);
    assert.ok(t.g.read('gifts/u1_2027'));
    r = await t.call('giftOpen', {}, 'u1', EMAIL);
    assert.equal(r.body.result.already, true);
    assert.equal(r.body.result.prize, first.prize);
    r = await t.call('giftStatus', {}, 'u1', EMAIL);
    assert.equal(r.body.result.canOpen, false);
    assert.equal(r.body.result.gift.prize, first.prize);
  } finally { _clock.now = real; }
});

test('счёт со скидкой-подарком: цена ниже, после оплаты скидка использована', async () => {
  const t = setup();
  t.g.put('billing/u1', { plan: 'free', giftOff: { kind: 'usd', until: Date.now() + 30 * DAY, used: false } });
  let r = await t.call('quoteInvoice', { seats: 3, months: 12 }, 'u1', EMAIL);
  assert.equal(r.body.result.giftOffUsd, 27);
  r = await t.call('createInvoice', { seats: 3, months: 12 }, 'u1', EMAIL);
  const inv = r.body.result;
  assert.equal(inv.giftOffUsd, 27);
  assert.equal(inv.usd, 120 - 27);
});
