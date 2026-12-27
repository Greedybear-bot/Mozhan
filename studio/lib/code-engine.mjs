// Private desktop stdio bridge. No server route accepts source for execution.
import {spawn,execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,delimiter,isAbsolute,resolve,basename} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createInterface} from 'node:readline'
const root=dirname(fileURLToPath(import.meta.url)), dir=mkdtempSync(join(tmpdir(),'MozhanCode-'))
const clang=join(root,'..','..','engine','clangd','bin','clangd.exe')
const system=process.env.SystemRoot||'C:\\Windows'
const paths=[...(process.env.PATH||'').split(delimiter),'D:\\dev\\w64devkit\\bin','C:\\w64devkit\\bin','C:\\msys64\\ucrt64\\bin','C:\\msys64\\mingw64\\bin'].map(x=>x.replace(/^"|"$/g,''))
const bin=paths.find(x=>isAbsolute(x)&&!x.startsWith('\\\\')&&existsSync(join(x,'g++.exe')))
const gcc=bin&&join(bin,'g++.exe')
const env={SystemRoot:system,WINDIR:system,TEMP:dir,TMP:dir,PATH:[bin,join(system,'System32'),system].filter(Boolean).join(';'),LANG:'C',LC_ALL:'C'}
const options={cwd:dir,windowsHide:true,env}
const send=x=>process.stdout.write(JSON.stringify({type:'mz-result',...x})+'\n')
const ask=(cmd,args)=>execFileSync(cmd,args,{...options,input:'',encoding:'utf8',timeout:4500}).trim()
let version='',target='',includes=[]
if(gcc)try{
 version=ask(gcc,['-dumpfullversion']); target=ask(gcc,['-dumpmachine'])
 const gccDir=dirname(ask(gcc,['-print-libgcc-file-name']))
 const lib=join(gccDir,'include','c++')
 includes=[lib,join(lib,target),join(lib,'backward'),join(bin,'..',target,'include'),join(bin,'..','include')].filter(existsSync)
}catch{version=''}
const standards=['11','14','17','20','23','26'].filter((s,i)=>i<4||Number(version.split('.')[0])>=(i===4?12:14))
const modes=standards.flatMap(n=>['gnu++'+n,'c++'+n])
const info={gcc:version,clang:existsSync(clang)&&!!version,modes,bin:gcc||''}
let active,server,session,shutting=false
const file=join(dir,'main.cpp'),uri=pathToFileURL(file).href
function config(s){return modes.includes(s)?s:'gnu++20'}
function stopTree(child){
 if(!child||child.exitCode!==null||child.signalCode)return
 try{execFileSync(join(system,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{...options,stdio:'ignore',timeout:1400})}catch{child.kill()}
}
function stopWork(){if(active){active.stop=true;stopTree(active.child)}}
function proc(task,exe,args,input,ttl){
 return new Promise(resolve=>{
  let out=[],err=[],bytes=0,reason=''
  const child=spawn(exe,args,{...options,env:exe===gcc?env:{...env,LANG:'zh_CN.UTF-8',LC_ALL:undefined}})
  task.child=child
  const stop=s=>{if(reason)return;reason=s;stopTree(child)}
  const timer=setTimeout(()=>stop('超过 '+ttl/1000+' 秒，已停止'),ttl)
  const read=buf=>b=>{if(bytes<262144)buf.push(b.subarray(0,262144-bytes));bytes+=b.length;if(bytes>262144)stop('输出超过 256 KB，已停止')}
  child.stdout.on('data',read(out));child.stderr.on('data',read(err))
  child.stdin.on('error',()=>{});child.stdin.end(input)
  child.once('error',()=>{reason='无法启动本机程序'})
  child.once('close',code=>{
   clearTimeout(timer);task.child=null
   resolve({code,out:Buffer.concat(out).toString('utf8'),err:Buffer.concat(err).toString('utf8'),reason:task.stop?'已停止':reason})
  })
 })
}
function parseGCC(raw,src){
 const lines=src.split('\n'),issues=[]
 for(const line of raw.split(/\r?\n/)){
  const m=line.match(/^(?:.*[\\/])?main\.cpp:(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note):\s*(.+)/i)
  if(!m)continue
  const row=+m[1]-1,col=Buffer.from(lines[row]||'').subarray(0,Math.max(0,+m[2]-1||0)).toString().length
  issues.push({row,col,message:m[4],severity:m[3]==='note'?'info':m[3]==='warning'?'warning':'error',source:'GCC'})
  if(issues.length>=100)break
 }
 if(!issues.length&&/undefined reference|multiple definition/.test(raw))issues.push({row:Math.max(0,lines.findIndex(x=>/\bmain\s*\(/.test(x))),col:0,message:raw.split(/\r?\n/).find(x=>/undefined reference|multiple definition/.test(x))?.slice(0,520),severity:'error',source:'ld'})
 return issues
}
async function compile(m){
 if(!version)throw Error('未找到可用的 MinGW-w64 g++，请检查 PATH。')
 if(active)throw Error('还有一个编译或运行任务未结束')
 const task=active={id:m.id},start=Date.now(),run=m.op==='run'
 const exe=join(dir,'app'+Math.random().toString(36).slice(2)+'.exe')
 try{
  writeFileSync(file,m.code,'utf8')
  const args=['-std='+config(m.std),'-Wall','-Wextra','-O0','-finput-charset=UTF-8','-fexec-charset=UTF-8','-fdiagnostics-color=never','-fdiagnostics-column-unit=byte','-fmax-errors=25','-fno-diagnostics-show-caret','main.cpp','-o',exe]
  const res=await proc(task,gcc,args,'',45000)
  const issues=parseGCC(res.err,m.code),buildMs=Date.now()-start
  const report={issues,log:res.err,buildMs,buildCode:res.code,reason:res.reason}
  if(res.code!==0||res.reason||!run||task.stop)return report
  send({id:m.id,event:'running',buildMs})
  const then=Date.now()
  const exec=await proc(task,exe,[],m.stdin||'',10000)
  return {...report,output:exec.out,stderr:exec.err,exit:exec.code,reason:exec.reason,runMs:Date.now()-then}
 }finally{
  active=null
  try{rmSync(exe,{force:true})}catch{}
 }
}
function closeLang(){
 const old=server
 if(!old)return
 server=null
 old.child.kill()
 for(const x of old.pending.values())x.done(null)
 old.pending.clear()
}
function startLang(std){
 closeLang()
 if(!info.clang)return
 const flags=[gcc,'--target='+target,'-std='+std,'-Wall','-Wextra','-fsyntax-only',...includes.flatMap(x=>['-isystem',x]),file]
 writeFileSync(join(dir,'compile_commands.json'),JSON.stringify([{directory:dir,file,arguments:flags}]))
 const child=spawn(clang,['--background-index=false','--clang-tidy=false','--enable-config=false','--header-insertion=never','--completion-style=detailed','--limit-results=55','--pch-storage=memory','--log=error','-j=2'],options)
 const s=server={child,std,pending:new Map(),seq:0,opened:false,revision:0,code:'',key:null}
 let b=Buffer.alloc(0)
 child.stderr.resume();child.stdin.on('error',()=>{})
 child.on('error',()=>{});child.once('close',()=>{if(server===s){closeLang();send({event:'offline',session})}})
 function write(obj){
  if(server!==s||child.stdin.destroyed)return
  const bytes=Buffer.from(JSON.stringify({jsonrpc:'2.0',...obj}))
  child.stdin.write('Content-Length: '+bytes.length+'\r\n\r\n');child.stdin.write(bytes)
 }
 s.notify=(method,params)=>write({method,params})
 s.rpc=(method,params)=>new Promise(resolve=>{
  const id=++s.seq
  const timer=setTimeout(()=>{s.pending.delete(id);resolve(null)},7000)
  s.pending.set(id,{done:result=>{clearTimeout(timer);resolve(result)}})
  write({method,id,params})
 })
 child.stdout.on('data',chunk=>{
  b=Buffer.concat([b,chunk])
  while(b.length){
   const end=b.indexOf('\r\n\r\n')
   if(end<0)return
   const len=Number(b.toString('ascii',0,end).match(/Content-Length:\s*(\d+)/i)?.[1])
   if(!Number.isFinite(len)||len>8388608){closeLang();return}
   if(b.length<end+4+len)return
   let msg
   try{msg=JSON.parse(b.toString('utf8',end+4,end+4+len))}catch{}
   b=b.subarray(end+4+len)
   if(!msg||server!==s)continue
   if(msg.method==='textDocument/publishDiagnostics'){
    const {diagnostics,version:v,uri:where}=msg.params
    if(where.toLowerCase()!==uri.toLowerCase()||v!=null&&v!==s.revision)continue
    s.diags=diagnostics;s.diagVersion=s.revision
    const issues=diagnostics.slice(0,80).map(d=>({row:d.range.start.line,col:d.range.start.character,end:d.range.end.line===d.range.start.line?d.range.end.character:undefined,severity:d.severity===1?'error':d.severity===2?'warning':'info',message:d.message.slice(0,1200),source:'clangd'}))
    send({event:'diagnostics',session,revision:s.revision,issues})
   }else if(msg.method&&msg.id!=null)write({id:msg.id,result:null})
   else if(msg.id!=null){s.pending.get(msg.id)?.done(msg.result);s.pending.delete(msg.id)}
  }
 })
 s.ready=s.rpc('initialize',{processId:process.pid,rootUri:pathToFileURL(dir).href,capabilities:{offsetEncoding:['utf-16'],textDocument:{codeAction:{codeActionLiteralSupport:{codeActionKind:{valueSet:['quickfix']}}},publishDiagnostics:{versionSupport:true},completion:{completionItem:{snippetSupport:false}},hover:{contentFormat:['plaintext']},documentSymbol:{hierarchicalDocumentSymbolSupport:true}}}}).then(r=>{
  if(!r||s!==server)return false
  s.notify('initialized',{});return true
 })
 return s
}
async function update(m){
 const std=config(m.std)
 if(!server||server.std!==std||session!==m.session){session=m.session;startLang(std)}
 const s=server
 if(!s)return false
 s.key=m.revision
 if(!await s.ready||server!==s||s.key!==m.revision)return false
 if(s.opened&&s.revision===m.revision&&s.code===m.code)return true
 s.revision=m.revision;s.code=m.code
 if(!s.opened)s.notify('textDocument/didOpen',{textDocument:{uri,version:s.revision,languageId:'cpp',text:m.code}})
 else s.notify('textDocument/didChange',{textDocument:{uri,version:s.revision},contentChanges:[{text:m.code}]})
 s.opened=true
 return true
}
const methods={fix:'codeAction',complete:'completion',hover:'hover',definition:'definition',refs:'references',rename:'rename',symbols:'documentSymbol',signature:'signatureHelp'}
const sameUri=u=>u?.toLowerCase()===uri.toLowerCase()
async function query(m){
 if(!await update(m))return null
 const s=server,params={textDocument:{uri},position:{line:m.row,character:m.col}}
 if(m.op==='rename'){
  if(!/^[a-zA-Z_]\w{0,99}$/.test(m.name))throw Error('请使用合法的 C++ 标识符')
  params.newName=m.name
 }
 if(m.op==='fix'){
  const diags=(s.diagVersion===s.revision?s.diags:[])||[]
  const here=diags.filter(x=>x.range.start.line===m.row).sort((a,b)=>Math.abs(a.range.start.character-m.col)-Math.abs(b.range.start.character-m.col))
  params.range=here[0]?.range||{start:params.position,end:params.position}
  params.context={diagnostics:here,only:['quickfix']}
  delete params.position
 }
 if(m.op==='refs')params.context={includeDeclaration:true}
 const r=await s.rpc('textDocument/'+methods[m.op],params)
 if(!r||server!==s||s.revision!==m.revision)return null
 if(m.op==='fix')return r.map(x=>{
  const edit=x.edit||x.arguments?.[0]
  const entries=Object.entries(edit?.changes||{})
  if(entries.some(([u])=>!sameUri(u))||(edit?.documentChanges||[]).some(y=>!sameUri(y.textDocument?.uri)))return null
  const edits=entries.flatMap(([,a])=>a).concat((edit?.documentChanges||[]).flatMap(y=>y.edits))
  return edits.length?{name:x.title,edits}:null
 }).filter(Boolean).slice(0,12)
 if(m.op==='complete')return (r.items||r).slice(0,55).map(x=>({label:x.label.trim().replace(/^[^\w~]+/,''),detail:(x.detail||'').slice(0,150),insert:x.insertText||x.filterText||x.label.trim(),kind:x.kind,filter:x.filterText}))
 if(m.op==='hover')return String(r.contents?.value??r.contents??'').slice(0,1800)
 if(m.op==='signature')return r.signatures?.[r.activeSignature||0]?.label?.slice(0,520)
 if(m.op==='definition'||m.op==='refs')return (Array.isArray(r)?r:[r]).filter(x=>sameUri(x.uri)).slice(0,250).map(x=>x.range)
 if(m.op==='rename')return Object.entries(r.changes||{}).filter(([u])=>sameUri(u)).flatMap(([,a])=>a).concat((r.documentChanges||[]).filter(x=>sameUri(x.textDocument?.uri)).flatMap(x=>x.edits))
 if(m.op==='symbols'){
  const list=[]
  function visit(a){for(const x of a){list.push({label:x.name,detail:x.detail,kind:x.kind,range:x.selectionRange||x.location?.range});if(x.children)visit(x.children)}}
  visit(r);return list.slice(0,400)
 }
}
async function handle(m){
 if(m.type!=='mz-code'||!Number.isInteger(m.id))return
 const id=m.id
 try{
  let result
  if(m.op==='info')result=info
  else if(m.op==='stop'){if(active?.id===m.target)stopWork();result=true}
  else if(m.op==='leave'){if(session===m.session)closeLang();result=true}
  else{
   if(typeof m.code!=='string'||m.code.length>450000||m.stdin!=null&&(typeof m.stdin!=='string'||m.stdin.length>131072))throw Error('代码或标准输入过长')
   if(m.op==='run'||m.op==='build')result=await compile(m)
   else if(m.op==='sync')result=await update(m)
   else if(Object.hasOwn(methods,m.op))result=await query(m)
  }
  send({id,result:result??null})
 }catch(error){send({id,error:String(error.message).slice(0,340)})}
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity})
input.on('line',line=>{try{const m=JSON.parse(line);if(!shutting)void handle(m)}catch{}})
input.on('close',()=>{shutting=true;closeLang();stopWork()})
process.on('exit',()=>{try{if(basename(dir).startsWith('MozhanCode-')&&dirname(dir)===resolve(tmpdir()))rmSync(dir,{recursive:true,force:true})}catch{}})