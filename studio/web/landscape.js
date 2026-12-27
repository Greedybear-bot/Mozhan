// The photographic background stays on the compositor. Only the small, transparent
// atmosphere layer is painted. Coordinates are fractions of the original 6:1 strip.
const $=id=>document.getElementById(id)
const {PI,sin,cos,min,max}=Math
const TAU=2*PI
export const labels=['云岚与归鸟','极光与星芒','浅樱与花雨','灯塔与潮光','街机与霓虹','窗光与浮尘','夜雨与暖灯','星环与流星']
export const sheets=['nature','night']
export function place(el,n){
 el.style.setProperty('--shot','url("/'+sheets[n>>2]+'.png")')
 el.style.setProperty('--band',n%4)
 el.style.setProperty('--aim',[.727,.714,.695,.747,.778,.720,.805,.727][n])
}
function paint(g,n,t,W,H,ox,oy,w,h,points,density){
 g.clearRect(0,0,W,H)
 g.save();g.translate(ox,oy);g.scale(w/1536,h/256)
 const light=(x,y,r,color,a,squash=1)=>{
  g.save();g.translate(x,y);g.scale(1,squash);g.globalAlpha=a
  const glow=g.createRadialGradient(0,0,0,0,0,r)
  glow.addColorStop(0,color);glow.addColorStop(1,'transparent')
  g.fillStyle=glow;g.fillRect(-r,-r,r*2,r*2);g.restore()
 }
 function dot(x,y,r,color,a){g.globalAlpha=a;g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,TAU);g.fill()}
 function birds(count,y0,wind){
  g.lineCap='round';g.strokeStyle=n===0?'#193f3c':'#fff'
  for(let i=0;i<count;i++){
   const k=t*wind+i*2.7,b=(t*wind*15+points[i].x*1400)%1660-55
   const x=n===3?1536-b:b, y=y0+sin(k*.37)*19+i*11, r=4+i*.7,flap=sin(k*3.1)
   g.globalAlpha=.68;g.lineWidth=1+i*.16
   g.beginPath();g.moveTo(x-r,y-2*flap);g.quadraticCurveTo(x-r/2,y-2,x,y+1)
   g.quadraticCurveTo(x+r/2,y-2,x+r,y-2*flap);g.stroke()
  }
 }
 function stars(){
  for(let i=0;i<min(64,64*density);i++){
   const p=points[i],x=p.x*1536,y=p.y*(n===1?116:245)
   if(n===7&&((x-1104)**2+(y-134)**2<16300))continue
   const a=(1+sin(t*(.7+p.u)+p.phase))*.46
   dot(x,y,.34+p.u,'#fbfcff',a)
   if(i%8===0)light(x,y,7,'#bcdfff',a*.7)
  }
  const span=n===1?10:5.7,f=(t+1.6)%span
  if(f<1.6){
   const p=points[Math.floor((t+1.6)/span)%60]
   const x=1260-p.x*420-f*272,y=5+p.y*36+f*72
   const tail=g.createLinearGradient(x,y,x+176,y-47)
   tail.addColorStop(0,'#fff');tail.addColorStop(.24,'#aae4ffbc');tail.addColorStop(1,'transparent')
   g.globalAlpha=sin(PI*f/1.6);g.lineWidth=1.35;g.strokeStyle=tail
   g.beginPath();g.moveTo(x,y);g.lineTo(x+176,y-47);g.stroke()
   light(x,y,9,'#e1faff',.84*g.globalAlpha)
  }
 }
 g.globalCompositeOperation='screen'
 switch(n){
  case 0:
   for(let i=0;i<6;i++)light((t*(11+i)+i*305)%2100-300,145+i*16+8*sin(t*.4+i),340,'#ffffff',.42,.16)
   g.globalCompositeOperation='source-over';birds(5,70,1.35)
   break
  case 1:
   stars()
   for(let i=0;i<42;i++){
    const x=752+i*18,y=98+35*cos(.015*x+t*.5)-i*1.41+14*sin(.03*x-t*.3)
    light(x,y-48,28,i%4?'#5affca':'#7fb4ff',.105+.074*sin(t*.93+i*.39),2.65)
   }
   break
  case 2:
   g.globalCompositeOperation='source-over'
   for(let i=0;i<min(64,26*density);i++){
    const p=points[i],f=t*(.077+.062*p.u)+p.y
    const x=(p.x*1660-80*f+10000)%1660-48+22*cos(f*8+p.phase),y=f%1*318-33
    const z=3+p.u*6
    g.save();g.translate(x,y);g.rotate(p.phase+f*7);g.scale(z,z*(.18+.82*Math.abs(sin(f*9))))
    g.globalAlpha=.48+p.u*.48
    const petal=g.createLinearGradient(-1,0,1,0)
    petal.addColorStop(0,'#d66884');petal.addColorStop(.55,'#ffbace');petal.addColorStop(1,'#fff8ef')
    g.fillStyle=petal;g.beginPath();g.moveTo(-1,0);g.bezierCurveTo(-.6,-.65,.84,-1,1,-.16)
    g.lineTo(.8,0);g.lineTo(1,.17);g.bezierCurveTo(.8,.94,-.6,.6,-1,0);g.fill();g.restore()
   }
   break
  case 3:{
   const phase=cos(t*.85),x=1148,y=48
   g.save();g.translate(x,y);g.scale(phase||.01,1)
   const beam=g.createLinearGradient(0,0,460,0);beam.addColorStop(0,'#ffffd1');beam.addColorStop(1,'transparent')
   g.fillStyle=beam;g.globalAlpha=.72;g.beginPath();g.moveTo(0,0);g.lineTo(460,-42);g.lineTo(460,29);g.fill();g.restore()
   light(x,y,19+20*(1-phase*phase),'#fff9c4',.92)
   for(let i=0;i<min(64,48*density);i++){
    const p=points[i],f=sin(t*(1+p.u)+p.phase)
    if(f>.1)light(p.x*913,177+p.y*70+3*cos(t+p.phase),6+12*p.u,'#f1ffff',f*.88,.10)
   }
   birds(3,62,1.78);break
  }
  case 4:
   for(const [j,[x,y]] of [[1222,165],[1272,181],[1303,145],[1348,156],[1390,170],[1423,188]].entries()){
    const color=['#61eaff','#ff269e','#c854ff'][j%3]
    light(x,y,46,color,.14+.64*Math.pow(.5+.5*cos(t*2.7-j*1.1),3),.69)
   }
   light(1125,122,66,'#ff2089',.28+.17*sin(t*2.3))
   for(let j=0;j<4;j++)light(760+60*j,30,68,'#ed24dc',.2+.18*cos(t+j),.27)
   break
  case 5:
   for(let i=0;i<5;i++){
    g.save();g.translate(774+sin(t*.19)*46,0);g.rotate(-.43);light(-105,70*i,470,'#ffe7ba',.20,.062);g.restore()
   }
   for(let i=0;i<min(64,58*density);i++){
    const p=points[i],x=p.x*1220+sin(t*.61+p.phase)*14,y=(p.y*286+t*(2+p.u*7))%286-16
    dot(x,y,.62+p.u*1.5,'#fff3c9',.28+.24*sin(t*1.2+p.phase))
   }
   break
  case 6:
   light(1364,36,190,'#ffc075',.22+.08*sin(t*1.45))
   for(let i=0;i<min(64,49*density);i++){
    const p=points[i],x=320+p.x*1190,f=(t*(.035+p.u*.14)+p.y)%1
    const y=320*(.86*f+.14*f*f)-25+2.6*sin(f*16+p.phase),r=1.1+p.u*2.9
    g.save();g.translate(x+sin(f*13)*.9,y);g.scale(r,r*1.55)
    g.globalCompositeOperation='source-over'
    const drop=g.createLinearGradient(0,-6,0,1)
    drop.addColorStop(0,'transparent');drop.addColorStop(.68,'#d2edff23');drop.addColorStop(.85,'#04102096');drop.addColorStop(1,'#f5fbffbe')
    g.fillStyle=drop;g.globalAlpha=.9;g.beginPath();g.moveTo(0,-6)
    g.bezierCurveTo(.14,-1,1,-1,.89,0);g.bezierCurveTo(.77,1.29,-.77,1.29,-.9,0);g.lineTo(0,-6);g.fill()
    dot(-.35,-.32,.19,'#fff8df',.9);g.restore()
   }
   break
  case 7:
   stars();light(969,105,78+12*sin(t*.78),'#ffa353',.46)
   for(let j=0;j<3;j++){
    const a=t*.058*(1+j*.35)+j*2.1,dx=cos(a)*(316+j*20),dy=sin(a)*42
    if(dy<0&&Math.abs(dx)<133)continue
    light(1100+dx,132+dy-dx*.22,7,'#fff4d8',.8)
    dot(1100+dx,132+dy-dx*.22,1.25,'#fffbea',.97)
   }
 }
 g.restore()
}

// Park the frame clock when the hero isn't visible. The photograph is never
// resampled by the animation code or redrawn by JS.
export function initScenery(hero,page,settings){
 const root=document.body,film=document.createElement('div')
 film.id='landscape';film.setAttribute('aria-hidden','true')
 film.innerHTML='<div class="exposure"></div><canvas></canvas>'
 hero.prepend(film)
 const title=$('draft-title'),meter=document.createElement('canvas').getContext('2d')
 let pendingTitle=0
 function measure(){
  pendingTitle=0
  if(!W||index<0||page.hidden)return
  const style=getComputedStyle(title)
  meter.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
  const text=title.value||title.placeholder
  const width=meter.measureText(text).width+(parseFloat(style.letterSpacing)||0)*text.length
  const extent=Math.max(174,width)+title.offsetLeft
  const stop=clampGradient(extent/W)
  film.style.setProperty('--edge',stop+'%')
 }
 function clampGradient(fraction){return Math.max(26,Math.min(99,Math.round(fraction*100)))}
 function requestMeasure(){if(!pendingTitle)pendingTitle=requestAnimationFrame(measure)}
 title.addEventListener('input',requestMeasure)
 addEventListener('change-mz',requestMeasure)
 new ResizeObserver(requestMeasure).observe(title)
 const layer=film.firstElementChild,canvas=film.lastElementChild,g=canvas.getContext('2d')
 const points=Array.from({length:64},(_,i)=>({x:(.57293*i+.09)%1,y:(.27832*i+.31)%1,u:(.83478*i+.54)%1,phase:TAU*(.7241*i%1)}))
 const moons=hero.closest('#write').querySelectorAll('#orbit .moon')
 const panel=$('stellarSettings')
 panel.querySelector('strong').insertAdjacentHTML('afterend','<label class="filmLabel">背景风格<select id="filmChoice"><option value="1">写实光影</option><option value="0">经典插画</option></select></label>')
 const choice=$('filmChoice')
 const preset=[7,6,2,0,3,5]
 function gallery(){
  const photo=settings.cinema
  root.classList.toggle('cinematic',photo)
  choice.value=photo?'1':'0'
  document.querySelectorAll('[data-skin-index],[data-skin-id],[data-scene]').forEach(el=>{
   const n=el.dataset.scene!==undefined?preset[+el.dataset.scene]:+(el.dataset.skinId??el.dataset.skinIndex)
   place(el,n)
  })
 }
 let raf=0,timer=0,visible=false,index=-1,time=0,last=0,due=0,stamp='',inMotion=false
 let W,H,ox,oy,w,h
 function resize(){
  const width=film.clientWidth,height=film.clientHeight
  if(!width||!height)return
  const ratio=min(2,devicePixelRatio,Math.sqrt(1000000/(width*height)))
  const signature=[width,height,ratio,index].join('/')
  if(stamp===signature)return
  stamp=signature;W=width;H=height;requestMeasure()
  // Leave two pixels inside each atlas boundary to prevent adjacent bands bleeding.
  w=max(W,H*1536/250);h=w/6
  ox=(W-w)*[.727,.714,.695,.747,.778,.720,.805,.727][index]
  oy=(H-h)*(.5+(index===3?-.23:0))
  oy=clampOffset(oy,H,h)
  layer.style.width=w+'px';layer.style.height=(h*4)+'px'
  layer.style.left=ox+'px';layer.style.top=(oy-h*(index%4))+'px'
  canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio)
  g.setTransform(canvas.width/W,0,0,canvas.height/H,0,0)
 }
 function clampOffset(offset,H,h){return max(H-h+h*.009,min(-h*.009,offset))}
 function stop(){
  clearTimeout(timer);cancelAnimationFrame(raf);timer=raf=0;last=due=0;inMotion=false
 }
 function draw(now){
  if(!inMotion)return
  const period=1000/(window.mzFPS||30)
  if(!last||now>=due-1.2){
   due=(!due||now-due>period?now:due)+period
   time+=min(.14,(now-(last||now))/1000)*(window.realmSpeed||1)*(window.mzSpeed??1)
   last=now
   if(index===7&&innerWidth>1100){
    moons.forEach((m,j)=>{const a=time*(.26-.056*j)+j*2.35;m.setAttribute('cx',cos(a)*[33,59,86][j]);m.setAttribute('cy',sin(a)*[16,29,42][j])})
   }
   if(W&&H)paint(g,index,time,W,H,ox,oy,w,h,points,min(1.2,(window.mzCount??1)*(window.mzFPS<=15?.72:1)))
  }
  if(period>20&&due-performance.now()>17)timer=setTimeout(()=>{if(inMotion)raf=requestAnimationFrame(draw)},max(1,due-performance.now()-16))
  else raf=requestAnimationFrame(draw)
 }
 function run(){
  const on=visible&&settings.cinema&&index>=0&&!page.hidden&&!document.hidden&&!page.classList.contains('focused-writing')&&!$('skyView').open
  if(!on||!settings.motion||!window.mzFPS){
   stop();canvas.hidden=true;return
  }
  canvas.hidden=false
  if(!inMotion){resize();inMotion=true;raf=requestAnimationFrame(draw)}
 }
 function refresh(){
  gallery()
  const n=settings.theme&&settings.cinema?settings.skin:-1
  if(n!==index){
   stop();stamp='';index=n
   if(n>=0){
    place(root,n);place(layer,n)
    layer.style.backgroundImage='var(--shot)'
    if(window.mzFPS&&settings.motion)layer.animate([{opacity:.42},{opacity:1}],{duration:270,easing:'ease-out'})
    time=0;resize()
   }else root.style.removeProperty('--shot')
  }
  update()
 }
 function update(){
  root.style.setProperty('--veil',String(.20+settings.shade*.0072))
  canvas.style.opacity=String(settings.strength/100*(window.filmDepth??1))
  run()
 }
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;run()},{root:hero.closest('.editor-paper')}).observe(hero)
 new ResizeObserver(()=>{if(index>=0)resize()}).observe(film)
 new MutationObserver(run).observe($('skyView'),{attributes:true,attributeFilter:['open']})
 document.addEventListener('visibilitychange',run)
 addEventListener('realm-fps',run)
 addEventListener('realm-depth',update)
 addEventListener('realm-gallery',gallery)
 return {refresh,choice,update}
}

// Paint a handful of glints in small preallocated tiles. No full-window FX canvas.
export function makeAccents(){
 let tiles,slot=0
 const colors=['#357566','#73e4e6','#e5819a','#1c99cc','#f17ced','#b75431','#ffc17d','#ffe5bb']
 function create(){
  const pool=document.createElement('div')
  pool.id='keyGlints';pool.setAttribute('aria-hidden','true')
  document.body.append(pool)
  return Array.from({length:6},()=>{
   const c=document.createElement('canvas')
   c.width=192;c.height=144;c.style.width='96px';c.style.height='72px'
   pool.append(c);c.hidden=true
   return {c,g:c.getContext('2d')}
  })
 }
 return function(n,left,top){
  if(!window.mzFPS||document.hidden)return
  tiles??=create()
  const tile=tiles[slot++%tiles.length],{c,g}=tile
  if(tile.id)cancelAnimationFrame(tile.id)
  c.style.transform='translate3d('+Math.round(left-48)+'px,'+Math.round(top-51)+'px,0)'
  c.hidden=false
  const begin=performance.now(),seed=Math.random()*TAU,color=colors[n]
  let last=-100
  function frame(now){
   const f=max(0,(now-begin)/(n===5?310:550))
   if(f>=1||!window.mzFPS||document.hidden){c.hidden=true;tile.id=0;return}
   tile.id=requestAnimationFrame(frame)
   if(now-last<(window.mzFPS===15?60:29))return
   last=now;g.setTransform(2,0,0,2,96,102);g.clearRect(-48,-51,96,72)
   g.strokeStyle=g.fillStyle=color;g.lineWidth=.85
   const a=Math.pow(1-f,1.3),p=1-(1-f)**2
   let x0=0,y0=0
   for(let j=0;j<(n===3?2:5);j++){
    g.save();g.globalAlpha=.92*a
    const u=j*2.39+seed,x=cos(u)*(7+p*30),y=-6-p*(24+sin(u)*11)+f*f*(n===2?40:6)
    if(n===7&&j>0){g.globalAlpha=a*.68;g.beginPath();g.moveTo(x0,y0);g.lineTo(x,y);g.stroke();g.globalAlpha=a}
    x0=x;y0=y
    if(n===3){g.beginPath();g.ellipse(0,7,(8+23*p)/(j+1),3+5*p,0,0,TAU);g.stroke()}
    else{
     g.translate(x,y);g.rotate(u+f*(n===2?6:1))
     if(n===4){g.fillStyle=j%2?color:'#6afff4';g.fillRect(-2,-2,4,4)}
     else if(n===5){g.fillRect(-1,-3,1.7,6)}
     else if(n===7||n===1){
      g.beginPath();g.moveTo(-3,0);g.lineTo(3,0);g.moveTo(0,-3);g.lineTo(0,3);g.stroke()
      g.fillStyle='white';g.fillRect(-.9,-.9,1.8,1.8)
     }else if(n===2){
      g.fillStyle=j%2?color:'#ffa9ba';g.beginPath();g.ellipse(0,0,4,.9+1.6*Math.abs(sin(u+f*7)),0,0,TAU);g.fill()
     }else{
      const r=n===0?2+p*4:6
      const glow=g.createRadialGradient(0,0,0,0,0,r)
      glow.addColorStop(0,color);glow.addColorStop(1,'transparent');g.fillStyle=glow;g.fillRect(-r,-r,r*2,r*2)
     }
    }
    g.restore()
   }
  }
  frame(begin)
 }
}

