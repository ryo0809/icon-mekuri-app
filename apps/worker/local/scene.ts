type Scene = { sky: string[]; motifs: string[] };
const spring = {sky:['#f4b9ce','#a4dcca','#89bccd'],motifs:['🌸','🌷','🦋','🌱']};
const summer = {sky:['#56b7d2','#f9bf67','#82d6b5'],motifs:['🌻','🍉','🐚','🌊']};
const autumn = {sky:['#d78555','#e3ab50','#96718c'],motifs:['🍁','🍄','🌰','🍂']};
const winter = {sky:['#456797','#9acfe0','#9886b6'],motifs:['🧣','⛄','❄','🌲']};
const themes: [RegExp, Scene][] = [
  [/クリスマス|聖夜|christmas/i,{sky:['#205953','#943c52','#344d7c'],motifs:['🎄','🎁','🔔','❄']}],
  [/ハロウィ[ンー]|halloween/i,{sky:['#493e79','#dc7e36','#734472'],motifs:['🎃','🦇','🍬']}],
  [/宇宙|星空|天体|銀河|space|galaxy|cosmic/i,{sky:['#182e62','#644987','#385b85'],motifs:['🚀','🪐','🌟']}],
  [/音楽|ライブ|楽器|ロック|music|jazz|rock/i,{sky:['#8453a4','#dc7792','#4c80ad'],motifs:['🎸','🎵','🎹']}],
  [/花火|夏祭|縁日|festival|fireworks/i,{sky:['#263566','#694681','#377284'],motifs:['🏮','🎆','🎐']}],
  [/梅雨|雨|rain/i,{sky:['#7293ae','#6b9d95','#887ea4'],motifs:['☔','🌈','💧']}],
  [/海辺|ビーチ|海|beach|ocean/i,{sky:['#47aecd','#82d7c3','#d49b6b'],motifs:['🐚','🌊','🍉']}],
  [/スポーツ|サッカー|テニス|sport|soccer|tennis/i,{sky:['#77aa67','#578dad','#d3ae66'],motifs:['⚽','🏆','🎾']}],
  [/カフェ|喫茶|お菓子|ケーキ|苺|coffee|cafe|cake/i,{sky:['#bc8d76','#efb0b5','#ad9975'],motifs:['☕','🍰','🍓']}],
  [/絵画|アート|絵の具|美術|paint|art\b/i,{sky:['#798bbd','#c38bb0','#88ae85'],motifs:['🎨','🖌','🌟']}],
  [/登山|山岳|山登り|キャンプ|camp|mountain/i,{sky:['#79a6b4','#68836b','#ae976f'],motifs:['🏔','🌲','🌱']}],
  [/猫|ねこ|cat\b/i,{sky:['#b57b75','#d9a562','#8098be'],motifs:['🐱','🌱','🌷']}],
  [/犬|いぬ|dog\b/i,{sky:['#78a186','#ba966c','#88adc5'],motifs:['🐶','⚽','🌲']}],
  [/うさぎ|ウサギ|兎|rabbit|bunny/i,{sky:['#cc97ae','#96b798','#e2b081'],motifs:['🐰','🌷','🌱']}],
  [/春|桜|さくら|花畑|新緑|spring|cherry|blossom/i,spring],
  [/夏|ひまわり|向日葵|summer|sunflower/i,summer],
  [/秋|紅葉|ハロウィン|autumn|fall|maple/i,autumn],
  [/冬|雪|氷|winter|snow/i,winter],
];
const atlasOrder = '🧣 ⛄ ❄ 🌲 🌸 🌷 🦋 🌱 🌻 🍉 🐚 🌊 🍁 🍄 🌰 🍂 🎄 🎁 🔔 🎃 🦇 🍬 🏮 🎆 🎐 🎵 🎸 🎹 🚀 🪐 🌟 ☔ 💧 🌈 ⚽ 🏆 🎾 ☕ 🍰 🍓 🐱 🐶 🐰 🎨 🖌 🏔'.split(' ');

export function selectScene(theme: string, day: string): Scene {
  const month = Number(day.slice(5, 7));
  const seasonal = [winter,winter,winter,spring,spring,spring,summer,summer,summer,autumn,autumn,autumn,winter][month] ?? spring;
  const text = theme.normalize('NFKC');
  const scene = themes.find(([pattern]) => pattern.test(text))?.[1] ?? seasonal;
  const explicit = atlasOrder.filter(icon => text.includes(icon));
  return explicit.length ? {sky:scene.sky,motifs:explicit} : scene;
}

// Remove only edge-connected pixels of a consistent backdrop. Detailed photos use a soft transition.
function backdrop(subject: Uint8Array, side: number): Uint8Array | undefined {
  const last=(side-1)*3;
  for (let c=0;c<3;c++) if(Math.abs(subject[c]!-subject[last+c]!)>28) return;
  const mask=new Uint8Array(side*side), queue=new Uint32Array(mask.length);
  let head=0, tail=0;
  function visit(i:number) {
    if(mask[i]) return;
    for (let c=0;c<3;c++) if(Math.abs(subject[i*3+c]!-subject[c]!)>28) return;
    mask[i]=1;queue[tail++]=i;
  }
  for(let x=0;x<side;x++){visit(x);visit((side-1)*side+x);}
  for(let y=0;y<side;y++){visit(y*side);visit(y*side+side-1);}
  while(head<tail){
    const i=queue[head++]!, x=i%side;
    if(x>0)visit(i-1);if(x+1<side)visit(i+1);
    if(i>=side)visit(i-side);if(i+side<mask.length)visit(i+side);
  }
  if(tail>mask.length*0.05 && tail<mask.length*0.88) return mask;
}

export function renderScene(side: number, subject: Uint8Array | undefined, theme: string, day: string,
    seed: number, atlas: {width:number; data:Uint8Array}) {
  for (const character of theme + day) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  function random() {seed = (Math.imul(seed,1664525) + 1013904223) >>> 0; return seed / 4294967296;}
  const scene = selectScene(theme, day);
  const color = (hex:string) => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  const skyIndex = Math.floor(random()*scene.sky.length);
  const sky = color(scene.sky[skyIndex]!);
  const horizon = color(scene.sky[(skyIndex+1)%scene.sky.length]!);
  const light = 0.70 + random()*0.44;
  const cx = 0.46 + random()*0.08, zoom = 0.93 + random()*0.16;
  const cy = 1 - zoom/2 + random()*0.025;
  const hill = 0.65 + random()*0.2, phase = random()*Math.PI*2;
  const mask = subject && backdrop(subject,side);
  const fabric = color(scene.sky[Math.floor(random()*scene.sky.length)]!);
  const bandWidth = 0.035 + random()*0.035;
  const data = new Uint8Array(side*side*3);
  for (let y=0; y<side; y++) {
    const v = (y+0.5)/side;
    for (let x=0; x<side; x++) {
      const u = (x+0.5)/side;
      const depth = v > hill + 0.055*Math.sin(u*6+phase) ? 0.85 : 1;
      const sx = (u-cx)/zoom+0.5, sy = (v-cy)/zoom+0.5;
      // Feather the outside of the original scene; keep the recognizable subject sharp.
      const edge = Math.min(sx,1-sx,sy,1-sy);
      const i = (y*side+x)*3;
      const p = (Math.floor(sy*side)*side+Math.floor(sx*side))*3;
      let alpha = 0;
      if(subject && edge>=0 && sx<1 && sy<1) {
        alpha = mask ? 1-mask[p/3]! : Math.min(1,edge/0.24);
        if (mask && alpha===0) {
          // Light fur or skin can touch a similarly colored backdrop at the cheeks.
          const face = ((sx-0.5)/0.37)**2 + ((sy-0.49)/0.29)**2;
          alpha = Math.max(0, Math.min(1,(1.1-face)*5));
        }
      }
      // Style the lower silhouette as clothing; the face keeps the reference colors.
      const cloth = alpha ? Math.min(0.80, Math.max(0,(sy-0.72-Math.abs(sx-0.5)*0.12)*8)) : 0;
      const weave = (Math.floor((sy+0.09*Math.cos((sx-0.5)*4))/bandWidth)%2) ? 0.87 : 1.13;
      for(let c=0;c<3;c++){
        const background = ((1-v)*sky[c]! + v*(horizon[c]!*0.55+115))*light*depth;
        const original = alpha && subject ? subject[p+c]! : 0;
        const channel = original*(1-cloth) + cloth*fabric[c]!*weave*(0.45+original/370);
        data[i+c]=Math.min(255,Math.round(background*(1-alpha)+channel*alpha));
      }
    }
  }
  function stamp(icon:string, centerX:number, centerY:number, fraction:number, angle:number) {
    const index = atlasOrder.indexOf(icon), tile = 128;
    const left = index%8*tile, top = Math.floor(index/8)*tile;
    const scale = side*fraction, radius = scale*0.72;
    const px=centerX*side, py=centerY*side, cs=Math.cos(angle), sn=Math.sin(angle);
    for(let y=Math.max(0,Math.floor(py-radius));y<Math.min(side,py+radius);y++){
      for(let x=Math.max(0,Math.floor(px-radius));x<Math.min(side,px+radius);x++){
        const dx=(x+0.5-px)/scale, dy=(y+0.5-py)/scale;
        const sx=Math.floor((0.5+dx*cs+dy*sn)*tile),sy=Math.floor((0.5-dx*sn+dy*cs)*tile);
        if(sx<0||sx>=tile||sy<0||sy>=tile)continue;
        const p=((top+sy)*atlas.width+left+sx)*4, a=atlas.data[p+3]!/255;
        const i=(y*side+x)*3;
        for(let c=0;c<3;c++)data[i+c]=Math.round(data[i+c]!*(1-a)+atlas.data[p+c]!*a);
      }
    }
  }
  const motifs=scene.motifs;
  const lead=Math.floor(random()*motifs.length);
  const left=random()<0.5;
  const primary=motifs[lead]!;
  const propX=subject ? (left?0.32:0.68) + (random()-0.5)*0.14 : 0.5;
  stamp(primary,subject && primary==='🧣' ? cx : propX,subject?0.80+random()*0.05:0.52,subject?0.34+random()*0.10:0.69,(random()-0.5)*0.5);
  for(let i=1;i<=5;i++){
    const x=i===1?(left?0.85:0.15):random();
    const y=i===1?0.68+random()*0.17:0.04+random()*0.25;
    const accent = motifs.includes('❄') ? '❄' : motifs.includes('🌸') ? '🌸' : motifs.includes('🍂') ? '🍂' : motifs[(lead+i)%motifs.length]!;
    stamp(i===1 ? motifs[(lead+1)%motifs.length]! : accent,x,y,i===1?0.23:0.06+random()*0.10,(random()-0.5)*0.9);
  }
  return data;
}
