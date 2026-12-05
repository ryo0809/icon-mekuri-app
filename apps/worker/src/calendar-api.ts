import { CalendarError, monthDays } from './application/calendar';
import { imageBytes, saveImage, type IconEnv } from './adapters/icon-store';
import { monthView,changeMonth } from './month-actions';
import { generate, requestedCloudEdit } from './generation';

export const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function personalApi(request:Request,env:IconEnv,owner:string,parts:string[]) {
  const [resource,key,action]=parts;
  if(resource==='images' && request.method==='GET' && key) {
    return new Response(await imageBytes(env,owner,key,action==='thumb'),{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store'}});
  }
  if(resource==='images' && request.method==='POST' && !key) {
    if(Number(request.headers.get('content-length'))>4194304) throw new CalendarError('画像は4MB以下にしてください。',413);
    const reader=request.body?.getReader();
    if(!reader)throw new CalendarError('画像がありません。');
    const chunks:Uint8Array[]=[];
    let total=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>4194304){await reader.cancel();throw new CalendarError('画像は4MB以下にしてください。',413);}
      chunks.push(value);
    }
    const bytes=new Uint8Array(total);
    let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return reply({id:await saveImage(env,owner,bytes,false)},201);
  }
  if(resource==='source' && request.method==='POST') {
    const {prompt,cloudEdit}=await request.json<{prompt:string;cloudEdit?:boolean}>();
    if(typeof prompt!=='string'||!prompt.trim()||prompt.length>500) throw new CalendarError('元画像の説明を入力してください。');
    return reply({id:await saveImage(env,owner,await generate(env,'Create a square avatar: '+prompt,undefined,await requestedCloudEdit(env,cloudEdit)),true,448)},201);
  }
  if(resource!=='months'||!key) throw new CalendarError('見つかりません。',404);
  const days=monthDays(key);
  if(!days.length) throw new CalendarError('対象月が正しくありません。');
  if(request.method==='GET' && !action) return reply(await monthView(env,owner,key));
  if(request.method==='POST' && action) return reply(await changeMonth(env,owner,key,days,action,await request.json()));
  if(request.method==='POST' && !action) {
    const data=await request.json<{source:string;theme?:string;cloudEdit?:boolean}>();
    const theme=data.theme?.trim() || '季節の風景';
    if(theme.length>200 || typeof data.source!=='string' || !await env.DB.prepare('SELECT 1 FROM images WHERE owner=? AND id=? AND ready=1').bind(owner,data.source).first()) throw new CalendarError('テーマと本人の元画像を確認してください。');
    const month=await env.DB.prepare('SELECT version FROM months WHERE owner=? AND month=?').bind(owner,key).first<{version:number}>();
    const cloudEdit = await requestedCloudEdit(env,data.cloudEdit);
    const revision=crypto.randomUUID();
    const kind=month?'preview':'initial';
    const statements:D1PreparedStatement[]=[];
    if(!month) statements.push(env.DB.prepare('INSERT INTO months(owner,month) VALUES (?,?)').bind(owner,key));
    statements.push(env.DB.prepare('INSERT INTO revisions(id,owner,month,theme,source,status,base_version) VALUES (?,?,?,?,?,?,?)')
      .bind(revision,owner,key,theme,data.source,month?'preview':'current',month?.version??0));
    const queued=days.map(day=>({id:crypto.randomUUID(),day}));
    const payload=JSON.stringify(queued);
    if(!month) statements.push(env.DB.prepare("INSERT INTO days(owner,day) SELECT ?,json_extract(value,'$.day') FROM json_each(?)").bind(owner,payload));
    statements.push(env.DB.prepare(`INSERT INTO jobs(id,owner,day,revision,kind,cloud_edit)
      SELECT json_extract(value,'$.id'),?,json_extract(value,'$.day'),?,?,? FROM json_each(?)`).bind(owner,revision,kind,Number(cloudEdit),payload));
    try {await env.DB.batch(statements);} catch(error) {
      if(/unique/i.test(String(error))) throw new CalendarError('同じ月の変更案がすでにあります。',409);
      throw error;
    }
    // Cron redelivers due D1 jobs if the queue was unavailable.
    try { await env.GENERATION_QUEUE.sendBatch(queued.map(({id})=>({body:{id}}))); } catch {}
    return reply({revision,kind},201);
  }
  throw new CalendarError('見つかりません。',404);
}
