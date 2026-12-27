import {runSnippet} from './cpp-link.js'
import {space} from './space.js';
import {colorPreview} from './editor-vendor.js';
const $=id=>document.getElementById(id), q=(s,r=document)=>r.querySelector(s)
const get=(k,d)=>JSON.parse(localStorage.getItem('mz.'+k)||'null')??d,set=(k,v)=>localStorage.setItem('mz.'+k,JSON.stringify(v))
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const day=d=>new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)
const date=s=>new Date(s).toLocaleString('zh-CN')
const plain=s=>new DOMParser().parseFromString(s,'text/html').body.textContent
const read=f=>new Promise((resolve,reject)=>{let r=new FileReader;r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f)})
export function upgrade({writer:w,api,toast,go,refreshDrafts}){
 const ed=w.editor,post=body=>api('/api/plus',{method:'POST',body}),ai=async(task,data,images)=>(await post({op:'ai',text:JSON.stringify({task,data,persona:window.mzPersona()}),images})).text
 function act(id,fn){$(id).onclick=async e=>{const b=e.currentTarget;b.disabled=true;try{await fn(e)}catch(e){if(box.open){let m=box.querySelector('.spaceErr')||document.createElement('p');m.className='spaceErr';m.textContent=e.message;box.querySelector('header').after(m)}else toast(e.message)}finally{b.disabled=false}}}
 const box=document.createElement('dialog');box.id='mzbox';document.body.append(box)
 function show(title,html){box.innerHTML='<header><b>'+title+'</b><button id="mx">关闭 ×</button></header>'+html;box.showModal();box.onpaste=null;$('mx').onclick=()=>box.close()}
 let loading=false
 ed.openStudio=async position=>{
  if(loading||!Number.isInteger(position)||position<0||position>=ed.state.doc.content.size||$('mzIDE'))return
  const draft=w.activeId,source=ed.state.doc.nodeAt(position)
  loading=true
  try{
   const {enterCode}=await import('./code-studio.js')
   if(w.activeId===draft&&!$('write').hidden&&position<=ed.state.doc.content.size&&ed.state.doc.nodeAt(position)===source)
     enterCode({writer:w,position,api,run})
   else toast('文章已变更，请重新展开代码块')
  }catch(error){console.error(error);toast('代码编辑器未能打开，请重新启动墨栈')}
  finally{loading=false}
 }
 space({w,ed,api,toast,go,show,act,box,post,read,esc,plain,get,set,day});
 const prefs=()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>/^(mz\.|article-studio\.)/.test(k)&&!k.includes('recovery')))
 async function backup(){let r=await post({op:'backup',settings:prefs()});localStorage.setItem('mz.back',Date.now());return r.path}
 function auto(){if(Date.now()-Number(localStorage.getItem('mz.back')||0)>86400000)backup().catch(e=>toast('备份失败 '+e.message))}
 setTimeout(auto,5000);setInterval(auto,3600000)
 let tabs=get('tabs',[])
 function drawTabs(){
 $('tabs').replaceChildren()
 for(const t of tabs){const b=document.createElement('button');b.textContent=t.title||'未命名';b.title=b.textContent;b.classList.toggle('on',t.id===w.activeId);b.onclick=()=>w.openDraft(t.id);$('tabs').append(b)
 const x=document.createElement('button');x.textContent='×';x.title='关闭标签，保留草稿';x.onclick=async()=>{if(w.dirty&&!await w.flush())return;tabs=tabs.filter(v=>v.id!==t.id);set('tabs',tabs);if(w.activeId===t.id){if(tabs.length)await w.openDraft(tabs.at(-1).id);else await w.newDraft()}drawTabs()};$('tabs').append(x)}
 }
 function tab(){let t=tabs.find(t=>t.id===w.activeId);if(!t)tabs.push(t={id:w.activeId});t.title=w.doc().title;t.saved=!!(w.doc().title||!ed.isEmpty);tabs=tabs.slice(-16);set('tabs',tabs);drawTabs()}
 addEventListener('change-mz',()=>{tabs=tabs.filter(t=>t.title||t.saved||t.id===w.activeId);tab()})
 addEventListener('saved-mz',()=>{tab();const entry=tabs.find(t=>t.id===w.activeId);if(entry)entry.saved=true;if(get('craft',{}).spark)flash('✦ 已保存')})
 tab()
 const groups=get('groups',{})
 async function home(){
 const {drafts,activity}=await post({op:'home'});if($('home').hidden)return
 tabs=tabs.filter(t=>t.id===w.activeId||drafts.some(d=>d.id===t.id));drawTabs()
 let total=0;for(let d of drafts){total+=plain(d.html).replace(/\s/g,'').length;for(let s of [d.createdAt,d.updatedAt])if(s)activity[day(new Date(s))]??=1}
 let streak=0,grid='',today=new Date()
 for(let n=83;n>=0;n--){let d=new Date();d.setDate(today.getDate()-n);let k=day(d),a=activity[k]||0;grid+='<i title="'+k+' · '+(a?'有写作记录':'暂无记录')+'" class="heat h'+Math.min(3,Math.ceil(a/4))+'"></i>'}
 for(let i=activity[day(today)]?0:1;i<10000;i++){let d=new Date();d.setDate(today.getDate()-i);if(!activity[day(d)])break;streak++}
 $('home').innerHTML=`<div class="hero"><small>墨栈　 /　 ${today.toLocaleDateString('zh-CN',{dateStyle:'full'})}</small><h1>${today.getHours()<12?'早上':today.getHours()<18?'下午':'晚上'}好，今天想写点什么？</h1><p>落笔成文，积墨成栈</p><div class="bar"><button id="hn">＋ 新建文章</button><button id="hc">继续写作</button><button id="hi">导入文章</button><button id="hl">学习文章</button></div></div>
 <div class="stats">${[[drafts.length,'篇草稿'],[total.toLocaleString(),'字 · 当前总量'],[streak,'天 · 连续写作']].map(([n,t])=>'<div><strong>'+n+'</strong>'+t+'</div>').join('')}</div>
 <div class="split"><section><div class="bar"><h2>最近编辑</h2><button id="ha">全部草稿 →</button></div>${drafts.slice(0,6).map((d,i)=>'<button class="recent" id="r'+i+'"><b>'+esc(d.title||'未命名')+'</b><small>'+date(d.updatedAt)+'</small></button>').join('')||'<p>第一篇文章，从今天开始。</p>'}</section>
 <section><h2>写作足迹 · 近 12 周</h2><div class="heatmap">${grid}</div><p>${drafts.length?'✦ 初次落笔':'写下第一篇解锁成就'} ${total>=10000?'　✦ 积墨万字':''} ${streak>=7?'　✦ 连续七天':''}</p><button id="portrait">个人画像与风格 →</button></section></div>
 <div class="bar"><label><input id="startup" type="checkbox">启动时恢复写作页</label><button id="bk">立即备份</button><small id="bkdate">每天自动备份 · 保留最近 10 份</small></div><input hidden type="file" id="importer" accept=".md,.txt"></input>`
 $('startup').checked=localStorage.getItem('mz.start')==='write';$('startup').onchange=e=>localStorage.setItem('mz.start',e.target.checked?'write':'home')
 act('hn',()=>w.newDraft());act('hc',()=>go('write'));act('hl',()=>go('learn'));act('ha',()=>go('drafts'));act('portrait',persona)
 act('hi',()=>$('importer').click());$('importer').onchange=async e=>{let f=e.target.files[0];if(!f)return;let text=await f.text();if(text.length>100000)return toast('文件过大');let old=w.activeId;await w.newDraft();if(old===w.activeId)return;title(f.name.replace(/\.[^.]+$/,''));ed.commands.setContent(window.markdownit({html:false}).render(text));await w.flush()}
 act('bk',async()=>{if(await w.flush())$('bkdate').textContent=await backup()})
 drafts.slice(0,6).forEach((d,i)=>act('r'+i,()=>w.openDraft(d.id)))
 }
 function title(s){$('draft-title').value=s;$('draft-title').dispatchEvent(new Event('input'))}
 addEventListener('page-mz',e=>{if(e.detail==='home')home().catch(e=>toast(e.message));if(e.detail!=='write')drawer.hidden=true})
 function observe(id,fn){new MutationObserver(fn).observe($(id),{childList:true})}
 observe('drafts',()=>{const list=q('.drafts-list');if(!list||list.dataset.done)return;list.dataset.done=1
 const rows=[...list.querySelectorAll('.history-row')],bar=document.createElement('div');bar.className='bar';list.before(bar)
 bar.innerHTML='<input id="search-mz" placeholder="搜索标题或标签"><select id="folders"></select>'
 function filter(){for(let r of rows){let [f,t]=groups[r.dataset.id]||['未分类',''];r.hidden=!!(($('folders').value&&f!==$('folders').value)||!(q('h3',r).textContent+' '+t).toLowerCase().includes($('search-mz').value.toLowerCase()))}}
 function folders(){$('folders').replaceChildren(new Option('全部文件夹',''),...[...new Set(['未分类',...Object.values(groups).map(g=>g[0])])].map(x=>new Option(x,x)))}
 folders();$('folders').onchange=filter;$('search-mz').oninput=filter
 for(let r of rows){let id=r.dataset.id=q('[data-open]',r).dataset.open||'';if(!id)id=r.dataset.id=tabs.find(t=>t.title===q('h3',r).textContent)?.id||''
 let b=document.createElement('button');b.className='quiet';q('.row-actions',r).prepend(b)
 const label=()=>b.textContent=(groups[id]||['未分类','']).join(' · ');label()
 b.onclick=()=>{show('整理草稿','文件夹<input id="folder">标签（空格分隔）<input id="tags"><button id="apply">保存</button>');[$('folder').value,$('tags').value]=groups[id]||['',''];act('apply',()=>{groups[id]=[$('folder').value.trim()||'未分类',$('tags').value];set('groups',groups);label();folders();filter();box.close()})}}
 })
 act('versions',async()=>{if(!await w.flush())return;const key=w.activeId,{past}=await post({op:'versions',id:key});if(w.activeId!==key)return
 show('历史版本 · 最近 40 份',past.length?'<select id="past">'+past.map((d,i)=>'<option value="'+i+'">'+date(d.updatedAt)+'　'+esc(d.title)+'</option>').join('')+'</select><div class="split"><section>所选版本<pre id="old"></pre></section><section>当前版本<pre id="now"></pre></section></div><button id="restore">恢复所选版本</button>':'暂无历史版本，后续修改保存时自动记录。')
 if(!past.length)return
 const compare=()=>{let d=past[$('past').value];$('old').textContent=d.title+'\n'+plain(d.html);$('now').textContent=w.doc().title+'\n'+ed.getText()}
 $('past').onchange=compare;compare();act('restore',async()=>{if(w.activeId!==key)return;let d=past[$('past').value];title(d.title);ed.commands.setContent(d.html);if(await w.flush())box.close()})})
 act('preview',()=>{show('CSDN 发布预览 · 模拟排版','<p id="audit"></p><article class="article" id="csdn"><h1>'+esc(w.doc().title)+'</h1>'+ed.getHTML()+'</article>');let root=$('csdn');let check=()=>$('audit').textContent=[w.doc().title?'':'标题为空',root.querySelectorAll('pre').length+' 个代码块',root.querySelectorAll('img').length+' 张图片',Array.from(root.querySelectorAll('img')).filter(i=>i.complete&&!i.naturalWidth).length+' 张加载失败',root.querySelectorAll('pre:empty,h2:empty').length+' 个空块'].filter(Boolean).join('　');root.querySelectorAll('pre code').forEach(colorPreview);root.addEventListener('error',check,true);check();root.onclick=e=>e.preventDefault()})

 const styles=get('styles',{'算法题解':{语言:70,逻辑:95,结构:90,排版:70},'入门教程':{语言:95,逻辑:75,结构:80,排版:90},'学习笔记':{语言:90,逻辑:65,结构:60,排版:65}})
 let active=get('persona','算法题解')
 window.mzPersona=()=>active+' '+JSON.stringify(styles[active])
 observe('profile',()=>{let header=q('#profile .page-head');if(header&&!$('style-mz')){header.insertAdjacentHTML('beforeend','<button class="secondary" id="style-mz">个人画像与风格</button>');act('style-mz',persona)}})
 async function persona(){
 const {drafts}=await post({op:'home'}),txt=drafts.map(d=>plain(d.html)).join('\n'),phrases=[...txt.matchAll(/(?:我们|首先|接下来|可以看到|比如|其实|这里|注意|所以|最后|因此|然后|也就是说|换句话说)/g)].map(m=>m[0]),counts={}
 for(let x of phrases)counts[x]=(counts[x]||0)+1
 show('个人画像与写作风格',`<p>本机 ${drafts.length} 篇 · 平均 ${Math.round(txt.length/(txt.split(/[。！？.!?]/).length||1))} 字 / 句 · ${drafts.filter(d=>d.html.includes('<pre')).length} 篇含代码</p><p>常用表达　${Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>k+' × '+v).join('　')||'暂无样本'}</p><div class="bar"><select id="stylelist"></select><input id="styleName" placeholder="新风格名称"><button id="addstyle">新建</button></div><div id="weights"></div><p>权重越高，模型优化时越重视该方面。编辑后自动保存。</p>`)
 function draw(){
 $('stylelist').replaceChildren(...Object.keys(styles).map(k=>new Option(k,k,false,k===active)))
 $('weights').innerHTML=''
 for(let key of ['语言','逻辑','结构','排版','禁用词','偏好词','个人习惯']){
 let range=['语言','逻辑','结构','排版'].includes(key),row=document.createElement('label')
 row.innerHTML=key+(range?'<input type="range"><output></output>':'<textarea rows="2"></textarea>');let input=row.children[0];input.value=styles[active][key]??(range?75:'')
 input.oninput=()=>{styles[active][key]=input.value;if(range)row.lastChild.textContent=input.value+'%';set('styles',styles)};input.oninput();$('weights').append(row)
 }}
 draw();$('stylelist').onchange=e=>{active=e.target.value;set('persona',active);draw()}
 act('addstyle',()=>{let name=$('styleName').value.trim();if(!name||name in styles)return;styles[name]={};active=name;draw();set('persona',active)})
 }
 act('batch',()=>{
 const focusAreas=[...document.querySelectorAll('#study-list input:checked')].map(e=>e.value)
 if(!focusAreas.length)return toast('先选择学习方向')
 show('批量学习 · '+focusAreas.join('、'),'<p>每行一个公开文章链接，最多 10 篇。逐篇交给已配置模型学习，再提炼共同写法。</p><textarea id="urls" rows="6"></textarea><button id="runbatch">开始学习</button><pre id="batchlog"></pre><button hidden id="accept">将共性加入个人习惯</button>')
 const log=$('batchlog'),who=active
 act('runbatch',async()=>{let rules=[];for(let url of [...new Set($('urls').value.split(/\s+/).filter(Boolean))].slice(0,10)){
 if(!log.isConnected||!box.open)return
 try{const j=await api('/api/jobs',{method:'POST',body:{mode:'learn',url,focusAreas,direction:$('direction').value,saveHistory:true}})
 log.textContent+='正在学习 '+url+'\n'
 for(let i=0;i<510;i++){const t=await api('/api/jobs/'+j.id+'?wait=any');if(t.state==='cancelled')return
 if(t.result){rules.push(t.result.rules);log.textContent+='已完成\n';break}
 if(t.error)throw Error(t.error.message||'学习失败');if(!box.open||!log.isConnected)return}
 }catch(e){log.textContent+=e.message+'\n'}}
 if(rules.length>1&&log.isConnected){let result=await ai('只提取至少两篇共有的写作方法，简洁列出',rules);log.textContent+=result;if(!log.isConnected)return;$('accept').hidden=false;act('accept',()=>{remember(who,result);box.close()})}})
 })
 function remember(who,text){styles[who].个人习惯=(styles[who].个人习惯||'')+'\n'+text;set('styles',styles);toast('已加入 '+who)}
 const drawer=document.createElement('aside');drawer.id='assistant-mz';drawer.hidden=true;document.body.append(drawer)
 drawer.innerHTML='<header><b>✦ 写作助手</b><button id="hideai">×</button></header><small>发送时附上当前文章和写作偏好，使用已配置模型。</small><div id="chat"></div><textarea id="question" placeholder="结合文章提问，或要求生成修改稿"></textarea><div class="bar"><button id="sendai">发送</button><button id="useai">插入回答</button><button id="learnai">对比修改</button></div>'
 const chats=new Map()
 function chat(){if(!chats.has(w.activeId))chats.set(w.activeId,[]);return chats.get(w.activeId)}
 function showChat(preview){const rows=typeof preview==='string'?[...chat(),{role:'墨栈',text:preview}]:chat();$('chat').textContent=rows.map(x=>x.role+'　'+x.text).join('\n\n');$('chat').scrollTop=$('chat').scrollHeight}
 addEventListener('change-mz',showChat);act('ask',()=>{drawer.hidden=!drawer.hidden;showChat()});act('hideai',()=>drawer.hidden=true)
 act('sendai',async()=>{const ask=$('question').value.trim();if(!ask)return;const c=chat();c.push({role:'我',text:ask});$('question').value='';showChat();$('sendai').textContent='思考中…'
 let preview='', repaint;
 $('useai').disabled=$('learnai').disabled=true
 try {
   const data={article:ed.getText(),title:w.doc().title,history:c.slice(-7,-1)}
   const {text}=await api('/api/plus',{method:'POST',body:{op:'ai',stream:true,text:JSON.stringify({task:ask,data,persona:window.mzPersona()})},
     onDelta(delta){
       preview+=delta
       if(!repaint) repaint=requestAnimationFrame(()=>{
         repaint=0
         if(chat()!==c)return
         $('sendai').textContent='生成中…'
         showChat(preview)
       })
     }})
   c.push({role:'墨栈',text})
 } finally {
   cancelAnimationFrame(repaint)
   $('useai').disabled=$('learnai').disabled=false
   showChat();$('sendai').textContent='发送'
 }})
 function insert(text){ed.chain().focus().insertContent(text.split('\n').map(s=>({type:'paragraph',content:s?[{type:'text',text:s}]:[]}))).run()}
 act('useai',()=>{if(chat().at(-1)?.role==='墨栈')insert(chat().at(-1).text)})
 act('learnai',async()=>{let initial=chat().findLast(x=>x.role==='墨栈')?.text;if(!initial)return toast('请先生成一份修改稿');let who=active,proposal=await ai('对比助手初稿与用户最终稿，仅提取用户实际修改体现的语言偏好，排除新增事实。无可比内容时说明。',{initial,final:ed.getText()});show('从修改中学习 · '+esc(who),'<textarea rows="8" id="prop"></textarea><button id="yes">确认加入个人习惯</button>');$('prop').value=proposal;act('yes',()=>{remember(who,$('prop').value);box.close()})})
 function decorate(){
 document.body.dataset.palette=get('scheme','')
 for(let el of document.querySelectorAll('.rich-editable pre')){
 let lines=el.textContent.split('\n').length
 if(get('numbers',true)&&lines<1500)el.dataset.linenos=Array.from({length:lines},(_,i)=>i+1).join('\n')
 else delete el.dataset.linenos
 }
 }
 let deco;function schedule(){clearTimeout(deco);deco=setTimeout(decorate,100)}
 ed.on('update',schedule);addEventListener('change-mz',schedule);schedule()
 function run(code,input){return new Promise(resolve=>{let worker=new Worker('/cpp.js'),stop=v=>{clearTimeout(timer);worker.terminate();resolve(v)},timer=setTimeout(()=>stop('运行超时，已停止'),4000);worker.onmessage=e=>stop(e.data);worker.onerror=()=>stop('解释器无法运行该代码');worker.postMessage({code,input})})}
 function block(text,language){return {type:'codeBlock',attrs:{language},content:text?[{type:'text',text}]:[]}}
 function nodesPic(val,kind){
 const tree=kind==='二叉树',lines=val.split(/\r?\n/).filter(Boolean).slice(0,tree?15:7)
 let c=document.createElement('canvas'),g=c.getContext('2d');c.width=1280;c.height=tree?590:200;g.fillStyle='#f2f7fa';g.fillRect(0,0,c.width,c.height)
 const points=lines.map((s,i)=>{let l=Math.floor(Math.log2(i+1));return tree?[(i+1.5-2**l)*1280/2**l,80+l*140]:[(i+.5)*1280/lines.length,100]})
 g.strokeStyle='#398982';g.lineWidth=4;g.textAlign='center';g.font='26px Microsoft YaHei'
 points.forEach(([x,y],i)=>{if(!i||lines[i]==='#')return;let [a,b]=points[tree?Math.floor((i-1)/2):i-1];g.beginPath();g.moveTo(a,b);g.lineTo(x,y);g.stroke();if(!tree){g.beginPath();g.moveTo(x-79,y-12);g.lineTo(x-62,y);g.lineTo(x-79,y+12);g.stroke()}})
 points.forEach(([x,y],i)=>{if(lines[i]==='#')return;g.beginPath();g.roundRect(x-60,y-38,120,76,tree?38:9);g.fillStyle='#174d51';g.fill();g.fillStyle='white';g.fillText(lines[i],x,y+9,104)})
 return c
 }
 function png(lines){
 let c=document.createElement('canvas'),g=c.getContext('2d');c.width=960;c.height=lines.length*124+36;g.fillStyle='#f2f7fa';g.fillRect(0,0,c.width,c.height)
 lines.forEach((s,i)=>{let y=16+i*124;g.fillStyle='#174d51';g.beginPath();g.roundRect(45,y,870,82,16);g.fill();g.fillStyle='white';g.font='28px Microsoft YaHei';g.textAlign='center';g.fillText(s,480,y+50,805);if(i<lines.length-1){g.fillStyle='#174d51';g.fillText('↓',480,y+112)}});return c}
 act('lab',()=>{
 let from,to,selected=ed.state.selection.$from,src=''
 ed.state.doc.descendants((n,pos)=>{if(n.type.name==='codeBlock'&&(from===undefined||pos<=selected.pos)){from=pos;to=pos+n.nodeSize;src=n.textContent}})
 show('代码与公式',`<small>选取光标所在或前一个代码块。桌面版使用本机 G++ 运行你信任的 C++ 代码，限时 10 秒。无编译器时使用基础解释器。智能分析和识别使用已配置模型。</small>
 <textarea id="codein" rows="7" placeholder="粘贴代码或输入 LaTeX"></textarea><div class="bar"><select id="language">${['cpp','c','python','java','javascript','sql','plaintext'].map(l=>'<option>'+l+'</option>').join('')}</select><button id="fmt">C++ 格式化</button><button id="copycode">复制</button><button id="addcode">插入代码</button><button id="swap">更新原块</button></div>
 <textarea id="stdin" rows="2" placeholder="标准输入，或待分析的报错信息"></textarea><div class="bar"><button id="exec">▶ 运行 C++</button><button id="comment">添加注释</button><button id="explain">讲解</button><button id="cost">复杂度</button><button id="err">报错分析</button><select id="chartType"><option>算法流程图</option><option>二叉树</option><option>链表</option></select><button id="chart">生成示意图</button></div>
 <div class="bar"><button id="math">预览公式</button><button id="ocr">截图识别公式</button><input type="file" id="mathfile" accept="image/png,image/jpeg,image/webp" hidden><button id="addmath">插入 LaTeX</button></div><div id="diagram"></div><textarea id="out" rows="4" placeholder="输出与分析"></textarea><div class="bar"><button id="addout">插入输出</button><button id="addpic" hidden>插入示意图</button></div>`)
 let code=$('codein'),out=$('out'),type='text',pic,lang=$('language')
 code.value=src||ed.state.doc.textBetween(ed.state.selection.from,ed.state.selection.to)
 if(from!=null){let value=ed.state.doc.nodeAt(from).attrs.language||'cpp';if(!Array.from(lang.options).some(o=>o.value===value))lang.add(new Option(value,value));lang.value=value}
 let pre=from!=null?ed.view.nodeDOM(from)?.querySelector('pre'):null
 $('codein').insertAdjacentHTML('beforebegin','<div class="bar"><button id="fold">折叠 / 展开原块</button><button id="nums">切换行号</button><select id="scheme"><option value="">跟随主题</option><option value="abyss">深海蓝</option><option value="plum">紫夜</option><option value="fir">松林</option></select></div>')
 $('fold').disabled=!pre;act('fold',()=>{pre.parentElement.querySelector('.unit-fold')?.click();box.close()})
 $('scheme').value=get('scheme','');$('scheme').onchange=()=>{set('scheme',$('scheme').value);decorate()}
 act('nums',()=>{set('numbers',!get('numbers',true));decorate()})
 $('swap').disabled=from==null
 act('fmt',async()=>code.value=(await post({op:'format',text:code.value})).text)
 act('copycode',()=>navigator.clipboard.writeText(code.value))
 act('swap',()=>{if(code.value&&ed.state.doc.nodeAt(from)?.textContent===src){ed.commands.insertContentAt({from,to},block(code.value,lang.value));box.close()}})
 const place=nodes=>{ed.chain().focus().insertContentAt(to??ed.state.selection.to,[...nodes,{type:'paragraph'}]).run();box.close()}
 act('addcode',()=>place([block(code.value,lang.value)]))
 act('exec',async()=>{out.value=await runSnippet(code.value,$('stdin').value,run);type='run'})
 act('addout',()=>{if(!out.value)return;if(type==='run')place([{type:'paragraph',content:[{type:'text',text:'运行结果:'}]},block(out.value,'plaintext')]);else if(type==='comment')place([block(out.value,lang.value)]);else{box.close();insert(out.value)}})
 for(let [id,task] of Object.entries({comment:'仅给源代码添加中文注释，原样输出代码，不要围栏',explain:'分步解释代码和核心语句',cost:'推导时间和空间复杂度，说明边界条件',err:'分析错误信息并给出修复方案',chart:'提取算法流程，按执行顺序每行一个步骤，最多十行，每行不超过26字，标注判断和分支'})){
 act(id,async()=>{let kind=$('chartType').value
 if(id==='chart'&&kind!=='算法流程图')task='根据代码生成'+kind+'的教学示例。只输出节点值，每行一个，每个值不超过8个字符。二叉树用层序排列，缺少的节点用 # 占位。最多15个节点。'
 let val=await ai(task,{code:code.value,output:$('stdin').value||out.value});if(!out.isConnected)return;out.value=val;type=id;if(id==='chart'){pic=kind==='算法流程图'?png(val.split('\n').filter(Boolean).slice(0,10)):nodesPic(val,kind);$('diagram').replaceChildren(pic);$('addpic').hidden=false}})}
 act('addpic',async()=>{let r=await fetch('/api/images',{method:'POST',body:await new Promise(r=>pic.toBlob(r))});if(!r.ok)throw Error('图片保存失败');place([{type:'image',attrs:{src:(await r.json()).src,alt:'算法流程图'}}])})
 function math(){katex.render(code.value,$('diagram'),{output:'mathml',throwOnError:false,displayMode:true,trust:false})}
 act('math',math);act('addmath',()=>{box.close();insert('$$\n'+code.value+'\n$$')})
 act('ocr',()=>$('mathfile').click());
 box.onpaste=async e=>{if(!code.isConnected||!e.clipboardData.files.length)return;let f=e.clipboardData.files[0];if(!f.type.startsWith('image/'))return;e.preventDefault();$('mathfile').files=e.clipboardData.files;await $('mathfile').onchange({target:$('mathfile')})};
$('mathfile').onchange=async e=>{try{let f=e.target.files[0];if(f){code.value=await ai('提取图片中的公式，仅输出 LaTeX 内容，不带美元符号',{},[await read(f)]);math()}}catch(e){toast(e.message)}}
 })

 let craft=get('craft',{}),audio,volume
 function apply(){
 window.mzSpeed=(craft.speed??100)/100;window.mzCount=(craft.count??100)/100
 document.body.classList.toggle('low-mz',!!craft.low)
 document.body.style.setProperty('--mzbg',craft.bg?'url("'+craft.bg+'")':'none')
 document.body.classList.toggle('custom-mz',!!craft.bg)
 document.body.style.setProperty('--opacity',100-(craft.alpha??30)+'%')
 if(craft.color)document.body.style.setProperty('--a',craft.color)
 else document.body.style.removeProperty('--a')
 }
 apply()
 addEventListener('realm-mix',()=>{audio?.close();audio=null});
 function sound(){
 audio?.close();audio=null;if(!craft.noise)return;dispatchEvent(new Event('realm-solo'))
 audio=new AudioContext();volume=audio.createGain();volume.gain.value=(craft.volume??20)/350;volume.connect(audio.destination)
 const rate=audio.sampleRate,b=audio.createBuffer(1,rate*12,rate),data=b.getChannelData(0)
 let prev=0
 for(let i=0;i<data.length;i++){let white=Math.random()*2-1;prev=.96*prev+.04*white;data[i]=craft.noise==='雨声'?white*.55+prev:craft.noise==='海浪'?prev*(2+1.6*Math.sin(i/rate*Math.PI/3)):craft.noise==='篝火'?prev+(Math.random()<.0006?white*4:0):prev+Math.sin(i/rate*2*Math.PI*70)*.2}
 let n=audio.createBufferSource();n.buffer=b;n.loop=true;n.connect(volume);n.start()
 }
 act('atelier',()=>{
 show('皮肤工坊 · 环境音',`<p>在写作页选择基础皮肤，在这里调节细节。背景图仅保存在本机。</p>
 <div id="weights"><label>背景图片<input id="bgfile" type="file" accept="image/*"></label><label>主题色<input id="tint" type="color" value="${craft.color||'#27987e'}"></label>
 ${[['alpha','背景可见度',30],['count','粒子数量',100],['speed','飘动速度',100],['volume','环境音量',20]].map(([k,v,d])=>'<label>'+v+'<input type="range" id="'+k+'" max="'+(k==='speed'?200:100)+'" value="'+(craft[k]??d)+'"></label>').join('')}
 <label>环境音<select id="noise"><option value="">关闭</option><option>雨声</option><option>海浪</option><option>篝火</option><option>星际</option></select></label></div>
 <div class="bar">${[['spark','保存微光'],['cursor','光标跟随'],['burst','主题输入粒子'],['blur','专注淡化'],['low','低性能模式']].map(([k,s])=>'<label><input id="mz-'+k+'" type="checkbox" '+(craft[k]?'checked':'')+'>'+s+'</label>').join('')}</div>
 <button id="reset-mz">恢复默认</button> <button id="apply-mz">应用并试听</button>`)
 $('noise').value=craft.noise||'';$('tint').oninput=e=>craft.color=e.target.value
 act('reset-mz',()=>{craft={};set('craft',craft);apply();sound();box.close()})
 act('apply-mz',async()=>{let file=$('bgfile').files[0];if(file){let img=await createImageBitmap(file),c=document.createElement('canvas');c.width=Math.min(1600,img.width);c.height=Math.min(1800,img.height*c.width/img.width);c.getContext('2d').drawImage(img,0,0,c.width,c.height);craft.bg=c.toDataURL('image/jpeg',.72)}
 for(let k of ['alpha','count','speed','volume'])craft[k]=+$ (k).value
 for(let k of ['spark','cursor','burst','blur','low'])craft[k]=$('mz-'+k).checked
 craft.noise=$('noise').value;set('craft',craft);apply();sound();box.close()})
 })
 function flash(text){if(craft.low||!window.mzFPS)return;let el=document.createElement('span');el.className='flash-mz';el.textContent=text;document.body.append(el);setTimeout(()=>el.remove(),1050)}
 ed.view.dom.addEventListener('input',e=>{
 if(localStorage.getItem("mz.effect")||!craft.burst||craft.low||e.isComposing||window.mzAllowFX?.('legacy')===false||matchMedia('(prefers-reduced-motion: reduce)').matches)return
 requestAnimationFrame(()=>{let pos=ed.view.coordsAtPos(ed.state.selection.to),skin=+document.body.dataset.skin,del=e.inputType.startsWith('delete')
 for(let i=0;i<(del?5:2);i++){let el=document.createElement('span');el.className='flash-mz';el.textContent=del?'·':['✧','✦','🌸','○','✧','●','✶','☄'][skin]||'✦';el.style.left=pos.left+'px';el.style.top=pos.top+'px';el.style.right=el.style.bottom='auto';document.body.append(el);el.animate([{transform:'scale(.7)'},{transform:'translate('+(Math.random()*64-32)+'px,-50px) scale(.15)',opacity:0}],{duration:680}).onfinish=()=>el.remove()}})
 })
 let glow=document.createElement('i');glow.id='glow-mz';document.body.append(glow);let timeout
 ed.on('selectionUpdate',()=>{if(!window.mzFPS||!craft.cursor||craft.low||!ed.isFocused)return;let pos=ed.view.coordsAtPos(ed.state.selection.to);glow.style.transform='translate('+pos.left+'px,'+pos.top+'px)';glow.style.opacity=1;clearTimeout(timeout);timeout=setTimeout(()=>glow.style.opacity=0,450)})
 ed.on('update',()=>{if(craft.blur&&$('write').classList.contains('focused-writing')){document.body.classList.add('still-mz');clearTimeout(window.mzIdle);window.mzIdle=setTimeout(()=>document.body.classList.remove('still-mz'),1700)}})
}


