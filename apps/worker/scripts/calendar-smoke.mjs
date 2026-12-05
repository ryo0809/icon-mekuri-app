import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { createTestHarness } from 'wrangler';
import { decode } from 'fast-png';

const harness=createTestHarness({workers:[{configPath:'wrangler.jsonc',vars:{SIMULATE_AI_QUOTA:'true'}},{configPath:'wrangler.mocks.jsonc'}]});
try {
  await harness.listen();
  const worker=harness.getWorker('icon-mekuri-local');
  await worker.applyD1Migrations('DB');
  const env=await worker.getEnv();
  async function account(owner) {
    const token=randomBytes(32).toString('base64url');
    await env.DB.prepare('INSERT INTO app_users(id) VALUES (?)').bind(owner).run();
    await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)')
      .bind(createHash('sha256').update(token).digest('base64url'),owner,Date.now()+3600000).run();
    return async (path,body)=>worker.fetch('/api/users/'+owner+'/'+path,{
      method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token},
      ...(body===undefined?{}:{body:body instanceof Uint8Array?body:JSON.stringify(body)})});
  }
  const alice=await account('alice'), bob=await account('bob');
  const input=await readFile('../../docs/evaluations/workers-ai/source.jpg');
  const upload=await alice('images',input);
  assert.equal(upload.status,201,await upload.clone().text());
  const {id:source}=await upload.json();
  assert.equal((await bob('images/'+source)).status,404);
  assert.equal((await alice('images/'+source+'/thumb')).status,200);
  const month='2028-02';
  const created=await alice('months/'+month,{source,theme:'冬祭り'});
  assert.equal(created.status,201,await created.clone().text());
  const count=await env.DB.prepare('SELECT count(*) AS n FROM jobs').first('n');
  assert.equal(count,29);
  async function until(sql,expected) {
    const end=Date.now()+90000;
    while(Date.now()<end) {
      if(await env.DB.prepare(sql).first('n')===expected) return;
      await sleep(250);
    }
    throw new Error('Timed out: '+sql+' '+JSON.stringify((await env.DB.prepare('SELECT state,reason,count(*) n FROM jobs GROUP BY state,reason').all()).results));
  }
  await until("SELECT count(*) n FROM jobs WHERE state='applied'",29);
  const job=await env.DB.prepare('SELECT id,image FROM jobs ORDER BY day LIMIT 1').first();
  await env.GENERATION_QUEUE.send({id:job.id});
  async function readImage(id) {
    const response = await alice('images/' + id);
    assert.equal(response.status, 200);
    return decode(new Uint8Array(await response.arrayBuffer()));
  }
  const reference = await readImage(source);
  const generated = await readImage(job.image);
  assert.equal(reference.width, 448);
  assert.equal(generated.width, 512);
  // The face region should still resemble the source; the scene must also change inside the former frame.
  const distance = (x,y) => {
    const p = (y * 512 + x) * 3, q = (Math.floor(y * 448 / 512) * 448 + Math.floor(x * 448 / 512)) * 3;
    return (Math.abs(generated.data[p]-reference.data[q]) + Math.abs(generated.data[p+1]-reference.data[q+1]) + Math.abs(generated.data[p+2]-reference.data[q+2])) / 3;
  };
  let changedSamples = 0, samples = 0;
  for (let y=48; y<464; y+=4) for(let x=48; x<464; x+=4){samples++; if(distance(x,y)>18) changedSamples++;}
  assert.ok(changedSamples / samples > 0.12, 'Daily generation must change artwork inside the frame');
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM fingerprints').first('n'),29);
  const day=month+'-01';
  const action=async(name,body)=>alice('months/'+month+'/'+name,body);
  assert.equal((await action('approve',{items:[{day,image:job.image}]})).status,200);
  assert.equal((await action('regenerate',{day,image:job.image})).status,200);
  await until("SELECT count(*) n FROM jobs WHERE state='ready'",1);
  const daily=await env.DB.prepare("SELECT id,image FROM jobs WHERE state='ready'").first();
  // Switching to an unavailable real model must preserve the preview the user was comparing.
  assert.equal((await action('regenerate',{day,id:daily.id,image:job.image,cloudEdit:true})).status,503);
  assert.equal(await env.DB.prepare('SELECT state FROM jobs WHERE id=?').bind(daily.id).first('state'),'ready');
  assert.equal(await env.DB.prepare("SELECT count(*) n FROM jobs WHERE cloud_edit=1").first('n'),0);
  assert.equal((await action('adopt',{...daily,day,approve:true})).status,200);
  assert.equal((await action('approve',{items:[{day,image:job.image}]})).status,409);
  const view=await (await alice('months/'+month)).json();
  assert.equal(view.days[0].approved,daily.image);
  assert.equal(view.remaining,4000);
  const preview=await (await alice('months/'+month,{source,theme:'春'})).json();
  assert.equal(preview.kind,'preview');
  assert.equal((await action('cancelMonth',{id:preview.revision})).status,200);
  assert.equal((await (await alice('months/'+month)).json()).days[0].image,daily.image);
  const today=new Date().toISOString().slice(0,10);
  // Drain canceled deliveries, exhaust today's budget, then simulate the UTC rollover.
  await env.DB.prepare('UPDATE usage SET neurons=10000 WHERE date=?').bind(today).run();
  assert.equal((await action('regenerate',{day,image:daily.image})).status,200);
  await until("SELECT count(*) n FROM jobs WHERE state='waiting' AND kind='daily'",1);
  const paused=await env.DB.prepare("SELECT id,due FROM jobs WHERE state='waiting' AND kind='daily'").first();
  assert.ok(paused.due>Date.now());
  assert.equal((await action('approve',{items:[{day,image:daily.image}]})).status,200);
  assert.equal((await alice('slack/time',{day,zone:'Asia/Tokyo',clock:'00:00',override:'10:15'})).status,200);
  assert.equal((await (await alice('slack/view',{day})).json()).override,'10:15');
  await env.DB.prepare('UPDATE usage SET neurons=0 WHERE date=?').bind(today).run();
  await env.DB.prepare('UPDATE jobs SET due=0 WHERE id=?').bind(paused.id).run();
  await worker.scheduled({cron:'*/5 * * * *'});
  await until("SELECT count(*) n FROM jobs WHERE state='ready' AND kind='daily'",1);
  const pending=await env.DB.prepare("SELECT id,image FROM jobs WHERE state='ready' AND kind='daily'").first();
  const staleMonth=await (await alice('months/'+month,{source,theme:'雪景色'})).json();
  assert.equal((await action('adopt',{id:pending.id,day,image:pending.image})).status,200);
  await until("SELECT count(*) n FROM jobs WHERE state='ready' AND kind='preview'",29);
  assert.equal((await action('adoptMonth',{id:staleMonth.revision})).status,409);
  assert.equal((await action('cancelMonth',{id:staleMonth.revision})).status,200);
  await env.DB.prepare('UPDATE usage SET neurons=0 WHERE date=?').bind(today).run();
  const replacement=await (await alice('months/'+month,{source,theme:'新緑'})).json();
  await until("SELECT count(*) n FROM jobs WHERE state='ready' AND kind='preview'",29);
  assert.equal((await action('adoptMonth',{id:replacement.revision})).status,200);
  const changed=await (await alice('months/'+month)).json();
  assert.equal(changed.days.length,29);
  assert.ok(changed.days.every(d=>d.image && !d.approved));
  assert.notEqual(changed.days[0].image,pending.image);
  await env.DB.prepare("INSERT INTO images(id,owner,bytes,ready) VALUES ('capacity-test','alice',1000000000,0)").run();
  assert.equal((await alice('images',input)).status,507);
  assert.equal((await alice('images/'+job.image)).status,200);
  await env.DB.prepare("DELETE FROM images WHERE id='capacity-test'").run();
  // AI exhaustion has no effect on a previously generated, approved Slack photo.
  await env.DB.prepare('UPDATE usage SET neurons=10000 WHERE date=?').bind(today).run();
  await env.DB.prepare('INSERT OR REPLACE INTO days(owner,day,image,approved) VALUES (?,?,?,?)').bind('alice',today,daily.image,daily.image).run();
  await alice('slack/time',{day:today,zone:'UTC',clock:'00:00',override:''});
  const dst=await alice('slack/time',{day:'2027-03-14',zone:'America/New_York',clock:'02:30',override:''});
  assert.equal(dst.status,200);
  const shifted=await (await alice('slack/view',{day:'2027-03-14'})).json();
  assert.equal(new Date(shifted.planned).toISOString(),'2027-03-14T07:30:00.000Z');
  await alice('slack/time',{day:today,zone:'UTC',clock:'00:00',override:''});
  const begin=await (await alice('slack/connect',{})).json();
  const state=new URL(begin.url).searchParams.get('state');
  const connected=await worker.fetch('/slack/callback?code=local-alice&state='+state);
  assert.equal(connected.status,200,await connected.clone().text());
  assert.equal((await worker.fetch('/slack/callback?code=local-alice&state='+state)).status,400);
  await until("SELECT count(*) n FROM deliveries WHERE owner='alice' AND status='success'",1);
  const delivered=await env.DB.prepare("SELECT image,finished FROM deliveries WHERE owner='alice' AND day=?").bind(today).first();
  assert.equal(delivered.image,daily.image);assert.ok(delivered.finished);
  assert.equal((await alice('slack/disconnect',{})).status,200);
  assert.equal((await (await alice('slack/view',{day:today})).json()).link,null);
  // Edit a past month after a delivery. The historic image and timestamp remain immutable.
  await env.DB.prepare("UPDATE usage SET neurons=0 WHERE date=?").bind(today).run();
  const past='2020-04',pastDay=past+'-01';
  const historical=await alice('months/'+past,{source,theme:'春'});
  assert.equal(historical.status,201);
  await until("SELECT count(*) n FROM jobs WHERE state='applied' AND day LIKE '2020-04-%'",30);
  const old=await env.DB.prepare("SELECT image FROM days WHERE owner='alice' AND day=?").bind(pastDay).first('image');
  await env.DB.prepare("INSERT INTO deliveries(owner,day,scheduled,status,image,finished) VALUES ('alice',?,0,'success',?,1)").bind(pastDay,old).run();
  await alice('months/'+past+'/regenerate',{day:pastDay,image:old});
  await until("SELECT count(*) n FROM jobs WHERE state='ready' AND day='2020-04-01'",1);
  const candidate=await env.DB.prepare("SELECT id,image FROM jobs WHERE day=? AND state='ready'").bind(pastDay).first();
  assert.equal((await alice('months/'+past+'/adopt',{day:pastDay,...candidate,approve:true})).status,200);
  assert.deepEqual(await env.DB.prepare("SELECT image,finished FROM deliveries WHERE owner='alice' AND day=?").bind(pastDay).first(),{image:old,finished:1});
  // Provision an independent generated version for Bob and exercise the same date.
  const bobSource=await (await bob('images',input)).json();
  await env.DB.prepare("UPDATE usage SET neurons=0 WHERE date=?").bind(today).run();
  const bobMonth=today.slice(0,7);
  assert.equal((await bob('months/'+bobMonth,{source:bobSource.id,theme:'夏'})).status,201);
  const daysInMonth=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).getUTCDate();
  await until("SELECT count(*) n FROM jobs WHERE owner='bob' AND state='applied'",daysInMonth);
  const bobUpload=await env.DB.prepare("SELECT image AS id FROM days WHERE owner='bob' AND day=?").bind(today).first();
  assert.ok(bobUpload.id);
  await env.DB.prepare("UPDATE usage SET neurons=10000 WHERE date=?").bind(today).run();
  assert.equal((await bob('months/'+bobMonth+'/approve',{items:[{day:today,image:bobUpload.id}]})).status,200);
  await bob('slack/time',{day:today,zone:'UTC',clock:'00:00',override:''});
  async function connectBob(code){
    const begin=await (await bob('slack/connect',{})).json();
    return worker.fetch('/slack/callback?code='+code+'&state='+new URL(begin.url).searchParams.get('state'));
  }
  assert.equal((await connectBob('simulate-rate')).status,200);
  await until("SELECT count(*) n FROM deliveries WHERE owner='bob' AND status='retry'",1);
  await env.DB.prepare("UPDATE deliveries SET retry_at=0 WHERE owner='bob'").run();
  assert.equal((await connectBob('simulate-expired')).status,200);
  await until("SELECT count(*) n FROM deliveries WHERE owner='bob' AND status='failed'",1);
  assert.equal((await (await bob('slack/view',{day:today})).json()).link,null);
  assert.equal(await env.DB.prepare("SELECT count(*) AS n FROM deliveries WHERE owner='alice' AND status='success' AND day=?").bind(today).first('n'),1);
  const yesterday=new Date(Date.now()-86400000).toISOString().slice(0,10);
  await env.DB.prepare("INSERT INTO deliveries(owner,day,scheduled,status) VALUES (?,?,0,'retry')").bind('bob',yesterday).run();
  await bob('slack/time',{day:today,zone:'UTC',clock:'00:00',override:''});
  assert.equal(await env.DB.prepare("SELECT status FROM deliveries WHERE owner='bob' AND day=?").bind(yesterday).first('status'),'skipped');
  // An unapproved image is never dispatched, even when the scheduled time is already due.
  await env.DB.prepare("DELETE FROM deliveries WHERE owner='bob' AND day=?").bind(today).run();
  await env.DB.prepare("UPDATE days SET approved=NULL WHERE owner='bob' AND day=?").bind(today).run();
  assert.equal((await connectBob('unapproved')).status,200);
  await until("SELECT count(*) n FROM deliveries WHERE owner='bob' AND status='skipped' AND reason='未承認'",1);
  // A second owner can approve and send their own independent version on the same date.
  const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
  assert.equal((await (await bob('slack/view',{day:tomorrow})).json()).clock,'00:00');
  await env.DB.prepare("DELETE FROM deliveries WHERE owner='bob' AND day=?").bind(today).run();
  await env.DB.prepare("UPDATE days SET approved=image WHERE owner='bob' AND day=?").bind(today).run();
  await bob('slack/time',{day:today,zone:'UTC',clock:'00:00',override:'00:00'});
  await until("SELECT count(*) n FROM deliveries WHERE owner='bob' AND status='success'",1);
  assert.equal(await env.DB.prepare("SELECT image FROM deliveries WHERE owner='bob' AND day=?").bind(today).first('image'),bobUpload.id);
  console.log('Quota resume, stale preview, atomic replacement, capacity, rate limits and revoked Slack access passed.');
  console.log('Local Slack OAuth, DST, scheduled alarm delivery and disconnection passed.');
  console.log('Leap-month generation, private images and immutable versions passed.');
} finally {await harness.close();}
