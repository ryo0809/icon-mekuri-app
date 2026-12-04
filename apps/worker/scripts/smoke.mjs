import assert from 'node:assert/strict';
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
