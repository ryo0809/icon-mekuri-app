import {useCallback,useEffect,useState} from 'react';
type Preferences={zone:string;clock:string;override:string|null;planned:number;link:{name:string;member:string}|null};
export function SlackSettings({owner,day}:{owner:string;day:string}) {
  const [value,setValue]=useState<Preferences>(),[zone,setZone]=useState('Asia/Tokyo'),[clock,setClock]=useState('00:00');
  const [override,setOverride]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const refresh=useCallback(async(initialize:boolean)=>{
    const result=await window.account.workspace(owner,'slack/view',{day}) as Preferences;
    setValue(result);
    if(initialize){setZone(result.zone);setClock(result.clock);setOverride(result.override??'');}
  },[owner,day]);
  useEffect(()=>{const load=()=>{void refresh(false).catch(e=>setError(String(e)));};
    void refresh(true).catch(e=>setError(String(e)));window.addEventListener('focus',load);
    const timer=setInterval(load,5000);return()=>{clearInterval(timer);window.removeEventListener('focus',load);};
  },[refresh]);
  async function apply(action:string,data:unknown){
    setBusy(true);setError('');
    try{await window.account.workspace(owner,'slack/'+action,data);await refresh(action==='time');}
    catch(e){setError(String(e));}finally{setBusy(false);}
  }
  return <fieldset disabled={busy}><legend>Slack連携と切替時刻</legend>
    <p>{value?.link?'接続先 '+value.link.name+' ・ '+value.link.member:'Slack未接続'}</p>
    <button onClick={()=>apply('connect',{})}>{value?.link?'Slackを再接続':'Slackに接続'}</button>
    {value?.link&&<button onClick={()=>apply('disconnect',{})}>接続を解除</button>}
    <label>タイムゾーン<input value={zone} onChange={e=>setZone(e.target.value)} placeholder="Asia/Tokyo"/></label>
    <label>毎日の切替時刻<input type="time" value={clock} onChange={e=>setClock(e.target.value)}/></label>
    <label>{day} の上書き時刻<input type="time" value={override} onChange={e=>setOverride(e.target.value)}/></label>
    <button onClick={()=>setOverride('')}>上書きを解除</button>
    <button onClick={()=>apply('time',{day,zone,clock,override})}>切替時刻を保存</button>
    {value&&<p>設定済みの予定日時 {new Date(value.planned).toLocaleString('ja-JP',{timeZone:value.zone})}（{value.zone}）</p>}
    {error&&<p role="alert">{error}</p>}
  </fieldset>;
}
