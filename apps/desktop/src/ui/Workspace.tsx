import {useCallback,useEffect,useState} from 'react';
import {IconImage} from './IconImage';
import {MonthSettings} from './MonthSettings';
import {initialMonth,jobLabels,shiftMonth,type MonthData} from './month-data';

export function Workspace({owner,logout}:{owner:string;logout:()=>void}) {
  const [month,setMonth]=useState(initialMonth);
  const [cloudEdit,setCloudEdit]=useState(()=>localStorage.getItem('image-editor:'+owner)==='cloud');
  function chooseEditor(cloud:boolean){setCloudEdit(cloud);localStorage.setItem('image-editor:'+owner,cloud?'cloud':'preview');}
  return <main className="workspace"><header><h1>アイコンめくり</h1><button onClick={logout}>ログアウト</button></header>
    <nav aria-label="表示月">
      <button disabled={month==='0001-01'} onClick={()=>setMonth(shiftMonth(month,-1))}>前月</button>
      <input aria-label="対象月" type="month" min="0001-01" max="9999-12" value={month} onChange={e=>{
        if(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value))setMonth(e.target.value);
      }}/>
      <button disabled={month==='9999-12'} onClick={()=>setMonth(shiftMonth(month,1))}>翌月</button>
    </nav>
    <MonthPanel key={month} month={month} owner={owner} cloudEdit={cloudEdit} chooseEditor={chooseEditor}/>
  </main>;
}
function MonthPanel({month,owner,cloudEdit,chooseEditor}:{month:string;owner:string;cloudEdit:boolean;chooseEditor:(cloud:boolean)=>void}) {
  const [data,setData]=useState<MonthData>(),[day,setDay]=useState(month+'-01'),[settings,setSettings]=useState(false);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[selected,setSelected]=useState<Record<string,string>>({});
  const reload=useCallback(async()=>{setData(await window.account.workspace(owner,'months/'+month) as MonthData);},[owner,month]);
  const hasWork=data?.jobs.some(job=>job.state==='queued'||job.state==='running')??false;
  useEffect(()=>{
    let stopped=false,timer:ReturnType<typeof setTimeout>;
    async function poll(){try{await reload();}catch(e){if(!stopped)setError(String(e));}
      if(!stopped)timer=setTimeout(poll,hasWork?4000:60000);}
    void poll();return()=>{stopped=true;clearTimeout(timer);};
  },[reload,hasWork]);
  async function perform(fn:()=>Promise<unknown>){setBusy(true);setError('');
    try{await fn();}catch(e){setError(String(e));}finally{try{await reload();}catch(e){setError(String(e));}setBusy(false);}
  }
  const change=(action:string,body:unknown)=>perform(()=>window.account.workspace(owner,'months/'+month+'/'+action,body));
  const first=new Date(month+'-01T12:00:00Z'), count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  const dates=Array.from({length:count},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));
  const entry=data?.days.find(d=>d.day===day), preview=data?.revisions.find(r=>r.status==='preview');
  const jobs=data?.jobs.filter(j=>j.day===day)??[];
  const dailyJob=jobs.find(job=>job.kind==='daily');
  const delivered=data?.deliveries.find(d=>d.day===day);
  return <>
    <nav aria-label="機能"><button aria-pressed={!settings} onClick={()=>setSettings(false)}>カレンダー</button>
      <button aria-pressed={settings} onClick={()=>setSettings(true)}>設定</button></nav>
    {error&&<p role="alert">{error}</p>}
    {!data?<p role="status">月のデータを読み込み中…</p>:settings?
      <MonthSettings cloudEdit={cloudEdit} chooseEditor={chooseEditor} day={day} owner={owner} data={data} month={month} done={()=>setSettings(false)} sync={reload}/>:
      <><section><h2 id="month">{month} のカレンダー</h2>
        {!data.revisions.length&&<p>「設定」で元アイコンを選ぶと、この月の画像を生成できます。</p>}
        <div className="month-grid">
          {['日','月','火','水','木','金','土'].map(d=><b key={d}>{d}</b>)}
          {Array.from({length:first.getUTCDay()},(_,i)=><span key={i}/>)}
          {dates.map(date=>{const row=data.days.find(d=>d.day===date), job=data.jobs.find(j=>j.day===date);
            return <div className="date-cell" key={date}><button aria-pressed={day===date} onClick={()=>setDay(date)}>
              <strong>{Number(date.slice(-2))}</strong>
              {row?.image&&<IconImage key={row.image} owner={owner} id={row.image} small label={date}/>}
              <small>{row?.approved?'承認済':row?.image?'承認待ち':job?jobLabels[job.state]:'未生成'}</small>
            </button>{row?.image&&!row.approved&&<input aria-label={date+'を一括承認の対象にする'} type="checkbox"
              checked={selected[date]===row.image} onChange={e=>{const next={...selected};if(e.target.checked)next[date]=row.image!;else delete next[date];setSelected(next);}}/>}</div>;
          })}
        </div>
        <button disabled={busy||!Object.keys(selected).length} onClick={()=>perform(async()=>{
          await window.account.workspace(owner,'months/'+month+'/approve',{items:Object.entries(selected).map(([day,image])=>({day,image}))});setSelected({});
        })}>選択した版を一括承認</button>
      </section><section><h2>{day} の詳細</h2>
        <button onClick={()=>setSettings(true)}>この日の設定</button>
        <p>生成方法　{cloudEdit || !data.localAiWithoutQuota ? 'Workers AIで描き直す' : 'ローカルの合成プレビュー'}</p>
        <fieldset disabled={busy}><legend>現在の画像</legend>
        {entry?.image?<><IconImage key={entry.image} owner={owner} id={entry.image} label="現在の画像"/>
          <button onClick={()=>perform(()=>window.account.save(owner,entry.image!,day))}>PNGを保存</button>
          <button disabled={!!entry.approved} onClick={()=>change('approve',{items:[{day,image:entry.image}]})}>この版を承認</button>
          {!dailyJob&&<button onClick={()=>change('regenerate',{day,image:entry.image,cloudEdit})}>この日を再生成</button>}
        </>:<p>現在の画像はありません。</p>}</fieldset>
        {jobs.map(job=><fieldset key={job.id} disabled={busy}><legend>{job.kind==='preview'?'月の変更案':job.kind==='daily'?'日別の変更案':'初回生成'}</legend>
          <p>{jobLabels[job.state]} {job.reason} {job.state==='waiting'&&new Date(job.due).toLocaleString()}</p>
          {job.image&&<IconImage owner={owner} id={job.image} label="変更案"/>}
          {['failed','waiting'].includes(job.state)&&<button onClick={()=>change('retry',{id:job.id})}>この日を再試行</button>}
          {job.kind==='daily'&&<>{job.state==='ready'&&<>
            <button onClick={()=>change('regenerate',{id:job.id,day,image:entry?.image,cloudEdit})}>候補を破棄して再生成</button>
            <button onClick={()=>change('adopt',{id:job.id,day,image:job.image})}>この版を採用</button>
            <button onClick={()=>change('adopt',{id:job.id,day,image:job.image,approve:true})}>承認して差し替え</button></>}
            <button onClick={()=>change('discardDay',{id:job.id})}>候補を破棄</button></>}
        </fieldset>)}
        {data.plans?.[day]&&<p>Slack切替予定 {new Date(data.plans[day]!).toLocaleString()}（端末の現地時刻）</p>}
        {delivered&&<p>Slack反映 {delivered.status} ・ 予定 {new Date(delivered.scheduled).toLocaleString()} ・ {delivered.reason}
          {delivered.finished&&new Date(delivered.finished).toLocaleString()} {delivered.image&&'版 '+delivered.image}</p>}
      </section>
      {preview&&<section><h2>月全体の変更案</h2><p>テーマ「{preview.theme}」 ・ {data.jobs.filter(j=>j.kind==='preview'&&j.state==='ready').length} / {count} 日が生成済み</p>
        <p>カレンダーで日付を選ぶと、新旧の画像を比較できます。確定すると当月の全日が承認待ちになります。</p>
        <button disabled={busy||data.jobs.filter(j=>j.kind==='preview'&&j.state==='ready').length!==count}
          onClick={()=>change('adoptMonth',{id:preview.id})}>確認して全日を差し替える</button>
        <button disabled={busy} onClick={()=>change('cancelMonth',{id:preview.id})}>月の変更案を取り消す</button>
      </section>}</>}
  </>;
}
