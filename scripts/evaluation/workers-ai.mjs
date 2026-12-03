// Explicit, opt-in model evaluation. No remote calls are made by CI or the app.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

const model = '@cf/black-forest-labs/flux-2-klein-4b';
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const measuring = process.argv[2] === '--measure';
const destination = process.argv[measuring ? 3 : 2];
if (!account || !token || !destination) {
  throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN and pass a new output directory.');
}
const auth = { Authorization: 'Bearer ' + token };
const character = 'An original small red panda with a cream muzzle and cheek patches, black oval glasses and a teal scarf.';
const style = 'Square editorial paper-cut illustration, bold flat shapes, warm winter colors. Center the face, large enough for a 36px avatar. No words, numerals or logos.';
const scenes = [
  'holding a red mug of cocoa', 'building a tiny snowman', 'looking through a brass telescope', 'holding a lit yellow lantern',
  'wearing wooden snowshoes', 'carrying a pine wreath', 'riding a blue sled', 'holding an orange umbrella in snowfall',
  'cutting out a white paper snowflake', 'playing a little red drum', 'holding a giant striped peppermint', 'wearing blue earmuffs',
  'holding a green thermos', 'hanging a golden star on a tree', 'feeding a little bluebird', 'reading an open red book',
  'carrying a bundle of firewood', 'holding a snow globe', 'knitting a purple mitten', 'ringing a brass handbell',
  'playing a wooden flute', 'holding a gingerbread cookie', 'lighting a campfire', 'carrying an evergreen sapling',
  'painting a mountain on a miniature easel', 'decorating a wreath with a red bow', 'carrying a pair of silver ice skates',
  'holding a steaming bowl of noodles', 'taking a photo with a yellow camera', 'holding a red kite in the wind', 'unrolling a map in the snow',
];
const referencePrompt = character + ' Straight-on bust portrait on a plain light background. ' + style;
const editPrompt = (scene) => 'Keep the same red panda, facial markings, black glasses and teal scarf as the reference. Winter festival scene: ' + scene + '. ' + style;
const jobs = [
  { key: 'source', size: 448, seed: 800, prompt: referencePrompt },
  ...scenes.map((scene, i) => ({ key: String(i + 1).padStart(2, '0'), size: 512, seed: 801 + i, prompt: editPrompt(scene) })),
  { key: '15-retry', size: 512, seed: 901, prompt: editPrompt(scenes[14]) },
];

async function analytics(selection, variables) {
  const query = 'query($account:string!, $since:Time!, $until:Time!){viewer{accounts(filter:{accountTag:$account}){' + selection + '}}}';
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { account, ...variables } }),
  });
  if (!res.ok) throw new Error('Usage check HTTP ' + res.status);
  const json = await res.json();
  const groups = json.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
  if (json.errors?.length || !Array.isArray(groups)) throw new Error('Account usage unavailable.');
  return groups;
}

async function accountUsage() {
  const since = new Date().toISOString().slice(0, 10) + 'T00:00:00Z';
  const groups = await analytics(
    'aiInferenceAdaptiveGroups(limit:1,filter:{datetime_geq:$since,datetime_lt:$until}){sum{totalNeurons}}',
    { since, until: new Date(Date.now() + 1000).toISOString().slice(0, 19) + 'Z' },
  );
  const used = groups.length ? groups[0].sum.totalNeurons : 0;
  if (!Number.isFinite(used)) throw new Error('Invalid neuron usage.');
  return used;
}

async function generate(job, reference) {
  const form = new FormData();
  form.set('prompt', job.prompt);
  form.set('width', String(job.size));
  form.set('height', String(job.size));
  form.set('seed', String(job.seed));
  if (reference) form.set('input_image_0', new Blob([reference.bytes], { type: reference.mime }), 'source.' + reference.ext);
  const started = performance.now();
  const res = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/run/' + model,
    { method: 'POST', headers: auth, body: form, signal: AbortSignal.timeout(120000) });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error('Generation HTTP ' + res.status + ', provider codes ' + (error.errors ?? []).map(e => e.code).join(', '));
  }
  let bytes;
  if (type.startsWith('image/')) bytes = Buffer.from(await res.arrayBuffer());
  else {
    const payload = await res.json();
    if (typeof payload.result?.image !== 'string') throw new Error('Missing generated image.');
    bytes = Buffer.from(payload.result.image, 'base64');
  }
  const ext = bytes.subarray(0, 3).equals(Buffer.from([255,216,255])) ? 'jpg'
    : bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'png' : null;
  if (!ext) throw new Error('Unsupported image response.');
  return { bytes, ext, mime: ext === 'jpg' ? 'image/jpeg' : 'image/png', elapsedMs: Math.round(performance.now() - started) };
}

async function measure() {
  const report = JSON.parse(await readFile(join(destination, 'run.json'), 'utf8'));
  if (!report.finishedAt || report.records.length !== jobs.length) throw new Error('Run is incomplete.');
  const seconds = value => new Date(value).toISOString().slice(0, 19) + 'Z';
  const start = seconds(report.startedAt);
  const end = seconds(report.finishedAt);
  const groups = await analytics(
    'aiInferenceAdaptiveGroups(limit:100,orderBy:[datetime_ASC],filter:{datetime_geq:$since,datetime_lt:$until}){count dimensions{datetime modelId} sum{totalNeurons}}',
    { since: start, until: seconds(Math.min(Date.now() + 1000, Date.parse(end) + 60000)) },
  );
  const events = groups.filter(row => row.dimensions.modelId === report.model && row.dimensions.datetime <= end)
    .sort((a, b) => a.dimensions.datetime.localeCompare(b.dimensions.datetime));
  if (events.length !== jobs.length || events.some(e => e.count !== 1 || !Number.isFinite(e.sum.totalNeurons))) {
    throw new Error('Analytics incomplete or overlapping activity: ' + events.length + '/' + jobs.length + ' groups. Recheck with --measure; no generation is needed.');
  }
  const measurements = events.map((e, i) => ({
    key: report.records[i].key, utc: e.dimensions.datetime, neurons: e.sum.totalNeurons,
    elapsedMs: report.records[i].elapsedMs, sha256: report.records[i].sha256,
  }));
  await writeFile(join(destination, 'measurements.json'), JSON.stringify(measurements, null, 2) + '\n');
  console.log('Measured ' + events.length + ' inferences.');
}

async function generateRun() {
  // Reserve headroom over the measured 108.32 Neurons per edit at these fixed sizes.
  const budget = 200 * jobs.length;
  const before = await accountUsage();
  if (before + budget > 10000) throw new Error('Insufficient remaining daily allowance.');
  await mkdir(destination); // Refuse to overwrite or mix runs.
  const report = { model, startedAt: new Date().toISOString(), accountNeuronsBefore: before, records: [] };
  const save = () => writeFile(join(destination, 'run.json'), JSON.stringify(report, null, 2) + '\n');
  await save();
  let reference;
  for (const job of jobs) {
    const generated = await generate(job, reference);
    const filename = job.key + '.' + generated.ext;
    await writeFile(join(destination, filename), generated.bytes);
    report.records.push({ ...job, filename, elapsedMs: generated.elapsedMs,
      sha256: createHash('sha256').update(generated.bytes).digest('hex') });
    if (job.key === 'source') reference = generated;
    await save();
    console.log(job.key + ': ' + generated.elapsedMs + ' ms');
  }
  report.finishedAt = new Date().toISOString();
  report.accountNeuronsAfter = await accountUsage();
  await save();
}

try {
  if (measuring) await measure();
  else await generateRun();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
