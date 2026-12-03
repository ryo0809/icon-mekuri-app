import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { createTestHarness } from 'wrangler';

const harness=createTestHarness({workers:[{configPath:'wrangler.jsonc'},{configPath:'wrangler.mocks.jsonc'}]});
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
  assert.equal((await alice('images/'+job.image)).status,200);
  assert.equal(await env.DB.prepare('SELECT count(*) AS n FROM fingerprints').first('n'),29);
  const day=month+'-01';
  const action=async(name,body)=>alice('months/'+month+'/'+name,body);
  assert.equal((await action('approve',{items:[{day,image:job.image}]})).status,200);
  assert.equal((await action('regenerate',{day,image:job.image})).status,200);
  await until("SELECT count(*) n FROM jobs WHERE state='ready'",1);
  const daily=await env.DB.prepare("SELECT id,image FROM jobs WHERE state='ready'").first();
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
  console.log('Local Slack OAuth, DST, scheduled alarm delivery and disconnection passed.');
  console.log('Leap-month generation, private images and immutable versions passed.');
} finally {await harness.close();}
