import {CalendarError,monthDays} from './application/calendar';
import {localDate,scheduledAt} from './application/schedule';
import {refreshAlarm,seal,slackCall,type SlackEnv} from './adapters/slack';
import {randomToken} from './adapters/sessions';

export async function slackSettings(env:SlackEnv,owner:string,request:Request,action?:string) {
  const db=env.DB;
  await db.prepare('INSERT OR IGNORE INTO slack_preferences(owner) VALUES (?)').bind(owner).run();
  const prefs=await db.prepare('SELECT zone,clock,epoch FROM slack_preferences WHERE owner=?').bind(owner).first<{zone:string;clock:string;epoch:number}>();
  if(!prefs)throw new Error('preferences missing');
  const body=request.method==='POST'?await request.json<Record<string,unknown>>():{};
  const day=String(body.day??'');
  if(action==='view' && monthDays(day.slice(0,7)).includes(day)) {
    const link=await db.prepare('SELECT team,member,name FROM slack_links WHERE owner=?').bind(owner).first();
    const override=await db.prepare('SELECT clock FROM slack_times WHERE owner=? AND day=?').bind(owner,day).first<string>('clock');
    return {...prefs,override,link,planned:scheduledAt(day,override??prefs.clock,prefs.zone)};
  }
  if(action==='time' && monthDays(day.slice(0,7)).includes(day)) {
    const clock=String(body.clock),zone=String(body.zone),override=String(body.override??'');
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock) || (override&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(override)))throw new CalendarError('時刻を確認してください。');
    try{localDate(zone);}catch{throw new CalendarError('タイムゾーンを確認してください。');}
    await db.batch([db.prepare('UPDATE slack_preferences SET zone=?,clock=? WHERE owner=?').bind(zone,clock,owner),
      override?db.prepare('INSERT OR REPLACE INTO slack_times(owner,day,clock) VALUES (?,?,?)').bind(owner,day,override):
        db.prepare('DELETE FROM slack_times WHERE owner=? AND day=?').bind(owner,day)]);
  } else if(action==='connect') {
    if(!env.SLACK_CLIENT_ID||!env.SLACK_REDIRECT_URI||!env.SLACK_CLIENT_SECRET||!env.SLACK_TOKEN_KEY)throw new CalendarError('Slack認可設定が不足しています。',503);
    const state=randomToken();
    await db.batch([db.prepare('UPDATE slack_preferences SET epoch=epoch+1 WHERE owner=?').bind(owner),
      db.prepare('INSERT OR REPLACE INTO slack_attempts(state,owner,epoch,expires) SELECT ?,owner,epoch,? FROM slack_preferences WHERE owner=?')
        .bind(state,Date.now()+300000,owner)]);
    const url=new URL(env.SLACK_API?'/local/slack/authorize':'https://slack.com/oauth/v2/authorize',env.SLACK_REDIRECT_URI);
    url.search=new URLSearchParams({state,user_scope:'users.profile:write',client_id:env.SLACK_CLIENT_ID,redirect_uri:env.SLACK_REDIRECT_URI}).toString();
    return {url:url.href};
  } else if(action==='disconnect') {
    await db.batch([db.prepare('DELETE FROM slack_attempts WHERE owner=?').bind(owner),db.prepare('DELETE FROM slack_links WHERE owner=?').bind(owner),
      db.prepare('UPDATE slack_preferences SET epoch=epoch+1 WHERE owner=?').bind(owner)]);
  } else throw new CalendarError('Slackの操作を確認してください。');
  await refreshAlarm(env,owner);
  return {ok:true};
}

export async function slackCallback(env:SlackEnv,url:URL) {
  const attempt=await env.DB.prepare('DELETE FROM slack_attempts WHERE state=? AND expires>? RETURNING owner,epoch')
    .bind(url.searchParams.get('state')??'',Date.now()).first<{owner:string;epoch:number}>();
  if(!attempt || !url.searchParams.get('code'))return new Response('認可を中止しました。アプリの設定画面に戻ってください。',{status:400});
  const token=await (await slackCall(env,'oauth.v2.access',new URLSearchParams({code:url.searchParams.get('code')!,
    client_id:env.SLACK_CLIENT_ID,client_secret:env.SLACK_CLIENT_SECRET,redirect_uri:env.SLACK_REDIRECT_URI}))).json<{
      ok:boolean;team?:{id:string;name:string};authed_user?:{id:string;access_token:string;scope:string}}>();
  const user=token.authed_user;
  if(!token.ok||!token.team||!user?.access_token||!user.scope?.split(',').includes('users.profile:write'))return new Response('Slackの認可に失敗しました。',{status:403});
  const verified=await (await slackCall(env,'auth.test',new URLSearchParams(),user.access_token)).json<{ok:boolean;team_id:string;user_id:string}>();
  if(!verified.ok||verified.team_id!==token.team.id||verified.user_id!==user.id)return new Response('接続先を検証できませんでした。',{status:403});
  const saved=await env.DB.prepare(`INSERT INTO slack_links(owner,team,member,name,secret,rev) SELECT ?,?,?,?,?,? WHERE EXISTS
    (SELECT 1 FROM slack_preferences WHERE owner=? AND epoch=?) ON CONFLICT(owner) DO UPDATE SET team=excluded.team,
    member=excluded.member,name=excluded.name,secret=excluded.secret,rev=excluded.rev`)
    .bind(attempt.owner,token.team.id,user.id,token.team.name,await seal(env,attempt.owner,user.access_token),crypto.randomUUID(),attempt.owner,attempt.epoch).run();
  if(!saved.meta.changes)return new Response('接続要求が変更されました。',{status:409});
  await refreshAlarm(env,attempt.owner);
  return new Response('Slackを接続しました。アプリの設定画面に戻ってください。',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
}
