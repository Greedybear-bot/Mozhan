import {readFile,writeFile,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {dataHome,ensureDataHome,StudioError} from './runtime.mjs'
import {createProvider} from './engine.mjs'
const file=join(dataHome,'model-center.json')
const tasks=['assistant','solution','extract','learn','optimize','intro']
function fail(s){throw new StudioError(s,'model_settings',400)}
function crypt(value,unlock=false){
 return new Promise((ok,no)=>{
 const code="$ErrorActionPreference='Stop';[void][System.Reflection.Assembly]::LoadWithPartialName('System.Security');$value=[Console]::In.ReadToEnd();"+(unlock?"[Console]::Write([Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($value),$null,'CurrentUser')))":"[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($value),$null,'CurrentUser')))")
 const p=spawn(join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-Command',code],{windowsHide:true,timeout:12000})
 let result='';p.stdout.on('data',d=>result+=d);p.stderr.resume();p.on('error',no);p.on('close',c=>c||!result?no(new StudioError('Windows 密钥保护不可用','protect',500)):ok(result));p.stdin.on('error',()=>{});p.stdin.end(value)
 })
}
// Share concurrent unlocks and expire the in-memory key after one minute.
let unlockCache;
function unlock(s) {
 if (unlockCache?.key === s.key && unlockCache.endpoint === s.endpoint) return unlockCache.pending;
 const entry = unlockCache = {key:s.key, endpoint:s.endpoint, pending:crypt(s.key,true)};
 const clear = () => { if (entry === unlockCache) unlockCache = undefined };
 entry.pending.then(() => setTimeout(clear,60000).unref(),clear);
 return entry.pending;
}
async function load(){try{return JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code==='ENOENT')return {routes:{}};throw e}}
export async function center(input,config){
 let s=await load()
 if(input.save){
 const routes={}
 for(let k of tasks){
 const r=input.routes?.[k]||{},name=String(r.name||'').trim()
 if(name&&!/^[a-zA-Z0-9._:/-]{1,120}$/.test(name))fail('请检查模型名称')
 routes[k]={api:r.api===true,name}
 if(routes[k].api&&!name)fail('使用接口时需填写模型名')
 }
 let endpoint=String(input.endpoint||'').trim(),key=''
 if(endpoint){
 let u;try{u=new URL(endpoint)}catch{fail('请输入完整的 Responses 接口地址')}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/responses'))fail('接口须为 HTTPS 地址，以 /responses 结尾')
 if(input.key){if(!/^[!-~]{1,5000}$/.test(input.key))fail('密钥格式不正确');key=await crypt(input.key)}
 else if(endpoint===s.endpoint)key=s.key
 }
 if(Object.values(routes).some(r=>r.api)&&!key)fail('新接口需要填写密钥')
 s={routes,endpoint,key};await ensureDataHome();await writeFile(file+'.tmp',JSON.stringify(s));await rename(file+'.tmp',file);unlockCache=undefined
 }
 return {routes:s.routes,endpoint:s.endpoint||'',hasKey:!!s.key,defaultModel:config.model}
}
export async function routed(config,base,mode,prompt,signal){
 const s=await load(),r=s.routes[mode]
 if(!r?.name)return base(mode,prompt,signal)
 if(!r.api)return createProvider({...config,model:r.name})(mode,prompt,signal)
 return createProvider({kind:'responses',configured:true,model:r.name,key:await unlock(s),endpoint:s.endpoint})(mode,prompt,signal)
}
