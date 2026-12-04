import type {IconEnv} from './icon-store';
import {CalendarError} from '../application/calendar';

export interface SlackEnv extends IconEnv {
  SLACK_SCHEDULES:DurableObjectNamespace;
  SLACK_API?:Fetcher;
  SLACK_CLIENT_ID:string;SLACK_CLIENT_SECRET:string;SLACK_REDIRECT_URI:string;SLACK_TOKEN_KEY:string;
}
export async function refreshAlarm(env:SlackEnv,owner:string) {
  const ticket=await env.DB.prepare('SELECT ticket FROM schedule_dirty WHERE owner=?').bind(owner).first<string>('ticket');
  const res=await env.SLACK_SCHEDULES.get(env.SLACK_SCHEDULES.idFromName(owner)).fetch('https://scheduler.local/refresh',{method:'POST',body:owner});
  if(!res.ok)throw new Error('予約を更新できませんでした。');
  if(ticket)await env.DB.prepare('DELETE FROM schedule_dirty WHERE owner=? AND ticket=?').bind(owner,ticket).run();
}
export async function slackCall(env:SlackEnv,method:string,body:FormData|URLSearchParams,token?:string) {
  const url='https://slack.com/api/'+method;
  const request=new Request(url,{method:'POST',body,redirect:'manual',signal:AbortSignal.timeout(12000),
    headers:token?{Authorization:'Bearer '+token}:{}});
  return env.SLACK_API?env.SLACK_API.fetch(request):fetch(request);
}
const encode=(v:Uint8Array)=>btoa(String.fromCharCode(...v));
const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function key(env:SlackEnv) {
  if(!env.SLACK_TOKEN_KEY)throw new CalendarError('Slack暗号鍵を設定してください。',503);
  return crypto.subtle.importKey('raw',decode(env.SLACK_TOKEN_KEY),'AES-GCM',false,['encrypt','decrypt']);
}
export async function seal(env:SlackEnv,owner:string,token:string) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(owner)},await key(env),new TextEncoder().encode(token));
  return encode(iv)+'.'+encode(new Uint8Array(cipher));
}
export async function unseal(env:SlackEnv,owner:string,secret:string) {
  const [iv,cipher]=secret.split('.');
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv!),additionalData:new TextEncoder().encode(owner)},await key(env),decode(cipher!)));
}
