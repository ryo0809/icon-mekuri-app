interface AccountCalendar { userId: string; expiresAt: number }

interface Window {
  account: {
    login(): Promise<{ ok: true } | { ok: false; message: string }>;
    cancel(): Promise<void>;
    calendar(): Promise<AccountCalendar | null>;
    logout(): Promise<void>;
  };
}
