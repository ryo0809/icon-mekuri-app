export { CloudImageEditor } from './cloud-image-editor';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { encode } from 'fast-png';
import { pixels, sampleRgb } from '../src/adapters/image-codec';

import motifSheet from './art/motifs.png';
import { renderScene } from './scene';

const atlas = pixels(new Uint8Array(motifSheet));

type MultipartInput = { multipart: { body: ReadableStream; contentType: string } };

export class LocalAI extends WorkerEntrypoint {
  async run(model: string, input: MultipartInput) {
    if (model !== '@cf/black-forest-labs/flux-2-klein-4b') throw new Error('Unsupported local model');
    const form = await new Response(input.multipart.body, {
      headers: { 'content-type': input.multipart.contentType },
    }).formData();
    const prompt = form.get('prompt');
    if (typeof prompt !== 'string' || !prompt) throw new Error('Missing prompt');
    const side = Number(form.get('width')) || 512;
    const reference = form.get('input_image_0');
    const subject = reference instanceof Blob ? sampleRgb(pixels(new Uint8Array(await reference.arrayBuffer())), side) : undefined;
    const data = renderScene(side, subject, String(form.get('local_theme') ?? prompt), String(form.get('local_day') ?? new Date().toISOString().slice(0,10)), Number(form.get('seed')) || 12, atlas);
    const png=encode({width:side,height:side,data,channels:3});
    let binary='';
    for(let i=0;i<png.length;i+=8192) binary+=String.fromCharCode(...png.subarray(i,i+8192));
    return {image:btoa(binary)};
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    const path=new URL(request.url).pathname;
    if(path==='/api/oauth.v2.access'){
      const form=await request.formData(), id=String(form.get('code'));
      return Response.json({ok:true,team:{id:'LOCAL',name:'ローカル試験'},authed_user:{id,access_token:'fixture-'+id,scope:'users.profile:write'}});
    }
    if(path==='/api/auth.test')return Response.json({ok:true,team_id:'LOCAL',user_id:request.headers.get('Authorization')?.replace('Bearer fixture-','')});
    if (path !== '/api/users.setPhoto') {
      return new Response(null, { status: 404 });
    }
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const token=request.headers.get('Authorization');
    if(token==='Bearer fixture-simulate-expired')return Response.json({ok:false,error:'token_revoked'});
    if(token==='Bearer fixture-simulate-rate')return new Response(null,{status:429,headers:{'Retry-After':'60'}});
    const form = await request.formData();
    const image = form.get('image');
    if (typeof image !== 'object' || !image?.size) {
      return Response.json({ ok: false, error: 'no_image' });
    }
    return Response.json({ ok: true });
  },
};
