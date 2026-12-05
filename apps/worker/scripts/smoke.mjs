import assert from 'node:assert/strict';
import { decode, encode } from 'fast-png';
import { selectScene } from '../local/scene.ts';
import { createTestHarness } from 'wrangler';

const harness = createTestHarness({
  workers: [{ configPath: 'wrangler.jsonc' }, { configPath: 'wrangler.mocks.jsonc' }],
});
try {
  await harness.listen();
  const worker = harness.getWorker('icon-mekuri-local');
  const env = await worker.getEnv();
  assert.deepEqual(await (await worker.fetch('/health')).json(), { status: 'ok' });
  await worker.applyD1Migrations('DB');
  await env.DB.prepare('INSERT INTO app_users (id) VALUES (?)').bind('local-test').run();
  await worker.applyD1Migrations('DB');
  assert.equal(await env.DB.prepare('SELECT count(*) FROM app_users').first('count(*)'), 1);

  const form = new FormData();
  form.set('prompt', 'local fixture');
  const encoded = new Response(form);
  const result = await env.LOCAL_AI.run('@cf/black-forest-labs/flux-2-klein-4b', {
    multipart: { body: encoded.body, contentType: encoded.headers.get('content-type') },
  });
  const image = Buffer.from(result.image, 'base64');
  assert.equal(image.readUInt32BE(16), 512);
  assert.equal(image.readUInt32BE(20), 512);
  assert.ok(selectScene('季節の風景','2026-12-01').motifs.includes('❄'));
  assert.ok(selectScene('季節の風景','2026-04-01').motifs.includes('🌸'));
  assert.ok(selectScene('宇宙旅行','2026-04-01').motifs.includes('🚀'));
  async function preview(theme) {
    const rgb = Uint8Array.from({length:64*64*3}, (_,i) => [81,38,129][i%3]);
    form.set('input_image_0',new Blob([encode({width:64,height:64,channels:3,data:rgb})],{type:'image/png'}),'source.png');
    form.set('seed','123'); form.set('width','128'); form.set('local_theme',theme); form.set('local_day','2026-12-01');
    const payload = new Response(form);
    const result = await env.LOCAL_AI.run('@cf/black-forest-labs/flux-2-klein-4b',
      {multipart:{body:payload.body,contentType:payload.headers.get('content-type')}});
    return decode(Buffer.from(result.image,'base64')).data;
  }
  const winter = await preview('雪景色'), spring = await preview('桜');
  const center = (64*128+64)*3;
  for(const result of [winter,spring])assert.deepEqual([...result.subarray(center,center+3)],[81,38,129]);
  assert.notDeepEqual(winter.subarray(96*128*3,108*128*3),spring.subarray(96*128*3,108*128*3));
  await env.ICON_IMAGES.put('local-test', image);
  const saved = await env.ICON_IMAGES.get('local-test', 'arrayBuffer');
  assert.deepEqual(Buffer.from(saved), image);

  const upload = new FormData();
  upload.set('image', new Blob([saved], { type: 'image/png' }), 'local.png');
  const multipart = new Response(upload);
  const slack = await env.SLACK_API.fetch('https://slack.test/api/users.setPhoto', {
    method: 'POST', headers: { 'content-type': multipart.headers.get('content-type') },
    body: await multipart.arrayBuffer(),
  });
  assert.deepEqual(await slack.json(), { ok: true });

  await env.GENERATION_QUEUE.send({ id: 'local-test' });
  const storage = await worker.getDurableObjectStorage('SLACK_SCHEDULES', { name: 'local-test' });
  assert.deepEqual(await storage.exec('SELECT 1 AS connected'), [{ connected: 1 }]);
  console.log('Local D1, KV, Queue producer, SQLite Durable Object, AI and Slack checks passed.');
} finally {
  await harness.close();
}
