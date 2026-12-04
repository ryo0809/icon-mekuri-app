import {Temporal} from '@js-temporal/polyfill';

export function localDate(zone:string,now=Date.now()) {
  return Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate().toString();
}
export function scheduledAt(day:string,time:string,zone:string) {
  return Temporal.PlainDateTime.from(day+'T'+time).toZonedDateTime(zone,{disambiguation:'compatible'}).epochMilliseconds;
}
export function nextMidnight(zone:string) {
  return scheduledAt(Temporal.PlainDate.from(localDate(zone)).add({days:1}).toString(),'00:00',zone);
}
