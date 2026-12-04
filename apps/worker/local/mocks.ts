import { WorkerEntrypoint } from 'cloudflare:workers';
import { encode } from 'fast-png';
import { pixels, sampleRgb } from '../src/adapters/image-codec';

type MultipartInput = { multipart: { body: ReadableStream; contentType: string } };

export class LocalAI extends WorkerEntrypoint {
  async run(model: string, input: MultipartInput) {
    if (model !== '@cf/black-forest-labs/flux-2-klein-4b') throw new Error('Unsupported local model');
    const form = await new Response(input.multipart.body, {
      headers: { 'content-type': input.multipart.contentType },
    }).formData();
    if (!form.get('prompt')) throw new Error('Missing prompt');
    // Unique seeded fixtures exercise the same perceptual checks as generated images.
    let seed=Number(form.get('seed')) || 12;
    const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;};
    const side=Number(form.get('width'))||512, data=new Uint8Array(side*side*3);
    const reference = form.get('input_image_0');
    if (reference instanceof Blob) {
      const inset = Math.floor(side / 16);
      const inside = side - 2 * inset;
      const subject = sampleRgb(pixels(new Uint8Array(await reference.arrayBuffer())), inside);
      // Blend the four corner colors along the frame. Preserve the entire reference inside it.
      const corners = Uint8Array.from({ length: 12 }, next);
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          if (x >= inset && x < side - inset && y >= inset && y < side - inset) continue;
          const u = x / (side - 1), v = y / (side - 1);
          for (let c = 0; c < 3; c++) {
            const top = corners[c]! * (1 - u) + corners[3 + c]! * u;
            const bottom = corners[6 + c]! * (1 - u) + corners[9 + c]! * u;
            data[(y * side + x) * 3 + c] = Math.round(top * (1 - v) + bottom * v);
          }
        }
        if (y >= inset && y < side - inset) {
          const start = (y - inset) * inside * 3;
          data.set(subject.subarray(start, start + inside * 3), (y * side + inset) * 3);
        }
      }
    } else {
      const palette = Uint8Array.from({ length: 48 }, next);
      for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
        const tile = Math.floor(y * 4 / side) * 4 + Math.floor(x * 4 / side);
        for (let c = 0; c < 3; c++) data[(y * side + x) * 3 + c] = palette[tile * 3 + c]!;
      }
    }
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
