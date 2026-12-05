import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { ipcMain, dialog, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { apiOrigin, login, type Session } from './login.js';

export function registerAuth(window: BrowserWindow, entryUrl: string) {
  const origin = apiOrigin(process.env.ICON_MEKURI_API_URL);
  let session: Session | undefined;
  let pending: AbortController | undefined;
  const channels: string[] = [];
  const expectedFile = realpathSync.native(fileURLToPath(entryUrl));
  function isEntryPage(address: string) {
    if (address === entryUrl) return true;
    // Chromium and Node can use different Windows short/long names for the same file.
    try {
      const url = new URL(address);
      if (url.protocol !== 'file:' || url.host || url.search || url.hash) return false;
      return realpathSync.native(fileURLToPath(url)) === expectedFile;
    } catch { return false; }
  }
  function handle(channel: string, action: (...args: unknown[]) => unknown) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent,...args:unknown[]) => {
      if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
          !isEntryPage(event.senderFrame.url)) throw new Error('Invalid sender');
      return action(...args);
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
      const result = await login(origin, url => shell.openExternal(url), signal, () => {
        if (window.isDestroyed()) return;
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
      });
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
  handle('account:workspace', async (owner, path, data) => {
    const current=session;
    if (!current || current.userId!==owner || current.expiresAt<=Date.now()) throw new Error('再ログインしてください。');
    const imagePath=/^images\/[0-9a-f-]{36}(?:\/thumb)?$/;
    const monthPath=/^months\/(?!0000)\d{4}-(?:0[1-9]|1[0-2])(?:\/(?:approve|adopt|regenerate|retry|discardDay|cancelMonth|adoptMonth))?$/;
    if(typeof path!=='string' || !(monthPath.test(path)||imagePath.test(path)||['images','source','slack/view','slack/connect','slack/disconnect','slack/time'].includes(path))) throw new Error('不明な操作です。');
    let body:BodyInit|undefined;
    if(path==='images') {
      if(!(data instanceof Uint8Array) || data.byteLength>4194304) throw new Error('元画像は4MB以下にしてください。');
      body=new Uint8Array(data);
    } else if(data!==undefined) {
      body=JSON.stringify(data);
      if(body.length>16384) throw new Error('入力が長すぎます。');
    }
    const response=await fetch(origin+'/api/users/'+encodeURIComponent(current.userId)+'/'+path,{
      method:body===undefined?'GET':'POST', redirect:'error',signal:AbortSignal.timeout(60000),
      headers:{Authorization:'Bearer '+current.token,'Content-Type':path==='images'?'application/octet-stream':'application/json'},
      ...(body===undefined?{}:{body}),
    });
    if(!response.ok) {
      const result=await response.json().catch(()=>({}));
      throw new Error(typeof result.error==='string'?result.error:'処理に失敗しました。');
    }
    const result=imagePath.test(path)?await response.arrayBuffer():await response.json();
    if(session!==current) throw new Error('利用者が変わりました。');
    if(path==='slack/connect') {
      const url=new URL(result.url);
      const slackConsent=url.origin==='https://slack.com' && url.pathname==='/oauth/v2/authorize';
      const fixture=url.origin===origin && url.hostname==='127.0.0.1' && url.pathname==='/local/slack/authorize';
      if(url.username||url.password||(!slackConsent&&!fixture))throw new Error('Slack認可先を確認できませんでした。');
      await shell.openExternal(url.href);
      return {ok:true};
    }
    return result;
  });
  handle('account:save',async(owner,id,day)=>{
    const current=session;
    if(!current || current.userId!==owner || typeof id!=='string' || !/^[0-9a-f-]{36}$/.test(id) ||
      typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error('画像を選んでください。');
    const response=await request('/api/users/'+encodeURIComponent(current.userId)+'/images/'+id,'GET',current);
    if(!response.ok || session!==current) throw new Error('画像を取得できませんでした。');
    const bytes=new Uint8Array(await response.arrayBuffer());
    const output=await dialog.showSaveDialog(window,{defaultPath:day+'.png',filters:[{name:'PNG画像',extensions:['png']}]});
    if(output.canceled || !output.filePath || session!==current) return false;
    await writeFile(output.filePath,bytes);
    return true;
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
