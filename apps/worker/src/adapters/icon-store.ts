import { CalendarError, resembles, storageBudget, utcDay, type Fingerprint } from '../application/calendar.ts';
import { pixels, pngAt, fingerprint } from './image-codec.ts';

interface ImageGenerator {
  run(model:string,input:{multipart:{body:ReadableStream;contentType:string}}):Promise<{image:string}>;
}
export interface IconEnv {
 DB:D1Database; ICON_IMAGES:KVNamespace; GENERATION_QUEUE:Queue<{id:string}>;
 AI?:ImageGenerator; LOCAL_AI?:ImageGenerator;
 CLOUD_IMAGE_EDITOR?:ImageGenerator & {available():Promise<boolean>}; SIMULATE_AI_QUOTA?:string;
}
export async function remember(db:D1Database, value:Fingerprint) {
  // With at most five changed bits, at least one of these six bands is identical.
  const bands=[[1,11],[12,11],[23,11],[34,11],[45,10],[55,10]] as const;
  const match=bands.map(([start,length])=>'substr(signature,'+start+','+length+')=?').join(' OR ');
  const args=bands.map(([start,length])=>value.signature.slice(start-1,start-1+length));
  let checked=0;
  for (;;) {
    const snapshot=Number(await db.prepare('SELECT coalesce(max(seq),0) AS last FROM fingerprints').first('last'));
    while(checked<snapshot){
      const rows=await db.prepare('SELECT * FROM fingerprints WHERE seq>? AND seq<=? AND (hash=? OR '+match+') ORDER BY seq LIMIT 128')
        .bind(checked,snapshot,value.hash,...args).all<Fingerprint & {seq:number}>();
      for(const row of rows.results) {
        if(resembles(row,value)) throw new CalendarError('同じ構図の画像を検出しました。',409);
        checked=row.seq;
      }
      if(rows.results.length<128)checked=snapshot;
    }
    const saved=await db.prepare('INSERT OR IGNORE INTO fingerprints(hash,signature,colors) SELECT ?,?,? WHERE (SELECT coalesce(max(seq),0) FROM fingerprints)=?')
      .bind(value.hash,value.signature,value.colors,snapshot).run();
    if(saved.meta.changes)return;
  }
}
export async function saveImage(env:IconEnv,owner:string,bytes:Uint8Array,generated:boolean,sizePx=generated?512:448) {
  const raster=pixels(bytes);
  const full=pngAt(raster,sizePx), thumb=pngAt(raster,80);
  const size=full.length+thumb.length, id=crypto.randomUUID();
  const today=utcDay();
  await env.DB.prepare('INSERT OR IGNORE INTO usage(date) VALUES (?)').bind(today).run();
  const reserved=await env.DB.prepare(`INSERT INTO images(id,owner,bytes)
    SELECT ?,?,? WHERE (SELECT coalesce(sum(bytes),0) FROM images)+? <= ?
    AND (SELECT writes FROM usage WHERE date=?)<=998`).bind(id,owner,size,size,storageBudget,today).run();
  if(!reserved.meta.changes) throw new CalendarError('画像の保存枠が不足しています。',507);
  try {
    const meter=await env.DB.prepare('UPDATE usage SET writes=writes+2 WHERE date=? AND writes<=998').bind(today).run();
    if(!meter.meta.changes) throw new CalendarError('本日の画像書き込み枠を使い切りました。',507);
    if(generated) await remember(env.DB,await fingerprint(raster));
    await env.ICON_IMAGES.put(id,full);
    await env.ICON_IMAGES.put(id+'/thumb',thumb);
    await env.DB.prepare('UPDATE images SET ready=1 WHERE id=?').bind(id).run();
    return id;
  } catch(error) {
    // Keep a storage reservation for partial KV writes; an invisible orphan cannot replace another version.
    if(error instanceof CalendarError) await env.DB.prepare('DELETE FROM images WHERE id=? AND ready=0').bind(id).run();
    if(/quota|capacity|limit exceeded|429/i.test(String(error)))throw new CalendarError('KVの保存枠が不足しています。',507);
    throw error;
  }
}
export async function imageBytes(env:IconEnv,owner:string,id:string,thumbnail=false) {
  if(!await env.DB.prepare('SELECT 1 FROM images WHERE id=? AND owner=? AND ready=1').bind(id,owner).first()) throw new CalendarError('画像が見つかりません。',404);
  await env.DB.prepare('INSERT INTO usage(date,reads) VALUES (?,1) ON CONFLICT(date) DO UPDATE SET reads=reads+1').bind(utcDay()).run();
  const data=await env.ICON_IMAGES.get(id+(thumbnail?'/thumb':''),'arrayBuffer');
  if(!data) throw new CalendarError('画像の反映待ちです。しばらくして再試行してください。',503);
  return data;
}
