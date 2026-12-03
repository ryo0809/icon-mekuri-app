import { CalendarError, resembles, storageBudget, utcDay, type Fingerprint } from '../application/calendar';
import { pixels, pngAt, fingerprint } from './image-codec';

export interface IconEnv {
 DB:D1Database; ICON_IMAGES:KVNamespace; GENERATION_QUEUE:Queue<{id:string}>;
 AI:{run(model:string,input:{multipart:{body:ReadableStream;contentType:string}}):Promise<{image:string}>};
}
export async function remember(db:D1Database, value:Fingerprint) {
  // Page immutable fingerprints and use their last sequence as a compare-and-swap guard.
  let cursor=0;
  for (;;) {
    const rows=await db.prepare('SELECT * FROM fingerprints WHERE seq>? ORDER BY seq LIMIT 128').bind(cursor)
      .all<Fingerprint & {seq:number}>();
    for(const row of rows.results) {
      if(resembles(row,value)) throw new CalendarError('同じ構図の画像を検出しました。',409);
      cursor=row.seq;
    }
    if(rows.results.length===128) continue;
    const saved=await db.prepare('INSERT OR IGNORE INTO fingerprints(hash,signature,colors) SELECT ?,?,? WHERE (SELECT coalesce(max(seq),0) FROM fingerprints)=?')
      .bind(value.hash,value.signature,value.colors,cursor).run();
    if(saved.meta.changes) return;
  }
}
export async function saveImage(env:IconEnv,owner:string,bytes:Uint8Array,generated:boolean) {
  const raster=pixels(bytes);
  const full=pngAt(raster,generated?512:448), thumb=pngAt(raster,80);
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
