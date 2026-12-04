import {DurableObject} from 'cloudflare:workers';
import {localDate,scheduledAt,nextMidnight} from './application/schedule';
import {imageBytes} from './adapters/icon-store';
import {slackCall,unseal,type SlackEnv} from './adapters/slack';

type Target={owner:string;day:string;due:number;scheduled:number;zone:string;image:string|null;approved:string|null;rev:string;secret:string;effectiveClock:string};
async function next(env:SlackEnv,owner:string):Promise<Target|null> {
  const pref=await env.DB.prepare('SELECT zone,clock FROM slack_preferences WHERE owner=?').bind(owner).first<{zone:string;clock:string}>();
  if(!pref)return null;
  const today=localDate(pref.zone);
  await env.DB.prepare("UPDATE deliveries SET status='skipped',reason='対象日終了',retry_at=NULL WHERE owner=? AND day<? AND status='retry'").bind(owner,today).run();
  const item=await env.DB.prepare(`SELECT d.day,d.image,d.approved,l.rev,l.secret,t.clock,r.retry_at FROM days d
    JOIN slack_links l ON l.owner=d.owner LEFT JOIN slack_times t ON t.owner=d.owner AND t.day=d.day
    LEFT JOIN deliveries r ON r.owner=d.owner AND r.day=d.day WHERE d.owner=? AND d.day>=?
    AND (r.status IS NULL OR r.status='retry') ORDER BY d.day LIMIT 1`).bind(owner,today)
    .first<{day:string;image:string|null;approved:string|null;rev:string;secret:string;clock:string|null;retry_at:number|null}>();
  if(!item)return null;
  const scheduled=scheduledAt(item.day,item.clock??pref.clock,pref.zone);
  return {...item,owner,zone:pref.zone,effectiveClock:item.clock??pref.clock,scheduled,due:Math.max(scheduled,item.retry_at??0)};
}
async function record(env:SlackEnv,target:Target,status:string,reason:string|null,retry:number|null=null) {
  await env.DB.prepare(`INSERT INTO deliveries(owner,day,scheduled,status,reason,image,finished,retry_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(owner,day) DO UPDATE SET scheduled=excluded.scheduled,status=excluded.status,reason=excluded.reason,
    image=excluded.image,finished=excluded.finished,retry_at=excluded.retry_at WHERE deliveries.status IN ('retry','sending')`)
    .bind(target.owner,target.day,target.scheduled,status,reason,target.image,status==='success'?Date.now():null,retry).run();
}
async function deliver(env:SlackEnv,target:Target) {
  if(localDate(target.zone)!==target.day)return;
  if(!target.image || target.image!==target.approved){await record(env,target,'skipped','未承認');return;}
  let bytes:ArrayBuffer;
  try{bytes=await imageBytes(env,target.owner,target.image);}catch{await record(env,target,'retry','画像の反映待ち',Date.now()+60000);return;}
  const token=await unseal(env,target.owner,target.secret);
  const current=await next(env,target.owner);
  if(!current || current.day!==target.day || current.rev!==target.rev || current.image!==target.image ||
    current.approved!==target.image || current.due>Date.now() || localDate(current.zone)!==current.day)return;
  const claimed=await env.DB.prepare(`INSERT INTO deliveries(owner,day,scheduled,status,reason,image)
    SELECT d.owner,d.day,?,'sending','送信中',d.image FROM days d JOIN slack_links l ON l.owner=d.owner
    JOIN slack_preferences p ON p.owner=d.owner LEFT JOIN slack_times t ON t.owner=d.owner AND t.day=d.day
    WHERE d.owner=? AND d.day=? AND d.image=? AND d.approved=d.image AND l.rev=? AND p.zone=?
    AND coalesce(t.clock,p.clock)=?
    ON CONFLICT(owner,day) DO UPDATE SET status='sending',scheduled=excluded.scheduled,reason=excluded.reason,
    image=excluded.image,retry_at=NULL WHERE deliveries.status='retry'`)
    .bind(current.scheduled,current.owner,current.day,current.image,current.rev,current.zone,current.effectiveClock).run();
  if(!claimed.meta.changes)return;
  const form=new FormData();
  form.set('image',new Blob([bytes],{type:'image/png'}),target.day+'.png');
  try{
    const res=await slackCall(env,'users.setPhoto',form,token);
    if(res.status===429){const seconds=Number(res.headers.get('Retry-After'));
      await record(env,current,'retry','レート制限',Date.now()+Math.max(1,seconds||60)*1000);return;}
    if(res.status>=500){await record(env,current,'retry','Slack一時障害',Date.now()+60000);return;}
    const reply=await res.json<{ok:boolean;error?:string}>();
    if(reply.ok){await record(env,current,'success',null);return;}
    if(['invalid_auth','account_inactive','token_revoked','token_expired'].includes(reply.error??'')){
      await env.DB.prepare('DELETE FROM slack_links WHERE owner=? AND rev=?').bind(target.owner,target.rev).run();
      await record(env,current,'failed','Slackの再接続が必要です。');return;
    }
    if(['internal_error','service_unavailable','ratelimited'].includes(reply.error??'')){
      await record(env,current,'retry','Slack一時障害',Date.now()+60000);return;
    }
    await record(env,current,'failed',reply.error??'Slack送信失敗');
  }catch{await record(env,current,'unknown','送信結果不明。重複送信を防ぐため停止しました。');}
}
export class SlackSchedule extends DurableObject<SlackEnv> {
  private async arm(owner:string) {
    const target=await next(this.env,owner);
    if(!target){await this.ctx.storage.deleteAlarm();return;}
    const wake=Math.min(target.due,nextMidnight(target.zone));
    await this.ctx.storage.setAlarm(Math.max(Date.now()+50,wake));
  }
  async fetch(request:Request) {
    const owner=await request.text();
    await this.ctx.blockConcurrencyWhile(async()=>{
      await this.ctx.storage.put('owner',owner);
      await this.arm(owner);
    });
    return new Response(null,{status:204});
  }
  async alarm(){
    await this.ctx.blockConcurrencyWhile(async()=>{
      const owner=await this.ctx.storage.get<string>('owner');
      if(!owner)return;
      // A lost response after sending is ambiguous; never send that version a second time.
      await this.env.DB.prepare("UPDATE deliveries SET status='unknown',reason='送信結果不明' WHERE owner=? AND status='sending'").bind(owner).run();
      const target=await next(this.env,owner);
      if(target && target.due<=Date.now())await deliver(this.env,target);
      await this.arm(owner);
    });
  }
}
