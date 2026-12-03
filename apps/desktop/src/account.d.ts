interface AccountCalendar { userId: string; expiresAt: number }

interface Window {
  account: {
    login(): Promise<{ ok: true } | { ok: false; message: string }>;
    cancel(): Promise<void>;
    calendar(): Promise<AccountCalendar | null>;
    workspace(owner:string,path:string,data?:unknown):Promise<unknown>;
    save(owner:string,id:string,day:string):Promise<boolean>;
    logout(): Promise<void>;
  };
}
