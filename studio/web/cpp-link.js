let next=0
const desktop=window.chrome?.webview
const calls=new Map(), listeners=new Set()
if(desktop)desktop.addEventListener('message',e=>{
 const m=e.data
 if(m?.type!=='mz-result')return
 if(m.event){for(const f of listeners)f(m);return}
 const fn=calls.get(m.id)
 if(fn)fn(m)
})
let probe
export function compiler(session){
 const request=(op,data={})=>{
  const id=++next
  const p=new Promise((ok,fail)=>{
   const end=m=>{clearTimeout(timer);calls.delete(id);m.error?fail(Error(m.error)):ok(m.result)}
   const timer=setTimeout(()=>end({error:'本机工具响应超时'}),op==='info'?6000:/^(run|build)$/.test(op)?90000:10000)
   calls.set(id,end)
   try{desktop.postMessage({...data,type:'mz-code',op,id,session})}catch(e){end({error:e.message})}
  })
  p.id=id
  return p
 }
 return {request,watch(fn){listeners.add(fn);return ()=>listeners.delete(fn)},info(){
  if(!desktop)return Promise.resolve({})
  return probe??=request('info').catch(e=>{probe=null;return {error:e.message}})
 }}
}
export async function runSnippet(code,stdin,fallback){
 const tool=compiler(crypto.randomUUID())
 const data=await tool.info()
 if(!data.gcc)return fallback(code,stdin)
 try{
  const result=await tool.request('run',{code,stdin,std:localStorage.getItem('mz.codeStandard')||'gnu++20'})
  return [result.reason,result.log,result.output,result.stderr,result.exit?'退出码 '+result.exit:''].filter(Boolean).join('\n')||'运行结束，无输出'
 }finally{tool.request('leave').catch(()=>{})}
}
