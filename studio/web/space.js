import {downloadBlob} from './visuals.js'
const $=id=>document.getElementById(id)
export function space({w,ed,api,toast,go,show,act,box,post,read,esc,plain,get,set,day}){
 const body=document.body,now=()=>Date.now(),editor=ed.view.dom
 const actions={'智能题解':solution,'模型管理中心':models,'写作宠物与打字特效':effects,'全局搜索':search,'番茄钟':timer,'封面设计工坊':cover,'文章结尾排版':ending,'工作区布局':layout}
 function hub(){
 show('墨栈 · 创作空间','<div class="spaceGrid">'+Object.keys(actions).map((s,i)=>'<button id="sitem'+i+'"><small>0'+(i+1)+'</small>'+s+'</button>').join('')+'</div>')
 Object.values(actions).forEach((fn,i)=>act('sitem'+i,fn))
 }
 act('spaceBtn',hub);act('spaceHub',hub);act('findAll',search);act('clockBtn',timer);act('problems',solution)
 document.addEventListener('keydown',e=>{if(e.ctrlKey&&e.shiftKey&&e.code==='KeyF'&&!box.open){e.preventDefault();search().catch(e=>toast(e.message))}})
 function place(nodes,end=false){
 if(!nodes.length)return
 const at=end?ed.state.doc.content.size:ed.state.selection.to
 if(!ed.commands.insertContentAt(at,nodes))throw Error('请先将光标移到正文段落')
 box.close();go('write');ed.commands.focus('end');void w.flush()
 }
 async function search(){
 show('全局搜索','<input id="findWords" placeholder="查找标题、正文、代码、文件夹或标签" autocomplete="off"><small id="found"></small><div id="hits"></div>')
 const el=$('findWords');el.focus()
 const {drafts}=await post({op:'home'});if(!el.isConnected)return
 const list=drafts.map(d=>({...d,...(d.id===w.activeId?w.doc():{})}))
 if(!list.some(d=>d.id===w.activeId)&&!ed.isEmpty)list.unshift({id:w.activeId,...w.doc()})
 const groups=get('groups',{})
 for(let d of list)d.text=[d.title,...groups[d.id]||[],plain(d.html)].join(' ').replace(/\s+/g,' ')
 function draw(){let input=el.value.trim().toLowerCase(),n=0;const hits=$('hits');hits.replaceChildren()
 for(let d of list){let i=d.text.toLowerCase().indexOf(input);if(i<0)continue;n++
 const btn=document.createElement('button');btn.innerHTML='<b>'+esc(d.title||'未命名草稿')+'</b><br>'+esc(d.text.slice(Math.max(0,i-26),i))+'<mark>'+esc(d.text.slice(i,i+input.length))+'</mark>'+esc(d.text.slice(i+input.length,i+input.length+74))
 btn.onclick=async()=>{box.close();if(await w.openDraft(d.id)&&input){let found=false;ed.state.doc.descendants((node,pos)=>{if(found||!node.isText)return;let j=node.text.toLowerCase().indexOf(input);if(j>=0){found=true;queueMicrotask(()=>ed.chain().focus().setTextSelection({from:pos+j,to:pos+j+input.length}).scrollIntoView().run())}})}};hits.append(btn)}
 $('found').textContent='共 '+n+' 篇 · Ctrl + Shift + F'}
 el.oninput=draw;draw()
 }
 async function models(){
 const call=body=>api('/api/models',{method:'POST',body}),config=await call({})
 const tasks={assistant:'助手与代码分析',solution:'智能题解',extract:'截图提取',learn:'文章学习',optimize:'文章优化',intro:'简介'}
 show('模型管理中心','<p>默认使用本机 Codex · '+esc(config.defaultModel||'账号模型')+'。选择外部接口后，该任务的文章或截图将发送到下方地址。请使用可信的 Responses 接口。</p><input id="endpoint" placeholder="https://…/v1/responses"><input type="password" id="secret" autocomplete="new-password" placeholder="'+(config.hasKey?'密钥已加密保存，留空沿用':'API 密钥')+'"><div id="routes">'+Object.entries(tasks).map(([k,t])=>'<label>'+t+'<select id="r-'+k+'"><option>Codex</option><option>外部接口</option></select><input id="n-'+k+'" placeholder="模型名，留空使用默认值"></label>').join('')+'</div><p>仅支持当前账号或接口可用的模型。清空接口地址并切回 Codex 可移除已存密钥。</p><button id="saveModels">保存配置</button>')
 $('endpoint').value=config.endpoint
 for(let k in tasks){$('r-'+k).selectedIndex=Number(!!config.routes[k]?.api);$('n-'+k).value=config.routes[k]?.name||''}
 act('saveModels',async()=>{let routes={};for(let k in tasks)routes[k]={api:!!$('r-'+k).selectedIndex,name:$('n-'+k).value}
 await call({save:true,routes,endpoint:$('endpoint').value,key:$('secret').value});box.close();toast('配置已保存，下次请求生效')})
 }
 function solution(){
 const sections=['题目描述','输入与输出格式','样例分析','解题思路','算法过程演示','完整代码','运行结果','时间与空间复杂度','易错点分析','个人总结']
 show('智能题解','<small>粘贴题目、代码和运行截图，或直接输入文字。生成时发送至题解模型。最多 6 张，总计 10 MB。</small><textarea rows="3" id="prob" placeholder="题目描述、样例或额外要求"></textarea><textarea id="source" rows="5" placeholder="粘贴你的代码"></textarea><textarea id="result" rows="2" placeholder="实际输出或报错（可选）"></textarea><input type="file" id="images" multiple accept="image/png,image/webp,image/jpeg"><div class="bar" id="shots2"></div><div class="bar" id="parts">'+sections.map(x=>'<label><input type="checkbox" checked>'+x+'</label>').join('')+'</div><button id="solve">生成题解预览</button><div hidden id="review"><textarea id="answer" rows="12"></textarea><button id="insertAnswer">追加至文章末尾</button></div>')
 let pics=[],key=w.activeId,field=$('source')
 ed.state.doc.descendants(n=>{if(n.type.name==='codeBlock'&&!field.value&&n.attrs.language!=='plaintext')field.value=n.textContent})
 function paint(){if(!field.isConnected)return;$('shots2').replaceChildren();pics.forEach((v,i)=>{let b=document.createElement('button'),img=new Image();img.src=v;img.height=54;b.append(img,' ×');b.onclick=()=>{pics.splice(i,1);paint()};$('shots2').append(b)})}
 async function add(files){const batch=[...files].filter(f=>/^image\/(png|jpeg|webp)$/.test(f.type));if(pics.length+batch.length>6||pics.join('').length*.75+batch.reduce((a,f)=>a+f.size,0)>10485760){$('solve').textContent='图片过多，请移除后再生成';return}pics.push(...await Promise.all(batch.map(read)));paint()}
 $('images').onchange=e=>add(e.target.files)
 box.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files)}}
 act('solve',async e=>{const btn=e.currentTarget,parts=sections.filter((_,i)=>$('parts').querySelectorAll('input')[i].checked)
 if(!parts.length||!($('prob').value||pics.length||field.value))throw Error('请提供题目材料并选择章节')
 btn.textContent='生成中…'
 try{const r=await post({op:'solution',images:pics.length?pics:undefined,text:JSON.stringify({task:'生成中文 Markdown 算法题解，仅按选定章节输出二级标题。不要给整篇套代码围栏。保留用户代码原样，带语言代码块，输出和报错独立分块。缺失信息注明未提供，不虚构运行或个人经历。',parts,problem:$('prob').value,code:field.value,result:$('result').value,style:window.mzPersona()})})
 if(field.isConnected&&box.open){$('review').hidden=false;$('answer').value=r.text;$('answer').focus()}}finally{btn.textContent='生成题解预览'}})
 act('insertAnswer',()=>{if(w.activeId!==key)throw Error('已切换文章，请重新确认');const html=window.markdownit({html:false}).disable('image').render($('answer').value);if(html)place(html,true)})
 }
 function cover(){
 show('封面设计工坊','<canvas id="canvas2" width="1200" height="675"></canvas><input id="ct" placeholder="封面标题"><input id="subt" placeholder="副标题"><div class="bar"><select id="face"><option>Microsoft YaHei</option><option>KaiTi</option><option>SimSun</option><option>Consolas</option></select><select id="deco"><option>轨道</option><option>网格</option><option>极简</option></select><label>底色<input type="color" id="bg2" value="#142141"></label><label>点缀<input type="color" id="fg2" value="#94f4d0"></label></div>背景图片<input id="bgpic" type="file" accept="image/*"><button id="png2">下载 PNG</button> <button id="putpic">插入正文</button>')
 $('ct').value=w.doc().title;$('subt').value='墨栈   /   '+day(new Date())
 const canvas=$('canvas2'),g=canvas.getContext('2d');let img
 function paint(){if(!canvas.isConnected)return
 g.fillStyle=$('bg2').value;g.fillRect(0,0,1200,675)
 if(img){let z=Math.max(1200/img.width,675/img.height);g.drawImage(img,(1200-img.width*z)/2,(675-img.height*z)/2,img.width*z,img.height*z);g.fillStyle='#0610279c';g.fillRect(0,0,1200,675)}
 g.strokeStyle=g.fillStyle=$('fg2').value;g.globalAlpha=.35
 if(!$('deco').selectedIndex)for(let i=0;i<14;i++){g.beginPath();g.ellipse(1080,180,180+i*28,90+i*14,-.7,0,Math.PI*2);g.stroke()}
 if($('deco').selectedIndex===1)for(let i=0;i<1200;i+=50){g.fillRect(i,0,1,675);g.fillRect(0,i,1200,1)}
 g.globalAlpha=1;g.fillRect(82,110,109,9);g.font='32px '+$('face').value;g.fillText($('subt').value,82,565,1040)
 let text=Array.from($('ct').value||'请输入文章标题'),n=Math.max(13,Math.ceil(text.length/3));g.fillStyle='white';g.font='bold 76px '+$('face').value
 for(let i=0;i<3;i++)g.fillText(text.slice(i*n,(i+1)*n).join(''),80,260+99*i,1040)}
 for(let k of ['ct','subt','deco','face','bg2','fg2'])$(k).oninput=paint
 $('bgpic').onchange=async e=>{img=await createImageBitmap(e.target.files[0]);paint()};paint()
 const blob=()=>new Promise(r=>canvas.toBlob(r))
 act('png2',async()=>downloadBlob(await blob(),'墨栈封面.png'))
 act('putpic',async()=>{const r=await fetch('/api/images',{method:'POST',body:await blob()});if(!r.ok)throw Error('图片保存失败');place([{type:'image',attrs:{src:(await r.json()).src,alt:'文章封面'}}])})
 }
 async function ending(){
 const saved=get('ending',{}),{drafts}=await post({op:'home'})
 show('文章结尾排版','<select id="endStyle"><option>简洁落款</option><option>引言卡片</option><option>分隔线</option></select><input id="headline" placeholder="结尾标题"><textarea rows="3" id="endText" placeholder="总结或固定结尾"></textarea><input id="sign" placeholder="作者签名"><textarea id="links" placeholder="推荐阅读，每行一个 标题 空格 https://文章地址"></textarea><select id="suggest"><option value="">选用已有文章标题</option>'+drafts.filter(d=>d.id!==w.activeId).map(d=>'<option>'+esc(d.title)+'</option>').join('')+'</select><div id="endingView"></div><button id="saveEnd">保存为模板</button> <button id="endGo">追加到文末</button>')
 const fields=['headline','endText','sign','links','endStyle']
 function render(){let html=$('endStyle').selectedIndex===2?'<hr>':'';if($('headline').value)html+='<h2>'+esc($('headline').value)+'</h2>'
 if($('endText').value.trim())html+='<p>'+esc($('endText').value).replaceAll('\n','<br>')+'</p>'
 if($('links').value.trim()){html+='<h3>推荐阅读</h3><ul>';for(let line of $('links').value.split('\n').filter(Boolean)){let m=line.match(/^(.+?)\s+(https?:\/\/\S+)$/);html+='<li>'+(m?'<a href="'+esc(m[2])+'">'+esc(m[1])+'</a>':esc(line))+'</li>'}html+='</ul>'}
 if($('sign').value)html+='<p><em>—— '+esc($('sign').value)+'</em></p>'
 if($('endStyle').selectedIndex===1)html='<blockquote>'+html+'</blockquote>';$('endingView').innerHTML=html;return html}
 fields.forEach(k=>{if(saved[k]!=null)$(k).value=saved[k];$(k).oninput=render});render()
 $('suggest').onchange=e=>{$('links').value+=($('links').value?'\n':'')+e.target.value;render()}
 act('saveEnd',()=>{set('ending',Object.fromEntries(fields.map(k=>[k,$(k).value])));$('saveEnd').textContent='模板已保存'})
 act('endGo',()=>place(render(),true))
 }

 let clock=get('timer',{work:25,rest:5,left:1500,end:0,phase:'专注',stats:{}})
 function tick(){
 if(clock.end){clock.left=Math.max(0,Math.ceil((clock.end-now())/1000))
 if(!clock.left){let key=day(new Date(clock.end));if(clock.phase==='专注')clock.stats[key]=(clock.stats[key]||0)+clock.work
 clock.end=0;clock.phase=clock.phase==='专注'?'休息':'专注';clock.left=(clock.phase==='休息'?clock.rest:clock.work)*60
 set('timer',clock);toast('本轮结束，准备'+clock.phase);say('该'+clock.phase+'啦');if(box.open&&$('timeface'))timer()}}
 const face=clock.phase+'　'+String(Math.floor(clock.left/60)).padStart(2,'0')+':'+String(clock.left%60).padStart(2,'0')
 if($('clockBtn').textContent!=='◷　'+face)$('clockBtn').textContent='◷　'+face;if($('timeface')&&$('timeface').textContent!==face)$('timeface').textContent=face
 }
 function timer(){
 show('番茄钟','<h1 id="timeface"></h1><p>今天已专注 '+(clock.stats[day(new Date())]||0)+' 分钟　累计 '+Object.values(clock.stats).reduce((a,b)=>a+b,0)+' 分钟</p><div class="bar"><button id="startTimer">'+(clock.end?'暂停':'开始')+'</button><button id="resetTimer">重置</button><button id="skipTimer">切换专注 / 休息</button></div><div class="bar">专注分钟<input id="workMin" type="number" min="1" max="180" value="'+clock.work+'">休息分钟<input id="restMin" type="number" min="1" max="60" value="'+clock.rest+'"><button id="duration">应用时长并重置</button></div>')
 tick()
 function reset(){clock.end=0;clock.left=(clock.phase==='专注'?clock.work:clock.rest)*60;set('timer',clock);timer()}
 act('startTimer',()=>{clock.end=clock.end?0:now()+clock.left*1000;set('timer',clock);timer()})
 act('resetTimer',reset);act('skipTimer',()=>{clock.phase=clock.phase==='专注'?'休息':'专注';reset()})
 act('duration',()=>{if(!$('workMin').value||!$('restMin').value||!$('workMin').checkValidity()||!$('restMin').checkValidity())throw Error('请填写有效的整数时长');clock.work=+$('workMin').value;clock.rest=+$('restMin').value;reset()})
 }
 const pet=document.createElement('div');pet.id='catM';pet.title='拖动换位置，双击设置';body.append(pet)
 pet.innerHTML='<small></small><svg viewBox="0 0 110 110"><ellipse cx="55" cy="99" rx="43" ry="6" fill="#12142b33"/><g stroke="#352e48" stroke-width="3" stroke-linejoin="round"><path fill="currentColor" d="M78 95Q113 98 99 60Q91 52 89 65Q99 82 71 81Z"/><rect x="26" y="46" width="57" height="51" rx="23" fill="currentColor"/><g class="head"><path d="M18 45L19 9 42 21Q54 18 67 21L90 9 92 44Q98 70 55 71Q14 71 18 45Z" fill="currentColor"/><path fill="#ee9c9b" stroke="none" d="M24 28L24 17 35 24M74 24L85 17 85 29"/><path class="eyes" stroke-width="6" stroke-linecap="round" d="M38 42v4M72 42v4"/><path fill="none" d="M47 51q4 6 8 0 4 6 8 0"/><path stroke="#ec989f" stroke-width="5" d="M26 53h9M75 53h9"/></g><path fill="#8487bf" d="M20 82H86L92 98H13Z"/><ellipse class="paw" fill="currentColor" cx="38" cy="80" rx="10" ry="7"/><ellipse class="paw" fill="currentColor" cx="69" cy="80" rx="10" ry="7"/></g></svg>'
 let cfg=get('pet',{visible:true,color:'#ffd89a'}),fx=get('effect','星尘'),wake,notice,last=now(),since=now()
 function pos(){pet.hidden=!cfg.visible||$('write').hidden||$('write').classList.contains('focused-writing');pet.style.color=cfg.color;pet.style.left=Math.max(0,Math.min(innerWidth-93,cfg.x??(body.classList.contains('dockM')&&!body.classList.contains('flipM')&&$('assistant-mz')&&!$('assistant-mz').hidden&&innerWidth>=1050?$('assistant-mz').getBoundingClientRect().left-112:innerWidth-117)))+'px';pet.style.top=Math.max(0,Math.min(innerHeight-105,cfg.y??innerHeight-159))+'px'}
 function say(t){clearTimeout(notice);pet.firstChild.textContent=t;notice=setTimeout(()=>pet.firstChild.textContent='',2600)}
 pet.onpointerdown=e=>{pet.setPointerCapture(e.pointerId);let x=e.clientX-pet.offsetLeft,y=e.clientY-pet.offsetTop;pet.onpointermove=e=>{cfg.x=e.clientX-x;cfg.y=e.clientY-y;pos()};pet.onlostpointercapture=()=>{pet.onpointermove=null;set('pet',cfg)}}
 pet.ondblclick=effects;addEventListener('resize',pos);new MutationObserver(pos).observe($('write'),{attributes:true});pos()
 setInterval(()=>{if(document.hidden||pet.hidden)return;if(now()-last>45000){pet.className='sleep';since=now()}else if(now()-since>2700000){say('起来活动一下吧');toast('已连续写作 45 分钟，休息一下吧');since=now()}},5000)
 addEventListener('saved-mz',()=>{if(!pet.hidden&&!pet.hasAttribute('data-quiet')){say('已存好 ✓');if(!window.mzFPS)return;pet.animate([{transform:'translateY(0)'},{transform:'translateY(-9px)'},{transform:'translateY(0)'}],460)}})
 const choices=['关闭','星尘','水墨','樱花','萤火','霓虹','涟漪','火花','极光']
 function effects(){
 show('写作伙伴与打字特效','<p>拖动小猫调整位置，双击打开设置。离开编辑器后自动隐藏。</p><div class="bar"><label><input id="petOn" type="checkbox">显示写作猫</label><select id="fur"><option value="#ffd89a">橘子</option><option value="#fff5ec">糯米</option><option value="#ada2e9">紫芋</option><option value="#91dacc">薄荷</option></select><button id="resetPet">恢复位置</button></div><div class="spaceGrid">'+choices.map((x,i)=>'<button id="fx'+i+'">'+(x===fx?'✓ ':'')+x+'</button>').join('')+'</div><p>点击应用。低性能或减少动态效果模式下暂停粒子。</p>')
 $('petOn').checked=cfg.visible;$('fur').value=cfg.color
 $('petOn').onchange=$('fur').onchange=()=>{cfg.visible=$('petOn').checked;cfg.color=$('fur').value;set('pet',cfg);pos()}
 act('resetPet',()=>{delete cfg.x;delete cfg.y;set('pet',cfg);pos()})
 choices.forEach((v,i)=>act('fx'+i,()=>{fx=v;set('effect',v);box.close()}))
 }
 editor.addEventListener('input',e=>{
 last=now();if(!pet.hidden&&!pet.hasAttribute('data-quiet'))pet.className='typing';clearTimeout(wake);wake=setTimeout(()=>pet.className='',400)
 if(fx==='关闭'||e.isComposing||window.mzAllowFX?.('pet')===false||body.classList.contains('low-mz')||matchMedia('(prefers-reduced-motion: reduce)').matches||e.isComposing)return
 requestAnimationFrame(()=>{if(!ed.isFocused)return;let p=ed.view.coordsAtPos(ed.state.selection.to),k=e.inputType?.startsWith('delete')?7:choices.indexOf(fx)
 for(let i=0;i<([0,4,1,3,3,1,1,6,1][k]||1);i++){
 let el=document.createElement('i');el.className='inkParticle p'+k;el.textContent=['','✦','','🌸','•','','','✧',''][k];el.style.left=p.left+'px';el.style.top=p.top+'px';body.append(el)
 let dx=(Math.random()-.5)*66,dy=k===3?36:-42*Math.random()
 el.animate([{opacity:.95,transform:'scale(.4)'},{opacity:0,transform:k===2||k===6?'scale(3)':k===5||k===8?'translateX(-40px) scale(1.7)':'translate('+dx+'px,'+dy+'px) rotate(65deg)'}],{duration:k===7?420:900}).onfinish=()=>el.remove()
 }})
 })
 let dragging=false,cfgL=get('layout',{width:212,right:318,side:true,dock:false,reverse:false})
 function apply(){
 body.style.setProperty('--navM',cfgL.width+'px');body.style.setProperty('--rightM',cfgL.right+'px')
 body.classList.toggle('noNavM',!cfgL.side);body.classList.toggle('dockM',cfgL.dock);body.classList.toggle('flipM',cfgL.reverse)
 if(!dragging)set('layout',cfgL);pos()
 }
 function layout(){
 show('工作区布局','<p>在写作页拖动两侧分隔线调整宽度。窄窗口自动切回浮动助手。</p><div class="bar"><label><input id="leftNav" type="checkbox">左侧导航</label><label><input id="dockAI" type="checkbox">固定助手面板</label><label><input id="reverseM" type="checkbox">助手放在左边</label></div><button id="layoutGo">应用并进入写作</button> <button id="normalM">恢复默认</button>')
 $('leftNav').checked=cfgL.side;$('dockAI').checked=cfgL.dock;$('reverseM').checked=cfgL.reverse
 act('layoutGo',()=>{cfgL.side=$('leftNav').checked;cfgL.dock=$('dockAI').checked;cfgL.reverse=$('reverseM').checked;apply();box.close();go('write');$('assistant-mz').hidden=!cfgL.dock})
 act('normalM',()=>{cfgL={width:212,right:318,side:true,dock:false,reverse:false};apply();$('assistant-mz').hidden=true;box.close()})
 }
 for(let side of ['width','right']){let h=document.createElement('div');h.id='grip-'+side;body.append(h)
 h.ondblclick=()=>{cfgL[side]=side==='width'?212:318;apply()};h.onpointerdown=e=>{dragging=true;h.setPointerCapture(e.pointerId);let a=e.clientX,initial=cfgL[side];h.onpointermove=e=>{let b=side==='width';cfgL[side]=Math.max(b?175:270,Math.min(b?288:470,initial+(e.clientX-a)*(b||cfgL.reverse?1:-1)));apply()};h.onlostpointercapture=()=>{dragging=false;h.onpointermove=null;apply()}}}
 apply();queueMicrotask(()=>{let aside=$('assistant-mz');new MutationObserver(pos).observe(aside,{attributes:true});pos()});addEventListener('page-mz',e=>{if(e.detail==='write'&&cfgL.dock)$('assistant-mz').hidden=false})
 addEventListener('realm-space',({detail:d})=>{
 if(d.layout){Object.assign(cfgL,d.layout);apply();if(d.show!==undefined)$('assistant-mz').hidden=!d.show}
 if(d.pet){Object.assign(cfg,d.pet);set('pet',cfg);pos()}
 if(d.effect!==undefined){fx=d.effect;set('effect',fx)}
});
tick();setInterval(tick,250)
}

