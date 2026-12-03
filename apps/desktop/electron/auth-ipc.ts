import { ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { apiOrigin, login, type Session } from './login.js';

export function registerAuth(window: BrowserWindow, entryUrl: string) {
  const origin = apiOrigin(process.env.ICON_MEKURI_API_URL);
  let session: Session | undefined;
  let pending: AbortController | undefined;
  const channels: string[] = [];
  function handle(channel: string, action: () => unknown) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent) => {
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== entryUrl) throw new Error('Invalid sender');
      return action();
    });
    channels.push(channel);
  }
  async function request(path: string, method: string, current: Session) {
    return fetch(origin + path, { method, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: 'Bearer ' + current.token } });
  }
  handle('account:login', async () => {
    if (pending || session) throw new Error('ログイン状態を確認してください。');
    const controller = new AbortController();
    pending = controller;
    const timeout = AbortSignal.timeout(5 * 60_000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    try {
      const result = await login(origin, url => shell.openExternal(url), signal);
      signal.throwIfAborted();
      session = result;
      return { ok: true };
    } catch (error) {
      if (timeout.aborted) return { ok: false, message: 'ログインの有効期限が切れました。もう一度お試しください。' };
      if (controller.signal.aborted || (error instanceof Error && error.message === 'ログインをキャンセルしました。')) {
        return { ok: false, message: 'ログインをキャンセルしました。' };
      }
      return { ok: false, message: 'ログインできませんでした。Workerへの接続とGoogleの設定を確認してください。' };
    } finally {
      pending = undefined;
    }
  });
  handle('account:cancel', () => pending?.abort());
  handle('account:calendar', async () => {
    const current = session;
    if (!current) return null;
    if (current.expiresAt <= Date.now()) { session = undefined; return null; }
    const response = await request('/api/users/' + encodeURIComponent(current.userId) + '/calendar', 'GET', current);
    if (session !== current) return null;
    if (response.status === 401) { session = undefined; return null; }
    if (!response.ok) throw new Error('カレンダーを取得できませんでした。');
    const calendar = await response.json();
    if (calendar.userId !== current.userId) throw new Error('カレンダーの利用者を確認できませんでした。');
    return session === current ? { userId: current.userId, expiresAt: current.expiresAt } : null;
  });
  handle('account:logout', async () => {
    const current = session;
    if (!current) return;
    const response = await request('/api/session', 'DELETE', current);
    if (!response.ok && response.status !== 401) throw new Error('ログアウトを再試行してください。');
    if (session === current) session = undefined;
  });
  window.once('closed', () => {
    pending?.abort();
    session = undefined;
    for (const channel of channels) ipcMain.removeHandler(channel);
  });
}
