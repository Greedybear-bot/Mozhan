// Polar night. Each auroral strand is projected from a folded, moving ribbon.
// This worker draws light only. The photograph and all text stay at display resolution.
const {sin,cos,PI,exp,min,max,floor}=Math
const TAU=2*PI
const clip=x=>min(1,max(0,x))
function smooth(x){x=clip(x);return x*x*(3-2*x)}
let seed=71123
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const perm=Float32Array.from({length:2048},random)
function noise(x){const i=floor(x),f=smooth(x-i);return perm[i&2047]*(1-f)+perm[(i+1)&2047]*f}
function surface(w,h){
 const canvas=new OffscreenCanvas(w,h)
 return canvas.getContext('2d',{alpha:true,desynchronized:false})
}
function beam(a,b,c){
 const ctx=surface(6,256)
 const g=ctx.createLinearGradient(0,0,0,256)
 for(const [p,col] of [[0,'#00000000'],[.11,c+'0d'],[.27,c+'28'],[.44,b+'4a'],[.65,b+'91'],[.77,a+'d3'],[.836,a+'ee'],[.864,a+'c9'],[.897,a+'56'],[.94,b+'1c'],[1,b+'00']])g.addColorStop(p,col)
 ctx.fillStyle=g;ctx.fillRect(0,0,6,256)
 ctx.globalCompositeOperation='destination-in'
 const edge=ctx.createLinearGradient(0,0,6,0)
 edge.addColorStop(0,'#0000');edge.addColorStop(.5,'#fff');edge.addColorStop(1,'#0000')
 ctx.fillStyle=edge;ctx.fillRect(0,0,6,256)
 return ctx.canvas
}
const green=beam('#3dffb4','#0bdac9','#9568eb')
const blue=beam('#31e2ef','#1a86ee','#8965ff')
const sage=beam('#76ffc8','#1edaa6','#7762ce')
const ridge=[[0,706],[78,718],[115,716],[182,748],[224,738],[264,748],[296,740],[351,753],[384,747],[409,731],[450,730],[468,714],[485,701],[501,706],[526,691],[549,697],[576,693],[600,676],[616,669],[631,643],[642,643],[651,639],[685,647],[716,640],[732,631],[775,585],[799,598],[821,583],[838,588],[862,603],[892,599],[933,566],[950,566],[976,553],[998,548],[1012,536],[1026,535],[1049,517],[1061,513],[1093,519],[1111,514],[1123,505],[1133,503],[1148,484],[1168,453],[1199,424],[1235,465],[1262,434],[1305,479],[1356,506],[1379,514],[1404,511],[1429,494],[1445,491],[1492,496],[1515,488],[1536,475]]
let frame,light,haze,water,sky,beamMask,w,h,top,lake
const glints=Array.from({length:112},()=>[random(),random()*.54,random()*TAU,.45+random()*.8])
function resize(width){
 w=width;h=Math.round(w*2/3);top=Math.ceil(.73*h);lake=Math.round(h*.765)
 frame.canvas.width=w;frame.canvas.height=h
 light=surface(w,top);haze=surface(Math.round(w/35),Math.round(top/27))
 water=surface(Math.ceil(w*.52),Math.ceil(top*.49))
 sky=new Path2D();sky.moveTo(0,0)
 for(const [x,y] of ridge)sky.lineTo(w*x/1536,h*y/1024)
 sky.lineTo(w,0);sky.closePath()
 // Fade the last few pixels of scattered light before the silhouette.
 beamMask=surface(w,top)
 beamMask.fillStyle='white';beamMask.fill(sky)
 beamMask.globalCompositeOperation='destination-out'
 for(let i=1;i<=4;i++){
  beamMask.strokeStyle='rgba(0,0,0,'+(.22-i*.048)+')'
  beamMask.lineWidth=1.5*i*w/1536
  beamMask.beginPath();for(const [x,y] of ridge)beamMask.lineTo(w*x/1536,h*y/1024)
  beamMask.stroke()
 }
}
function curtain(t,layer){
 const c=light,n=Math.round(w*.87)
 const phase=t*(layer===0?.146:layer===1?-.118:.106)+layer*2.9
 const drift=.016*sin(.18*t+layer)
 const alpha=layer===0?.295:layer===1?.152:.092
 const thick=layer===0?1:layer===1?.76:.6
 // Compress the rays toward a vanishing point high over the fjord.
 // A single projective shear is sufficient for long parallel rays.
 c.setTransform(1,0,layer===0?-.086:-.055,1,0,0)
 for(let i=0;i<n;i++){
  const u=i/n*1.12+.015
  const p=u+drift+layer*.34
  const a=sin(14*p+phase), b=sin(30*p+phase*1.47+.66*a), f=cos(55*p-phase*.92+b)
  const x=u+.023*a+.015*b+.0046*f+.0018*sin(99*u-phase*1.33)+.003*noise(49*u+phase*.28)
  if(x>.999+ .08||x<.045)continue
  const fine=.007*noise(52*p+phase)+.004*noise(122*p-phase*.61)
  let y=layer===0?
    .654-.412*u+.05*cos(13.4*p+phase+.53)+.024*cos(30*p+phase*1.47+.66*a)+.007*f:
    layer===1?.638-.378*u+.094*cos(9.7*p+phase)+.026*b:
    .65-.313*u+.043*cos(13*p+phase)+.012*f
  y+=fine
  const s=p*1.38+phase*.08
  const folds= .23+.49*noise(s*10)+.24*noise(s*22+t*.035)+.18*noise(52*s)
  const grain=.39+.52*noise(172*s-.07*t)+.24*noise(450*s+.13*t)+.2*noise(890*s-t*.14)
  const len=thick*(.20+.17*noise(11*p+phase*.2)+.18*noise(26*p+phase*.64)+.11*noise(38*p)+.046*noise(112*p+phase))*h
  const wide=w/n*(5.2+noise(s*80)*3.2)
  const rgb=layer===1?blue:layer===2?sage:sin(10*u+phase)+.5*sin(22*p+phase*2)>.93?sage:green
  // Reduce intensity as projected strands converge at a fold.
  const derivative=1+.322*cos(14*p+phase)+.015*(30+9.24*cos(14*p+phase))*cos(30*p+phase*1.47+.66*a)-.25*sin(55*p-phase*.92+b)
  c.globalAlpha=clip(alpha*folds*grain*smooth((x-.04)/.41)*(.55+.48*smooth(Math.abs(derivative))))
  c.drawImage(rgb,x*w+(layer===0?.086:.055)*y*h-wide*.5,y*h-len*.85,wide,len)
 }
 c.resetTransform();c.globalAlpha=1
}
function draw(t){
 light.clearRect(0,0,w,top)
 light.globalCompositeOperation='lighter'
 curtain(t,1);curtain(t,2);curtain(t,0)
 haze.clearRect(0,0,haze.canvas.width,haze.canvas.height)
 haze.drawImage(light.canvas,0,0,haze.canvas.width,haze.canvas.height)
 light.globalAlpha=.74
 light.drawImage(haze.canvas,0,0,w,top)
 light.globalAlpha=1
 frame.clearRect(0,0,w,h)
 frame.save()
 frame.clip(sky)
 frame.fillStyle='#ceeaff'
 for(const [x,y,p,r] of glints){
  const k=.5+.5*sin(p*8.15+t*(.24+p*.17))
  frame.globalAlpha=.12+.59*k*k
  frame.beginPath();frame.arc(x*w,y*h,r*w/1350,0,TAU);frame.fill()
 }
 frame.restore()
 // Mirror the light into a rippled surface, without distorting the mountains.
 const ww=water.canvas.width,wh=water.canvas.height
 water.clearRect(0,0,ww,wh);water.drawImage(light.canvas,0,0,ww,wh)
 light.globalCompositeOperation='destination-in'
 light.drawImage(beamMask.canvas,0,0)
 frame.drawImage(light.canvas,0,0)
 const rows=h-lake
 for(let j=0;j<rows;j++){
  const v=j/rows,wind=.37*t+j*.11,q=noise(j*.6+t*.43)
  const depth=clip(.94-.77*v+.086*sin(wind)*v+.082*(q-.5))
  const dx=(.003+.013*v)*(sin(j*3.1+t*.9)+.6*sin(j*1.57-t*.66))*w
  frame.globalAlpha=clip(.56*(.23+.72*q+.14*sin(j+t))*(1-v*.62)*smooth(j/8))
  frame.drawImage(water.canvas,0,floor(depth*(wh-2)),ww,2,dx,lake+j,w,1)
 }
 frame.globalAlpha=1
}
let timer=0,rate=0,speed=1,last=0,elapsed=0,adaptive=60,work=0,frames=0
function loop(){
 const start=performance.now()
 if(last)elapsed+=min(120,start-last)*.001*speed
 last=start
 draw(elapsed)
 const ms=performance.now()-start
 if(++frames===1||frames===9)postMessage({frames,ms,elapsed})
 work=work*.93+ms*.07
 if(frames%40===0){
  if(work>16)adaptive=12
  else if(work>8)adaptive=20
  else if(work<5)adaptive=60
 }
 if(rate)timer=setTimeout(loop,Math.max(4,1000/min(rate,adaptive)-ms))
}
self.onmessage=({data})=>{
 if(data.canvas)frame=data.canvas.getContext('2d',{alpha:true})
 clearTimeout(timer)
 const changed=data.width&&w!==data.width
 if(changed)resize(data.width)
 if(data.speed!==undefined)speed=data.speed
 if(data.rate!==undefined)rate=data.rate
 if(!rate)last=0
 if(rate||changed)loop()
}
