// The same 48 kHz mono bank is shared by every switch. Only the short-lived
// source nodes are recreated. No decoding or file access on the input path.
export const switches=['纯主题音','主题与键轴','柔和奶油轴','复古打字机']
export function initSwitches(page,settings,context,theme){
 const $=id=>document.getElementById(id)
 let bus,ctx,bank,pending,prev=0,streak=0,seq=0,cycle=0,held=0
 const active=new Set()
 const raw=fetch('/keys.wav',{cache:'force-cache'}).then(r=>r.ok?r.arrayBuffer():null).catch(()=>null)
 function ready(){
  ctx=context()
  if(ctx.state==='suspended')ctx.resume().catch(()=>{})
  if(!bus){
   bus=ctx.createDynamicsCompressor()
   bus.threshold.value=-15;bus.ratio.value=5;bus.knee.value=9;bus.attack.value=.002;bus.release.value=.09
   bus.connect(ctx.destination)
  }
  pending??=raw.then(bytes=>bytes?ctx.decodeAudioData(bytes):null).then(b=>bank=b).catch(()=>null)
  return pending
 }
 const enable=()=>settings.keyaudio&&+settings.volume>0&&!page.hidden&&!page.classList.contains('focused-writing')&&settings.theme
 function warm(){if(enable()&&settings.switchType!==0)ready()}
 function hit(kind,pan,level=1,force=false){
  if((!force&&!enable())||document.hidden||+settings.volume===0)return
  const type=settings.switchType
  if(type===0){theme(force,level);return}
  const now=performance.now(),dt=now-prev
  if(!force&&dt<24)return
  prev=now;streak=dt<135?min12(streak+1):0
  ready()
  if(!bank){
   const ticket=++seq
   pending.then(b=>{if(ticket===seq&&performance.now()-now<180){
    if(b){prev=0;hit(kind,pan,level,force)}else theme(force,level)
   }})
   return
  }
  seq++
  const item=++cycle
  const voice=+$('skinVoice').value
  const mechanical=type===3||type===1&&[1,4,5].includes(voice)
  const base=mechanical?4:0,count=mechanical?6:4
  const sample=base+(kind==='enter'?count-1:kind==='space'?count-2:kind==='delete'?1:item%count)
  const src=ctx.createBufferSource(),gain=ctx.createGain(),panner=ctx.createStereoPanner()
  const t=ctx.currentTime,variation=settings.variation/100
  src.buffer=bank
  const pitch=kind==='enter'?.78:kind==='space'?.88:kind==='delete'?1.16:1
  src.playbackRate.value=pitch*(1+(Math.random()-.5)*.15*variation)
  panner.pan.value=pan*.28*variation
  const peak=level*(.93+.12*Math.random()*variation)*(type===1?.79:1)*(kind==='enter'?1.14:1)*settings.volume/100/(1+.049*streak)
  gain.gain.setValueAtTime(peak,t)
  const length=.25/src.playbackRate.value
  gain.gain.setTargetAtTime(.00001,t+length*.57,.025)
  src.connect(gain).connect(panner).connect(bus)
  active.add(src)
  src.onended=()=>{active.delete(src);src.disconnect();gain.disconnect();panner.disconnect()}
  if(active.size>8)active.values().next().value.stop()
  src.start(t,.25*sample,.25)
  if(type===1&&settings.blend>0&&(dt>75||force)){
   theme(force,settings.blend/100*level/(1+.085*streak))
  }
 }
 function min12(n){return Math.min(12,n)}
 function key(e){
  if(!(e.target.closest?.('.rich-editable,#mzIDE .cm-content')||e.target.id==='draft-title'))return
  if(e.ctrlKey||e.altKey||e.metaKey||!enable())return
  const k=e.code
  if(!/^(Key[A-Z]|Digit[0-9]|Space|Enter|Numpad\w+|Backspace|Delete|Comma|Period|Minus|Equal|Slash|Semicolon|Quote|Backquote|BracketLeft|BracketRight|Backslash)$/.test(k))return
  held=performance.now()
  const kind=k.includes('Enter')?'enter':k==='Space'?'space':/Backspace|Delete/.test(k)?'delete':'letter'
  const pan=/^Key[QWERTASDFGZXCVB]/.test(k)?-.7:kind==='space'?0:.6
  hit(kind,pan,e.repeat?.47:e.isComposing?.73:1)
 }
 page.addEventListener('keydown',key,true)
 page.addEventListener('pointerdown',warm,{passive:true})
 page.addEventListener('input',e=>{
  if(e.isComposing||performance.now()-held<115||!e.target.closest?.('.rich-editable,#draft-title'))return
  if(e.inputType==='insertText'||e.inputType==='insertCompositionText')hit('letter',0)
 })
 let previewToken=0
 function preview(){
  const token=++previewToken
  ready().then(()=>{
   for(const [j,key] of ['letter','letter','space','enter'].entries())setTimeout(()=>{
    if(token===previewToken)hit(key,[-.5,.4,0,.7][j],.92,true)
   },[0,135,310,565][j])
  })
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){previewToken++;if(ctx?.state==='running')ctx.suspend().catch(()=>{})}
 })
 addEventListener('realm-audition',preview)
 return preview
}

