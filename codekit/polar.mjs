import {HighlightStyle,syntaxHighlighting} from '@codemirror/language'
import {tags as t} from '@lezer/highlight'
import {oneDarkTheme} from '@codemirror/theme-one-dark'
export const polarMode=[oneDarkTheme,syntaxHighlighting(HighlightStyle.define([
 {tag:[t.name,t.variableName,t.punctuation,t.bracket,t.separator],color:'#edf3ff'},
 {tag:[t.comment,t.docComment,t.lineComment,t.blockComment],color:'#9cbbcf',fontStyle:'italic'},
 {tag:[t.meta,t.processingInstruction,t.macroName],color:'#a7e6a1'},
 {tag:[t.string,t.special(t.string),t.character,t.inserted,t.attributeValue],color:'#8aebd9'},
 {tag:[t.number,t.bool,t.atom,t.constant(t.name),t.typeName,t.className,t.annotation],color:'#ffda91'},
 {tag:[t.keyword,t.controlKeyword,t.modifier,t.self],color:'#e4aeff'},
 {tag:[t.propertyName,t.attributeName,t.namespace,t.operator,t.operatorKeyword,t.regexp,t.url],color:'#73e5e3'},
 {tag:[t.function(t.variableName),t.function(t.propertyName),t.labelName,t.tagName,t.link],color:'#87cbff'},
 {tag:[t.escape,t.changed,t.special(t.variableName)],color:'#ffbc99'},
 {tag:[t.invalid,t.deleted],color:'#ff9caa'}
]))]

export const polarMarkup='<div aria-hidden="true" id="polar-scape"><div id="polar-sky"></div><canvas id="polar-shade"></canvas></div>'
export const pickerMarkup='<section id="ide-look" aria-label="编辑区外观" hidden>'+
 '<header><strong>编辑区外观</strong><button type="button" id="ide-look-done">完成</button></header>'+
 '<div class="p-choices"><button type="button" data-tone-choice="aurora"><i></i>极夜星河</button><button type="button" data-tone-choice="dark"><i></i>深色</button><button type="button" data-tone-choice="light"><i></i>浅色</button></div>'+
 '<div id="ide-polar-controls">'+
 '<label class="p-switch">极光流动<input type="checkbox" id="ide-motion"></label>'+
 '<label class="p-slider">背景亮度<input type="range" min="10" max="100" step="1" id="ide-light"><output for="ide-light"></output></label>'+
 '<label class="p-slider">流动速度<input type="range" min="25" max="175" step="5" id="ide-speed"><output for="ide-speed"></output></label>'+
 '<footer><small id="ide-polar-tip"></small><button type="button" id="ide-polar-reset">重置</button></footer></div></section>'
const labels={aurora:'极夜星河',dark:'深色',light:'浅色'}
const setting=(k,d)=>{try{return localStorage.getItem('mz.polar.'+k)??d}catch{return d}}
const keep=(k,v)=>{try{localStorage.setItem('mz.polar.'+k,v)}catch{}}
export function preferredTone(){
 const name=setting('tone','aurora')
 return Object.hasOwn(labels,name)?name:'aurora'
}
// Paint a low-resolution alpha veil below the text. Its shape follows the
// visible line ends, including tabs, ligatures, folded widgets and soft wraps.
// No text is ever copied to the artwork, and it is separate from scroll content.
function shield(view,source,canvas){
 const ctx=canvas.getContext('2d')
 let last='',alive=true,request=0
 function paint(){
  request=0
  if(!alive||!source.isConnected)return
  const area=source.getBoundingClientRect()
  if(!area.width||!area.height)return
  const W=Math.ceil(area.width/6),H=Math.ceil(area.height/5),lh=view.defaultLineHeight||26
  const edges=[],range=document.createRange(),clip=Math.min(290,area.width*.32)
  for(const el of view.contentDOM.querySelectorAll('.cm-line')){
   const r=el.getBoundingClientRect()
   if(r.bottom<area.top-lh*2||r.top>area.bottom+lh*2||!el.firstChild)continue
   range.selectNodeContents(el)
   const ink=range.getBoundingClientRect()
   if(ink.width<1)continue
   const x=Math.min(W+1,Math.ceil((ink.right-area.left+18)/6))
   const a=Math.floor((r.top-area.top)/5),b=Math.ceil((r.bottom-area.top)/5)
   if(x>0)edges.push([x,a,b])
  }
  const key=W+','+H+':'+edges.join(';')
  if(last===key)return
  last=key
  if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
  // A continuous distance falloff on both axes makes a long line blend
  // smoothly into the next, without hard stripes or moving opaque panels.
  const Q=Math.ceil(Math.min(165,Math.max(108,lh*4))/5),length=Math.ceil(clip/6)
  const pixels=ctx.createImageData(W,H),ink=pixels.data
  const soft=Float32Array.from({length:Math.max(Q,length)+1},(_,i)=>i/length>=1?0:1-(i/length)**2*(3-2*i/length))
  const left=Math.max(0,Math.floor(W*.12))
  for(const [x,a,b] of edges){
   if(x+length<=left)continue
   for(let y=Math.max(0,a-Q);y<Math.min(H,b+Q);y++){
    const fall=Math.max(0,a-y,y-b)/Q
    const weight=231*(1-fall*fall*(3-2*fall))
    const offset=y*W
    for(let i=left;i<Math.min(W,x+length);i++){
     const opacity=weight*soft[Math.max(0,i-x)],p=(offset+i)*4
     if(opacity>ink[p+3]){ink[p]=6;ink[p+1]=15;ink[p+2]=29;ink[p+3]=opacity}
    }
   }
  }
  ctx.putImageData(pixels,0,0)
  source.classList.add('polar-covered')
 }
 function schedule(){if(alive&&!request)request=requestAnimationFrame(paint)}
 const scroll=view.scrollDOM
 scroll.addEventListener('scroll',schedule,{passive:true})
 const observer=new ResizeObserver(schedule)
 observer.observe(source);observer.observe(view.contentDOM);observer.observe(scroll)
 document.fonts.ready.then(schedule)
 schedule()
 return {schedule,dispose(){
  alive=false;observer.disconnect();cancelAnimationFrame(request)
  scroll.removeEventListener('scroll',schedule)
  source.classList.remove('polar-covered')
 }}
}

function sky(view,source,panel,controls){
 const art=panel.querySelector('#polar-sky'),base=panel.querySelector('#polar-scape')
 const {light,speed,motion,tip}=controls
 const veil=shield(view,source,panel.querySelector('#polar-shade'))
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let canvas,worker,width=0,stopped=false,fast=false,rest,resizeTimer,previousRate=-1,previousSpeed=0
 let options
 try{options=JSON.parse(localStorage.getItem('mz.realm21')||'{}')}catch{}
 const frames=[0,15,30,60][options?.quality]??30
 const adaptive=options?.adaptive!==false
 const notice=()=>{
  tip.textContent=reduced.matches?'系统已开启减少动态效果':!frames?'沉浸中心已设为静态':!motion.checked?'已定格极光，保留雪山与倒影':'代码背后自动压暗'
 }
 function settings(){
  const limit=document.body.classList.contains('low-mz')?15:frames
  const rate=(!motion.checked||document.hidden||reduced.matches||!frames)?0:Math.min(limit,fast?15:60)
  return {rate,speed:Number(speed.value)/100}
 }
 function update(){
  base.style.setProperty('--polar-brightness',light.value/100)
  speed.disabled=!motion.checked||reduced.matches||!frames
  notice()
  const data=settings()
  if(worker&&(data.rate!==previousRate||data.speed!==previousSpeed)){
   worker.postMessage(data);previousRate=data.rate;previousSpeed=data.speed
   art.dataset.rate=data.rate
  }
 }
 function adjust(){
  if(stopped)return
  const w=Math.min(1600,Math.max(720,Math.round(art.clientWidth*Math.min(devicePixelRatio,1.35)/40)*40))
  if(w!==width){width=w;worker?.postMessage({width})}
  veil.schedule()
 }
 function fail(){
  if(stopped)return
  worker?.terminate();worker=null
  canvas?.remove()
  art.classList.add('polar-still')
  tip.textContent='当前设备使用静态光幕'
 }
 function start(){
  if(stopped)return
  canvas=document.createElement('canvas')
  art.append(canvas)
  try{
   worker=new Worker('/polar-light.js')
   worker.onmessage=e=>{if(!stopped){art.dataset.frames=String(e.data.frames);art.classList.add('polar-ready')}}
   worker.onerror=fail
   const out=canvas.transferControlToOffscreen()
   worker.postMessage({canvas:out,width:width||960,...settings()},[out])
   update()
  }catch{fail()}
 }
 function onInput(){
  veil.schedule()
  if(!adaptive||!worker)return
  if(!fast){fast=true;update()}
  clearTimeout(rest);rest=setTimeout(()=>{fast=false;update()},550)
 }
 const obs=new ResizeObserver(()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(adjust,125)})
 obs.observe(art)
 reduced.addEventListener('change',update)
 document.addEventListener('visibilitychange',update)
 adjust();start();update()
 return {onInput,update,measure:veil.schedule,dispose(){
  stopped=true
  clearTimeout(rest);clearTimeout(resizeTimer);obs.disconnect()
  reduced.removeEventListener('change',update);document.removeEventListener('visibilitychange',update)
  veil.dispose();worker?.terminate();canvas?.remove()
  art.classList.remove('polar-still','polar-ready');delete art.dataset.rate;delete art.dataset.frames
 }}
}
export function polarPanel(panel,view,initial,change){
 const q=id=>panel.querySelector('#ide-'+id)
 const theme=q('theme'),menu=q('look'),controls=q('polar-controls')
 const motion=q('motion'),light=q('light'),speed=q('speed'),tip=q('polar-tip')
 let active=null,current=initial
 theme.title='编辑区外观 · 极光与亮度'
 theme.setAttribute('aria-controls',menu.id)
 theme.setAttribute('aria-expanded','false')
 function values(){
  light.nextElementSibling.textContent=light.value+'%'
  speed.nextElementSibling.textContent=(speed.value/100).toFixed(2)+'×'
  active?.update()
 }
 function show(tone){
  theme.textContent=labels[tone]
  controls.hidden=tone!=='aurora'
  for(const b of menu.querySelectorAll('[data-tone-choice]'))b.setAttribute('aria-pressed',String(b.dataset.toneChoice===tone))
  if(tone==='aurora'){
   active??=sky(view,q('source'),panel,{motion,light,speed,tip})
  }else if(active){active.dispose();active=null}
  values()
 }
 function close(refocus=true){
  if(menu.hidden)return false
  menu.hidden=true;theme.setAttribute('aria-expanded','false')
  if(refocus)view.focus()
  return true
 }
 function open(){
  q('picker').hidden=true;q('help').hidden=true
  menu.hidden=false;theme.setAttribute('aria-expanded','true')
  menu.querySelector('[data-tone-choice="'+current+'"]').focus({preventScroll:true})
 }
 theme.onclick=()=>{if(!close())open()}
 for(const b of menu.querySelectorAll('[data-tone-choice]'))b.onclick=()=>{
  current=b.dataset.toneChoice
  keep('tone',current);change(current);show(current)
 }
 q('look-done').onclick=()=>close()
 panel.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target)&&!theme.contains(e.target))close(false)},true)
 light.value=setting('light',88);speed.value=setting('speed',100);motion.checked=setting('motion','1')==='1'
 light.oninput=()=>{keep('light',light.value);values()}
 speed.oninput=()=>{keep('speed',speed.value);values()}
 motion.onchange=()=>{keep('motion',+motion.checked);values()}
 q('polar-reset').onclick=()=>{
  light.value=88;speed.value=100;motion.checked=true
  light.oninput();speed.oninput();motion.onchange()
 }
 show(current)
 return {close,dispose(){active?.dispose();active=null},changed(u){
  if(!active)return
  if(u.docChanged)active.onInput()
  else if(u.geometryChanged||u.viewportChanged||u.heightChanged||u.transactions.some(t=>t.reconfigured))active.measure()
 }}
}
