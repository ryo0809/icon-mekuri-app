import { useEffect, useState, type ComponentProps } from 'react';
import { SourcePreview } from './SourcePreview';
import { LoginScreen, type LoginMode } from './LoginScreen';

type Mode = LoginMode | 'member';
const days = ['日', '月', '火', '水', '木', '金', '土'];

function Calendar() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const offset = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  return <section aria-labelledby="month">
    <h2 id="month">{year}年{month + 1}月のカレンダー</h2>
    <div className="calendar">{days.map(day => <b key={day}>{day}</b>)}
      {Array.from({ length: offset }, (_, index) => <span key={'blank' + index} />)}
      {Array.from({ length: count }, (_, index) => <span key={index} aria-current={now.getDate() === index + 1 ? 'date' : undefined}>{index + 1}</span>)}
    </div>
  </section>;
}

export function App(props: ComponentProps<typeof SourcePreview>) {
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
  return <main key={calendar.userId}>
    <h1>アイコンめくり</h1>
    <button onClick={signOut}>ログアウト</button>
    <Calendar />
    <SourcePreview {...props} />
  </main>;
}
