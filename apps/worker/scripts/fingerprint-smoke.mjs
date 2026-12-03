import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import jpeg from 'jpeg-js';
import {createTestHarness} from 'wrangler';
import {remember} from '../src/adapters/icon-store.ts';
import {fingerprint,pixels,pngAt} from '../src/adapters/image-codec.ts';
import {resembles} from '../src/application/calendar.ts';

const sheet=pixels(await readFile('../../docs/evaluations/workers-ai/overview.png'));
const originals=[];
for(let cell=0;cell<33;cell++){
  const data=new Uint8Array(128*128*4);
  const left=8+144*(cell%6), top=4+164*Math.floor(cell/6);
  for(let y=0;y<128;y++){
    const start=((top+y)*sheet.width+left)*4;
    data.set(sheet.data.subarray(start,start+128*4),y*128*4);
  }
  const original={width:128,height:128,data};
  const expected=await fingerprint(original);
  for(const variant of [jpeg.encode(original,65).data,pngAt(original,64)]){
    assert.ok(resembles(expected,await fingerprint(pixels(variant))),'missed re-encoding '+cell);
  }
  originals.push(expected);
}
const falseMatches=[];
for(let a=0;a<33;a++)for(let b=0;b<a;b++)if(resembles(originals[a],originals[b]))falseMatches.push([a,b]);
assert.deepEqual(falseMatches,[]);
console.log('33 reference illustrations: 66 format/size variants matched; 528 distinct pairs passed.');
const runtime=createTestHarness({workers:[{configPath:'wrangler.jsonc'},{configPath:'wrangler.mocks.jsonc'}]});
try {
  await runtime.listen();
  const worker=runtime.getWorker('icon-mekuri-local');
  await worker.applyD1Migrations('DB');
  const {DB}=await worker.getEnv();
  const writes=await Promise.allSettled([remember(DB,originals[0]),remember(DB,originals[0])]);
  assert.equal(writes.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(writes.find(result=>result.status==='rejected').reason.status,409);
  assert.equal(await DB.prepare('SELECT count(*) n FROM fingerprints').first('n'),1);
  console.log('Concurrent fingerprint registration admitted one version.');
}finally{await runtime.close();}
