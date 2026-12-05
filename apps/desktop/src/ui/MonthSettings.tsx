import {useState} from 'react';
import {SlackSettings} from './SlackSettings';
import {IconImage} from './IconImage';
import type {MonthData} from './month-data';
type Props={cloudEdit:boolean;chooseEditor:(cloud:boolean)=>void;owner:string;month:string;day:string;data:MonthData;done:()=>void;sync:()=>Promise<void>};
export function MonthSettings({owner,month,day,data,done,sync,cloudEdit,chooseEditor}:Props) {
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
      {data.localAiWithoutQuota && <>
        <label>画像の生成方法<select value={cloudEdit?'cloud':'preview'} onChange={e=>chooseEditor(e.target.value==='cloud')}>
          <option value="preview">ローカルの合成プレビュー</option>
          <option value="cloud" disabled={!data.cloudEditorAvailable}>Workers AIで描き直す</option>
        </select></label>
        <small>{cloudEdit && data.cloudEditorAvailable ? '新しく生成すると、元画像とテーマをCloudflareに送り、顔立ちを保って一枚の絵に描き直します。' : !data.cloudEditorAvailable ? '実AIで描き直すには、ローカルWorkerを npm run dev:worker:ai で起動してください。' : '合成プレビューはPC内で処理します。'}</small>
      </>}
      {source && <IconImage key={source} owner={owner} id={source} label="選択した元アイコン"/>}
      <label>元画像をアップロード<input type="file" accept="image/png,image/jpeg" onChange={e=>{
        const file=e.target.files?.[0];if(file)void run(async()=>newSource('images',new Uint8Array(await file.arrayBuffer())));
      }}/></label>
      <button disabled={!data.previous} onClick={()=>setSource(data.previous!)}>前月の元画像を使う</button>
      <label>新しい元画像の説明<input maxLength={500} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
      <button disabled={!prompt.trim()} onClick={()=>run(()=>newSource('source',{prompt,cloudEdit}))}>元画像をAI生成</button>
      <button disabled={!source||data.revisions.some(r=>r.status==='preview')} onClick={()=>run(async()=>{
        await window.account.workspace(owner,'months/'+month,{theme,source,cloudEdit});await sync();done();
      })}>{current?'月全体の変更案を生成':'この月のアイコンを生成'}</button>
    </fieldset>
    <p>{data.localAiWithoutQuota && !cloudEdit ? 'ローカル模擬生成（AI利用枠の消費なし）' : `本日の推定AI残量 ${data.remaining.toLocaleString()} Neurons`} ・ 自分の待ち件数 {data.waiting}</p>
    <p>全体の画像保存量 {(data.bytes/1000000).toFixed(2)} / {data.capacity/1000000} MB ・ 本日のKV読み取り {data.reads}、書き込み {data.writes}</p>
    <SlackSettings day={day} owner={owner}/>
    {error&&<p role="alert">{error}</p>}
  </section>;
}
