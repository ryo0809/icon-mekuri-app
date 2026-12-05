import './login.css';

const titles = {
  guest: 'カレンダーにログイン',
  login: 'ブラウザで認証中',
  checking: 'ログイン状態を確認中',
  offline: '接続を確認してください',
  logout: 'ログアウト中',
  retryLogout: 'ログアウトを完了できません',
};
export type LoginMode = keyof typeof titles;

type Props = {
  mode: LoginMode;
  message: string;
  onLogin: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onLogout: () => void;
};

function CalendarPrint() {
  const date = new Date();
  return <div className="print-panel" aria-hidden="true">
    <div className="tearoff">
      <div className="tearoff-picture" />
      <div className="tearoff-date">
        <b>{String(date.getDate()).padStart(2, '0')}</b>
        <span>{date.toLocaleDateString('ja-JP', { month: 'long' })}<br />
          {date.toLocaleDateString('ja-JP', { weekday: 'long' })}</span>
      </div>
    </div>
  </div>;
}

export function LoginScreen({ mode, message, onLogin, onCancel, onRetry, onLogout }: Props) {
  return <main className="login-page">
    <div className="login-card">
      <CalendarPrint />
      <div className="login-content">
        <div className="login-brand"><span className="brand-calendar" aria-hidden="true" />アイコンめくり</div>
        <div className="login-copy" aria-live="polite" aria-atomic="true">
          <h1>{titles[mode]}</h1>
          {mode === 'guest' && <p>あなたの日替わりアイコンを、<wbr />カレンダーで確認できます。</p>}
          {mode === 'login' && <p>Googleでの操作が終わると、アイコンめくりが自動で開きます。</p>}
          {message && <p className="login-notice">{message}</p>}
        </div>
        <div className="login-actions">
          {mode === 'guest' && <>
            <button className="google-login" onClick={onLogin} aria-describedby="browser-hint">
              <img src="./google-g.png" width="20" height="20" alt="" />Googleでログイン
            </button>
            <small id="browser-hint">既定のブラウザが開きます</small>
          </>}
          {mode === 'login' && <button className="login-secondary" onClick={onCancel}>キャンセル</button>}
          {mode === 'offline' && <button onClick={onRetry}>接続を再試行</button>}
          {mode === 'retryLogout' && <button onClick={onLogout}>ログアウトを再試行</button>}
        </div>
      </div>
    </div>
  </main>;
}
