import assert from 'node:assert/strict';
import {readFile,mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join,resolve,dirname,basename} from 'node:path';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {_electron} from 'playwright-core';
import {createTestHarness} from 'wrangler';

const temp=await mkdtemp(join(tmpdir(),'icon-mekuri-package-'));
const archive=resolve('dist/packages/IconMekuri-windows-x64.zip');
execFileSync('tar.exe',['-xf',archive,'-C',temp]);
const executable=join(temp,'IconMekuri','IconMekuri.exe');
// Give the editor RPC a local model in this isolated test; CI never starts a remote AI binding.
const mockConfig = JSON.parse(await readFile('apps/worker/wrangler.mocks.jsonc','utf8'));
const modelFixture = {...mockConfig,services:[{binding:'IMAGE_MODEL',service:mockConfig.name,entrypoint:'LocalAI'}]};
const harness=createTestHarness({root:resolve('apps/worker'),workers:[{configPath:'wrangler.jsonc'},{config:modelFixture}]});
const hash=value=>createHash('sha256').update(value).digest();
const attempts=new Map();
let app,server,page;
try{
  await harness.listen();
  const worker=harness.getWorker('icon-mekuri-local');
  await worker.applyD1Migrations('DB');
  const {DB}=await worker.getEnv();
  let number=0;
  // Only the identity provider is simulated. The packaged app uses the real loopback listener,
  // protected Worker routes, local queue, D1, KV and mock Slack service.
  server=createServer(async(req,res)=>{
    try{
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const body=Buffer.concat(chunks);
      const json=(data,status=200)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
      if(req.url==='/auth/start'){
        const {redirect,challenge}=JSON.parse(body);const state=randomBytes(32).toString('base64url');
        attempts.set(state,challenge);
        return json({state,url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({redirect_uri:redirect,state,code_challenge:challenge})});
      }
      if(req.url==='/auth/exchange'){
        const {state,code,verifier}=JSON.parse(body);
        if(attempts.get(state)!==hash(verifier).toString('base64url')||code!=='fixture')return json({},401);
        attempts.delete(state);
        const userId='tester-'+ ++number,token=randomBytes(32).toString('base64url'),expiresAt=Date.now()+3600000;
        await DB.prepare('INSERT INTO app_users(id) VALUES (?)').bind(userId).run();
        await DB.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').bind(hash(token).toString('base64url'),userId,expiresAt).run();
        return json({userId,token,expiresAt});
      }
      const response=await worker.fetch(req.url,{method:req.method,redirect:'manual',headers:req.headers,...(body.length?{body}:{})});
      if(req.url.endsWith('/slack/connect')&&response.ok){
        const result=await response.json(),url=new URL(result.url);url.host=req.headers.host;return json({url:url.href});
      }
      res.writeHead(response.status,Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
    }catch(error){console.error(error);res.writeHead(500).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const env={...process.env,ICON_MEKURI_API_URL:origin};delete env.ELECTRON_RUN_AS_NODE;
  app=await _electron.launch({executablePath:executable,args:['--user-data-dir='+join(temp,'profile'),'--disable-gpu'],env,timeout:30000});
  page=await app.firstWindow();
  page.on('pageerror',error=>console.error('Renderer:',error.message));
  page.on('requestfailed',request=>console.error('Renderer asset:',new URL(request.url()).pathname,request.failure()?.errorText));
  const savePath=join(temp,'saved.png');
  await app.evaluate(({app,shell,dialog},{origin,savePath})=>{
    if(!app.isPackaged)throw new Error('Packaged executable required');
    shell.openExternal=async address=>{
      const url=new URL(address);
      if(url.origin==='https://accounts.google.com'){
        const back=new URL(url.searchParams.get('redirect_uri'));
        back.search=new URLSearchParams({state:url.searchParams.get('state'),code:'fixture'}).toString();
        await fetch(back);
      }else{
        const response=await fetch(address,{redirect:'manual'});
        const back=new URL(response.headers.get('location'));
        const result=await fetch(origin+back.pathname+back.search);
        if(!result.ok)throw new Error('Slack authorization failed');
      }
    };
    dialog.showSaveDialog=async()=>({canceled:false,filePath:savePath});
  },{origin,savePath});
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await click('Googleでログイン');await click('設定');
  await page.getByLabel('元画像をアップロード').setInputFiles(resolve('docs/evaluations/workers-ai/source.jpg'));
  await DB.prepare("INSERT INTO usage(date,neurons) VALUES (?,10000) ON CONFLICT(date) DO UPDATE SET neurons=10000")
    .bind(new Date().toISOString().slice(0,10)).run();
  await click('この月のアイコンを生成');
  await page.getByRole('button',{name:'PNGを保存',exact:true}).waitFor({timeout:60000});
  await click('PNGを保存');
  await page.waitForFunction(()=>!document.querySelector('fieldset')?.disabled);
  const saved=await readFile(savePath);assert.equal(saved.readUInt32BE(16),512);
  await click('この版を承認');
  await DB.prepare("UPDATE usage SET neurons=0 WHERE date=?").bind(new Date().toISOString().slice(0,10)).run();
  await click('設定');await page.getByLabel('画像の生成方法').selectOption('cloud');await click('カレンダー');
  await click('この日を再生成');
  await page.getByRole('button',{name:'承認して差し替え'}).waitFor({timeout:60000});
  const oldCandidate = await page.getByRole('button',{name:'承認して差し替え'}).elementHandle();
  await click('候補を破棄して再生成');
  await page.waitForFunction(button => !button.isConnected, oldCandidate, {timeout:60000});
  await oldCandidate.dispose();
  await page.getByRole('button',{name:'承認して差し替え'}).waitFor({timeout:60000});
  assert.equal(await DB.prepare("SELECT count(*) AS n FROM jobs WHERE kind='daily' AND state='discarded'").first('n'),1);
  assert.equal(await DB.prepare("SELECT count(*) AS n FROM days WHERE approved IS NOT NULL AND approved=image").first('n'),1);
  assert.equal(await DB.prepare("SELECT count(*) n FROM jobs WHERE kind='daily' AND cloud_edit=1").first('n'),2);
  assert.equal(await DB.prepare("SELECT neurons FROM usage WHERE date=?").bind(new Date().toISOString().slice(0,10)).first('neurons'),400);
  await click('承認して差し替え');
  await click('設定');await click('Slackに接続');await page.getByText(/接続先 ローカル試験/).waitFor();
  await click('接続を解除');await click('ログアウト');await click('Googleでログイン');
  await page.getByText(/元アイコンを選ぶと/).waitFor();
  assert.equal(await page.getByRole('button',{name:'PNGを保存'}).count(),0);
  console.log('Packaged Windows app: two users, monthly queue, save, approve, regenerate and optional Slack passed.');
}catch(error){
  if(page)console.error('Package window:',await page.evaluate(()=>({page:location.pathname,bridge:typeof window.account,status:document.body.innerText.slice(0,500)})).catch(()=>({})));
  throw error;
}finally{
  if(app)await app.close();
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  await harness.close();
  const path=await realpath(temp);
  if(dirname(path)===await realpath(tmpdir())&&basename(path).startsWith('icon-mekuri-package-'))await rm(path,{recursive:true,maxRetries:3});
}
