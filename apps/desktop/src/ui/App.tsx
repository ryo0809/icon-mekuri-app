import { useEffect, useState } from 'react';
import { Workspace } from './Workspace';
import { LoginScreen, type LoginMode } from './LoginScreen';

type Mode = LoginMode | 'member';
export function App() {
  const [mode, setMode] = useState<Mode>('checking');
  const [calendar, setCalendar] = useState<AccountCalendar | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (mode !== 'checking' && mode !== 'member') return;
    let active = true;
    let busy = false;
    async function check() {
      if (busy) return;
      busy = true;
      try {
        const result = await window.account.calendar();
        if (!active) return;
        setCalendar(result);
        if (!result && mode === 'member') setMessage('ログインの有効期限が切れました。');
        setMode(result ? 'member' : 'guest');
      } catch {
        if (active) {
          setCalendar(null);
          setMessage('Workerに接続できません。接続を確認して再試行してください。');
          setMode('offline');
        }
      } finally { busy = false; }
    }
    if (mode === 'checking') void check();
    const interval = window.setInterval(check, 60_000);
    window.addEventListener('focus', check);
    return () => { active = false; clearInterval(interval); window.removeEventListener('focus', check); };
  }, [mode]);

  useEffect(() => {
    if (!calendar) return;
    const timer = window.setTimeout(() => {
      setCalendar(null);
      setMessage('ログインの有効期限が切れました。');
      setMode('checking');
    }, Math.max(0, calendar.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [calendar]);

  async function signIn() {
    setMode('login');
    setMessage('');
    try {
      const result = await window.account.login();
      if (result.ok) setMode('checking');
      else { setMessage(result.message); setMode('guest'); }
    } catch {
      setMessage('ログインできませんでした。接続を確認してください。');
      setMode('guest');
    }
  }
  async function signOut() {
    setCalendar(null);
    setMode('logout');
    setMessage('');
    try {
      await window.account.logout();
      setMode('guest');
    } catch {
      setMessage('Workerに接続できずログアウトを完了できませんでした。');
      setMode('retryLogout');
    }
  }
  if (mode !== 'member' || !calendar) {
    return <LoginScreen mode={mode === 'member' ? 'checking' : mode} message={message}
      onLogin={signIn} onCancel={() => void window.account.cancel()} onLogout={signOut}
      onRetry={() => { setMessage(''); setMode('checking'); }} />;
  }
  return <Workspace key={calendar.userId} owner={calendar.userId} logout={signOut}/>;
}
