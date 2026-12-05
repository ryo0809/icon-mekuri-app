import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export function apiOrigin(value = 'http://127.0.0.1:8787') {
  const url = new URL(value);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) ||
      url.username || url.password || url.href !== url.origin + '/') throw new Error('WorkerのURLを確認してください。');
  return url.origin;
}

export interface Session { token: string; userId: string; expiresAt: number }

export async function login(origin: string, openBrowser: (url: string) => Promise<void>, signal: AbortSignal, onBrowserReturn: () => void): Promise<Session> {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  let state: string | undefined;
  let redirect = '';
  let receive!: (code: string | null) => void;
  const callback = new Promise<string | null>(resolve => { receive = resolve; });
  const server = createServer((req, res) => {
    const url = new URL(redirect);
    const parameters = new URLSearchParams(req.url?.split('?')[1]);
    if (req.method !== 'GET' || req.url?.split('?')[0] !== '/' || req.headers.host !== url.host ||
        !state || parameters.get('state') !== state) {
      res.writeHead(400).end();
      return;
    }
    state = undefined;
    const nonce = randomBytes(16).toString('base64');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'` })
      .end(`<!doctype html><html lang="ja"><meta charset="utf-8"><title>アイコンめくり</title>
        <p>認証結果をアイコンめくりに渡しました。このタブは閉じて構いません。</p>
        <script nonce="${nonce}">history.replaceState(null, '', '/'); window.close();</script></html>`);
    receive(parameters.has('error') ? null : parameters.get('code'));
  });
  const abort = () => receive(null);
  signal.addEventListener('abort', abort, { once: true });
  async function post(path: string, data: unknown) {
    const response = await fetch(origin + path, {
      method: 'POST', redirect: 'error', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('ログインできませんでした。WorkerとGoogleの設定を確認してください。');
    return response.json();
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const start = await post('/auth/start', { challenge, redirect });
    const url = new URL(start.url);
    if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth' || url.username || url.password ||
        typeof start.state !== 'string' || !start.state || url.searchParams.get('state') !== start.state ||
        url.searchParams.get('redirect_uri') !== redirect || url.searchParams.get('code_challenge') !== challenge) {
      throw new Error('認証先を確認できませんでした。');
    }
    state = start.state;
    signal.throwIfAborted();
    await openBrowser(url.href);
    const code = await callback;
    signal.throwIfAborted();
    onBrowserReturn();
    if (!code) throw new Error('ログインをキャンセルしました。');
    const session = await post('/auth/exchange', { state: start.state, verifier, code });
    if (typeof session.userId !== 'string' || !session.userId || typeof session.token !== 'string' ||
        !/^[a-zA-Z0-9_-]{43}$/.test(session.token) || !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= Date.now()) {
      throw new Error('セッションを確認できませんでした。');
    }
    return session;
  } finally {
    signal.removeEventListener('abort', abort);
    server.close();
    server.closeAllConnections();
  }
}
