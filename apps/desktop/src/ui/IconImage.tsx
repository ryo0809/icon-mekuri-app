import {useEffect,useState} from 'react';
export function IconImage({owner,id,small=false,label}:{owner:string;id:string;small?:boolean;label:string}) {
  const [url,setUrl]=useState(''),[attempt,setAttempt]=useState(0),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true,objectUrl='';
    setUrl('');setFailed(false);
    window.account.workspace(owner,'images/'+id+(small?'/thumb':'')).then(bytes=>{
      if(!active)return;
      objectUrl=URL.createObjectURL(new Blob([bytes as ArrayBuffer],{type:'image/png'}));setUrl(objectUrl);
    }).catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[owner,id,small,attempt]);
  useEffect(()=>{
    if(!failed)return;
    const timer=setTimeout(()=>setAttempt(n=>n+1),5000);
    return()=>clearTimeout(timer);
  },[failed,attempt]);
  if(failed)return <span role="status">画像の反映待ち</span>;
  return url?<img className={small?'thumbnail':'large-icon'} src={url} alt={label}/>:<span>読み込み中</span>;
}
