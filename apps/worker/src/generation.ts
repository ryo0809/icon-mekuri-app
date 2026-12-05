import { CalendarError, dailyBudget, quotaPerImage, storageBudget, tomorrow, utcDay } from './application/calendar';
import { imageBytes, saveImage, type IconEnv } from './adapters/icon-store';

const budgetWaitReason = '本日のAI無料枠の回復待ちです。';

export function usesLocalAiWithoutQuota(env: IconEnv) {
  return !!env.LOCAL_AI && env.SIMULATE_AI_QUOTA !== 'true';
}

export async function cloudEditorAvailable(env:IconEnv) {
  return !!env.AI || !!(await env.CLOUD_IMAGE_EDITOR?.available());
}

export async function requestedCloudEdit(env:IconEnv, requested:unknown) {
  if (requested === undefined || requested === false) return false;
  if (requested !== true) throw new CalendarError('画像の生成方法を確認してください。');
  if (!await cloudEditorAvailable(env)) throw new CalendarError('AI編集用のWorkerを起動してください。', 503);
  return true;
}

export async function generate(env:IconEnv,prompt:string, edit?:{reference:ArrayBuffer; day:string; theme:string}, cloudEdit=false) {
  const space=await env.DB.prepare('SELECT coalesce(sum(bytes),0) AS n FROM images').first<number>('n');
  if(Number(space)>=storageBudget)throw new CalendarError('画像の保存枠が不足しています。',507);
  if (cloudEdit && !await cloudEditorAvailable(env)) throw new CalendarError('AI編集用のWorkerを起動してください。', 503);
  const ai = cloudEdit ? (env.AI ?? env.CLOUD_IMAGE_EDITOR) : (env.LOCAL_AI ?? env.AI);
  if (!ai) throw new CalendarError('画像生成の接続先が設定されていません。', 503);
  if (cloudEdit || !usesLocalAiWithoutQuota(env)) {
    const budget = await env.DB.prepare(`INSERT INTO usage(date,neurons) VALUES (?,?)
      ON CONFLICT(date) DO UPDATE SET neurons=neurons+excluded.neurons WHERE neurons+excluded.neurons<=?`)
      .bind(utcDay(), quotaPerImage, dailyBudget).run();
    if (!budget.meta.changes) throw new CalendarError(budgetWaitReason, 429);
  }
  const form=new FormData();
  const size=edit?'512':'448';
  form.set('width',size); form.set('height',size);
  form.set('seed',String(crypto.getRandomValues(new Uint32Array(1))[0]! % 2147483647));
  form.set('prompt',prompt);
  if (edit) {
    form.set('input_image_0',new Blob([edit.reference],{type:'image/png'}),'reference.png');
    if (!cloudEdit && env.LOCAL_AI) { form.set('local_theme',edit.theme); form.set('local_day',edit.day); }
  }
  const payload=new Response(form);
  try {
    const output=await ai.run('@cf/black-forest-labs/flux-2-klein-4b',{
      multipart:{body:payload.body!,contentType:payload.headers.get('content-type')!}});
    return Uint8Array.from(atob(output.image),c=>c.charCodeAt(0));
  } catch(error) {
    if(/quota|neuron|429|free allocation/i.test(String(error))) throw new CalendarError('AI無料枠の回復待ちです。',429);
    throw error;
  }
}
export async function dispatchDue(env:IconEnv) {
  if (usesLocalAiWithoutQuota(env)) {
    await env.DB.prepare("UPDATE jobs SET due=0 WHERE cloud_edit=0 AND state='waiting' AND reason=? AND due>?")
      .bind(budgetWaitReason, Date.now()).run();
  }
  const rows=await env.DB.prepare(`SELECT id FROM jobs WHERE state IN ('queued','waiting','running') AND due<=? ORDER BY due,rowid LIMIT 50`).bind(Date.now()).all<{id:string}>();
  if(rows.results.length) await env.GENERATION_QUEUE.sendBatch(rows.results.map(body=>({body})));
}
export async function runJob(env:IconEnv,id:string) {
  const lease=crypto.randomUUID(), now=Date.now();
  const job=await env.DB.prepare(`UPDATE jobs SET state='running',lease=?,due=?,attempts=attempts+1 WHERE id=?
    AND state IN ('queued','waiting','running') AND due<=? AND EXISTS
    (SELECT 1 FROM revisions WHERE id=jobs.revision AND status IN ('current','preview')) RETURNING *`)
    .bind(lease,now+10*60_000,id,now).first<{owner:string;revision:string;day:string;kind:string;attempts:number;cloud_edit:number}>();
  if(!job) return;
  try {
    const rev=await env.DB.prepare('SELECT source,theme FROM revisions WHERE id=? AND owner=?').bind(job.revision,job.owner).first<{source:string;theme:string}>();
    if(!rev) throw new Error('missing revision');
    const source=await imageBytes(env,job.owner,rev.source);
    const prompt = [
      'Illustrate the same recognizable subject. Preserve facial features, distinctive markings, characteristic colors and drawing style.',
      `For ${job.day}, show the subject taking part in this theme: "${rev.theme}". If seasonal, use the season of that date.`,
      'Paint one cohesive new scene. Change the gesture and viewpoint; show the subject naturally interacting with something from the theme.',
      'Match pose, perspective, light, shadows and textures across the figure, clothing and background. Avoid stickers, floating props, collage and pasted-on accessories. Keep the face recognizable.',
      'Create a distinct daily illustration. No lettering or decorative frame.',
    ].join(' ');
    const image=await saveImage(env,job.owner,await generate(env,prompt,{reference:source,day:job.day,theme:rev.theme},!!job.cloud_edit),true);
    const finish=env.DB.prepare(`UPDATE jobs SET image=?,state=?,reason=NULL,lease=NULL WHERE id=? AND lease=? AND state='running'`)
      .bind(image,job.kind==='initial'?'applied':'ready',id,lease);
    const batch=[finish];
    if(job.kind==='initial') {
      batch.push(env.DB.prepare(`UPDATE days SET image=? WHERE owner=? AND day=? AND image IS NULL
        AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND image=? AND state='applied')`).bind(image,job.owner,job.day,id,image),
        env.DB.prepare(`UPDATE months SET version=version+1 WHERE owner=? AND month=? AND changes()=1`).bind(job.owner,job.day.slice(0,7)));
    }
    await env.DB.batch(batch);
  } catch(error) {
    const status=error instanceof CalendarError?error.status:500;
    const wait=status===429 || status===507 || job.attempts<4;
    const due=status===429 || status===507 ? tomorrow() : Date.now()+60_000;
    await env.DB.prepare('UPDATE jobs SET state=?,reason=?,due=?,lease=NULL WHERE id=? AND lease=?')
      .bind(wait?'waiting':'failed',error instanceof CalendarError?error.message:'画像生成に失敗しました。',due,id,lease).run();
  }
}
