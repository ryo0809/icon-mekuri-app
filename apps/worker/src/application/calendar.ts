export function monthDays(month: string): string[] {
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year!, number!, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'));
}

export const quotaPerImage = 200;
export const dailyBudget = 10000;
export const storageBudget = 1_000_000_000;
export const utcDay = () => new Date().toISOString().slice(0, 10);
export const tomorrow = () => Date.parse(utcDay() + 'T00:00:00Z') + 86400000;

export class CalendarError extends Error {
  readonly status:number;
  constructor(message: string, status = 400) { super(message); this.status=status; }
}
export interface Fingerprint { hash: string; signature: string; colors: string }
export function resembles(a: Fingerprint, b: Fingerprint) {
  if (a.hash === b.hash) return true;
  let distance = 0;
  for (let i = 0; i < a.signature.length; i++) if (a.signature[i] !== b.signature[i]) distance++;
  let difference = 0;
  for (let i = 0; i < a.colors.length; i += 2) {
    difference += Math.abs(parseInt(a.colors.slice(i,i+2),16) - parseInt(b.colors.slice(i,i+2),16));
  }
  return distance <= 5 && difference / (a.colors.length / 2) <= 2.5;
}
