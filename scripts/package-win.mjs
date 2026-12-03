import {cp,mkdir,rename,writeFile,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {join,dirname,basename} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

if(process.platform!=='win32'||process.arch!=='x64')throw new Error('Windows x64でビルドしてください。');
const root=fileURLToPath(new URL('../',import.meta.url));
const version=JSON.parse(await readFile(join(root,'apps/desktop/package.json'),'utf8')).version;
const out=join(root,'dist','packages');
await mkdir(out,{recursive:true});
const staging=await mkdtemp(join(out,'build-'));
const bundle=join(staging,'IconMekuri');
const electron=createRequire(import.meta.url)('electron');
await cp(dirname(electron),bundle,{recursive:true});
await rename(join(bundle,'electron.exe'),join(bundle,'IconMekuri.exe'));
const resources=join(bundle,'resources','app');
await mkdir(resources,{recursive:true});
await cp(join(root,'apps/desktop/dist'),join(resources,'dist'),{recursive:true});
const notices=join(resources,'licenses');
await mkdir(notices);
for(const dependency of ['react','react-dom','scheduler']){
  const packageRoot=dirname(createRequire(import.meta.url).resolve(dependency+'/package.json'));
  await cp(join(packageRoot,'LICENSE'),join(notices,dependency+'.txt'));
}
await writeFile(join(resources,'package.json'),JSON.stringify({name:'icon-mekuri',productName:'アイコンめくり',version,type:'module',main:'dist/main/main.js'}));
const archive=join(out,'IconMekuri-windows-x64.zip');
execFileSync('tar.exe',['-a','-cf',archive,'-C',staging,'IconMekuri']);
const stagePath=await realpath(staging);
if(dirname(stagePath)===await realpath(out)&&basename(stagePath).startsWith('build-')){
  await rm(stagePath,{recursive:true,maxRetries:3});
}
console.log(archive);
