import {polarMode,polarMarkup,pickerMarkup,preferredTone,polarPanel} from './polar.mjs'
import {compiler} from '../studio/web/cpp-link.js'
import {setDiagnostics,lintGutter} from '@codemirror/lint'
import {hoverTooltip} from '@codemirror/view'
import { EditorState, EditorSelection, Compartment, Prec } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { indentUnit, StreamLanguage, foldAll, unfoldAll, syntaxTree } from '@codemirror/language'
import { undo, redo, toggleComment, copyLineUp, copyLineDown, moveLineUp, moveLineDown, deleteLine, indentMore, indentLess, addCursorAbove, addCursorBelow, insertNewlineAndIndent, isolateHistory } from '@codemirror/commands'
import { search, openSearchPanel, closeSearchPanel, searchPanelOpen, gotoLine } from '@codemirror/search'
import { autocompletion, startCompletion, completeAnyWord, insertBracket, acceptCompletion, closeCompletion, completionStatus, snippetCompletion, nextSnippetField, prevSnippetField, clearSnippet } from '@codemirror/autocomplete'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { python } from '@codemirror/lang-python'
import { javascript } from '@codemirror/lang-javascript'
import { sql } from '@codemirror/lang-sql'
import { go } from '@codemirror/lang-go'
import { rust } from '@codemirror/lang-rust'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { csharp } from '@codemirror/legacy-modes/mode/clike'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { oneDark } from '@codemirror/theme-one-dark'

const languages={
 cpp:['C++','cpp',cpp],c:['C','c',cpp],python:['Python','py',python],java:['Java','java',java],
 javascript:['JavaScript','js',javascript],typescript:['TypeScript','ts',()=>javascript({typescript:true})],
 go:['Go','go',go],rust:['Rust','rs',rust],csharp:['C#','cs',()=>StreamLanguage.define(csharp)],
 sql:['SQL','sql',sql],html:['HTML','html',html],css:['CSS','css',css],json:['JSON','json',json],
 bash:['Shell','sh',()=>StreamLanguage.define(shell)],plaintext:['纯文本','txt',()=>[]]
}
const alias={'c++':'cpp','c#':'csharp',py:'python',js:'javascript',ts:'typescript',sh:'bash',shell:'bash',cs:'csharp',text:'plaintext'}
const phrases={'Go to line':'跳转到行','go':'跳转','Find':'查找','Replace':'替换','next':'下一个','previous':'上一个','all':'全部','match case':'区分大小写','by word':'全字匹配','regexp':'正则表达式','replace':'替换','replace all':'全部替换','close':'关闭','Fold line':'折叠行','Unfold line':'展开行','Completions':'补全建议','current match':'当前匹配','on line':'行'}
const keywords='alignas auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false float for friend if inline int long namespace new nullptr operator private protected public register return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while'.split(' ').map(label=>({label,type:'keyword'}))
const library='std cout cin endl cerr getline size_t vector string pair map unordered_map set unordered_set stack queue deque priority_queue sort reverse lower_bound upper_bound push_back emplace_back begin end size find erase insert clear empty front back max min swap printf scanf scanf_s puts getchar putchar malloc free NULL'.split(' ').map(label=>({label,type:'variable'}))
const templates=[
 ['main','#include <iostream>\nusing namespace std;\n\nint main() {\n\t${}\n\treturn 0;\n}','程序入口'],
 ['for','for (int ${i} = 0; ${i} < ${n}; ++${i}) {\n\t${}\n}','计数循环'],
 ['if','if (${条件}) {\n\t${}\n}','条件判断'],
 ['while','while (${条件}) {\n\t${}\n}','循环'],
 ['cout','cout << ${value} << endl;','标准输出'],
 ['cin','cin >> ${value};','标准输入']
].map(([label,body,detail])=>snippetCompletion(body,{label,type:'snippet',detail,boost:9}))
function hints(lang){
 return context=>{
  if(lang==='cpp'&&context.matchBefore(/(?:\.|->|::)\w*$/))return null
  const word=context.matchBefore(/[\w$]+/)
  if(!context.explicit&&(!word||word.text.length<2))return null
  const token=syntaxTree(context.state).resolveInner(context.pos,-1)
  if(/String|Comment|CharLiteral/.test(token.name))return null
  let options=lang==='cpp'?[...templates,...keywords,...library]:lang==='c'?[...keywords]:[]
  if(context.state.doc.length<100000){
   const words=completeAnyWord(context)
   if(words?.options)options=options.concat(words.options)
  }
  return options.length?{from:word?.from??context.pos,options,validFor:/^[\w$]*$/}:null
 }
}
function langPack(id){
 const def=languages[id]||languages.plaintext
 const autocomplete=hints(id)
 return [def[2](),EditorState.languageData.of(()=>[{autocomplete}])]
}
function suggestLang(t){
 if(/^\s*(?:from \w+ import |def \w+\(|import (?:sys|os)|print\()/m.test(t))return 'python'
 if(/^\s*(?:public (?:class|static)|import java\.)/m.test(t))return 'java'
 if(/^\s*(?:function |console\.log|(?:let|const) \w+\s*=)/m.test(t))return 'javascript'
 if(/^\s*(?:SELECT .* FROM|CREATE TABLE)/im.test(t))return 'sql'
 if(/^\s*<(!doctype|html|div)\b/i.test(t))return 'html'
 return 'cpp'
}
const icons={
 fix:'M9 17h6m-5 4h4M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9M12 17v-6l-2-2m2 2 2-2',
 outline:'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
 build:'M14 4l6 6M16 2l6 6-4 4-6-6zM14 10L4 20l-2-2L12 8M14 14l6 6',
 stop:'M5 5h14v14H5z',palette:'M4 5l7 7-7 7m9-1h8',
 
 close:'M11 5l-7 7 7 7M4 12h16', search:'M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16 15l5 6',
 wrap:'M3 5h18M3 10h13a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 18h4',
 format:'M5 4h15M9 9h11M9 15h11M5 20h15M3 9l3 3-3 3',
 copy:'M9 8h12v13H9zM15 5V3H3v13h3',run:'M6 4l13 8-13 8z',
 save:'M4 3h12l4 4v14H4zM8 3v6h8V3M8 21v-8h8v8',
 code:'M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18', 
 console:'M3 4h18v16H3zM7 9l3 3-3 3m6 0h4',
 help:'M9 9a3 3 0 1 1 4 3q-1 .4-1 2m0 3h.01M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 undo:'M3 11l6-6M3 11l6 6M4 11h10q7 0 7 8',
 redo:'M21 11l-6-6M21 11l-6 6M20 11H10q-7 0-7 8',
 x:'M6 6l12 12M6 18L18 6'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[k]+'"/></svg>'
const button=(k,label,title)=>'<button type="button" data-do="'+k+'" title="'+title+'" aria-label="'+title+'">'+icon(k)+(label?'<span>'+label+'</span>':'')+'</button>'
const pref=(key,d)=>localStorage.getItem('mz.code'+key)||d
const store=(key,v)=>{try{localStorage.setItem('mz.code'+key,v)}catch{}}
const shortcutList=[['快速修复','Ctrl + .'],['编译 C++','Ctrl + Shift + B'],['停止运行','Shift + F5'],['问题列表','Ctrl + Shift + M'],['下一个或上一个问题','F8 / Shift + F8'],['命令面板','Ctrl + Shift + P'],['查找符号','Ctrl + P'],['转到定义','F12 / Ctrl + 单击'],['上一个位置','Alt + ←'],['查找引用','Shift + F12'],['重命名符号','F2'],['函数参数','Ctrl + Shift + Space'],['切换输入与输出','Ctrl + J'],
 ['展开当前代码块','Alt + Enter'],['保存文章','Ctrl + S'],['返回正文','Esc'],['运行 C++','Ctrl + Enter'],['格式化 C / C++','Alt + Shift + F'],['显示补全','Ctrl + Space'],['接受补全或缩进','Tab'],['向左缩进','Shift + Tab'],['行注释','Ctrl + /'],['选中下一个匹配','Ctrl + D'],['上下添加光标','Ctrl + Alt + ↑ / ↓'],['移动行','Alt + ↑ / ↓'],['复制行','Shift + Alt + ↑ / ↓'],['删除行','Ctrl + Shift + K'],['查找与替换','Ctrl + F / H'],['跳转到行','Ctrl + G'],['切换换行','Alt + Z'],['撤销 / 重做','Ctrl + Z / Y'],['折叠 / 展开全部','Ctrl + Alt + [ / ]'],['增大 / 减小字号','Ctrl + 滚轮']
]
function tabKey(view,lang){
 if(acceptCompletion(view))return true
 if(lang==='cpp'&&view.state.selection.ranges.length===1&&view.state.selection.main.empty){
  const pos=view.state.selection.main.head
  const name=view.state.sliceDoc(Math.max(0,pos-8),pos).match(/(?:^|[^\w$])([a-z]+)$/)?.[1]
  const found=templates.find(t=>t.label===name)
  if(found&&!/String|Comment|CharLiteral/.test(syntaxTree(view.state).resolveInner(pos,-1).name)){
   closeCompletion(view);found.apply(view,found,pos-name.length,pos);return true
  }
 }
 if(nextSnippetField(view))return true
 if(view.state.selection.ranges.some(r=>!r.empty))return indentMore(view)
 const state=view.state,n=state.tabSize
 view.dispatch(state.changeByRange(r=>{
  const spaces=' '.repeat(n-(r.head-state.doc.lineAt(r.head).from)%n)
  return {changes:{from:r.head,insert:spaces},range:EditorSelection.cursor(r.head+spaces.length)}
 }),{userEvent:'input.type',scrollIntoView:true})
 return true
}
function isolated(command){
 return v=>{
  v.dispatch({annotations:isolateHistory.of('before')})
  const handled=command(v)
  v.dispatch({annotations:isolateHistory.of('after')})
  return handled
 }
}
function smartEnter(v){
 const {state}=v,r=state.selection.main
 if(!r.empty||state.selection.ranges.length>1)return false
 const l=state.doc.lineAt(r.head),before=state.sliceDoc(l.from,r.head),after=state.sliceDoc(r.head,l.to)
 const pair={'{':'}','(':')','[':']'}[before.trimEnd().at(-1)]
 if(!pair||!after.trimStart().startsWith(pair))return false
 const indent=before.match(/^\s*/)[0],next='\n'+indent+state.facet(indentUnit)
 v.dispatch({changes:{from:l.from+before.trimEnd().length,to:l.to-after.trimStart().length,insert:next+'\n'+indent},selection:{anchor:l.from+before.trimEnd().length+next.length},userEvent:'input',annotations:isolateHistory.of('full'),scrollIntoView:true})
 return true
}
export function enterCode({writer,position,api,run}){
 const pm=writer.editor,origin=writer.activeId
 const current=()=>position>=0&&position<pm.state.doc.content.size?pm.state.doc.nodeAt(position):null
 let node=current()
 if(node?.type.name!=='codeBlock'||document.querySelector('#mzIDE'))return
 const text=node.textContent,attr=node.attrs.language
 let lang=alias[attr]||attr||suggestLang(text),languageAttr=attr
 if(!Object.hasOwn(languages,lang))lang='plaintext'
 const from=position+1,source=pm.state.selection
 const cursor=source.from>=from&&source.to<=from+text.length?{anchor:source.anchor-from,head:source.head-from}:{anchor:0,head:0}
 const panel=document.createElement('dialog')
 panel.id='mzIDE';panel.setAttribute('aria-label','代码编辑器')
 panel.innerHTML=`
 <div class="ide-head">
 ${button('close','返回正文','返回正文（Esc），保留修改')}<i></i>
 <div class="ide-file">${icon('code')}<b id="ide-file"></b><small id="ide-caption"></small></div>
 <div class="ide-actions">
 ${button('undo','','撤销 Ctrl+Z')}${button('redo','','重做 Ctrl+Y')}${button('search','','查找替换 Ctrl+F')}${button('wrap','','自动换行 Alt+Z')}${button('copy','','复制完整代码')}${button('palette','','命令面板 Ctrl+Shift+P')}${button('help','','快捷键 F1')}
 <i></i>${button('format','格式化','格式化 C 或 C++ · Alt+Shift+F')}${button('build','编译','编译 Ctrl+Shift+B')}${button('run','运行','运行 C++ · Ctrl+Enter')}${button('stop','停止','停止 Shift+F5')}${button('save','保存','保存到当前草稿 Ctrl+S')}</div></div>
 <div class="ide-sub"><select id="ide-lang" aria-label="代码语言"></select><select id="ide-std" aria-label="C++ 标准" title="C++ 标准" hidden></select><span id="ide-path"></span><span id="ide-notice" role="status"></span><span id="ide-status" role="status"></span>${button('outline','大纲','显示或隐藏符号大纲')}</div>
 <div class="ide-work"><div id="ide-source">${polarMarkup}</div><aside id="ide-outline" hidden><div class="ide-aside-title">符号大纲<small id="ide-size"></small></div><div id="ide-tree"></div></aside></div>
 <div id="ide-console" hidden><div id="ide-split" role="separator" aria-label="拖动调整运行面板高度" title="拖动调整高度，双击重置"></div>
 <div class="ide-tabs"><button data-tab="io">输入与输出</button><button data-tab="issues">问题 <b id="ide-count">0</b></button><button data-tab="log">编译日志</button>${button('fix','快速修复','查看当前错误的修复建议 Ctrl+.')}<span id="ide-result" role="status"></span>${button('x','','收起运行面板')}</div>
 <div class="ide-io" id="ide-io"><label><span>标准输入</span><textarea id="ide-stdin" spellcheck="false" placeholder="输入测试数据，按 Ctrl+Enter 运行"></textarea></label>
 <label><span>运行结果</span><pre id="ide-output" tabindex="0" aria-live="polite"></pre></label></div>
 <div id="ide-issues" hidden></div><pre id="ide-log" hidden></pre></div>
 <div class="ide-foot">${button('console','终端','展开或收起运行面板 Ctrl+J')}<button id="ide-errors" title="问题 Ctrl+Shift+M"></button><span id="ide-engine"></span><span id="ide-lines"></span><button id="ide-pos" title="跳转到行 Ctrl+G"></button>
 <select id="ide-indent" aria-label="缩进宽度"><option value="2">空格 2</option><option value="4">空格 4</option></select>
 <select id="ide-zoom" aria-label="编辑字号"></select><button id="ide-theme"></button><span>UTF-8</span></div>
 ${pickerMarkup}<section id="ide-picker" hidden><input id="ide-filter" autocomplete="off" spellcheck="false" aria-label="命令、符号与重命名"/><div id="ide-list"></div></section>
 <section id="ide-help" hidden><div class="ide-tabs"><b>快捷键</b>${button('x','','关闭快捷键')}</div>
 <dl>${shortcutList.map(([name,key])=>'<div><dt>'+name+'</dt><dd><kbd>'+key+'</kbd></dd></div>').join('')}</dl>
 <p>输入 main、for 或 if 后按 Tab 接受 C++ 代码片段。按 Tab 切换占位符。修改自动同步至当前代码块。</p></section>`
 document.getElementById('write').append(panel)
 const q=id=>panel.querySelector('#ide-'+id),btn=id=>panel.querySelector('[data-do="'+id+'"]')
 const status=q('status'),language=q('lang'),consoleBox=q('console'),help=q('help')
 const originalStatus=document.getElementById('draft-status')
 const languageSlot=new Compartment(),tone=new Compartment(),wrapSlot=new Compartment(),indentSlot=new Compartment()
 let appearance,mode=preferredTone(),wrap=pref('Wrap','0')==='1'
 let size=Math.max(12,Math.min(28,Number(pref('Size','17'))||17)),spaces=pref('Indent','4')==='2'?2:4
 const stylePack=()=>mode==='aurora'?polarMode:mode==='dark'?oneDark:[]
 const indentation=()=>[indentUnit.of(' '.repeat(spaces)),EditorState.tabSize.of(spaces)]
 let pending=false,syncTimer,msgTimer,closing=false,view,stale=false
 let order=0
 pm.state.doc.nodesBetween(0,position+1,n=>{if(n.type.name==='codeBlock')order++})
 for(const [id,[name]] of Object.entries(languages))language.add(new Option(name,id))
 language.value=lang
 q('indent').value=spaces
 for(let k=12;k<=28;k++)q('zoom').add(new Option(k+' px',k))
 q('path').textContent=document.getElementById('draft-title').value||'未命名文章'
 q('caption').textContent='代码块 '+String(order).padStart(2,'0')
 function updateLanguage(){
  q('file').textContent='main.'+languages[lang][1]
  btn('format').disabled=!['cpp','c'].includes(lang)
  btn('run').disabled=lang!=='cpp'
 }
 function message(s){clearTimeout(msgTimer);q('notice').textContent=s;msgTimer=setTimeout(()=>q('notice').textContent='',3500)}
 function reflect(){
  if(stale){status.textContent='原代码块已变化，请先复制代码';return}
  status.textContent=pending?'待同步':originalStatus.textContent
  status.dataset.error=String(originalStatus.dataset.state==='error')
 }
 const observer=new MutationObserver(reflect)
 observer.observe(originalStatus,{subtree:true,childList:true,characterData:true})
 function sync(){
  clearTimeout(syncTimer)
  if(!pending)return !stale
  if(pm.isDestroyed||writer.activeId!==origin||current()!==node){
   stale=true;reflect();return false
  }
  const value=view.state.doc.toString()
  if(value!==node.textContent||languageAttr!==node.attrs.language){
   const next=node.type.create({...node.attrs,language:languageAttr},value?pm.schema.text(value):null,node.marks)
   const tr=pm.state.tr.replaceWith(position,position+node.nodeSize,next)
   pm.view.dispatch(tr)
   node=pm.state.doc.nodeAt(position)
  }
  pending=false;reflect();return true
 }
 function defer(){
  pending=true;reflect();clearTimeout(syncTimer)
  syncTimer=setTimeout(()=>view.composing?defer():sync(),330)
 }
 async function save(){
  if(!sync())return
  const ok=await writer.flush()
  if(panel.open)message(ok?'已保存到草稿':'未保存成功，请返回正文检查草稿状态')
 }
 function finish(){
  if(closing)return
  if(!sync()&&!confirm('原代码块已变化，未能同步。确定放弃编辑器里尚未同步的修改吗？'))return
  closing=true;appearance?.dispose();destroyTools()
  const head=view.state.selection.main.head
  clearTimeout(syncTimer);clearTimeout(msgTimer);observer.disconnect()
  pm.syncCode=null;pm.leaveCode=null
  panel.close();view.destroy();panel.remove()
  document.body.classList.remove('ide-active')
  if(!stale&&!pm.isDestroyed&&writer.activeId===origin&&current()===node){
   pm.commands.setTextSelection(from+Math.min(head,node.content.size))
   pm.view.focus()
   const dom=pm.view.nodeDOM(position);if(dom?.querySelector('pre.fold-mz'))dom.querySelector('.unit-fold')?.click()
   pm.commands.scrollIntoView()
  }
 }
 function toggleWrap(){
  wrap=!wrap;store('Wrap',+wrap);btn('wrap').setAttribute('aria-pressed',wrap)
  view.dispatch({effects:wrapSlot.reconfigure(wrap?EditorView.lineWrapping:[])})
  view.focus();return true
 }
 function display(){
  panel.dataset.tone=mode
  
  q('zoom').value=size
  panel.style.setProperty('--fontSize',size+'px')
  btn('wrap').setAttribute('aria-pressed',wrap)
  view?.requestMeasure()
 }
 function cursorInfo(state){
  const r=state.selection.main,line=state.doc.lineAt(r.head)
  q('pos').textContent='行 '+line.number+'，列 '+(r.head-line.from+1)+(state.selection.ranges.length>1?' · '+state.selection.ranges.length+' 处':r.empty?'':' · 选中 '+(r.to-r.from))
  q('lines').textContent=state.doc.lines+' 行'
 }
 async function format(){
  if(btn('format').disabled)return
  const doc=view.state.doc,formatLang=lang
  btn('format').disabled=true
  try{
   const result=await api('/api/plus',{method:'POST',body:{op:'format',text:doc.toString(),indent:spaces}})
   if(!panel.open)return
   if(view.state.doc!==doc||lang!==formatLang)return message('代码已变动，请再次格式化')
   if(typeof result.text!=='string')throw Error('格式化失败')
   const line=doc.lineAt(view.state.selection.main.head)
   const formatted=result.text.replaceAll('\r\n','\n')
   const lines=formatted.split('\n'),row=Math.min(line.number-1,lines.length-1)
   const offset=lines.slice(0,row).reduce((sum,v)=>sum+v.length+1,0)+Math.min(lines[row].length,view.state.selection.main.head-line.from)
   view.dispatch({changes:{from:0,to:doc.length,insert:formatted},selection:{anchor:offset},annotations:isolateHistory.of('full'),scrollIntoView:true})
   message('格式化完成，可用 Ctrl+Z 撤销')
  }catch(e){message(e.message)}
  finally{if(panel.open){updateLanguage();toolbar();view.focus()}}
 }
 let serial=1,busy=null,info={},timer,outlineTimer,problems=[],activeIssue=-1,built=0,historyPos=[],cleanup=()=>{},std=pref('Standard','gnu++20')
 const session=crypto.randomUUID(),client=compiler(session)
 const picker=q('picker'),list=q('list'),filter=q('filter'),split=q('split')
 let wantOutline=pref('Outline',innerWidth>=1190?'1':'0')==='1'
 const at=(d,n,c)=>{const l=d.line(Math.min(d.lines,Math.max(1,(n||0)+1)));return Math.min(l.to,l.from+Math.max(0,c||0))}
 const resolveRange=(doc,r)=>({from:at(doc,r.start.line,r.start.character),to:at(doc,r.end.line,r.end.character)})
 function goRange(r,remember=false){
  if(!r)return
  if(remember){historyPos.push(view.state.selection.main.head);if(historyPos.length>45)historyPos.shift()}
  const {from,to}=r.start?resolveRange(view.state.doc,r):r
  view.dispatch({selection:{anchor:to,head:from},effects:EditorView.scrollIntoView(from,{y:'center'})})
  view.focus()
 }
 function commandBack(){
  if(!historyPos.length)return message('已回到第一个位置')
  const pos=Math.min(historyPos.pop(),view.state.doc.length);goRange({from:pos,to:pos})
 }
 function payload(pos){
  const doc=view.state.doc,row=doc.lineAt(pos??view.state.selection.main.head)
  return {code:doc.toString(),std,revision:serial,row:row.number-1,col:(pos??view.state.selection.main.head)-row.from}
 }
 const live=()=>lang==='cpp'&&info.clang&&view.state.doc.length<=450000
 async function query(op,pos,options={}){
  if(!live()||closing||view.composing)return
  const tag=serial
  try{
   const r=await client.request(op,{...payload(pos),...options})
   if(!closing&&tag===serial)return r
  }catch(e){if(!closing&&['rename','definition','refs'].includes(op))message(e.message)}
 }
 function markIssues(items){
  const state=view.state,d=state.doc
  problems=items.map(x=>{
   const from=at(d,x.row,x.col),l=d.lineAt(from)
   const to=x.end> x.col?Math.min(l.to,l.from+x.end):Math.min(l.to,from+(state.wordAt(from)?.to-from||1))
   return {...x,from,to}
  }).sort((a,b)=>a.from-b.from)
  view.dispatch(setDiagnostics(state,problems))
  activeIssue=-1
  const box=q('issues'),err=problems.filter(x=>x.severity==='error').length,warn=problems.filter(x=>x.severity==='warning').length
  btn('fix').hidden=!info.clang||!problems.length
  q('count').textContent=problems.length
  q('errors').textContent='⊗ '+err+'    △ '+warn
  q('errors').dataset.level=err?'error':warn?'warning':'ok'
  box.replaceChildren()
  if(!items.length){const t=document.createElement('p');t.textContent=lang!=='cpp'?'本机编译诊断仅用于 C++':info.clang?'当前没有报告问题':'编译后在这里查看问题';box.append(t)}
  for(const [index,x] of problems.entries()){
   const b=document.createElement('button');b.dataset.level=x.severity
   b.title=x.message
   const icon=document.createElement('b'),loc=document.createElement('code'),text=document.createElement('span'),src=document.createElement('small')
   icon.textContent=x.severity==='error'?'⊗':x.severity==='warning'?'△':'ⓘ'
   loc.textContent=(x.row+1)+':'+(x.col+1)
   text.textContent=x.message.split('\n')[0]
   src.textContent=x.source
   b.append(icon,loc,text,src)
   b.onclick=()=>jump(index)
   box.append(b)
  }
 }
 function jump(index){
  if(!problems.length){message('暂时没有可跳转的问题');return}
  activeIssue=(index+problems.length)%problems.length
  const x=problems[activeIssue]
  openPanel('issues')
  for(const [i,b] of [...q('issues').children].entries())b.classList.toggle('picked',i===activeIssue)
  q('issues').children[activeIssue]?.scrollIntoView({block:'nearest'})
  goRange(x,true)
 }
 function openPanel(tab){
  consoleBox.hidden=false
  for(const key of ['io','issues','log'])q(key).hidden=key!==tab
  for(const b of consoleBox.querySelectorAll('[data-tab]'))b.setAttribute('aria-selected',b.dataset.tab===tab)
  view?.requestMeasure()
 }
 function toggleConsole(){
  if(!consoleBox.hidden&&!q('io').hidden){consoleBox.hidden=true;view.focus()}
  else{openPanel('io');q('stdin').focus()}
 }
 function dimensions(h){
  const px=Math.min(Math.max(125,h),Math.max(125,innerHeight-270))
  consoleBox.style.height=px+'px';view?.requestMeasure()
 }
 split.onpointerdown=e=>{split.setPointerCapture(e.pointerId);e.preventDefault()}
 split.onpointermove=e=>{if(split.hasPointerCapture(e.pointerId))dimensions(consoleBox.getBoundingClientRect().bottom-e.clientY)}
 split.onpointerup=()=>store('Console',consoleBox.offsetHeight)
 split.ondblclick=()=>{dimensions(innerHeight*.3);store('Console',consoleBox.offsetHeight)}
 for(const b of consoleBox.querySelectorAll('[data-tab]'))b.onclick=()=>{openPanel(b.dataset.tab);view.focus()}
 function toolbar(){
  const cpp=lang==='cpp'
  btn('build').hidden=!cpp||!info.gcc
  btn('build').disabled=!!busy
  btn('run').hidden=!!busy
  btn('stop').hidden=!busy
  btn('stop').disabled=!busy?.id
  btn('run').disabled=!cpp||!!busy||!!info.wait
  language.disabled=q('std').disabled=!!busy
  q('std').hidden=!cpp||!info.gcc
  q('engine').textContent=!cpp?languages[lang][0]:info.gcc?'GCC '+info.gcc+(info.clang?'  ·  clangd':''):info.wait?'正在连接…':'基础解释器 · 部分 STL'
  q('engine').title=info.bin||info.error||'未连接桌面 G++，仅能运行基础 C++ 示例'
  q('engine').dataset.live=String(!!info.gcc&&cpp)
 }
 function resultLabel(value,kind=''){
  q('result').textContent=value
  q('result').dataset.state=kind
 }
 async function execute(op='run'){
  if(lang!=='cpp')return message('目前仅支持运行 C++')
  if(busy||info.wait)return
  const runIt=op!=='build', tag=serial
  if(!runIt&&!info.gcc)return message('编译需要桌面版 G++')
  const input=q('stdin').value
  openPanel(runIt?'io':'log')
  q('log').textContent=''
  if(runIt)q('output').textContent=''
  resultLabel(info.gcc?'正在编译…':'解释执行中…','busy')
  try{
   if(!info.gcc){
    busy={};toolbar()
    const out=await run(view.state.doc.toString(),input)
    q('output').textContent=out||'运行结束，无输出'
    resultLabel(tag!==serial?'代码已修改':'解释执行完毕')
    return
   }
   busy=client.request(op,{...payload(),stdin:input});toolbar()
   const r=await busy
   if(closing)return
   const duration=ms=>ms<1000?ms+' ms':(ms/1000).toFixed(2)+' s'
   const title='G++ '+info.gcc+'   ·   '+std+'   ·   main.cpp   ·   '+duration(r.buildMs)
   q('log').textContent=title+'\n\n'+(r.log||r.reason||'编译成功')
   if(r.reason){
    resultLabel(r.reason,'error')
    if(runIt)q('output').textContent=((r.output||'')+'\n'+r.reason).trim()
    return
   }
   if(tag===serial){built=tag;markIssues(r.issues)}
   if(runIt)q('output').textContent=(r.output||'')+(r.stderr||'')||(r.buildCode!==0?'编译失败，详见编译日志':'程序已结束，无输出')
   if(tag!==serial){resultLabel('代码已修改 · 上次结果');return}
   if(r.buildCode!==0){
    resultLabel('编译失败  ·  '+duration(r.buildMs),'error')
    const index=problems.findIndex(x=>x.severity==='error')
    if(index>=0)jump(index)
    else openPanel('log')
   }else if(!runIt)resultLabel('编译成功  ·  '+duration(r.buildMs),'ok')
   else resultLabel('退出码 '+r.exit+'   ·   编译 '+duration(r.buildMs)+'   ·   运行 '+duration(r.runMs),r.exit===0?'ok':'error')
  }catch(e){resultLabel(e.message,'error');q('log').textContent=e.message}
  finally{busy=null;if(!closing)toolbar()}
 }
 function stop(){if(busy?.id){resultLabel('正在停止…');client.request('stop',{target:busy.id}).catch(()=>{})}}
 async function complete(ctx){
  if(!live()||ctx.state.doc!==view.state.doc||view.composing)return null
  const prefix=ctx.matchBefore(/(?:\.|->|::)?[\w$]*$/)
  if(!prefix||!ctx.explicit&&!/^(\.|->|::)|\w{2}/.test(prefix.text))return null
  if(/String|Comment|CharLiteral/.test(syntaxTree(ctx.state).resolveInner(ctx.pos,-1).name))return null
  const rows=await query('complete',ctx.pos)
  if(!rows?.length||ctx.aborted)return null
  const from=ctx.pos-(prefix.text.match(/[\w$]*$/)?.[0].length||0)
  return {from,options:rows.filter(x=>x.label).map(x=>({label:x.filter||x.insert,displayLabel:x.label,apply:x.insert,detail:x.detail,type:[2,3,4].includes(x.kind)?'function':x.kind===7?'class':'variable',boost:6})),validFor:/^[\w$]*$/}
 }
 async function hover(v,pos){
  if(!live()||!v.state.wordAt(pos)||problems.some(x=>x.from<=pos&&pos<=x.to))return null
  const content=await query('hover',pos)
  if(!content)return null
  return {pos,above:true,create(){const dom=document.createElement('pre');dom.className='ide-hover';dom.textContent=content;return {dom}}}
 }
 async function navigate(op,pos){
  if(!live())return message('此操作需要桌面 C++ 语言服务')
  const rev=serial,rows=await query(op,pos)
  if(closing||rev!==serial)return
  if(op==='signature')return message(rows||'当前位置没有参数提示')
  if(!rows?.length)return message('在当前代码块内没有找到匹配位置')
  if(op==='definition')return goRange(rows[0],true)
  choose('查找引用',rows.map(r=>({name:view.state.doc.line(r.start.line+1).text.trim(),key:'第 '+(r.start.line+1)+' 行',run:()=>goRange(r,true)})))
 }
 async function fix(){
  if(!live())return message('此操作需要桌面 C++ 语言服务')
  const tag=serial,here=view.state.selection.main.head
  const line=view.state.doc.lineAt(here).number-1
  const match=problems.find(x=>x.row===line&&x.severity!=='info')||problems[activeIssue]||problems.find(x=>x.severity==='error')||problems[0]
  const results=await query('fix',match?.from??here)
  if(tag!==serial||closing)return
  if(!results?.length)return message('这里暂时没有自动修复建议')
  choose('选择修复并回车，Esc 取消',results.map(x=>({name:x.name,key:'应用',run:()=>{
   if(tag!==serial)return message('代码已变动，请重新检查')
   const changes=x.edits.map(e=>({...resolveRange(view.state.doc,e.range),insert:e.newText})).sort((a,b)=>a.from-b.from)
   view.dispatch({changes,annotations:isolateHistory.of('full'),scrollIntoView:true})
   message('已应用修复，可用 Ctrl+Z 撤销')
  }})))
 }
 function rename(){
  const pos=view.state.selection.main.head,word=view.state.wordAt(pos),rev=serial
  if(!live()||!word)return message('请先把光标放在一个 C++ 符号上')
  const old=view.state.sliceDoc(word.from,word.to)
  choose('输入新名称后回车',[],async name=>{
   if(old===name||!name)return
   if(!/^[a-zA-Z_]\w{0,99}$/.test(name))return message('名称请使用英文字母、数字和下划线，不能以数字开头')
   const edits=await query('rename',word.from,{name})
   if(closing||rev!==serial)return
   if(!edits?.length)return message('当前符号无法重命名')
   const changes=edits.map(x=>({...resolveRange(view.state.doc,x.range),insert:x.newText})).sort((a,b)=>a.from-b.from)
   view.dispatch({changes,annotations:isolateHistory.of('full'),scrollIntoView:true})
   message('已更新 '+changes.length+' 处，可以 Ctrl+Z 撤销')
  },old)
 }
 let pickItems=[],pickAt=0,renameFn,outlineRows=[]
 function endPick(){picker.hidden=true;view.focus();renameFn=null}
 function choose(title,options,edit=null,initial=''){
  help.hidden=true;closeCompletion(view)
  picker.hidden=false;filter.placeholder=title;filter.value=initial;renameFn=edit
  filter.oninput=()=>{
   pickItems=options.filter(x=>x.name.toLowerCase().includes(filter.value.toLowerCase())).slice(0,120)
   list.replaceChildren();pickAt=0
   for(const [i,x] of pickItems.entries()){
    const b=document.createElement('button'),k=document.createElement('kbd')
    k.textContent=x.key||'';b.append(document.createTextNode(x.name),k)
    b.classList.toggle('picked',i===0);b.onclick=()=>{endPick();x.run()}
    list.append(b)
   }
  }
  filter.oninput();filter.focus();filter.select()
 }
 filter.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Enter'){e.preventDefault();if(renameFn){const f=renameFn;endPick();f(filter.value.trim())}else list.children[pickAt]?.click()}
  else if(['ArrowDown','ArrowUp'].includes(e.key)&&pickItems.length){
   e.preventDefault();list.children[pickAt]?.classList.remove('picked');pickAt=(pickAt+(e.key==='ArrowDown'?1:-1)+pickItems.length)%pickItems.length
   list.children[pickAt].classList.add('picked');list.children[pickAt].scrollIntoView({block:'nearest'})
  }
 }
 function palette(){
  choose('输入命令名称',[
   ['快速修复','Ctrl+.',fix],['编译当前代码块','Ctrl+Shift+B',()=>execute('build')],['运行 C++','Ctrl+Enter',()=>execute()],['查找符号','Ctrl+P',symbols],
   ['转到定义','F12',()=>navigate('definition')],['查看所有引用','Shift+F12',()=>navigate('refs')],['重命名符号','F2',rename],
   ['上一个位置','Alt+←',commandBack],['函数参数提示','Ctrl+Shift+Space',()=>navigate('signature')],['显示问题','Ctrl+Shift+M',()=>openPanel('issues')],
   ['格式化文档','Alt+Shift+F',format],['转到行','Ctrl+G',()=>gotoLine(view)],['切换换行','Alt+Z',toggleWrap],
   ['折叠全部','Ctrl+Alt+[',()=>foldAll(view)],['展开全部','Ctrl+Alt+]',()=>unfoldAll(view)],['切换符号大纲','',toggleOutline],
   ['编辑区外观 · 极夜星河','',()=>q('theme').click()],['快捷键','F1',()=>help.hidden=false]
  ].map(([name,key,run])=>({name,key,run})))
 }
 function outline(rows){
  const tree=q('tree');tree.replaceChildren()
  outlineRows=rows.filter(x=>x.range?.start)
  q('size').textContent=outlineRows.length
  for(const x of outlineRows){
   const b=document.createElement('button'),i=document.createElement('i'),name=document.createElement('span'),line=document.createElement('small')
   i.textContent=({3:'N',5:'C',6:'ƒ',9:'C',10:'E',12:'ƒ',13:'V',14:'K',23:'S'})[x.kind]||'◇'
   name.textContent=x.label;line.textContent=x.range.start.line+1
   b.dataset.kind=i.textContent;b.title=x.label+' '+(x.detail||'');b.append(i,name,line)
   b.onclick=()=>goRange(x.range,true)
   tree.append(b)
  }
  if(!outlineRows.length){const p=document.createElement('p');p.textContent='函数和类型会显示在这里';tree.append(p)}
  activeSymbol()
 }
 function activeSymbol(){
  if(!view||q('outline').hidden)return
  const p=view.state.selection.main.head,line=view.state.doc.lineAt(p).number-1
  const chosen=outlineRows.findLastIndex(x=>x.range.start.line<=line)
  const tree=q('tree'),before=tree.querySelector('.picked'),next=tree.children[chosen]
  if(before!==next){before?.classList.remove('picked');next?.classList.add('picked')}
 }
 function basicSymbols(){
  const d=view.state.doc,rows=[]
  for(let i=1;i<=Math.min(d.lines,12000)&&rows.length<300;i++){
   const line=d.line(i).text,match=line.match(/^\s*(?:(?:export|static|async|public|private|protected|inline|virtual|constexpr|const|unsigned)\s+)*(class|struct|enum|namespace|def|fn|func|function|[\w:<>*&]+)\s+([A-Za-z_]\w*)\s*(?:\(|\{|:|extends\b)/)
   if(!match||['return','throw','new','else','await'].includes(match[1]))continue
   const c=line.indexOf(match[2],line.indexOf(match[1])+match[1].length)
   rows.push({label:match[2],kind:/class|struct/.test(match[1])?5:12,range:{start:{line:i-1,character:c},end:{line:i-1,character:c+match[2].length}}})
  }
  return rows
 }
 async function refreshTree(){
  const tag=serial
  const rows=live()?await query('symbols'):null
  if(!closing&&tag===serial)outline(rows?.length?rows:basicSymbols())
 }
 function toggleOutline(){
  wantOutline=!wantOutline;store('Outline',+wantOutline)
  q('outline').hidden=!wantOutline
  btn('outline').setAttribute('aria-pressed',wantOutline)
  if(wantOutline)refreshTree()
  view.requestMeasure();view.focus()
 }
 async function symbols(){
  await refreshTree()
  if(closing)return
  if(!outlineRows.length)return message('当前没有可跳转的符号')
  choose('跳转到当前代码块中的符号',outlineRows.map(x=>({name:x.label,key:'第 '+(x.range.start.line+1)+' 行',run:()=>goRange(x.range,true)})))
 }
 function changed(reset=false){
  serial++
  clearTimeout(timer);clearTimeout(outlineTimer)
  if(reset)historyPos=[]
  if(built||problems.length)queueMicrotask(()=>{if(!closing)markIssues([])})
  if(built&&!busy)resultLabel('代码已修改 · 上次结果')
  built=0
  timer=setTimeout(()=>{if(!closing&&live())query('sync')},reset?5:295)
  if(wantOutline)outlineTimer=setTimeout(()=>{if(!closing&&!view.composing)refreshTree()},reset?60:580)
 }
 async function initTools(){
  info={wait:true}
  toolbar();dimensions(+pref('Console',0)||innerHeight*.3);markIssues([])
  q('outline').hidden=!wantOutline;btn('outline').setAttribute('aria-pressed',wantOutline)
  q('log').textContent='编译后在这里查看 G++ 日志。'
  if(wantOutline)outline(basicSymbols())
  cleanup=client.watch(m=>{
   if(closing)return
   if(m.event==='running'&&busy?.id===m.id)resultLabel('正在运行…','busy')
   if(m.session!==session)return
   if(m.event==='offline'){info={...info,clang:false};toolbar()}
   if(m.event==='diagnostics'&&m.revision===serial&&built!==serial&&lang==='cpp')markIssues(m.issues)
  })
  info=await client.info()
  if(closing)return
  if(info.gcc){
   for(const value of info.modes)q('std').add(new Option(value.replace('gnu++','GNU++').replace('c++','C++'),value))
   if(!info.modes.includes(std))std='gnu++20'
   q('std').value=std
   q('std').onchange=()=>{std=q('std').value;store('Standard',std);changed(true);view.focus()}
  }
  q('errors').onclick=()=>openPanel('issues')
  toolbar();changed(true)
 }
 function destroyTools(){
  clearTimeout(timer);clearTimeout(outlineTimer);cleanup()
  stop()
  if(info.gcc)client.request('leave').catch(()=>{})
 }
 function keyDo(fn){return ()=>{fn();return true}}
 function escape(){
  if(appearance?.close())return true
  if(!picker.hidden)endPick()
  else if(!help.hidden)help.hidden=true
  else if(closeCompletion(view)||clearSnippet(view))return true
  else if(searchPanelOpen(view.state))closeSearchPanel(view)
  else finish()
  return true
 }
 function focusSearch(){
  openSearchPanel(view)
  requestAnimationFrame(()=>panel.querySelector('.cm-search input[name="replace"]')?.focus());return true
 }
 const keys=[
  {key:'F5',run:keyDo(()=>execute()),shift:keyDo(stop)},{key:'Mod-F5',run:keyDo(()=>execute())},
  {key:'Mod-Shift-b',run:keyDo(()=>execute('build'))},{key:'Mod-Shift-m',run:keyDo(()=>openPanel('issues'))},
  {key:'F8',run:keyDo(()=>jump(activeIssue+1)),shift:keyDo(()=>jump(activeIssue<0?problems.length-1:activeIssue-1))},
  {key:'F12',run:keyDo(()=>navigate('definition')),shift:keyDo(()=>navigate('refs'))},
  {key:'Mod-.',run:keyDo(fix)},{key:'F2',run:keyDo(rename)},{key:'Alt-ArrowLeft',run:keyDo(commandBack)},
  {key:'Mod-p',run:keyDo(symbols),shift:keyDo(palette)},{key:'Mod-j',run:keyDo(toggleConsole)},
  {key:'Mod-Shift-Space',run:keyDo(()=>navigate('signature'))},
  {key:'Mod-s',run:()=>{save();return true}},{key:'Mod-h',run:focusSearch},
  {key:'Mod-g',run:gotoLine},{key:'Mod-/',run:isolated(toggleComment)},
  {key:'Mod-Shift-k',run:deleteLine},{key:'Alt-ArrowUp',run:moveLineUp},{key:'Alt-ArrowDown',run:moveLineDown},
  {key:'Shift-Alt-ArrowUp',run:copyLineUp},{key:'Shift-Alt-ArrowDown',run:copyLineDown},
  {key:'Mod-Alt-ArrowUp',run:addCursorAbove},{key:'Mod-Alt-ArrowDown',run:addCursorBelow},
  {key:'Mod-Alt-[',run:foldAll},{key:'Mod-Alt-]',run:unfoldAll},
  {key:'Mod-Enter',run:()=>{execute();return true}},{key:'Alt-Shift-f',run:()=>{format();return true}},
  {key:'Alt-z',run:toggleWrap},{key:'Escape',run:escape},
  {key:'Tab',run:v=>tabKey(v,lang),shift:v=>prevSnippetField(v)||indentLess(v)},
  {key:'Enter',run:v=>smartEnter(v)||insertNewlineAndIndent(v)},
  {key:'Mod-Space',run:startCompletion},{key:'F1',run:()=>{help.hidden=!help.hidden;return true}}
 ]
 updateLanguage();display();reflect()
 panel.showModal()
 const extensions=[
  EditorView.cspNonce.of(document.querySelector('script[src="/app.js"]').nonce),
  lintGutter(),hoverTooltip(hover,{hoverTime:510}),EditorState.languageData.of(()=>[{autocomplete:complete}]),
  EditorView.domEventHandlers({mousedown(e,v){
   if(!e.ctrlKey||!live()||e.button!==0)return false
   const pos=v.posAtCoords({x:e.clientX,y:e.clientY})
   if(pos==null||!v.state.wordAt(pos))return false
   e.preventDefault();navigate('definition',pos);return true
  }}),
  EditorState.phrases.of(phrases),search({top:true}),
  Prec.highest(keymap.of(keys)),basicSetup,autocompletion({activateOnTypingDelay:135,interactionDelay:25,maxRenderedOptions:12}),
  languageSlot.of(langPack(lang)),indentSlot.of(indentation()),tone.of(stylePack()),
  wrapSlot.of(wrap?EditorView.lineWrapping:[]),
  // Dispatch multi-line input once, bypassing native per-line DOM mutations.
  // Use transactions for replacement text. Chromium can otherwise reinsert
  // an old highlight as an inline style while clearing a colored selection.
  EditorView.domEventHandlers({beforeinput(e,v){
   if(e.inputType!=='insertText'||!e.data||!e.cancelable||e.isComposing||v.compositionStarted||(v.state.selection.main.empty&&e.data.length===1))return false
   const tr=e.data.length===1&&insertBracket(v.state,e.data)
   if(tr)v.dispatch(tr)
   else v.dispatch(v.state.replaceSelection(e.data),{userEvent:'input.type',scrollIntoView:true})
   return true
  }}),
  EditorView.contentAttributes.of({'aria-label':'代码编辑区',spellcheck:'false',autocorrect:'off',autocapitalize:'off'}),
  EditorView.updateListener.of(u=>{
   appearance?.changed(u)
   if(u.selectionSet||u.docChanged)cursorInfo(u.state)
   if(u.docChanged){defer();changed()}
   if(u.selectionSet&&view)activeSymbol()
  })]
 try{
  view=new EditorView({state:EditorState.create({doc:text,selection:cursor,extensions}),parent:q('source')})
 }catch(e){observer.disconnect();panel.close();panel.remove();throw e}
 document.body.classList.add('ide-active')
 pm.syncCode=sync;pm.leaveCode=finish
 cursorInfo(view.state)
 initTools()
 view.focus();view.dispatch({effects:EditorView.scrollIntoView(cursor.head,{y:'center'})})
 language.onchange=()=>{
  lang=language.value;languageAttr=lang;updateLanguage();toolbar();changed(true)
  view.dispatch({effects:languageSlot.reconfigure(langPack(lang))});defer();view.focus()
 }
 q('indent').onchange=e=>{spaces=+e.target.value;store('Indent',spaces);view.dispatch({effects:indentSlot.reconfigure(indentation())});view.focus()}
 appearance=polarPanel(panel,view,mode,choice=>{
  if(mode===choice)return
  mode=choice;display();view.dispatch({effects:tone.reconfigure(stylePack())})
 })
 q('zoom').onchange=e=>{size=+e.target.value;store('Size',size);display();view.focus()}
 q('source').addEventListener('wheel',e=>{
  if(!e.ctrlKey)return
  e.preventDefault();size=Math.min(28,Math.max(12,size-Math.sign(e.deltaY)));store('Size',size);display()
 },{passive:false})
 q('source').addEventListener('click',e=>{
  if(!e.target.closest('.cm-lint-marker'))return
  const y=e.clientY-view.documentTop
  const row=view.state.doc.lineAt(view.lineBlockAtHeight(y).from).number-1
  const idx=problems.findIndex(x=>x.row===row)
  if(idx>=0)jump(idx)
 })
 q('pos').onclick=()=>gotoLine(view)
 const actions={close:finish,undo:()=>undo(view),redo:()=>redo(view),wrap:toggleWrap,search:()=>openSearchPanel(view),format,run:()=>execute(),build:()=>execute('build'),stop,fix,palette,outline:toggleOutline,save,
  help:()=>help.hidden=!help.hidden,console:toggleConsole,
  copy:async()=>{try{await navigator.clipboard.writeText(view.state.doc.toString());message('已复制代码')}catch{message('复制失败，请用 Ctrl+A、Ctrl+C')}}
 }
 panel.addEventListener('click',e=>{
  const b=e.target.closest('[data-do]');if(!b)return
  const op=b.dataset.do
  if(op==='x'){b.closest('section,#ide-console').hidden=true;view.focus();return}
  if(!['console','search','help'].includes(op))view.focus()
  actions[op]?.()
 })
 panel.oncancel=e=>{e.preventDefault();if(!view.composing)escape()}
 panel.addEventListener('keydown',e=>{
  e.stopPropagation()
  if(e.isComposing||e.keyCode===229||e.defaultPrevented)return
  if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();save()}
  if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();execute()}
  if(e.ctrlKey&&e.key.toLowerCase()==='j'){e.preventDefault();toggleConsole()}
  if(e.shiftKey&&e.key==='F5'){e.preventDefault();stop()}
  if(e.key==='Escape'){e.preventDefault();escape()}
 })
}