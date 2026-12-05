import { cloudEditorAvailable, requestedCloudEdit, usesLocalAiWithoutQuota } from './generation';
import {scheduledAt} from './application/schedule';
import { monthDays,CalendarError, dailyBudget, storageBudget, utcDay } from './application/calendar';
import type { IconEnv } from './adapters/icon-store';

export async function monthView(env:IconEnv,owner:string,month:string) {
  const db=env.DB;
  const [revs,days,jobs,usage,capacity,waiting,deliveries,previous]=await db.batch<Record<string,string|number|null>>([
    db.prepare("SELECT id,source,theme,status FROM revisions WHERE owner=? AND month=? AND status IN ('current','preview')").bind(owner,month),
    db.prepare('SELECT day,image,approved FROM days WHERE owner=? AND substr(day,1,7)=? ORDER BY day').bind(owner,month),
    db.prepare(`SELECT j.id,j.day,j.state,j.reason,j.kind,j.image,j.due FROM jobs j JOIN revisions r ON r.id=j.revision
      WHERE j.owner=? AND r.month=? AND r.status IN ('current','preview') AND j.state NOT IN ('applied','discarded')`).bind(owner,month),
    db.prepare('SELECT neurons,reads,writes FROM usage WHERE date=?').bind(utcDay()),
    db.prepare('SELECT coalesce(sum(bytes),0) AS bytes FROM images'),
    db.prepare("SELECT count(*) AS n FROM jobs WHERE owner=? AND state IN ('waiting','running','queued')").bind(owner),
    db.prepare('SELECT day,scheduled,status,reason,image,finished FROM deliveries WHERE owner=? AND substr(day,1,7)=?').bind(owner,month),
    db.prepare("SELECT source FROM revisions WHERE owner=? AND status='current' AND month=strftime('%Y-%m',date(?,'-1 month'))").bind(owner,month+'-01'),
  ]);
  const meter=usage!.results[0];
  const prefs=await db.prepare('SELECT p.zone,p.clock FROM slack_preferences p JOIN slack_links l ON l.owner=p.owner WHERE p.owner=?').bind(owner).first<{zone:string;clock:string}>();
  const plans:Record<string,number>={};
  if(prefs){
    const times=await db.prepare('SELECT day,clock FROM slack_times WHERE owner=? AND substr(day,1,7)=?').bind(owner,month).all<{day:string;clock:string}>();
    const overrides=new Map(times.results.map(t=>[t.day,t.clock]));
    for(const day of monthDays(month))plans[day]=scheduledAt(day,overrides.get(day)??prefs.clock,prefs.zone);
  }
  return {plans,revisions:revs!.results,days:days!.results,jobs:jobs!.results,deliveries:deliveries!.results,
    localAiWithoutQuota:usesLocalAiWithoutQuota(env),cloudEditorAvailable:await cloudEditorAvailable(env),
    previous:previous!.results[0]?.source??null,remaining:dailyBudget-Number(meter?.neurons??0),
    reads:meter?.reads??0,writes:meter?.writes??0,bytes:capacity!.results[0]?.bytes,capacity:storageBudget,waiting:waiting!.results[0]?.n};
}

export async function changeMonth(env:IconEnv,owner:string,month:string,dates:string[],action:string,body:Record<string,unknown>) {
  const db=env.DB;
  const sql=(query:string,...values:(string|number|null)[])=>db.prepare(query).bind(...values);
  const batch:D1PreparedStatement[]=[];
  const guard=()=>batch.push(db.prepare('INSERT INTO write_assertion VALUES (changes())'),db.prepare('DELETE FROM write_assertion'));
  const id=typeof body.id==='string'?body.id:'';
  const day=typeof body.day==='string'?body.day:'';
  const image=typeof body.image==='string'?body.image:'';
  const push:string[]=[];
  if(action==='regenerate' && dates.includes(day)) {
    const cloudEdit = await requestedCloudEdit(env,body.cloudEdit);
    const job=crypto.randomUUID();
    if (id) {
      batch.push(sql(`UPDATE jobs SET state='discarded' WHERE id=? AND owner=? AND day=? AND kind='daily'
        AND state='ready' AND base_image=? AND revision IN
        (SELECT id FROM revisions WHERE owner=? AND month=? AND status='current')`, id,owner,day,image,owner,month));
      guard();
    }
    batch.push(sql(`INSERT INTO jobs(id,owner,day,revision,kind,base_image,cloud_edit)
      SELECT ?,d.owner,d.day,r.id,'daily',d.image,? FROM days d JOIN revisions r ON r.owner=d.owner AND r.month=? AND r.status='current'
      WHERE d.owner=? AND d.day=? AND d.image=?`,job,Number(cloudEdit),month,owner,day,image));guard();push.push(job);
  } else if(action==='retry') {
    batch.push(sql(`UPDATE jobs SET state='queued',reason=NULL,due=0,attempts=0 WHERE id=? AND owner=? AND substr(day,1,7)=? AND state IN ('failed','waiting')`,id,owner,month));guard();push.push(id);
  } else if(action==='discardDay') {
    batch.push(sql("UPDATE jobs SET state='discarded',lease=NULL WHERE owner=? AND id=? AND substr(day,1,7)=? AND kind='daily' AND state NOT IN ('applied','discarded')",owner,id,month));guard();
  } else if(action==='adopt' && dates.includes(day)) {
    batch.push(sql(`UPDATE days SET image=?,approved=? WHERE owner=? AND day=? AND EXISTS
      (SELECT 1 FROM jobs j JOIN revisions r ON r.id=j.revision WHERE j.id=? AND j.owner=days.owner AND j.day=days.day AND j.image=? AND j.base_image=days.image AND j.kind='daily' AND j.state='ready' AND r.status='current')`,
      image,body.approve===true?image:null,owner,day,id,image));guard();
    batch.push(sql("UPDATE jobs SET state='applied' WHERE id=?",id),sql('UPDATE months SET version=version+1 WHERE owner=? AND month=?',owner,month));
  } else if(action==='approve' && Array.isArray(body.items) && body.items.length>0 && body.items.length<=31) {
    for(const item of body.items) {
      if(!item||!dates.includes(item.day)||typeof item.image!=='string') throw new CalendarError('対象日と画像を確認してください。');
    }
    batch.push(sql(`UPDATE days SET approved=image WHERE owner=? AND (day,image) IN
      (SELECT json_extract(value,'$.day'),json_extract(value,'$.image') FROM json_each(?))`,owner,JSON.stringify(body.items)),
      sql('INSERT INTO write_assertion VALUES (changes()=?)',body.items.length),db.prepare('DELETE FROM write_assertion'));
  } else if(action==='cancelMonth') {
    batch.push(sql("UPDATE revisions SET status='discarded' WHERE id=? AND owner=? AND month=? AND status='preview'",id,owner,month));guard();
    batch.push(sql("UPDATE jobs SET state='discarded',lease=NULL WHERE revision=?",id));
  } else if(action==='adoptMonth') {
    batch.push(sql(`UPDATE months SET version=version+1 WHERE owner=? AND month=? AND EXISTS
      (SELECT 1 FROM revisions WHERE id=? AND owner=months.owner AND month=months.month AND status='preview' AND base_version=months.version)
      AND (SELECT count(*) FROM jobs WHERE revision=? AND state='ready' AND image IS NOT NULL)=?`,owner,month,id,id,dates.length));guard();
    batch.push(sql(`UPDATE jobs SET state='discarded',lease=NULL WHERE revision IN
      (SELECT id FROM revisions WHERE owner=? AND month=? AND status='current') AND state NOT IN ('applied','discarded')`,owner,month),
      sql("UPDATE revisions SET status='archived' WHERE owner=? AND month=? AND status='current'",owner,month),
      sql("UPDATE revisions SET status='current' WHERE id=?",id),
      sql("UPDATE days SET image=(SELECT image FROM jobs WHERE revision=? AND day=days.day AND state='ready'),approved=NULL WHERE owner=? AND substr(day,1,7)=?",id,owner,month),
      sql("UPDATE jobs SET state='applied' WHERE revision=?",id));
  } else throw new CalendarError('操作を確認してください。');
  try {await db.batch(batch);} catch(error) {
    if(/CHECK constraint|UNIQUE constraint/i.test(String(error))) throw new CalendarError('対象の版または生成状態が変わりました。最新の内容で再確認してください。',409);
    throw error;
  }
  if(push.length) try {await env.GENERATION_QUEUE.sendBatch(push.map(id=>({body:{id}})));} catch {}
  return {ok:true};
}
