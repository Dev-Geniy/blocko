// Общие помощники тестов: поддельный Google, Firebase ID-токены, вызовы Worker.
import { generateKeyPairSync, createSign, createHash } from 'node:crypto';
import { handle } from '../src/index.js';
import { createFakeGoogle } from './fake-google.js';

export const PROJECT = 'blocko-pro';
const sa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account', project_id: PROJECT, private_key_id: 'k1', client_email: 'firebase-adminsdk@blocko-pro.iam.gserviceaccount.com',
  private_key: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const idKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...idKey.publicKey.export({ format: 'jwk' }), kid: 'id1', alg: 'RS256', use: 'sig' };
const b64u = (s) => Buffer.from(s).toString('base64url');

export function idToken(uid, over = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'id1', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: uid, iat: now - 10, exp: now + 3600, name: `Name ${uid}`, ...over }));
  const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(idKey.privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

export const challengeOf = (verifier) => createHash('sha256').update(verifier).digest('base64url');

export const BASE = 'https://api.test';

/** extraFetch(url, init) — ответы «внешних» сайтов (документ клиента CIMD); null — не наш адрес */
export function setup({ extraFetch } = {}) {
  const g = createFakeGoogle();
  const fetchImpl = async (url, init) => {
    if (String(url).includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [JWK] }), { headers: { 'cache-control': 'public, max-age=600' } });
    }
    if (extraFetch) { const r = await extraFetch(String(url), init); if (r) return r; }
    return g.fetch(url, init);
  };
  const env = { FIREBASE_SERVICE_ACCOUNT: SERVICE_ACCOUNT, FIREBASE_PROJECT_ID: PROJECT, ALLOWED_ORIGINS: 'https://blocko.cloud', SITE_URL: 'https://blocko.cloud' };
  const deps = { fetch: fetchImpl };

  /** Операция сайта (POST /<name>, Firebase ID-токен) */
  async function call(name, data, uid = 'u1', over = {}) {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://blocko.cloud' };
    if (uid) headers.Authorization = `Bearer ${idToken(uid, over)}`;
    const res = await handle(new Request(`${BASE}/${name}`, { method: 'POST', headers, body: JSON.stringify({ data }) }), env, deps);
    return { status: res.status, body: await res.json() };
  }

  /** Произвольный запрос к Worker */
  async function req(path, init = {}) {
    const res = await handle(new Request(`${BASE}${path}`, { redirect: 'manual', ...init }), env, deps);
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch (e) { body = text; }
    return { status: res.status, body, headers: res.headers };
  }

  return { g, env, call, req };
}

/** Полный вход Claude: регистрация → authorize → согласие → токены */
export async function connect(t, uid = 'u1', redirect = 'https://claude.ai/api/mcp/auth_callback') {
  const reg = await t.req('/oauth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect] }) });
  const clientId = reg.body.client_id;
  const verifier = 'v'.repeat(50);
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challengeOf(verifier), code_challenge_method: 'S256', state: 'st1' });
  const auth = await t.req(`/oauth/authorize?${q}`);
  const requestId = new URL(auth.headers.get('Location')).hash.split('request=')[1];
  const ok = await t.call('approveClaudeConnection', { request: requestId, allow: true }, uid);
  const code = new URL(ok.body.result.redirect).searchParams.get('code');
  const tok = await t.req('/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: clientId }).toString(),
  });
  return { clientId, verifier, ...tok.body };
}
