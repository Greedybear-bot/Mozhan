import {switches} from './keys.js'
const $=id=>document.getElementById(id), q=s=>document.querySelector(s)
const fire=(name,detail)=>dispatchEvent(new CustomEvent('realm-'+name,{detail}))
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const skins=['松烟入墨','星际夜航','樱花手帐','海盐灯塔','像素街机','铅印周刊','雨夜电台','星际典藏']
const tones=['#568779','#6382c4','#c47b91','#4c9cb6','#876ec9','#b3604b','#ae8553','#7766bf']
const soundNames=['窗外细雨','海岸潮汐','松林微风','篝火余烬','棕噪声','星际和弦']
const defaults={fade:false,focus:false,dim:48,type:false,anchor:45,width:1150,caret:0,color:'#438f87',weight:2,rate:100,quality:2,adaptive:true,speed:100,depth:55,petSize:100,petAlpha:100,react:true,mix:[32,0,0,0,0,0],master:35}
const builtins=[
 ['深夜创作',7,0,5,'星际典藏 · 星弦',true],
 ['雨天独处',6,1,0,'雨夜电台 · 细雨',false],
 ['春日手札',2,4,2,'樱花手帐 · 林风',false],
 ['静心执笔',0,2,4,'松烟入墨 · 棕噪',true],
 ['午后放松',3,1,1,'海盐灯塔 · 潮汐',false],
 ['算法时间',5,3,4,'铅印周刊 · 静态',true],
]
function mixer(){
 let ctx,master,channels=[],active=false,muted=false,settings
 function build(){
  ctx=new AudioContext()
  master=ctx.createGain();master.gain.value=0
  master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
  const rate=ctx.sampleRate
  for(let i=0;i<6;i++){
   const gain=ctx.createGain();gain.gain.value=0;gain.connect(master);channels.push(gain)
   if(i===5){
    for(const f of [146.83,220,293.66,369.99,554.37]){
     const osc=ctx.createOscillator(),g=ctx.createGain()
     osc.frequency.value=f;g.gain.value=9/f;osc.connect(g).connect(gain);osc.start()
    }
   }else{
    const b=ctx.createBuffer(1,rate*(4+i),rate),data=b.getChannelData(0)
    let low=0,crackle=0
    for(let j=0;j<data.length;j++){
     const n=Math.random()*2-1
     low=low*(i===4?.993:.956)+n*(i===4?.007:.044)
     crackle=Math.random()<.00043?1:crackle*.987
     const v=i===0?.22*n+.48*low:i===1?1.55*low+.045*n:i===2?low*.93:i===3?low*.7+n*crackle*.55:low*3.4
     data[j]=v*Math.min(1,j/400,(data.length-j)/400)
    }
    const src=ctx.createBufferSource();src.buffer=b;src.loop=true;src.connect(gain);src.start()
   }
   if([1,2,5].includes(i)){
    const wave=ctx.createOscillator(),lfo=ctx.createGain(),amp=ctx.createGain()
    wave.frequency.value=[0,.123,.077,0,0,.041][i];lfo.gain.value=.36;amp.gain.value=.62
    wave.connect(lfo).connect(amp.gain);gain.disconnect();gain.connect(amp).connect(master);wave.start()
   }
  }
 }
 let stop
 function update(s,quiet){
  settings=s;muted=quiet
  if(!ctx)return
  clearTimeout(stop)
  const t=ctx.currentTime
  channels.forEach((g,i)=>g.gain.setTargetAtTime(s.mix[i]/100,t,.055))
  master.gain.setTargetAtTime(active&&!document.hidden?s.master/100*(quiet?.38:1):0,t,.09)
  if(!active||document.hidden)stop=setTimeout(()=>ctx.suspend(),420)
  else if(ctx.state==='suspended')ctx.resume()
 }
 function play(on){
  if(on){fire('mix');if(!ctx)build();ctx.resume()}
  active=on;update(settings,muted)
  $('realmPlay').textContent=on?'暂停混音':'播放混音'
  $('realmPlay').setAttribute('aria-pressed',String(on))
 }
 addEventListener('realm-solo',()=>play(false))
 return {play,update,get active(){return active}}
}
export function initRealm(writer,toast){
 const body=document.body,page=$('write'),paper=q('.editor-paper'),ed=writer.editor,dom=ed.view.dom,pet=$('catM')
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),audio=mixer()
 let s={...defaults,...read('mz.realm21',{})},saved=read('mz.realmPresets',[])
 const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{toast('本地空间不足，设置未能保存')}}
 const save=()=>write('mz.realm21',s)
 const dialog=document.createElement('dialog');dialog.id='realm';dialog.setAttribute('aria-labelledby','realmHeading');body.append(dialog)
 const tabs=['场景预设','主题与排版','专注写作','工作区布局','光标与打字','环境混音','写作伙伴','流畅度']
 const icons=['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z','M4 7V4h16v3M12 4v16M8 20h8','M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0','M3 4h18v16H3zM9 4v16m7-16v16','M7 3h10m-5 0v18m-5 0h10','M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4','M4 10V4l5 3h6l5-3v6c4 14-20 14-16 0M9 12v1m6-1v1','M3 18a10 10 0 1 1 18 0M12 15l5-6M5 19h14']
 const icon=i=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[i]+'"/></svg>'
 dialog.innerHTML=`<header><div><b id="realmHeading">沉浸中心</b><small>墨栈 2.2.1　/　沉境</small></div><button id="realmClose" aria-label="关闭沉浸中心">×</button></header>
 <div class="rBody"><nav>${tabs.map((t,i)=>'<button data-tab="'+i+'">'+icon(i)+t+'</button>').join('')}</nav>
 <section id="rContent"></section></div>
 <footer><span id="rStatus" role="status">调整即时生效，自动保存在本机</span><button id="realmPlay">播放混音</button><button id="rDone">完成</button></footer>`
 const area=$('rContent')
 let tab=0,ext
 function snapshot(){
  return {realm:structuredClone(s),skin:{cinema:true,shade:60,switchType:1,variation:66,blend:39,skin:7,voice:-1,particle:-1,...read('article-studio.stars.v1',{}),theme:$('theme').checked,motion:$('motion').checked,keyaudio:$('keyaudio').checked,keyfx:$('keyfx').checked,strength:+$('strength').value,volume:+$('volume').value},font:{selected:-1,lead:null,...read('article-studio.fonts.v1',{}),size:parseInt($('type-value').textContent)},layout:read('mz.layout',{width:212,right:318,side:true,dock:false,reverse:false}),pet:read('mz.pet',{visible:true,color:'#ffd89a'}),effect:read('mz.effect','星尘'),show:!$('assistant-mz').hidden}
 }
 function restore(p){
  s={...defaults,...structuredClone(p.realm),quality:s.quality,adaptive:s.adaptive}
  fire('skin',p.skin);fire('type',p.font);fire('space',{...p,show:p.show&&!page.hidden});save();apply();render()
 }
 function choose(i){
  const [,skin,selected,track,,focus]=builtins[i],p=snapshot()
  p.realm={...s,focus,fade:focus,width:focus?800:940,caret:i===5?0:1,color:tones[skin],mix:s.mix.map((_,j)=>j===track?38:0)}
  Object.assign(p.skin,{skin,theme:true,motion:i!==5,keyfx:i!==5,voice:-1,particle:-1})
  Object.assign(p.font,{selected,lead:1.9})
  p.effect='关闭';restore(p);status('已切换到「'+builtins[i][0]+'」')
 }
 function status(msg){$('rStatus').textContent=msg}
 function row(key,title,control){return '<label class="rRow"><span>'+title+'</span>'+control.replace('DATA','data-key="'+key+'"')+'</label>'}
 function range(k,t,a,b,u='',step=1){return row(k,t,'<input DATA type="range" min="'+a+'" max="'+b+'" step="'+step+'"><output data-unit="'+u+'"></output>')}
 function check(k,t){return row(k,t,'<input DATA type="checkbox">')}
 function select(k,t,choices){return row(k,t,'<select DATA>'+choices.map((v,i)=>'<option value="'+i+'">'+v+'</option>').join('')+'</select>')}
 const color=(k,t)=>row(k,t,'<input DATA type="color">')
 const note=t=>'<p class="rNote">'+t+'</p>'
 function render(){
  ext=snapshot()
  dialog.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.tab===tab))
  const skin=ext.skin.skin
  const opts=id=>['跟随主题',...Array.from($(id).options,o=>o.text)]
  const pages=[
  ()=>'<div class="rGrid">'+builtins.map(([n,i,,,desc],j)=>'<button data-scene="'+j+'"><i></i><b>'+n+'</b><small>'+desc+'</small></button>').join('')+'</div><h4>我的预设</h4><div class="rSave"><input maxlength="22" aria-label="预设名称" id="rName" placeholder="为当前写作环境命名"><button id="rSave">保存当前</button></div><div id="rList"></div>'+note('预设包含字体、布局、专注、光标、混音、伙伴和性能。声音需手动播放。'),
  ()=>'<div class="rSkins">'+skins.map((n,i)=>'<button data-skin-id="'+i+'" aria-pressed="'+(ext.skin.theme&&i===skin)+'"><i></i>'+n+'</button>').join('')+'</div>'+check('skin.theme','启用主题')+check('skin.cinema','写实光影')+range('skin.shade','标题底色浓度',0,100,'%')+check('skin.motion','场景动效')+range('skin.strength','动效强度',5,100,'%')+range('speed','场景速度',25,150,'%')+range('depth','光影强度',0,100,'%')+select('font.selected','字体',['系统默认','极简黑','书卷宋','行云楷','锋芒黑','软糖圆','古籍风'])+range('font.size','正文字号',15,24,' px')+range('font.lead','行距',1.4,2.4,' 倍',.1),
  ()=>check('fade','输入时淡出工具栏')+check('focus','当前段落聚焦')+range('dim','其他段落亮度',25,90,'%')+check('type','打字机模式')+range('anchor','光标高度',30,65,'%')+note('连续输入后界面淡出。移动鼠标或按 Esc 恢复。选择文字时恢复全文亮度，中文组词期间暂停跟随。')+'<button id="rFocus">'+(page.classList.contains('focused-writing')?'退出专注写作':'进入专注写作')+'</button>',
  ()=>range('width','正文最大宽度',520,1350,' px',10)+check('layout.side','显示导航栏')+range('layout.width','导航宽度',175,288,' px')+check('layout.dock','固定 AI 助手')+check('layout.reverse','助手放在左边')+range('layout.right','助手宽度',270,470,' px')+note('拖动栏边缘可调整宽度，双击分隔线复位。窄窗口下助手会自动浮动。')+'<button id="rLayout">恢复布局</button>',
  ()=>select('caret','光标样式',['原生','彩色竖线','呼吸','微光','下划线','方块'])+color('color','光标颜色')+range('weight','光标粗细',1,5,' px')+check('skin.keyfx','主题打字特效')+select('skin.particle','粒子样式',opts('skinFx'))+select('effect','伙伴特效',['关闭','星尘','水墨','樱花','萤火','霓虹','涟漪','火花','极光'])+range('rate','粒子频率',15,100,'%')+check('skin.keyaudio','打字音效')+select('skin.switchType','键盘质感',switches)+range('skin.variation','力度与声场变化',0,100,'%')+range('skin.blend','混合时的主题音量',0,100,'%')+select('skin.voice','音色',opts('skinVoice'))+range('skin.volume','打字音量',0,100,'%')+'<button id="rHear">▷　试听普通键、空格与回车</button>'+note('主题与键轴模式会叠加当前主题的音色。纯主题音保留原来的八种音色。'),
  ()=>range('master','混音总音量',0,100,'%')+'<div class="rTracks">'+soundNames.map((n,i)=>range('mix.'+i,n,0,100,'%')).join('')+'</div>'+note('六轨本地合成，可同时播放。进入专注状态时降低音量，切到后台时暂停。')+'<button id="rClear">全部归零</button>',
  ()=>check('pet.visible','显示写作猫')+color('pet.color','毛色')+range('petSize','伙伴大小',65,135,'%')+range('petAlpha','不透明度',30,100,'%')+check('react','互动与光标避让')+note('输入时敲键盘，删除时歪头，等待 AI 时思考，保存时庆祝。拖动可调整位置，双击打开原有设置。')+'<button id="rPet">回到默认位置</button>',
  ()=>select('quality','背景帧率上限',['静态','节能 · 15 FPS','均衡 · 30 FPS','极致 · 60 FPS'])+check('adaptive','长文和快速输入时降帧')+note('静态模式关闭装饰动画，保留文字编辑和声音。系统减少动态效果优先。原有低耗模式开启时，背景上限为 15 FPS。')+'<div id="rPerf"></div>'
  ]
  area.innerHTML='<h3>'+tabs[tab]+'</h3>'+pages[tab]()
  for(const el of area.querySelectorAll('[data-key]')){
   const k=el.dataset.key,[group,key]=k.split('.')
   let value=key?(group==='mix'?s.mix:ext[group])[key]:s[k]
   if(k==='effect')value=Array.from(el.options).findIndex(o=>o.text===ext.effect)
   if(['skin.voice','skin.particle','font.selected'].includes(k))value++
   if(el.type==='checkbox')el.checked=value
   else el.value=value??1.9
   display(el)
  }
  for(const el of area.querySelectorAll('[data-skin-id]'))el.style.setProperty('--tone',tones[el.dataset.skinId])
  if(tab===0)saved.forEach(({name},i)=>{
   const row=document.createElement('div');row.className='rSave'
   for(const [action,label] of [['load',name],['remove','移除']]){
    const b=document.createElement('button');b.dataset[action]=i;b.textContent=label;row.append(b)
   }
   $('rList').append(row)
  })
  fire('gallery');perfLabel();area.scrollTop=0
 }
 function display(el){const out=el.nextElementSibling;if(out)out.textContent=el.value+out.dataset.unit}
 area.oninput=e=>{
  const el=e.target,k=el.dataset.key;if(!k)return
  display(el)
  const [g,key]=k.split('.')
  let v=el.type==='checkbox'?el.checked:el.type==='color'?el.value:+el.value
  if(['skin.voice','skin.particle','font.selected'].includes(k))v--
  if(g==='mix')s.mix[key]=v
  else if(g==='effect'){ext.effect=el.selectedOptions[0].text;fire('space',{effect:ext.effect})}
  else if(key){
   ext[g][key]=v
   if(g==='skin'){fire('skin',ext.skin);if(key==='theme'||key==='cinema')render()}
   if(g==='font')fire('type',ext.font)
   if(g==='pet')fire('space',{pet:ext.pet})
   if(g==='layout'){if(key==='dock')ext.show=v&&!page.hidden;fire('space',{layout:ext.layout,show:ext.show})}
  }else s[k]=v
  apply();save()
 }
 dialog.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const d=b.dataset
  if(d.tab!==undefined){tab=+d.tab;render();status('调整即时生效，自动保存在本机')}
  if(d.scene!==undefined)choose(+d.scene)
  if(d.skinId!==undefined){$('skinGrid').children[+d.skinId].click();render()}
  if(d.load!==undefined){restore(saved[d.load].config);status('已应用预设')}
  if(d.remove!==undefined){saved.splice(+d.remove,1);write('mz.realmPresets',saved);render()}
  switch(b.id){
   case 'realmClose':case 'rDone':dialog.close();break
   case 'realmPlay':
    if(!audio.active&&(!s.mix.some(Boolean)||!s.master)){status('请先调高总音量和至少一条音轨');break}
    audio.play(!audio.active);status(audio.active?'混音播放中':'混音已暂停');break
   case 'rSave':{
    const name=$('rName').value.trim()
    if(!name||saved.some(p=>p.name===name)){status('请输入一个未使用的名称');$('rName').focus();break}
    saved.unshift({name,config:snapshot()});write('mz.realmPresets',saved);render();status('预设已保存');break
   }
   case 'rHear':fire('audition');break
   case 'rClear':s.mix.fill(0);audio.play(false);save();render();break
   case 'rPet':fire('space',{pet:{x:null,y:null}});render();break
   case 'rFocus':dialog.close();if(page.hidden)q('[data-page=write]').click();$('writing-focus').click();break
   case 'rLayout':s.width=1150;fire('space',{layout:{width:212,right:318,side:true,dock:false,reverse:false},show:false});apply();save();render();break
  }
 }
 function open(){reveal();render();dialog.showModal();dialog.querySelector('[data-tab="'+tab+'"]').focus()}
 $('realmOpen').onclick=open
 $('atelier').insertAdjacentHTML('beforebegin','<button class="quiet guide-button" id="rSide">◒　沉浸中心</button>')
 $('rSide').onclick=open
 dialog.addEventListener('keydown',e=>e.stopPropagation())
 document.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return
  if(e.ctrlKey&&e.altKey&&e.code==='KeyI'&&!q('dialog[open]')){e.preventDefault();open()}
  if(e.key==='Escape'||e.key==='Tab')reveal()
 })
 const hero=q('.stellar-hero'),veil=document.createElement('span')
 veil.id='rLight';veil.setAttribute('aria-hidden','true');hero.append(veil)
 const caret=document.createElement('i');caret.id='rCaret';caret.hidden=true;caret.setAttribute('aria-hidden','true');body.append(caret)
 let long=ed.state.doc.content.size>12000,rapid=false,composing=false,raf=0,follow=false,activeBlock,hidden=false
 let typedAt=0,lastSource='',fxTime=-1000,typingCount=0,relax,petTimer,hideTimer,calmTimer
 function perfLabel(){
  if($('rPerf'))$('rPerf').textContent='当前背景上限　'+(window.mzFPS?window.mzFPS+' FPS':'静态')+(reduce.matches?' · 系统减少动态效果':'')
 }
 function perf(){
  const quiet=hidden||page.classList.contains('focused-writing')
  const off=reduce.matches||!s.quality||document.hidden||body.classList.contains('ide-active')
  const busy=s.adaptive&&(long||rapid)
  const fps=off?0:Math.min([0,15,30,60][s.quality],body.classList.contains('low-mz')||busy||quiet?15:60)
  if(fps!==window.mzFPS){
   window.mzFPS=fps
   document.documentElement.classList.toggle('rStatic',!fps)
   fire('fps');perfLabel()
  }
  audio.update(s,quiet)
 }
 window.mzAllowFX=source=>{
  if(!window.mzFPS||hidden||page.hidden||page.classList.contains('focused-writing'))return false
  const now=performance.now(),interval=(rapid||window.mzFPS===15?125:62)*100/s.rate
  if(now-fxTime<interval)return false
  if(source==='pet'&&body.classList.contains('cinematic')&&$('keyfx').checked&&(!localStorage.getItem('mz.effect')||fxTime>0&&lastSource==='pet'))return false
  lastSource=source
  if(source==='skin'&&!document.body.classList.contains('cinematic')&&read('mz.effect','星尘')!=='关闭'&&now-fxTime<interval+30)return false
  fxTime=now;return true
 }
 function apply(){
  for(const [k,v] of Object.entries({width:s.width+'px',dim:s.dim/100,depth:s.depth/100,pet:s.petSize/100,alpha:s.petAlpha/100,pace:100/s.speed,color:s.color,weight:s.weight+'px'}))body.style.setProperty('--r-'+k,v)
  window.realmSpeed=s.speed/100
  const depth=.35+s.depth/85
  if(depth!==window.filmDepth){window.filmDepth=depth;fire('depth')}
  caret.dataset.kind=s.caret
  page.classList.toggle('rType',s.type)
  pet.toggleAttribute('data-quiet',!s.react)
  if(!s.fade)reveal()
  if(!s.react){delete pet.dataset.mood;pet.removeAttribute('data-avoid')}
  perf();schedule()
 }
 function reveal(){
  clearTimeout(hideTimer);hideTimer=0
  if(!hidden)return
  hidden=false;page.classList.remove('rFade');perf()
 }
 function schedule(move=false){
  follow||=move===true
  if(!raf)raf=requestAnimationFrame(position)
 }
 function position(){
  raf=0;const move=follow;follow=false
  const sel=getSelection(),inside=!page.hidden&&document.activeElement===dom&&sel?.isCollapsed&&sel.rangeCount&&dom.contains(sel.anchorNode)
  const block=inside&&s.focus?sel.anchorNode.parentElement?.closest('.rich-editable > *'):null
  if(block!==activeBlock){
   activeBlock?.removeAttribute('data-r-active');activeBlock=block
   block?.setAttribute('data-r-active','')
   dom.classList.toggle('rDim',!!block)
  }
  if(!inside||composing||ed.view.composing||!ed.state.selection.empty||(!s.caret&&!s.type&&(!s.react||pet.hidden))){
   caret.hidden=true;dom.classList.remove('rCustom');pet.removeAttribute('data-avoid');return
  }
  const r=ed.view.coordsAtPos(ed.state.selection.head),rect=paper.getBoundingClientRect()
  if(s.type&&move){
   const delta=(r.top+r.bottom)/2-rect.top-rect.height*s.anchor/100
   if(Math.abs(delta)>3)paper.scrollTop+=delta
  }
  const visible=r.top>=rect.top&&r.bottom<=rect.bottom&&r.left>=rect.left&&r.left<rect.right
  if(!s.react||pet.hidden)pet.removeAttribute('data-avoid')
  if(s.react&&!pet.hidden){
   const p=pet.getBoundingClientRect()
   pet.toggleAttribute('data-avoid',visible&&r.left>=p.left-55&&r.left<p.right+25&&r.bottom>p.top-40&&r.top<p.bottom+18)
  }
  const custom=s.caret>0&&visible&&document.hasFocus()
  dom.classList.toggle('rCustom',custom);caret.hidden=!custom
  if(custom){
   const h=clamp(r.bottom-r.top,12,60)
   caret.style.height=(s.caret===4?s.weight:h)+'px'
   caret.style.transform='translate3d('+Math.round(r.left)+'px,'+Math.round(r.bottom-(s.caret===4?s.weight:h))+'px,0)'
  }
 }
 function react(mood,ms){
  if(!s.react||pet.hidden)return
  clearTimeout(petTimer);pet.dataset.mood=mood
  petTimer=setTimeout(()=>delete pet.dataset.mood,ms)
 }
 function input(e){
  if(e.isComposing||composing)return
  const now=performance.now()
  typingCount=now-typedAt<500?typingCount+1:1;typedAt=now
  if(typingCount>=4&&!rapid){rapid=true;perf()}
  clearTimeout(relax);relax=setTimeout(()=>{rapid=false;typingCount=0;perf()},850)
  if(s.fade&&!hidden&&typingCount>=2&&!hideTimer){
   hideTimer=setTimeout(()=>{hideTimer=0;if(document.activeElement===dom&&s.fade){hidden=true;page.classList.add('rFade');perf()}},380)
  }
  clearTimeout(calmTimer);calmTimer=setTimeout(reveal,5000)
  if(e.inputType?.startsWith('delete'))react('erase',700)
  schedule(true)
 }
 dom.addEventListener('input',input)
 dom.addEventListener('compositionstart',()=>{composing=true;dom.classList.remove('rCustom');caret.hidden=true})
 dom.addEventListener('compositionend',e=>{composing=false;if(e.data)input(e);else schedule()})
 dom.addEventListener('blur',()=>{reveal();schedule()})
 dom.addEventListener('focus',()=>schedule())
 document.addEventListener('selectionchange',()=>schedule())
 paper.addEventListener('scroll',()=>schedule(),{passive:true})
 dom.addEventListener('scroll',()=>schedule(),true)
 new ResizeObserver(()=>schedule()).observe(paper)
 addEventListener('blur',()=>{reveal();schedule()});addEventListener('focus',()=>schedule())
 addEventListener('pointermove',reveal,{passive:true});addEventListener('pointerdown',reveal,true)
 addEventListener('saved-mz',()=>react('saved',1150))
 new MutationObserver(()=>{pet.toggleAttribute('data-busy',$('sendai').disabled)}).observe($('sendai'),{attributes:true,attributeFilter:['disabled']})
 new MutationObserver(()=>{const next=ed.state.doc.content.size>12000;if(next!==long){long=next;perf()}}).observe($('doc-stats'),{childList:true,subtree:true,characterData:true})
 new MutationObserver(()=>{perf();schedule()}).observe(page,{attributes:true,attributeFilter:['hidden','class']})
 new MutationObserver(perf).observe(body,{attributes:true,attributeFilter:['class']})
 document.addEventListener('visibilitychange',perf);reduce.addEventListener('change',perf)
 $('motion').addEventListener('change',()=>apply())
 apply()
}

