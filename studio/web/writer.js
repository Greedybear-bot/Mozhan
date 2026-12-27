import { createRichEditor } from './editor.js';
import { mountOutline } from './outline.js';
import { mountCover } from './cover.js';

const $ = (id) => document.getElementById(id);
const backupKey = 'article-studio.recovery.v1';
const currentKey = 'article-studio.current-draft.v1';
const autoSaveMs = 120000;
const safeStorage = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch {} },
};
const same = (a, b) => a.title === b.title && a.html === b.html;
const formatted = (v) => new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(new Date(v));
const dateTime = (v) => new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v));
const saveIcon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const blank = () => ({ id: crypto.randomUUID(), title: '', html: '<p></p>', revision: 0, updatedAt: '' });

export function mountWriter({ api, toast, dialog, copy, startOptimize, openPage, refreshDraftCount }) {
  let current = blank();
  let lastSaved = { title: '', html: '<p></p>' };
  let saving = null;
  let recoveryTimer, idleTimer;
  let dirty = false;
  let updating = false;
  let conflict = false;
  let introPending = false;
  let kitStale = false;
  let hasRecovery = false;
  const title = $('draft-title');
  const status = $('draft-status');
  const saveBtn = $('save-draft');
  const editor = createRichEditor({ onUpdate: update, onDialog: inputDialog, onToast: toast });
  mountOutline(editor);
  const page = $('write');
  const paper = page.querySelector('.editor-paper');
  const focusButton = $('writing-focus');
  const kit = $('publishing');
  // Keep the text at the top of the viewport in view when lines reflow.
  function reflow(change) {
    if (paper.scrollTop < 1 || page.hidden) { change(); return; }
    const box = paper.getBoundingClientRect();
    const anchor = editor.view.posAtCoords({ left: box.left + box.width / 2, top: box.top + 16 });
    const offset = () => editor.view.coordsAtPos(anchor.pos).top - paper.getBoundingClientRect().top;
    const before = anchor && offset();
    change();
    if (anchor) paper.scrollTop += offset() - before;
  }
  const setFocusMode = (enabled) => {
    reflow(() => page.classList.toggle('focused-writing', enabled));
    focusButton.setAttribute('aria-pressed', String(enabled));
    focusButton.querySelector('span').textContent = enabled ? '退出专注' : '专注写作';
    focusButton.title = enabled ? '退出专注写作（Esc）' : '专注写作';
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  focusButton.addEventListener('click', () => setFocusMode(!page.classList.contains('focused-writing')));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing && !page.hidden && page.classList.contains('focused-writing')
      && !$('dialog').open && !kit.matches(':popover-open') && !event.defaultPrevented) setFocusMode(false);
  });
  new MutationObserver(() => {
    if (page.hidden && kit.matches(':popover-open')) kit.hidePopover();
  }).observe(page, { attributes: true, attributeFilter: ['hidden'] });
  const sizeKey = 'article-studio.writing-size';
  let size = Number(safeStorage.get(sizeKey)) || 18;
  function setFont(px) {
    size = Math.min(24, Math.max(15, Math.round(px)));
    reflow(() => paper.style.setProperty('--reading-size', size + 'px'));
    $('type-value').textContent = size + ' px';
    $('type-down').disabled = size === 15;
    $('type-up').disabled = size === 24;
    safeStorage.set(sizeKey, String(size));
  }
  $('type-down').onclick = () => setFont(size - 1);
  $('type-up').onclick = () => setFont(size + 1);
  setFont(size);
  // ProseMirror documents are immutable. Reuse HTML until the document changes.
  let savedNode, cachedNode, cachedHTML, countTimer;
  function doc() {
    const node=editor.state.doc;
    if (cachedNode!==node) { cachedHTML=editor.getHTML(); cachedNode=node; }
    return {title:title.value.trim(),html:cachedHTML};
  }
  function changed() {
    if (title.value.trim()!==lastSaved.title) return true;
    return savedNode ? !editor.state.doc.eq(savedNode) : !same(doc(),lastSaved);
  }
  const snapshot = () => ({ ...current, ...doc() });
  const hasText = () => Boolean(title.value.trim() || !editor.isEmpty);
  const hasSaveableContent = () => hasText() || Boolean(current.revision && dirty);

  function setStatus(state, message, icon = 'save') {
    if(status.dataset.state===state && status.lastElementChild?.textContent===message)return;
    status.dataset.state = state;
    status.innerHTML = `${saveIcon(icon)}<span></span>`;
    status.lastElementChild.textContent = message;
  }

  function backup() {
    if(editor.syncCode&&!editor.syncCode())return;
    if (!dirty || !hasSaveableContent()) return;
    hasRecovery = safeStorage.set(backupKey, JSON.stringify({ ...snapshot(), at: Date.now() }));
  }

  function readBackup() {
    try { return JSON.parse(safeStorage.get(backupKey)); } catch { return null; }
  }

  function writeState(next, { recovered = false, previous = null } = {}) {
    updating = true;
    conflict = false;
    clearTimeout(idleTimer);clearTimeout(recoveryTimer);hasRecovery=recovered;
    current = { ...next };queueMicrotask(()=>window.dispatchEvent(new Event("change-mz")));
    title.value = next.title || '';
    editor.commands.setContent(next.html || '<p></p>', { emitUpdate: false });
    // A previous draft must never be reached via undo in a new draft.
    const all=editor.state.plugins,local=all.filter(p=>!p.key.startsWith('history$'));
    if(local.length!==all.length)editor.view.updateState(editor.state.reconfigure({plugins:local}).reconfigure({plugins:all}));
    paper.scrollTop = 0;
    lastSaved = previous ? { title: previous.title, html: previous.html } : doc();
    savedNode=previous ? null : editor.state.doc;
    dirty = recovered;
    if (recovered) setStatus('dirty', '已恢复未保存的修改', 'clock');
    else if (next.updatedAt) setStatus('saved', `已保存 · ${formatted(next.updatedAt)}`, 'check');
    else setStatus('new', '新草稿');
    saveBtn.disabled = !hasText();
    safeStorage.set(currentKey, next.id);
    $('cover-result').hidden = true; $('intro-result').hidden = true; kitStale = false;
    $('writer-result').hidden = true;
    updateCount();
    updating = false;
  }

  function updateCount() {
    clearTimeout(countTimer);
    const text = editor.getText({ blockSeparator: '\n' });
    const count = Array.from(text.replace(/\s/g, '')).length;
    $('doc-stats').textContent = `${count.toLocaleString('zh-CN')} 字`;
  }

  function update() {
    if (updating) return;
    if(editor.state.doc.content.size>8000){
      clearTimeout(countTimer);countTimer=setTimeout(updateCount,140);
    }else updateCount();
    dirty = changed();
    if(!dirty&&hasRecovery){
      const backupCopy=readBackup();
      if(backupCopy?.id===current.id&&backupCopy.revision===current.revision)safeStorage.remove(backupKey);
      hasRecovery=false;
    }
    saveBtn.disabled = Boolean(saving) || !hasSaveableContent();
    if (dirty && !saving && !conflict) setStatus('dirty', current.revision ? '有未保存的修改' : '新草稿 · 未保存', 'clock');
    else if (!dirty && current.updatedAt) setStatus('saved', `已保存 · ${formatted(current.updatedAt)}`, 'check');
    if (dirty && !kitStale) {
      for (const id of ['cover-result', 'intro-result']) if (!$(id).hidden) {
        const note = document.createElement('p'); note.className = 'kit-stale'; note.textContent = '正文有更新，需要时可重新生成。'; $(id).append(note);
      }
      kitStale = true;
    }
    clearTimeout(recoveryTimer);
    recoveryTimer = setTimeout(backup, 250);
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>{if(dirty&&!conflict&&!editor.view.composing)void save()},1600);
  }

  async function save({ manual = false, role = 'save' } = {}) {
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    if (!hasSaveableContent()) { if (manual) toast('先写一点内容，再保存草稿'); return !dirty; }
    if (saving) { await saving; return dirty ? save({ manual, role }) : true; }
    if (!dirty && current.revision) { if (manual) toast('草稿已保存'); return true; }
    if (conflict && role !== 'copy') return false;
    const savingNode=editor.state.doc;
    const data = snapshot();
    const time = manual ? '正在保存草稿' : '正在自动保存';
    setStatus('saving', time, 'clock'); saveBtn.disabled = true;
    let ok = false;
    saving = (async () => {
      try {
        const { draft } = await api(`/api/drafts/${encodeURIComponent(data.id)}`, { method: 'PUT', body: { revision: data.revision, title: data.title, html: data.html } });
        current = draft; window.dispatchEvent(new CustomEvent("saved-mz",{detail:draft}));
        lastSaved = { title: data.title, html: data.html };
        savedNode=savingNode;
        dirty = changed();
        if (dirty) { backup(); setStatus('dirty', '上一版已保存，当前有新修改', 'clock'); }
        else {
          if (readBackup()?.id === data.id) safeStorage.remove(backupKey);
          setStatus('saved', `${manual ? '已保存' : '已自动保存'} · ${formatted(draft.updatedAt)}`, 'check');
        }
        if (manual) toast('草稿已保存在本机');
        refreshDraftCount?.();
        ok = true;
      } catch (err) {
        backup();
        if (err.code === 'draft_conflict') {
          conflict = true;
          setStatus('error', '另一个页面更新了草稿', 'info');
          if (manual) return;
          toast('草稿有版本冲突。可点击保存草稿并另存为副本。');
        } else {
          setStatus('error', hasRecovery ? '文件保存失败，保留了浏览器恢复副本' : '文件保存失败，请暂时保留当前页面', 'info');
          if (manual) toast(err.message || '保存草稿失败，请重试');
        }
      }
    })();
    try { await saving; }
    finally { saving = null; saveBtn.disabled = !hasSaveableContent(); }
    if (manual && conflict && role !== 'copy') requestCopy();
    return ok;
  }

  function requestCopy() {
    dialog({ title: '保存为新草稿', text: '另一个窗口已保存更新。可以把当前内容另存为一份草稿，两个版本都会保留。', confirm: '另存为新草稿', onConfirm: async () => {
      const id = crypto.randomUUID(); current = { ...current, id, revision: 0, updatedAt: '' }; safeStorage.set(currentKey, id);
      conflict = false; dirty = true; backup();
      await save({ manual: true, role: 'copy' });
    } });
  }

  async function openDraft(id, { fromInit = false } = {}) {
    if(editor.leaveCode){editor.leaveCode();if(editor.leaveCode)return false;}
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    if (!fromInit && current.id === id) { openPage('write'); return true; }
    if (!fromInit && dirty && !await save()) { toast('当前草稿还未成功保存。请先保存或另存，再打开其他草稿。'); return false; }
    try {
      const { draft } = await api(`/api/drafts/${encodeURIComponent(id)}`);
      const local = readBackup();
      if (local?.id === id && local.revision === draft.revision && local.at > Date.parse(draft.updatedAt)) writeState({ ...draft, title: local.title, html: local.html }, { recovered: true, previous: draft });
      else if (local?.id === id && local.at > Date.parse(draft.updatedAt) && local.revision !== draft.revision) {
        writeState({ ...blank(), title: local.title, html: local.html }, { recovered: true });
        backup();
        toast('发现另一份更新后的草稿，当前导入恢复副本。可将它另存为新草稿。');
      } else writeState(draft);
      if (!fromInit) { openPage('write'); title.focus(); }
      return true;
    } catch (error) {
      if (!fromInit) toast(error.message);
      return false;
    }
  }

  async function init() {
    const id = safeStorage.get(currentKey);
    if (id && await openDraft(id, { fromInit: true })) return;
    const local = readBackup();
    if (local?.id && (!id || id === local.id) && typeof local.html === 'string') {
      const info = { ...blank(), ...local };
      if (local.revision) { info.id = crypto.randomUUID(); info.revision = 0; info.updatedAt = ''; }
      writeState(info, { recovered: true });
      return;
    }
    writeState(blank());
  }

  async function newDraft() {
    if(editor.leaveCode){editor.leaveCode();if(editor.leaveCode)return false;}
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    if (dirty && !await save()) { if (conflict) requestCopy(); else toast('请先保存当前草稿，再新建文章'); return; }
    writeState(blank()); openPage('write'); title.focus();
  }

  function inputDialog(options) {
    const image = options.type === 'image';
    dialog({ title: image ? '插入图片链接' : '插入链接', text: image ? '可填写公开图片地址。使用本机图片时，直接在正文按 Ctrl+V，或点击工具栏的本地图片。' : '粘贴公开地址。选中文字后可直接为它添加链接。', fields: [
      { id: 'href', label: image ? '图片地址' : '链接地址', value: options.url, placeholder: 'https://…' },
      ...(image || !options.hasSelection && !options.url ? [{ id: 'alt', label: image ? '替代文字' : '显示文字', placeholder: '可选' }] : []),
    ], confirm: '应用', onConfirm: (values) => options.onSave(values.href || '', values.alt || '') });
  }

  async function optimize() {
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    if (editor.getText().trim().length < 10) { toast('先写好正文后再优化，至少需要 10 个字符'); editor.commands.focus(); return; }
    if (dirty && !await save()) { if (conflict) requestCopy(); else toast('请先确认草稿已保存，再开始优化'); return; }
    const source = doc();
    await startOptimize({ editor: source, mode: 'optimize', saveHistory: true }, { page: 'write', draftId: current.id });
  }

  function cover() {
    if (!hasText()) { toast('先填写标题或正文，再生成封面'); title.focus(); return; }
    mountCover($('cover-result'), { title: title.value, body: editor.getText(), onToast: toast });
    kitStale = false;
  }

  async function intro() {
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    if (introPending) return;
    if (editor.getText().trim().length < 10) { toast('正文太短，先补充文章内容再生成简介'); editor.commands.focus(); return; }
    const button = $('make-intro'); const target = $('intro-result');
    const oldHtml = button.innerHTML;
    const draft = current.id;
    const input = doc();
    introPending = true; button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = '正在生成简介…';
    try {
      const { intro: text } = await api('/api/intro', { method: 'POST', body: input });
      if (draft !== current.id) { toast('已切换草稿，可在当前文章重新生成简介'); return; }
      target.innerHTML = '<h2>文章简介</h2><label class="sr-only" for="intro-text">可编辑的文章简介</label><textarea id="intro-text" maxlength="500"></textarea><p>可在这里修改，再复制到发布页。</p><div class="row-actions"><button type="button" class="secondary" data-copy-intro>复制简介</button></div>';
      target.querySelector('textarea').value = text;
      target.querySelector('button').addEventListener('click', () => copy(target.querySelector('textarea').value, '已复制文章简介'));
      if (!same(input, doc())) { const status = document.createElement('p'); status.textContent = '正文有更新，这份简介基于生成时的内容。'; target.append(status); }
      target.hidden = false; kitStale = false; toast('文章简介已生成');
    } catch (error) { toast(error.message || '生成简介失败，请重试'); }
    finally { introPending = false; button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = oldHtml; }
  }

  const modal=$('extract'), picker=$('shots'), go=$('extract-go'), hint=$('shot-state');
  let shots=[], extracting=false, request;
  function refreshShots(){
    $('shot-list').replaceChildren(...shots.map((url,i)=>{
      const b=document.createElement('button'),img=new Image();
      img.src=url; img.alt='截图 '+(i+1);b.title='移除截图';b.append(img,'移除 '+(i+1));
      b.disabled=extracting;b.onclick=()=>{shots.splice(i,1);refreshShots()};return b;
    }));
    go.disabled=extracting||!shots.length;
    $('pick-shots').disabled=extracting;
    go.textContent=extracting?'正在识别…':'一键提取并插入';
  }
  $('extract-open').onclick=()=>modal.showModal();
  $('extract-close').onclick=()=>modal.close();
  modal.onclose=()=>{request?.abort();shots=[];refreshShots();hint.textContent='图片将发送给已配置的模型，结果插入光标处。'};
  $('pick-shots').onclick=()=>picker.click();
  async function addShots(files){
    if(extracting)return;
    const batch=[...files].filter(f=>['image/png','image/jpeg','image/webp'].includes(f.type));
    if(!batch.length||shots.length+batch.length>6||batch.reduce((n,f)=>n+f.size,0)+shots.join('').length*.75>11500000){
      hint.textContent='请选择 PNG、JPEG 或 WebP，最多 6 张，合计不超过 11 MB';return;
    }
    try{
      const data=await Promise.all(batch.map(file=>new Promise((resolve,reject)=>{
        const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);
      })));
      if(!modal.open||extracting)return;
      shots.push(...data);refreshShots();hint.textContent='按截图顺序发送给已配置的模型。请先检查是否包含敏感信息。';
    }catch{hint.textContent='图片读取失败，请重试'}
  }
  picker.onchange=()=>{addShots([...picker.files]);picker.value=''};
  modal.addEventListener('paste',e=>{e.preventDefault();e.stopPropagation();addShots(e.clipboardData.files)});
  go.onclick=async()=>{
    if(extracting||!shots.length)return;
    extracting=true;refreshShots();hint.textContent='正在转录代码和输出，关闭可取消。';
    request=new AbortController();
    const id=current.id, original=editor.state.doc, pos=editor.state.selection.to;
    try{
      const {code,result,language}=await api('/api/extract',{method:'POST',body:{images:shots},signal:request.signal});
      if(!modal.open||request.signal.aborted)return;
      if(id!==current.id||!original.eq(editor.state.doc))throw Error('草稿已变更，请重新提取');
      const nodes=[];
      function block(text,lang){return {type:'codeBlock',attrs:{language:lang},content:[{type:'text',text:text.replaceAll('\r','')}]}}
      if(typeof code==='string'&&code.trim())nodes.push(block(code,/^[a-z0-9+#.-]{1,24}$/i.test(language||'')?language:null));
      if(typeof result==='string'&&result.trim())nodes.push({type:'paragraph',content:[{type:'text',text:'运行结果:'}]},block(result,'plaintext'));
      if(!nodes.length)throw Error('未识别到代码或运行结果，请换一张清晰截图');
      nodes.push({type:'paragraph'});
      if(!editor.chain().insertContentAt(pos,nodes).run())throw Error('插入失败，请把光标放在正文段落');
      modal.close();editor.commands.focus();toast('已插入，请核对代码与输出');void flush();
    }catch(e){if(!request.signal.aborted)hint.textContent=e.message}
    finally{extracting=false;refreshShots()}
  };
  function manualSave() { if (conflict) requestCopy(); else void save({ manual: true }); }
  title.addEventListener('input', update);
  saveBtn.addEventListener('click', manualSave);
  $('new-draft').addEventListener('click', newDraft);
  $('optimize-full').addEventListener('click', optimize);
  $('make-cover').addEventListener('click', cover);
  $('make-intro').addEventListener('click', intro);
  document.addEventListener('keydown', (event) => {
    if (!$('write').hidden && !$('dialog').open && !event.altKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); manualSave(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') {backup();if(dirty&&!conflict)void flush()} });
  window.addEventListener('pagehide', backup);
  setInterval(() => { if (dirty && !conflict) void save(); }, autoSaveMs);
  async function flush() {
    if(editor.syncCode&&!editor.syncCode())return false;
    if (!await editor.waitImages()) return false;
    backup();
    if (!dirty) return true;
    return await save() && !dirty;
  }
  return { editor,doc,init, openDraft, newDraft, flush, manualSave, resetDeleted(id) {
    if (current.id === id) { if (readBackup()?.id === id) safeStorage.remove(backupKey); writeState(blank()); }
  }, get activeId() { return current.id; }, get dirty() { return dirty; }, get modelBusy() { return introPending || extracting; } };
}

export function renderDrafts(data, { onNew, onOpen, onDelete }) {
  const wrap = document.createElement('div');
  wrap.innerHTML = '<header class="page-head drafts-header"><div><p class="kicker"><span>04</span> 写作资料</p><h1>草稿箱</h1><p>原稿在本机保存。打开草稿即可接着编辑。</p></div><button class="secondary" type="button" data-new>新建草稿</button></header><div class="surface profile-section drafts-list"></div>';
  wrap.querySelector('[data-new]').addEventListener('click', onNew);
  const body = wrap.querySelector('.drafts-list');
  if (!data.length) { const message = document.createElement('div'); message.className = 'empty'; message.textContent = '还没有本机草稿。打开「写文章」，开始第一篇。'; body.append(message); }
  for (const draft of data) {
    const item = document.createElement('article'); item.className = 'history-row';
    item.innerHTML = '<div><h3></h3><p class="entry-meta"></p></div><div class="row-actions"><button type="button" class="secondary" data-open>继续编辑</button><button type="button" class="quiet" data-remove>删除</button></div>';
    item.querySelector('h3').textContent = draft.title || '未命名草稿';
    item.querySelector('p').textContent = `上次保存 ${dateTime(draft.updatedAt)}`;
    item.querySelector('[data-open]').addEventListener('click', () => onOpen(draft.id));
    item.querySelector('[data-remove]').addEventListener('click', () => onDelete(draft));
    item.querySelector('[data-open]').dataset.open=draft.id;body.append(item);
  }
  return wrap;
}

