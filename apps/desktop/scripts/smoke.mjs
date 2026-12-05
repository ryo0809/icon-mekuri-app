// Exercise the built entry point and its real renderer without exposing a test IPC.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { app, shell } from 'electron';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

let generation = 0;
let callbackMode = 'cancel';
let active;
const sources = new Map();
const sourceId='00000000-0000-4000-8000-000000000006';
let attempt;
const api = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw=Buffer.concat(chunks);
  const data = chunks.length && req.headers['content-type']!=='application/octet-stream' ? JSON.parse(raw) : {};
  function send(status, body) { res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)); }
  if (req.url === '/auth/start') {
    const state = randomBytes(32).toString('base64url');
    attempt = { ...data, state };
    const params = new URLSearchParams({ state, redirect_uri: data.redirect, code_challenge: data.challenge });
    return send(200, { state, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params });
  }
  if (req.url === '/auth/exchange') {
    if (data.state !== attempt.state || data.code !== 'test-code' ||
        createHash('sha256').update(data.verifier).digest('base64url') !== attempt.challenge) return send(401, {});
    active = { userId: 'user-' + ++generation, token: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 3600_000 };
    return send(200, active);
  }
  if (!active || req.headers.authorization !== 'Bearer ' + active.token) return send(401, {});
  if (req.url === '/api/session' && req.method === 'DELETE') {
    active = undefined;
    return send(204);
  }
  if (req.url === '/api/users/' + active.userId + '/calendar') return send(200, { userId: active.userId, icons: [] });
  const base='/api/users/'+active.userId+'/';
  if(req.url===base+'slack/view')return send(200,{zone:'Asia/Tokyo',clock:'00:00',override:null,planned:Date.now(),link:null});
  if(req.url.startsWith(base+'months/')) return send(200,{days:[],jobs:[],revisions:[],deliveries:[],previous:null,remaining:10000,bytes:0,capacity:1e9,waiting:0});
  if(req.url===base+'images') {sources.set(active.userId,raw);return send(201,{id:sourceId});}
  if(req.url===base+'images/'+sourceId && sources.has(active.userId)) {res.writeHead(200,{'Content-Type':'image/png'}).end(sources.get(active.userId));return;}
  send(404, {});
});
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
process.env.ICON_MEKURI_API_URL = 'http://127.0.0.1:' + api.address().port;
shell.openExternal = async (value) => {
  const url = new URL(value);
  const back = new URL(url.searchParams.get('redirect_uri'));
  back.searchParams.set('state', url.searchParams.get('state'));
  if (callbackMode === 'cancel') back.searchParams.set('error', 'access_denied');
  else back.searchParams.set('code', 'test-code');
  const response = await fetch(back);
  assert.equal(response.status, 200);
  const html = await response.text();
  const nonce = html.match(/<script nonce="([^"]+)"/)?.[1];
  assert.ok(nonce && response.headers.get('content-security-policy')?.includes("script-src 'nonce-" + nonce + "'"));
  assert.ok(html.includes('window.close()'));
};

app.setPath('userData', mkdtempSync(join(tmpdir(), 'icon-mekuri-smoke-')));
const deadline = setTimeout(() => {
  console.error('Desktop smoke test timed out');
  app.exit(1);
}, 20000);

async function verify(window) {
  const web = window.webContents;
  const preferences = web.getLastWebPreferences();
  assert.equal(preferences.sandbox, true);
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.nodeIntegration, false);
  async function waitFor(expression) {
    const start = Date.now();
    while (!await web.executeJavaScript(expression)) {
      if (Date.now() - start > 6000) throw new Error(expression + ' timed out: ' + await web.executeJavaScript('document.body.innerText'));
      await delay(50);
    }
  }
  async function click(label) {
    const button = `[...document.querySelectorAll('button')].find(b => b.textContent === ${JSON.stringify(label)})`;
    await waitFor('Boolean(' + button + ')');
    await web.executeJavaScript(button + '.click()');
  }
  await click('Googleでログイン');
  await waitFor("document.body.textContent.includes('ログインをキャンセルしました')");
  assert.equal(await web.executeJavaScript("Boolean(document.querySelector('input[type=file]'))"), false);
  callbackMode = 'accept';
  await click('Googleでログイン');
  await click('設定');
  await waitFor("Boolean(document.querySelector('input[type=file]'))");
  assert.equal(active.userId, 'user-1');
  assert.ok(window.isVisible(), 'Browser return should show the hidden app');
  assert.equal(await web.executeJavaScript('typeof window.require'), 'undefined');
  await web.executeJavaScript(`(async () => {
    const canvas = document.createElement('canvas');
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const selection = new DataTransfer();
    selection.items.add(new File([png], 'preview.png', {type: 'image/png'}));
    const input = document.querySelector('input[type=file]');
    input.files = selection.files;
    input.dispatchEvent(new Event('change', {bubbles: true}));
  })()`);
  await waitFor("Boolean(document.querySelector('img')?.naturalWidth)");
  await click('ログアウト');
  await click('Googleでログイン');
  await waitFor("Boolean(document.querySelector('#month'))");
  assert.equal(active.userId, 'user-2');
  assert.equal(await web.executeJavaScript("Boolean(document.querySelector('img'))"), false);
  active = undefined;
  await web.executeJavaScript("window.dispatchEvent(new Event('focus'))");
  await waitFor("document.body.textContent.includes('有効期限が切れました')");
}

app.once('browser-window-created', (_event, window) => {
  // The hidden CI window still needs Chromium frames to decode the selected image.
  window.webContents.setBackgroundThrottling(false);
  window.hide();
  window.webContents.once('did-finish-load', async () => {
    try {
      await verify(window);
      console.log('Desktop smoke test passed');
      clearTimeout(deadline);
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
await import('../dist/main/main.js');
