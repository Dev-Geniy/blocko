'use strict';
// Проверка звука (city/sound-check.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const SC = require('../city/sound-check.js');

test('устройство и браузер узнаём по строке браузера', () => {
  assert.deepStrictEqual(SC.platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1'), { os: 'ios', browser: 'safari' });
  assert.deepStrictEqual(SC.platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) CriOS/124.0 Mobile Safari/604.1'), { os: 'ios', browser: 'chrome' });
  assert.deepStrictEqual(SC.platformOf('Mozilla/5.0 (Linux; Android 14) Chrome/124.0 Mobile Safari/537.36'), { os: 'android', browser: 'chrome' });
  assert.deepStrictEqual(SC.platformOf('Mozilla/5.0 (Windows NT 10.0) Chrome/124.0 Safari/537.36 Edg/124.0'), { os: 'win', browser: 'edge' });
  assert.strictEqual(SC.platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.4 Safari/605.1.15', true).os, 'ios'); // iPad
});

test('инструкция по микрофону — под устройство и причину', () => {
  assert.ok(SC.micTips({ os: 'ios', browser: 'safari' }).some((x) => /аА/.test(x)));
  assert.ok(SC.micTips({ os: 'ios', browser: 'chrome' }).some((x) => /Настройки → Chrome/.test(x)));
  assert.ok(SC.micTips({ os: 'android', browser: 'chrome' }).some((x) => /Разрешения/.test(x)));
  assert.ok(SC.micTips({ os: 'mac', browser: 'chrome' }).some((x) => /Конфиденциальность/.test(x)));
  assert.ok(SC.micTips({ os: 'win', browser: 'chrome' }, 'busy').some((x) => /Zoom/.test(x)));
  assert.ok(SC.speakerTips({ os: 'ios' }).length >= 2);
});

test('коллега рядом: слышу ли я его и слышит ли он меня', () => {
  const ok = { mic: true, gain: 1, pulled: true, track: true, flow: true, playing: true, blocked: false };
  assert.strictEqual(SC.peerLine(ok, true, true, true).me.ok, true);
  assert.strictEqual(SC.peerLine(ok, true, true, true).them.ok, true);
  assert.strictEqual(SC.peerLine(ok, false, true, true).them.ok, false); // мой звук до него не доходит
  assert.strictEqual(SC.peerLine(ok, null, false, true).them.ok, null); // мой микрофон выключен — не беда
  assert.strictEqual(SC.peerLine({ ...ok, blocked: true }, true, true, true).me.ok, false);
  assert.strictEqual(SC.peerLine({ ...ok, flow: false }, true, true, true).me.ok, false);
  assert.strictEqual(SC.peerLine({ ...ok, mic: false }, true, true, true).me.ok, null);
  assert.strictEqual(SC.peerLine({ ...ok, gain: 0 }, true, true, false).them.ok, null);
});
