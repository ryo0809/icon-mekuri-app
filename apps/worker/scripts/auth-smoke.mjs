import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';

const clientId = 'test-desktop';
const redirect = 'http://127.0.0.1:43210/';
const { privateKey, publicKey } = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(publicKey), kid: 'test-key', alg: 'RS256' };
const grants = new Map();
const hash = value => createHash('sha256').update(value).digest('base64url');
const runtime = new Miniflare(convertV4MiniflareOptions({
  modules: true, scriptPath: 'dist/index.js', compatibilityDate: '2026-04-01',
  d1Databases: ['DB'], bindings: { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: 'fixture' },
  outboundService: async request => {
    if (request.url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
    assert.equal(request.url, 'https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(await request.text());
    const grant = grants.get(form.get('code'));
    assert.ok(grant);
    grants.delete(form.get('code'));
    assert.equal(form.get('client_id'), clientId);
    assert.equal(form.get('client_secret'), 'fixture');
    assert.equal(form.get('redirect_uri'), redirect);
    assert.equal(hash(form.get('code_verifier')), grant.challenge);
    const token = await new SignJWT({ nonce: grant.nonce }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .setSubject(grant.userId).setIssuer('https://accounts.google.com').setAudience(grant.audience)
      .setIssuedAt().setExpirationTime('1m').sign(privateKey);
    return Response.json({ id_token: token });
  },
}));
function post(path, body) {
  return runtime.dispatchFetch('https://app.test' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}
function api(path, token, method = 'GET') {
  return runtime.dispatchFetch('https://app.test/api/' + path, { method, headers: { Authorization: 'Bearer ' + token } });
}
async function start(userId, overrides) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = hash(verifier);
  const response = await post('/auth/start', { redirect, challenge });
  assert.equal(response.status, 200);
  const { url, state } = await response.json();
  const params = new URL(url).searchParams;
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), challenge);
  assert.equal(params.get('state'), state);
  const code = randomBytes(32).toString('hex');
  grants.set(code, { userId, challenge, nonce: params.get('nonce'), audience: clientId, ...overrides });
  return { code, verifier, state };
}
try {
  const db = await runtime.getD1Database('DB');
  for (const file of (await readdir('migrations')).filter(f => f.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + file, 'utf8');
    await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)));
  }
  const formPost = await runtime.dispatchFetch('https://app.test/auth/start', { method: 'POST', body: 'text' });
  assert.equal(formPost.status, 415);
  assert.equal((await post('/auth/start', { redirect: 'https://invalid.test/', challenge: hash('test') })).status, 400);
  const exchange = attempt => post('/auth/exchange', attempt);
  const attempt = await start('alice');
  assert.equal((await exchange({ ...attempt, verifier: randomBytes(32).toString('base64url') })).status, 401);
  const signedIn = await exchange(attempt);
  if (signedIn.status !== 200) throw new Error('Fixture exchange failed: ' + await signedIn.text());
  const alice = await signedIn.json();
  assert.equal(alice.userId, 'alice');
  assert.equal((await exchange(attempt)).status, 401);
  assert.equal((await exchange(await start('alice', { audience: 'someone-else' }))).status, 401);
  assert.equal((await exchange(await start('alice', { nonce: 'old' }))).status, 401);
  const stale = await start('alice');
  await db.prepare('UPDATE login_attempts SET expires_at = 0 WHERE state = ?').bind(stale.state).run();
  assert.equal((await exchange(stale)).status, 401);

  const bob = await (await exchange(await start('bob'))).json();
  assert.deepEqual(await (await api('users/alice/calendar', alice.token)).json(), { userId: 'alice', icons: [] });
  assert.equal((await api('users/bob/calendar', alice.token)).status, 404);
  assert.equal((await api('users/alice/calendar', bob.token, 'POST')).status, 404);
  assert.equal((await api('session', alice.token, 'DELETE')).status, 204);
  assert.equal((await api('users/alice/calendar', alice.token)).status, 401);
  assert.equal((await api('users/bob/calendar', bob.token)).status, 200);
  await db.prepare('UPDATE sessions SET expires_at = 0 WHERE token_hash = ?').bind(hash(bob.token)).run();
  assert.equal((await api('users/bob/calendar', bob.token)).status, 401);
  console.log('Worker OAuth exchange, ID token verification, account isolation, expiry and revocation passed.');
} finally {
  await runtime.dispose();
}
