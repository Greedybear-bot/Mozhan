// A node view only. Titles and controls never become part of the article.
const names={cpp:'C++',c:'C',python:'Python',java:'Java',js:'JavaScript',javascript:'JavaScript',typescript:'TypeScript',ts:'TypeScript',sql:'SQL',html:'HTML',css:'CSS',json:'JSON',go:'Go',rust:'Rust',csharp:'C#',bash:'Shell',plaintext:'纯文本'}
const pairs={'(':')','[':']','{':'}','"':'"',"'":"'",'`':'`'}
export function codeNode({node,getPos,editor}){
 const dom=document.createElement('div'),pre=document.createElement('pre'),bar=document.createElement('div'),contentDOM=document.createElement('code')
 dom.className='code-unit'
 bar.className='code-strip';bar.contentEditable='false'
 const tag=document.createElement('span')
 bar.append(tag)
 const action=(id,label,title,fn)=>{
  const b=document.createElement('button')
  b.type='button';b.className=id;b.dataset.label=label;b.title=title;b.setAttribute('aria-label',title)
  b.onmousedown=e=>e.preventDefault()
  b.onclick=e=>{e.preventDefault();e.stopPropagation();fn(b)}
  bar.append(b);return b
 }
 function open(){editor.openStudio?.(getPos())}
 const fold=action('unit-fold','折叠','折叠或展开代码',b=>{
  const closed=pre.classList.toggle('fold-mz')
  b.dataset.label=closed?'展开':'折叠'
  b.setAttribute('aria-expanded',String(!closed))
 })
 fold.setAttribute('aria-expanded','true')
 action('unit-copy','复制','复制纯代码',async b=>{
  try{await navigator.clipboard.writeText(node.textContent);b.dataset.label='已复制'}catch{b.dataset.label='复制失败'}
  setTimeout(()=>b.dataset.label='复制',1500)
 })
 action('unit-edit','展开编辑','展开编辑代码（Alt + Enter）',open)
 bar.ondblclick=e=>{if(!e.target.closest('button'))open()}
 pre.append(contentDOM);dom.append(bar,pre)
 function update(n){
  if(n.type!==node.type)return false
  const lang=n.attrs.language
  tag.dataset.label=names[lang]||lang||'代码'
  contentDOM.className=lang?'language-'+lang:''
  if(n.textContent!==node.textContent){pre.classList.remove('fold-mz');fold.dataset.label='折叠';fold.setAttribute('aria-expanded','true')}
  node=n;return true
 }
 update(node)
 return {dom,contentDOM,update,stopEvent:e=>bar.contains(e.target),ignoreMutation:m=>bar.contains(m.target)||m.type==='attributes'&&[dom,pre,contentDOM].includes(m.target)}
}

export function codeKey(view,event,editor){
 if(event.defaultPrevented||event.isComposing||view.composing||event.keyCode===229)return false
 const {state}=view,sel=state.selection,{$from,$to,from,to}=sel
 if(!$from.sameParent($to)||$from.parent.type.name!=='codeBlock')return false
 const k=event.key
 if(event.altKey&&k==='Enter'){event.preventDefault();if(!event.repeat)editor.openStudio?.($from.before());return true}
 const comment=(event.ctrlKey||event.metaKey)&&event.code==='Slash'&&!event.altKey
 if(!comment&&(event.ctrlKey||event.metaKey||event.altKey))return false
 if(!comment&&!['Tab','Enter','Backspace',...Object.keys(pairs),')',']','}'].includes(k))return false
 const text=$from.parent.textContent,start=$from.start(),i=from-start,j=to-start
 const left=text.slice(0,i),right=text.slice(j),a=left.at(-1),b=right[0],line=left.slice(left.lastIndexOf('\n')+1)
 const indent=' '.repeat(localStorage.getItem('mz.codeIndent')==='2'?2:4)
 function edit(lo,hi,value,anchor,head=anchor){
  event.preventDefault()
  const tr=state.tr
  if(value!==null)tr.insertText(value,start+lo,start+hi)
  tr.setSelection(sel.constructor.create(tr.doc,start+anchor,start+head))
  view.dispatch(tr.scrollIntoView());return true
 }
 if(k==='Tab'||comment){
  if(!event.shiftKey&&!comment&&sel.empty){
   const spaces=indent.length-line.replaceAll('\t',indent).length%indent.length
   return edit(i,j,indent.slice(0,spaces),i+spaces)
  }
  const lo=i-line.length
  let hi=text.indexOf('\n',j>i&&text[j-1]==='\n'?j-1:j)
  if(hi<0)hi=text.length
  const rows=text.slice(lo,hi).split('\n'),lang=$from.parent.attrs.language
  const token=['python','py','bash','sh','shell'].includes(lang)?'#':lang==='sql'?'--':'//'
  const remove=rows.some(r=>r.trim())&&rows.every(r=>!r.trim()||r.trimStart().startsWith(token))
  const result=rows.map(r=>{
   if(!comment)return event.shiftKey?r.replace(indent.length===4?/^(?: {1,4}|\t)/:/^(?: {1,2}|\t)/,''):indent+r
   if(!r.trim()&&rows.length>1)return r
   const gap=r.match(/^\s*/)[0]
   return gap+(remove?r.trimStart().slice(token.length).replace(/^ /,''):token+' '+r.trimStart())
  }).join('\n')
  return sel.empty?edit(lo,hi,result,Math.max(lo,i+result.length-hi+lo)):edit(lo,hi,result,lo,lo+result.length)
 }
 if(k==='Backspace')return sel.empty&&pairs[a]&&pairs[a]===b?edit(i-1,i+1,'',i-1):false
 if(k==='Enter'){
  if(event.shiftKey)return false
  if(sel.empty&&!right&&left.endsWith('\n\n'))return false
  const base=line.match(/^\s*/)[0],more=/[({[]\s*$/.test(line)||(['python','py'].includes($from.parent.attrs.language)&&/:\s*$/.test(line))
  const first='\n'+base+(more?indent:'')
  return edit(i,j,first+(more&&pairs[a]&&pairs[a]===b?'\n'+base:''),i+first.length)
 }
 if(!sel.empty&&pairs[k])return edit(i,j,k+text.slice(i,j)+pairs[k],i+1,j+1)
 if(!sel.empty||(line.match(/\\+$/)?.[0].length??0)%2===1)return false
 if(k===b&&Object.values(pairs).includes(k))return edit(i,j,null,i+1)
 if(!pairs[k]||b&&!/[\s)\]}>,;:]/.test(b))return false
 if(pairs[k]===k&&a&&/[\w$]/.test(a))return false
 if(/^(?:[^"'\\]|\\.)*(?:"(?:[^"\\]|\\.)*|'(?:[^'\\]|\\.)*)$/.test(line))return false
 return edit(i,j,k+pairs[k],i+1)
}

