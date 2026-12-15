// Ключи звонков создаются сами при деплое сервера.
//
// Если у сервера (Cloudflare Worker «blocko-api») ещё нет ключей звонков, этот шаг
// основным токеном Cloudflare создаёт:
//   - приложение Realtime SFU (групповые звонки) → CF_REALTIME_APP_ID, CF_REALTIME_APP_SECRET
//   - ключ TURN (звонки 1 на 1 в строгих сетях)  → CF_TURN_KEY_ID, CF_TURN_KEY_TOKEN
// и пишет их в файл для `wrangler secret bulk`. Значения ключей в журнал не попадают.
// Если ключи у сервера уже есть, ничего не создаётся: новые приложения при каждом деплое не плодятся.
//
// Токену Cloudflare нужно право «Account → Realtime → Edit» (в старых аккаунтах «Calls»).
// Без него шаг только предупреждает, деплой продолжается.
//
// Запуск: node scripts/cf-call-keys.mjs <файл со списком секретов сервера (JSON)> <куда записать новые ключи>
// Окружение: CF_TOKEN, CF_ACCOUNT.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://api.cloudflare.com/client/v4/accounts';
const PERMISSION_HINT = 'Добавьте токену CLOUDFLARE_API_TOKEN право «Account → Realtime → Edit» (Cloudflare → My Profile → API Tokens → Edit) и запустите деплой снова.';

/** Новый путь API и старый (до переименования Calls → Realtime) */
const PATHS = {
  sfu: ['realtime/sfu_apps', 'calls/apps'],
  turn: ['realtime/turn_keys', 'calls/turn_keys'],
};

/** Имена секретов, которые уже есть у сервера (вывод `wrangler secret list --format json`) */
export function secretNames(text) {
  try {
    const list = JSON.parse(text);
    return new Set((Array.isArray(list) ? list : []).map((s) => s && s.name).filter(Boolean));
  } catch (e) {
    return new Set();
  }
}

/** Что нужно создать: sfu и/или turn, если хоть одного из их секретов нет */
export function missing(names) {
  return {
    sfu: !(names.has('CF_REALTIME_APP_ID') && names.has('CF_REALTIME_APP_SECRET')),
    turn: !(names.has('CF_TURN_KEY_ID') && names.has('CF_TURN_KEY_TOKEN')),
  };
}

const errText = (j) => ((j && j.errors) || []).map((e) => `${e.code}: ${e.message}`).join('; ') || 'нет ответа';
const isNoRoute = (status, j) => status === 404 || ((j && j.errors) || []).some((e) => e.code === 7003 || e.code === 7000);
const isDenied = (status, j) => status === 401 || status === 403 || ((j && j.errors) || []).some((e) => e.code === 10000 || e.code === 9109);

async function create(kind, { token, account, fetchImpl, name }) {
  let last = { status: 0, j: null };
  for (const path of PATHS[kind]) {
    const res = await fetchImpl(`${API}/${encodeURIComponent(account)}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    let j = null;
    try { j = await res.json(); } catch (e) { /* пустой ответ */ }
    last = { status: res.status, j };
    if (res.ok && j && j.success && j.result) return { ok: true, result: j.result };
    if (!isNoRoute(res.status, j)) break; // старый путь пробуем, только если нового нет
  }
  return { ok: false, denied: isDenied(last.status, last.j), error: errText(last.j) };
}

/**
 * Создаёт недостающие ключи. Возвращает { secrets, notes }:
 * secrets — то, что записать на сервер; notes — строки для журнала (без значений ключей).
 */
export async function makeCallKeys({ names, token, account, fetchImpl = fetch, stamp = new Date().toISOString().slice(0, 10) }) {
  const need = missing(names);
  const secrets = {};
  const notes = [];
  if (!need.sfu && !need.turn) {
    notes.push('Ключи звонков у сервера уже есть, ничего не создаю.');
    return { secrets, notes };
  }
  if (!token || !account) {
    notes.push('::warning::Нет CLOUDFLARE_API_TOKEN или CLOUDFLARE_ACCOUNT_ID, ключи звонков не созданы.');
    return { secrets, notes };
  }
  if (need.sfu) {
    const r = await create('sfu', { token, account, fetchImpl, name: `blocko-calls ${stamp}` });
    if (r.ok && r.result.uid && r.result.secret) {
      secrets.CF_REALTIME_APP_ID = r.result.uid;
      secrets.CF_REALTIME_APP_SECRET = r.result.secret;
      notes.push('Создано приложение Cloudflare Realtime для групповых звонков.');
    } else {
      notes.push(`::warning::Не удалось создать приложение Realtime (${r.ok ? 'в ответе нет ключа' : r.error}).${r.denied ? ` ${PERMISSION_HINT}` : ''}`);
    }
  }
  if (need.turn) {
    const r = await create('turn', { token, account, fetchImpl, name: `blocko-turn ${stamp}` });
    const key = r.ok ? (r.result.key || r.result.secret) : '';
    if (r.ok && r.result.uid && key) {
      secrets.CF_TURN_KEY_ID = r.result.uid;
      secrets.CF_TURN_KEY_TOKEN = key;
      notes.push('Создан ключ TURN для звонков 1 на 1.');
    } else {
      notes.push(`::warning::Не удалось создать ключ TURN (${r.ok ? 'в ответе нет ключа' : r.error}).${r.denied ? ` ${PERMISSION_HINT}` : ''}`);
    }
  }
  return { secrets, notes };
}

async function main() {
  const [listFile, outFile] = process.argv.slice(2);
  let text = '[]';
  try { text = readFileSync(listFile, 'utf8'); } catch (e) { /* нет списка — считаем, что ключей нет */ }
  const { secrets, notes } = await makeCallKeys({
    names: secretNames(text),
    token: (process.env.CF_TOKEN || '').trim(),
    account: (process.env.CF_ACCOUNT || '').trim(),
  });
  for (const n of notes) console.log(n);
  writeFileSync(outFile, JSON.stringify(secrets));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => {
    console.log(`::warning::Ключи звонков не созданы: ${e && e.message ? e.message : e}`);
    process.exit(0);
  });
}
