import {useState} from 'react';
import {SlackSettings} from './SlackSettings';
import {IconImage} from './IconImage';
import type {MonthData} from './month-data';
type Props={owner:string;month:string;day:string;data:MonthData;done:()=>void;sync:()=>Promise<void>};
export function MonthSettings({owner,month,day,data,done,sync}:Props) {
  const current=data.revisions.find(r=>r.status==='current');
  const [theme,setTheme]=useState(current?.theme??'季節の風景'),[source,setSource]=useState(current?.source??data.previous??'');
  const [prompt,setPrompt]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function run(action:()=>Promise<void>) {setBusy(true);setError('');try{await action();}catch(e){setError(String(e));}finally{setBusy(false);}}
  async function newSource(path:string,body:unknown) {
    const result=await window.account.workspace(owner,path,body) as {id:string};
    setSource(result.id);
  }
  return <section><h2>{month} の設定</h2>
    <fieldset disabled={busy}><legend>月のテーマと元アイコン</legend>
      <label>テーマ<input maxLength={200} value={theme} onChange={e=>setTheme(e.target.value)}/></label>
      {data.localAiWithoutQuota && <small>ローカルでは季節・行事・音楽・宇宙などの小物と風景を合成します。未対応のテーマには対象月の季節を使います。</small>}
      {source && <IconImage key={source} owner={owner} id={source} label="選択した元アイコン"/>}
      <label>元画像をアップロード<input type="file" accept="image/png,image/jpeg" onChange={e=>{
        const file=e.target.files?.[0];if(file)void run(async()=>newSource('images',new Uint8Array(await file.arrayBuffer())));
      }}/></label>
      <button disabled={!data.previous} onClick={()=>setSource(data.previous!)}>前月の元画像を使う</button>
      <label>新しい元画像の説明<input maxLength={500} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
      <button disabled={!prompt.trim()} onClick={()=>run(()=>newSource('source',{prompt}))}>元画像をAI生成</button>
      <button disabled={!source||data.revisions.some(r=>r.status==='preview')} onClick={()=>run(async()=>{
        await window.account.workspace(owner,'months/'+month,{theme,source});await sync();done();
      })}>{current?'月全体の変更案を生成':'この月のアイコンを生成'}</button>
    </fieldset>
    <p>{data.localAiWithoutQuota ? 'ローカル模擬生成（AI利用枠の消費なし）' : `本日の推定AI残量 ${data.remaining.toLocaleString()} Neurons`} ・ 自分の待ち件数 {data.waiting}</p>
    <p>全体の画像保存量 {(data.bytes/1000000).toFixed(2)} / {data.capacity/1000000} MB ・ 本日のKV読み取り {data.reads}、書き込み {data.writes}</p>
    <SlackSettings day={day} owner={owner}/>
    {error&&<p role="alert">{error}</p>}
  </section>;
}
