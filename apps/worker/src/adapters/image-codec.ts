import { decode, encode, hasPngSignature } from 'fast-png';
import jpeg from 'jpeg-js';
import { CalendarError, type Fingerprint } from '../application/calendar.ts';

interface Raster { width: number; height: number; data: Uint8Array }
export function pixels(bytes: Uint8Array): Raster {
  if (!bytes.length || bytes.length > 4*1024*1024) throw new CalendarError('画像は4MB以下にしてください。');
  try {
    if (hasPngSignature(bytes)) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (view.getUint32(16)*view.getUint32(20) > 4_000_000) throw Error();
      const png = decode(bytes, { checkCrc: true });
      if (png.depth !== 8) throw Error();
      const data = new Uint8Array(png.width*png.height*4);
      for (let i=0; i<data.length/4; i++) {
        const start = i*png.channels;
        const first = png.data[start]!;
        const rgb = png.palette?.[first];
        for (let c=0;c<3;c++) data[i*4+c] = rgb?.[c] ?? (png.channels < 3 ? first : png.data[start+c]!);
        data[i*4+3] = rgb?.[3] ?? (png.channels===2 || png.channels===4 ? png.data[start+png.channels-1]! : 255);
      }
      return { width: png.width, height: png.height, data };
    }
    const image = jpeg.decode(bytes, { useTArray:true, maxResolutionInMP:4, maxMemoryUsageInMB:48 });
    return { width:image.width,height:image.height,data:image.data };
  } catch { throw new CalendarError('対応画像はPNG（8ビット）またはJPEG、最大400万画素です。'); }
}

// Area-average onto a square, flattening transparency against white for format-independent comparison.
export function sampleRgb(image: Raster, size: number) {
  const data = new Uint8Array(size*size*3);
  if(image.width===size && image.height===size){
    for(let i=0;i<size*size;i++){
      const alpha=image.data[i*4+3]!/255;
      for(let c=0;c<3;c++)data[i*3+c]=Math.round(image.data[i*4+c]!*alpha+255*(1-alpha));
    }
    return data;
  }
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const left=Math.floor(x*image.width/size), top=Math.floor(y*image.height/size);
    const right=Math.max(left+1,Math.floor((x+1)*image.width/size));
    const bottom=Math.max(top+1,Math.floor((y+1)*image.height/size));
    const sums=[0,0,0];
    for(let j=top;j<bottom;j++) for(let i=left;i<right;i++) {
      const p=(j*image.width+i)*4, alpha=image.data[p+3]!/255;
      for(let c=0;c<3;c++) sums[c]=sums[c]!+image.data[p+c]!*alpha+255*(1-alpha);
    }
    for(let c=0;c<3;c++) data[(y*size+x)*3+c]=Math.round(sums[c]!/((right-left)*(bottom-top)));
  }
  return data;
}
const hex=(value:Uint8Array)=>Array.from(value, n=>n.toString(16).padStart(2,'0')).join('');
export function pngAt(image: Raster,size:number) {
  return encode({width:size,height:size,channels:3,data:sampleRgb(image,size)},{zlib:{level:1}});
}
export async function fingerprint(image:Raster):Promise<Fingerprint> {
  const grid=sampleRgb(image,8);
  const light=Array.from({length:64},(_,i)=>grid[i*3]!*.299+grid[i*3+1]!*.587+grid[i*3+2]!*.114);
  const mean=light.reduce((sum,n)=>sum+n,0)/64;
  return {hash:hex(new Uint8Array(await crypto.subtle.digest('SHA-256',sampleRgb(image,32)))),
    signature:light.map(n=>n>=mean?'1':'0').join(''),colors:hex(sampleRgb(image,4))};
}
