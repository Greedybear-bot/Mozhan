import {upgrade} from './plus.js';
import { demo } from './demo.js';
import { mountWriter, renderDrafts } from './writer.js';
import { esc, renderHistory, renderProfile, renderResult } from './views.js';
import { categories, categoryLabel } from './reader.js';

const $ = (id) => document.getElementById(id);
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const pages = { home:'首页', write: '写文章', optimize: '优化文章', learn: '学习文章', drafts: '草稿箱', profile: '写作档案', history: '处理历史' };
let pendingStudy='';
const contexts = { optimize: {}, learn: {} };
const resultMap = new Map();
let page;
let composer;
let configuration;
let profile;
let draftList = [];
let toastTimer;
let job = null;
let routed = false;
let profileScroll = '';

async function api(path, options = {}) {
  const data = options.body;
  const response = await fetch(path, { method: options.method || 'GET', cache: 'no-store', signal: options.signal,
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}) });
  if (options.onDelta && response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const lines = (buffer + chunk).split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const frame = JSON.parse(line);
        if (frame.error) throw new Error(frame.error);
        if (frame.result) return frame.result;
        if (frame.delta) options.onDelta(frame.delta);
      }
    }
    throw new Error('回答中断，请重试。');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error = new Error(result?.message || `工作台没有返回可读结果（${response.status}）。`);
    error.code = result?.code || 'request'; throw error;
  }
  return result;
}

function toast(message) {
  const node = $('toast'); clearTimeout(toastTimer); node.textContent = message; node.hidden = false;
  toastTimer = setTimeout(() => { node.hidden = true; }, 3600);
}

async function copy(text, message) {
  if (!text?.trim()) return toast('没有可以复制的内容');
  try { await navigator.clipboard.writeText(text); toast(message); return; } catch {}
  const previous = document.activeElement;
  const input = document.createElement('textarea'); input.className = 'clip-helper'; input.value = text; input.setAttribute('readonly', '');
  document.body.append(input); input.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  input.remove(); previous?.focus({ preventScroll: true });
  if (ok) toast(message); else showDialog({ title: '复制内容', text: '浏览器没有开放剪贴板。请手动复制下方内容。', content: (() => { const el = document.createElement('div'); el.className = 'markdown-copy'; const box = document.createElement('textarea'); box.value = text; box.readOnly = true; box.setAttribute('aria-label', '待复制的内容'); el.append(box); return el; })() });
}

function showDialog({ title, text, fields, confirm, onConfirm, content, danger = false }) {
  const frame = $('dialog'); const pane = $('dialog-body');
  if (frame.open) frame.close();
  const returnFocus = document.activeElement;
  pane.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="quiet icon-only" aria-label="关闭">${icon('close')}</button></div>`;
  pane.querySelector('button').addEventListener('click', () => frame.close());
  if (text) { const line = document.createElement('p'); line.textContent = text; pane.append(line); }
  if (content) pane.append(content);
  if (confirm) {
    const form = document.createElement('form'); form.noValidate = true;
    for (const field of fields || []) {
      const group = document.createElement('div'); group.className = 'field';
      const label = document.createElement('label'); label.textContent = field.label; label.htmlFor = `dialog-${field.id}`;
      const input = document.createElement('input'); input.id = label.htmlFor; input.name = field.id; input.value = field.value || ''; input.placeholder = field.placeholder || ''; input.maxLength = 2400; input.spellcheck = false;
      group.append(label, input); form.append(group);
    }
    const error = document.createElement('div'); error.className = 'notice error'; error.setAttribute('role', 'alert'); error.hidden = true; form.append(error);
    const actions = document.createElement('div'); actions.className = 'row-actions';
    actions.innerHTML = `<button type="submit" class="${danger ? 'danger' : 'primary'}">${esc(confirm)}</button><button type="button" class="quiet">取消</button>`;
    actions.lastElementChild.addEventListener('click', () => frame.close()); form.append(actions);
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); error.hidden = true; actions.firstElementChild.disabled = true;
      try {
        const result = await onConfirm?.(Object.fromEntries(new FormData(form)));
        if (typeof result === 'string' && result) { error.textContent = result; error.hidden = false; }
        else frame.close();
      } catch (failure) { error.textContent = failure.message || '操作没有完成，请重试。'; error.hidden = false; }
      finally { actions.firstElementChild.disabled = false; }
    });
    pane.append(form);
  }
  frame.addEventListener('close', () => { if (returnFocus?.isConnected && !document.activeElement?.closest('#rich-editor')) returnFocus.focus({ preventScroll: true }); }, { once: true });
  frame.showModal(); (pane.querySelector('input,textarea') || pane.querySelector('button')).focus();
}

function formValues() {
  return { kind: $('use-link').getAttribute('aria-pressed') === 'true' ? 'link' : 'paste', url: $('article-url').value,
    title: $('article-title').value, markdown: $('article-markdown').value, source: $('article-source').value, saveHistory: $('save-history').checked };
}

function inputKind(kind, focus = false) {
  for (const b of document.querySelectorAll('[data-input-kind]')) b.setAttribute('aria-pressed', String(kind === b.dataset.inputKind));
  $('link-fields').hidden = kind !== 'link'; $('paste-fields').hidden = kind !== 'paste';
  if (focus) $(kind === 'link' ? 'article-url' : 'article-markdown').focus();
}

function setCompose(mode) {
  if (composer !== mode) {
    if (composer) contexts[composer] = formValues();
    composer = mode;
    const ctx = contexts[mode];
    $('article-url').value = ctx.url || ''; $('article-title').value = ctx.title || ''; $('article-markdown').value = ctx.markdown || ''; $('article-source').value = ctx.source || '';
    $('save-history').checked = ctx.saveHistory !== false; inputKind(ctx.kind || 'link');
  }
  $('study-options').hidden=mode!=='learn';
  $('direction-label').textContent=mode==='learn'?'希望学到什么，今后如何优化？（可选）':'优化要求（可选）';
  $('direction').placeholder=mode==='learn'?'例如，学习怎样用例子解释难点，保留我的口语风格':'例如，精简开头，按步骤讲解，保留代码原样';
  $('direction').value=localStorage.getItem('mz.direction.'+mode)||'';
  $('direction').oninput=()=>localStorage.setItem('mz.direction.'+mode,$('direction').value);
  const learn = mode === 'learn';
  $('page-kicker').innerHTML = `<span>${learn ? '03' : '02'}</span> ${learn ? '样文阅读' : '原稿编辑'}`;
  $('page-title').textContent = learn ? '从好文章里学写法' : '把原文讲得更清楚';
  $('page-subtitle').textContent = learn ? '选择学习方向，把适合你的写法保存到写作档案。' : '保留你的语气和事实，理顺段落、拆开难懂的长段，按需加上图表。';
  $('input-heading').textContent = learn ? '输入参考文章' : '输入原文';
  $('run-btn').firstElementChild.textContent = pages[mode];
  $('run-note').lastElementChild.textContent = learn ? '保存可复用的写法和证据片段。分析时正文会发送至已配置的模型服务。' : '只生成草稿。处理时正文会发送至已配置的模型服务。';
  $('standard-label').textContent = learn ? '原文批注' : '优化依据';
  $('standard-title').textContent = learn ? '定向学习' : '写作偏好';
  $('standard-desc').textContent = learn ? '选择学习方向，结合原句提炼可用于今后优化的写作建议。' : '从样文中提炼讲解顺序、对照表和操作验证的写法。你的原文始终优先。';
  $('standard-stats').hidden = learn; $('standard-legend').hidden = !learn;
  $('standard-legend').innerHTML = `<div class="legend">${categories.map((cat) => `<span class="cat" data-category="${cat}">${categoryLabel(cat)}</span>`).join('')}</div>`;
  $('example').hidden = learn || resultMap.has(mode);
  $('job-error').hidden = true;
  updateJobUi();
  if (resultMap.has(mode) && job?.page !== mode) showResult(resultMap.get(mode), mode, false); else $('result').hidden = true;
}

function normalizePage(name) { return Object.hasOwn(pages, name) ? name : 'write'; }
function go(name, { focus = false } = {}) {
  const next = normalizePage(name);
  if (location.hash !== `#${next}`) history.pushState(null, '', `#${next}`);
  openPage(next, { focus });
}

function openPage(name, { focus = false } = {}) {
  if(writer?.editor?.leaveCode&&name!=='write'){writer.editor.leaveCode();if(writer.editor.leaveCode)return}
  const next = normalizePage(name); const changed = next !== page;
  page = next;
  for (const key of ['home','write', 'drafts', 'profile', 'history']) $(key).hidden = next !== key;
  $('compose').hidden = !['optimize', 'learn'].includes(next);
  for (const button of document.querySelectorAll('[data-page]')) {
    if (button.dataset.page === next) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  $('crumb-page').textContent = pages[next];
  if (next === 'optimize' || next === 'learn') setCompose(next);
  else if (next === 'profile') void refreshProfile();
  else if (next === 'history') void refreshHistory();
  else if (next === 'drafts') void refreshDrafts(true);
  else if (next === 'write' && resultMap.has('write') && resultMap.get('write').draftId === writer.activeId && job?.page !== 'write') showResult(resultMap.get('write'), 'write', false);
  window.dispatchEvent(new CustomEvent('page-mz',{detail:next}));
  if (changed) window.scrollTo({ top: 0, behavior: 'instant' });
  if (focus) { const heading = $([ 'optimize', 'learn' ].includes(next) ? 'compose' : next).querySelector('h1'); if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); } }
}

const stages = {
  source: ['读取正文', '保留标题、代码、图表与引用。'], model: ['正在处理文章', '长文处理需要一些时间。'],
  review: ['正在核对结果', '检查原有事实和标记位置。'], save: ['正在保存结果', '将结果放进本机档案。'],
};

function updateJobUi() {
  $('run-btn').disabled = Boolean(job); $('optimize-full').disabled = Boolean(job);
  const writerRun = job?.page === 'write';
  const composeRun = job && ['optimize', 'learn'].includes(job.page) && job.page === composer;
  for (const [visible, panel, step, hint, button] of [[writerRun, 'writer-progress', 'writer-step', 'writer-hint', 'writer-cancel'], [composeRun, 'job-status', 'job-step', 'job-hint', 'cancel-job']]) {
    $(panel).hidden = !visible;
    if (visible) {
      const text = stages[job.stage] || stages.source;
      $(step).textContent = job.cancelling ? '正在取消' : text[0];
      $(hint).textContent = job.cancelling ? '' : text[1];
      $(button).disabled = job.cancelling || !job.id || job.stage === 'save';
    }
  }
}

function errorTarget(target) { return target === 'write' ? $('writer-error') : $('job-error'); }
function showError(target, error) {
  if (!(target === page || target === composer && !['write', 'drafts', 'profile', 'history'].includes(page))) return toast(error.message);
  const notice = errorTarget(target); notice.replaceChildren();
  const text = document.createElement('p'); text.textContent = error.message || '文章没有处理完成，请重试。'; notice.append(text);
  if (target !== 'write' && /^source_|article_url_required/.test(error.code || '')) {
    const paste = document.createElement('button'); paste.className = 'secondary'; paste.type = 'button'; paste.textContent = '粘贴正文继续';
    paste.addEventListener('click', () => { if (!$('article-source').value) $('article-source').value = $('article-url').value; inputKind('paste', true); notice.hidden = true; });
    notice.append(paste);
  }
  notice.hidden = false;
}

function showResult(result, target, focus = false) {
  const elemental = target === 'write' ? $('writer-result') : $('result');
  if (target !== 'write') $('example').hidden = true;
  elemental.replaceChildren(renderResult(result, { copy, toast, goProfile: () => go('profile') })); elemental.hidden = false;
  if (focus) { elemental.scrollIntoView({ block: 'start' }); elemental.querySelector('h2')?.focus({ preventScroll: true }); }
}

function restorePrevious(target) {
  const old = resultMap.get(target);
  if (old && page === target && (page !== 'write' || old.draftId === writer.activeId)) showResult(old, target, false);
}

function setSession(next) { try { if (next) sessionStorage.setItem('article-studio.active-job', JSON.stringify(next)); else sessionStorage.removeItem('article-studio.active-job'); } catch {} }

async function startJob(payload, context) {
  if (job) { toast('已有一篇文章在处理，可以先等它完成'); return; }
  if(context.page==='learn'){
    payload.focusAreas=[...document.querySelectorAll('#study-list input:checked')].map(x=>x.value);
    if(!payload.focusAreas.length){toast('请至少选择一个学习方向');$('study-list').querySelector('input').focus();return}
  }
  payload.direction=context.page==='write'?'':$('direction').value.trim();
  errorTarget(context.page).hidden = true;
  job = { ...context, stage: 'source' }; updateJobUi();
  $(context.page === 'write' ? 'writer-result' : 'result').hidden = true;
  try {
    payload.persona=window.mzPersona?.();
    const created = await api('/api/jobs', { method: 'POST', body: payload });
    if(context.page==='learn'){pendingStudy='';$('input-heading').textContent='输入参考文章'}
    Object.assign(job, { id: created.id, stage: created.stage });
    setSession(job); updateJobUi();
    await watch(job);
  } catch (error) { const target = job?.page || context.page; job = null; setSession(null); updateJobUi(); restorePrevious(target); showError(target, error); }
}

async function watch(active) {
  let failures = 0;
  const show = (current) => page === current.page && (page !== 'write' || writer.activeId === current.draftId);
  while (job === active) {
    let info;
    try { info = await api(`/api/jobs/${encodeURIComponent(active.id)}?wait=${encodeURIComponent(active.stage || "")}`); failures = 0; }
    catch (error) {
      if (++failures <= 3 && error.code !== 'missing_job') { await new Promise((resolve) => setTimeout(resolve, 1200)); continue; }
      job = null; setSession(null); updateJobUi(); restorePrevious(active.page); showError(active.page, error); return;
    }
    if (info.state === 'running') { active.stage = info.stage; updateJobUi(); continue; }
    job = null; setSession(null); updateJobUi();
    if (info.state === 'done') {
      const result = { ...info.result, draftId: active.draftId };
      resultMap.set(active.page, result);
      if (show(active)) showResult(result, active.page, true);
      else toast(result.mode === 'learn' ? '文章学习已完成' : '优化草稿已生成，可在处理历史打开');
      if (result.mode === 'learn') void refreshProfile(false);
    } else {
      restorePrevious(active.page);
      if (info.state === 'cancelled') toast('已取消处理');
      else showError(active.page, info.error || { message: '文章处理没有完成' });
    }
    return;
  }
}

async function cancelJob() {
  const active = job;
  if (!active?.id || active.cancelling) return;
  active.cancelling = true; updateJobUi();
  try { await api(`/api/jobs/${encodeURIComponent(active.id)}`, { method: 'DELETE' }); }
  catch (error) { if (job === active) { active.cancelling = false; updateJobUi(); toast(error.message); } }
}

async function refreshProfile(render = page === 'profile') {
  try {
    profile = await api('/api/profile');
    $('seed-count').textContent = profile.baseline.sources.length;
    $('profile-pill-label').textContent = '写作档案';
    const enabled = profile.learning.reduce((n, source) => n + (source.enabled ? source.rules.filter((rule) => rule.enabled).length : 0), 0);
    $('learning-count').textContent = enabled; $('nav-count').textContent = enabled; $('nav-count').hidden = !enabled;
    if (render && page === 'profile') {
      const opened = new Set([...$('profile').querySelectorAll('details[open]')].map((el) => el.dataset.sourceId || 'samples'));
      $('profile').replaceChildren(renderProfile(profile, { onChange: changeProfile, confirmRemove: removeLearning }));
      for (const el of $('profile').querySelectorAll('details')) if (opened.has(el.dataset.sourceId || 'samples') || (profileScroll && el.dataset.sourceId === profileScroll)) {
        el.open = true;
        if (profileScroll === el.dataset.sourceId) el.scrollIntoView({ block: 'center' });
      }
      profileScroll = '';
    }
  } catch (error) { if (render) $('profile').innerHTML = `<p class="notice error">${esc(error.message)}</p>`; }
}

async function changeProfile(id, data) {
  try { await api(`/api/learning/${encodeURIComponent(id)}`, { method: 'PATCH', body: data }); toast(data.action === 'remove' ? '已删除学习档案' : '建议设置已保存'); }
  catch (error) { toast(error.message); }
  await refreshProfile();
}

function removeLearning(entry) { showDialog({ title: '删除学习档案', text: `移除「${entry.title}」的学习建议。已经生成的文章不会改变。`, confirm: '删除档案', danger: true, onConfirm: () => changeProfile(entry.id, { action: 'remove' }) }); }
function goProfile(sourceId) { profileScroll = sourceId || ''; go('profile'); }

async function refreshHistory() {
  try {
    const { history } = await api('/api/history');
    if (page !== 'history') return;
    $('history').replaceChildren(renderHistory(history, { onOpen: restoreResult, onRemove: (item) => deleteHistory(item), onClear: () => deleteHistory(), goProfile }));
  } catch (error) { if (page === 'history') $('history').innerHTML = `<p class="notice error">${esc(error.message)}</p>`; }
}

async function restoreResult(id) {
  try {
    const record = await api(`/api/history/${encodeURIComponent(id)}`);
    if (!record.result) return goProfile(record.sourceId);
    resultMap.set('optimize', record.result); go('optimize'); showResult(record.result, 'optimize', true);
  } catch (error) { toast(error.message); }
}

function deleteHistory(entry) {
  showDialog({ title: entry ? '删除这条历史记录' : '清空处理历史', text: '此操作会移除相应的处理结果。草稿箱和写作档案会保留。', confirm: entry ? '删除记录' : '清空历史', danger: true, onConfirm: async () => {
    await api(entry ? `/api/history/${encodeURIComponent(entry.id)}` : '/api/history', { method: 'DELETE' }); await refreshHistory(); toast('处理历史已更新');
  } });
}

async function refreshDrafts(render = page === 'drafts') {
  try {
    ({ drafts: draftList } = await api('/api/drafts'));
    $('draft-count').textContent = draftList.length; $('draft-count').hidden = !draftList.length;
    if (render && page === 'drafts') $('drafts').replaceChildren(renderDrafts(draftList, { onNew: () => writer.newDraft(), onOpen: (id) => writer.openDraft(id), onDelete: removeDraft }));
  } catch (error) { if (render && page === 'drafts') $('drafts').innerHTML = `<p class="notice error">${esc(error.message)}</p>`; }
}

function removeDraft(entry) {
  const editing = writer.activeId === entry.id && writer.dirty;
  showDialog({ title: '删除草稿', text: `从草稿箱删除「${entry.title || '未命名草稿'}」。${editing ? '当前未保存的修改也会删除。' : ''}已生成的优化稿仍可在处理历史中查看。`, confirm: '删除草稿', danger: true, onConfirm: async () => {
    await api(`/api/drafts/${encodeURIComponent(entry.id)}`, { method: 'DELETE', body: { revision: entry.revision } });
    writer.resetDeleted(entry.id); await refreshDrafts(); toast('草稿已删除');
  } });
}

async function modelStatus() {
  try {
    configuration = await api('/api/status');
    const box = $('engine-status'); box.classList.toggle('ready', configuration.connected); box.classList.toggle('offline', !configuration.connected);
    box.lastElementChild.textContent = configuration.connected ? '模型已配置' : '待配置模型';
    box.title = configuration.connected ? `${configuration.model} · ${configuration.provider}` : '写作、草稿和封面可离线使用';
  } catch { $('engine-status').lastElementChild.textContent = '工作台暂未连接'; }
}

function help() {
  const content = document.createElement('div');
  content.innerHTML = `<p><strong>模型服务</strong> ${configuration?.connected ? `${esc(configuration.model)} · ${esc(configuration.provider)}` : '待配置。可先写作、保存草稿和做封面。'}</p><p><strong>浏览器侧栏</strong> 用安装包中的「打开浏览器扩展管理」载入扩展。然后在浏览器工具栏点击「CSDN 文章工作台」，填入本机配对码，即可导入当前打开的公开文章。</p><p><strong>档案目录</strong> ${esc(configuration?.statePath || '启动后显示路径')}</p><div class="row-actions"><button type="button" class="secondary">复制浏览器配对码</button></div><p class="pair-key" hidden></p>`;
  content.querySelector('button').addEventListener('click', async () => {
    try { const { code } = await api('/api/bridge'); if (!code) return toast('没有生成配对码，请检查工作台是否能写入档案'); const panel = content.querySelector('.pair-key'); panel.textContent = code; panel.hidden = false; await copy(code, '已复制本机配对码'); }
    catch (error) { toast(error.message); }
  });
  showDialog({ title: '浏览器侧栏与设置', content });
}

const writer = mountWriter({ api, toast, dialog: showDialog, copy, startOptimize: startJob, openPage: go, refreshDraftCount: () => refreshDrafts(false) });
const desktop = typeof window.chrome?.webview?.postMessage === 'function' ? window.chrome.webview : null;

if (desktop) document.documentElement.dataset.desktop = 'true';

for (const button of document.querySelectorAll('[data-page],[data-goto]')) button.addEventListener('click', () => go(button.dataset.page || button.dataset.goto, { focus: true }));
for (const button of document.querySelectorAll('[data-input-kind]')) button.addEventListener('click', () => inputKind(button.dataset.inputKind, true));
document.querySelector('.skip').addEventListener('click', (event) => { event.preventDefault(); $('main').focus(); });
$('help-btn').addEventListener('click', help);
$('cancel-job').addEventListener('click', cancelJob);
$('writer-cancel').addEventListener('click', cancelJob);
$('paste-link').addEventListener('click', async () => { try { $('article-url').value = (await navigator.clipboard.readText()).trim(); $('article-url').focus(); } catch { toast('请用 Ctrl+V 将链接粘贴到输入框'); $('article-url').focus(); } });
$('demo-btn').addEventListener('click', () => { $('article-title').value = demo.title; $('article-markdown').value = demo.markdown; $('article-source').value = ''; $('save-history').checked = false; inputKind('paste', true); });
$('article-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const info = formValues();
  if(composer==='learn'&&pendingStudy&&!((info.kind==='link'?info.url:info.markdown)||'').trim()){void startJob({importId:pendingStudy,mode:'learn',saveHistory:info.saveHistory},{page:'learn'});return}
  const mode = composer || 'optimize';
  const input = info.kind === 'link' ? { url: info.url.trim() } : { url: info.source.trim(), title: info.title.trim(), markdown: info.markdown.trim() };
  if (info.kind === 'link' && !input.url || info.kind === 'paste' && !input.markdown) {
    showError(mode, { message: info.kind === 'link' ? '请先输入文章链接。' : '请先粘贴文章正文。' });
    $(info.kind === 'link' ? 'article-url' : 'article-markdown').focus(); return;
  }
  void startJob({ ...input, mode, saveHistory: info.saveHistory }, { page: mode });
});

function route() {
  const [target, query] = location.hash.slice(1).split('?');
  const next = normalizePage(target);
  openPage(next);
  const imported = new URLSearchParams(query || '').get('import');
  if (imported && ['optimize', 'learn'].includes(next)) {
    history.replaceState(null, '', `#${next}`);
    if(next==='learn'){pendingStudy=imported;$('input-heading').textContent='已导入文章，选择下方学习方向';return}
    void startJob({ importId: imported, mode: next, saveHistory: true }, { page: next });
  }
}
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);
void modelStatus(); void refreshProfile(false); void refreshDrafts(false);
await writer.init();
upgrade({writer,api,toast,go,refreshDrafts});
if(desktop && (!location.hash||location.hash==='#write') && localStorage.getItem('mz.start')!=='write')history.replaceState(null,'','#home');
try {
  const previous = JSON.parse(sessionStorage.getItem('article-studio.active-job'));
  if (previous?.id && Object.hasOwn(pages, previous.page)) { job = previous; updateJobUi(); void watch(job); }
} catch {}
route();

if (desktop) {
  const desktopCommands = {
    newDraft: () => writer.newDraft(),
    saveDraft: () => { if (page !== 'write') go('write', { focus: true }); writer.manualSave(); },
    settings: () => { if (!$('dialog').open) help(); },
    navigate: (pageName) => { if (Object.hasOwn(pages, pageName)) go(pageName, { focus: true }); },
  };
  document.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat || $('dialog').open) return;
    const pagesByKey = { '1': 'write', '2': 'optimize', '3': 'learn', '4': 'profile' };
    const key = event.key.toLowerCase();
    if (event.shiftKey && key === 'o') desktopCommands.navigate('drafts');
    else if (!event.shiftKey && key === 'n') void desktopCommands.newDraft();
    else if (!event.shiftKey && Object.hasOwn(pagesByKey, key)) desktopCommands.navigate(pagesByKey[key]);
    else if (!event.shiftKey && key === 's' && page !== 'write') desktopCommands.saveDraft();
    else return;
    event.preventDefault();
  });
  desktop.addEventListener('message', async (event) => {
    const message = event.data;
    if (!message || message.type !== 'studio-command') return;
    if (message.command === 'flushDraft' && typeof message.request === 'string') {
      let saved = false;
      try { saved = await writer.flush(); } catch {}
      desktop.postMessage({ type: 'studio-flush-result', request: message.request, saved, busy: Boolean(job || writer.modelBusy) });
      return;
    }
    if(writer.editor.leaveCode&&message.command!=='saveDraft'){
      writer.editor.leaveCode();if(writer.editor.leaveCode)return
    }
    if (Object.hasOwn(desktopCommands, message.command)) void desktopCommands[message.command](message.page);
  });
  desktop.postMessage({ type: 'studio-window-ready', protocol: 1 });
}

;(()=>{
const $=s=>document.querySelector(s),page=$('#write'),paper=$('.editor-paper'),title=$('#draft-title'),ed=$('#rich-editor');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const prefs='article-studio.stars.v1';
let mode=7,ctx,pitch=0,settings={cinema:true,switchType:1,variation:66,blend:39,shade:60,theme:true,motion:!reduced.matches,keyfx:!reduced.matches,keyaudio:true,strength:68,volume:26};
try{Object.assign(settings,JSON.parse(localStorage.getItem(prefs)||'{}'))}catch{}
$('.action-gap').insertAdjacentHTML('afterend','<button class="quiet" type="button" id="stellarToggle" popovertarget="stellarSettings">✦ 星空</button>');
document.body.insertAdjacentHTML('beforeend','<div popover id="stellarSettings"><strong>星际夜航 · 典藏版</strong><label>启用星空皮肤<input type="checkbox" id="theme"></label><label>七彩流星雨与星轨<input type="checkbox" id="motion"></label><label>动效强度<input type="range" min="5" max="100" id="strength"></label><label>星座打字特效<input type="checkbox" id="keyfx"></label><label>星弦按键音<input type="checkbox" id="keyaudio"></label><label>音量<input type="range" id="volume"></label></div>');
title.insertAdjacentHTML('beforebegin','<div class="stellar-hero"><div class="stellar-tag">✦　星际夜航　 /　 VIII</div></div>');
const hero=$('.stellar-hero');hero.append(title);
hero.insertAdjacentHTML('beforeend',"<div class=\"hOnly\" id=\"cosmos\" aria-hidden=\"true\"><img id=\"cosSky\" alt=\"\"><img id=\"cosPlanet\" alt=\"\"><img id=\"cosLand\" alt=\"\"><canvas id=\"lights\"></canvas></div>\n<button class=\"hOnly\" id=\"viewStar\" type=\"button\" aria-haspopup=\"dialog\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"8\"/><ellipse cx=\"12\" cy=\"12\" rx=\"12\" ry=\"3\" transform=\"rotate(-25 12 12)\"/></svg>观星</button>\n");
$('.sidebar').insertAdjacentHTML('beforeend',"<div id=\"astro\" class=\"hOnly\" aria-hidden=\"true\"><img class=\"astrosky\" alt=\"\"><svg class=\"scope\" viewBox=\"0 0 220 288\" xmlns=\"http://www.w3.org/2000/svg\">\n<path d=\"M0 110L22 102L65 140L92 135L125 147L167 117L180 128L220 91V288H0Z\" fill=\"#4a508c\"/><path d=\"M0 144L44 128L74 150L96 142L135 166L174 138L220 120V288H0Z\" fill=\"#252e64\"/>\n<path d=\"M0 158L61 130L133 140L166 163L220 184V288H0Z\" fill=\"#09112c\"/>\n<g transform=\"translate(81 114)\"><path d=\"M-33 25V-1a33 33 0 0 1 66 0V28Z\" fill=\"#111835\" stroke=\"#a8b1ed\" stroke-width=\".9\"/><path d=\"M-33 -1Q-19 -48 18 -29Q-18 -41 -24 0Z\" fill=\"#b6b2ec\"/><path d=\"M-19 0Q-15 -31 0 -34M18 0Q16 -28 1 -34\" stroke=\"#54598a\" stroke-width=\".9\" fill=\"none\"/>\n<path d=\"M-3 -33L13 -31L29 -12L20 -4L1 -23Z\" fill=\"#050b1d\"/>\n<g transform=\"rotate(-32)\"><rect x=\"18\" y=\"-18\" width=\"34\" height=\"9\" fill=\"#0b1328\" stroke=\"#989ad1\" stroke-width=\".8\"/><rect x=\"45\" y=\"-20\" width=\"12\" height=\"13\" fill=\"#171e3d\"/><rect x=\"56\" y=\"-20\" width=\"2\" height=\"13\" fill=\"#f2d9ff\"/></g>\n<path d=\"M-36 0H36V4H-36Z\" fill=\"#081028\"/><path d=\"M-27 11H-21M-15 11H-9M-3 11H3M9 11H15M21 11H27\" stroke=\"#ffda95\" stroke-width=\"4\"/>\n<path d=\"M-45 21H45V29H-45Z\" fill=\"#070d24\"/></g>\n<g stroke=\"#c7d9ff\" stroke-width=\".7\" fill=\"none\"><path d=\"M124 72L204 20\" opacity=\".48\"/><path d=\"M152 47L162 47M157 42V52M37 68h8m-4 -4v8\"/></g></svg></div>\n");
$('#outline-panel').insertAdjacentHTML('beforeend',"<div class=\"hOnly\" id=\"orbit\"><svg viewBox=\"0 0 190 158\" aria-hidden=\"true\">\n<defs><radialGradient id=\"helio\"><stop stop-color=\"#fff\"/><stop offset=\".18\" stop-color=\"#ffeaca\"/><stop offset=\".35\" stop-color=\"#ffc681\" stop-opacity=\".55\"/><stop offset=\"1\" stop-color=\"#ffc17e\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"orbGlow\" cx=\"25%\" cy=\"22%\"><stop stop-color=\"#fff\"/><stop offset=\".32\" stop-color=\"#a6ddff\"/><stop offset=\"1\" stop-color=\"#433986\"/></radialGradient></defs>\n<g transform=\"translate(95 78) rotate(-23)\">\n<circle r=\"72\" stroke=\"#969ad65c\" stroke-dasharray=\"1 6\" fill=\"none\"/><circle r=\"65\" stroke=\"#7882c530\" fill=\"none\"/>\n<path d=\"M-92 0H92M0 -72V72\" stroke=\"#879adb50\" stroke-dasharray=\"2 4\"/>\n<g fill=\"none\" stroke-width=\"1\"><ellipse rx=\"86\" ry=\"42\" stroke=\"#969ad696\"/><ellipse rx=\"59\" ry=\"29\" stroke=\"#88bbff84\"/><ellipse rx=\"33\" ry=\"16\" stroke=\"#c5bcff66\"/></g>\n<circle r=\"25\" fill=\"url(#helio)\"/><circle r=\"6\" fill=\"#ffedce\"/>\n<circle class=\"moon\" r=\"3\" fill=\"#ffe5d2\" cx=\"23\" cy=\"11\"/><circle class=\"moon\" r=\"8\" fill=\"url(#orbGlow)\" cx=\"-53\" cy=\"12\"/><circle class=\"moon\" r=\"5\" fill=\"url(#orbGlow)\" cx=\"70\" cy=\"-24\"/>\n</g></svg><small>阅读进度　<b id=\"readout\">0%</b></small></div>\n");
document.body.insertAdjacentHTML('beforeend',"<dialog id=\"skyView\" aria-label=\"星际夜航全景\"><div class=\"stTitle\">星际夜航<small>ORBITAL NIGHT　/　VIII</small></div><button id=\"meteor\" type=\"button\">✦　流星雨</button><button id=\"exitStars\" type=\"button\" autofocus>×　返回写作</button></dialog>\n");
function scene(){
let c=$('#skinSide'),g=c.getContext('2d'),w=c.width=440,h=c.height=1700,seed=31,r=()=> (seed=seed*16807%2147483647)/2147483647;
function dot(x,y,a,col){g.fillStyle=col;g.beginPath();g.arc(x,y,a,0,7);g.fill()}
function grad(y,end,a,b){let f=g.createLinearGradient(0,y,0,end);f.addColorStop(0,a);f.addColorStop(1,b);return f}
g.fillStyle=grad(0,h,...[['#edf4ed','#adcfc4'],['#161c37','#24285a'],['#fff2ef','#ffbdc8']][mode]);g.fillRect(0,0,w,h);
if(mode===1){
for(let i=0;i<360;i++)dot(r()*w,740+r()*960,r()*2,'#d5e7ff99');
g.save();g.translate(230,1200);g.rotate(-.42);g.shadowBlur=70;g.shadowColor='#919bff';dot(0,0,136,grad(-130,120,'#d6f4ff','#6542ba'));g.shadowBlur=0;
for(let j=0;j<16;j++){g.beginPath();g.ellipse(0,0,275+j*4,43+j,0,0,Math.PI);g.strokeStyle=j%2?'#bad6ffbb':'#917dff88';g.lineWidth=3;g.stroke()}g.restore();dot(79,977,21,'#aacaff');dot(380,1400,9,'#eeeaff')
}else{dot(mode?145:295,1060,mode?93:69,mode?'#fff9db':'#e87f5e');}
for(let j=0;j<5;j++){
let y=1190+105*j;g.beginPath();g.moveTo(0,h);let noise=0;
for(let x=0;x<=w;x++){noise=.96*noise+(r()-.5)*7;g.lineTo(x,y+Math.sin(x/107+j*3.8)*92+Math.sin(x/38+j)*17+noise)}
g.lineTo(w,h);g.fillStyle=grad(y-100,y+180,[['#83aba5','#62928b','#427b73','#286059','#143c38'],['#645baa','#403579','#363465','#232546','#101429'],['#efadab','#da888f','#bf667c','#994663','#692842']][mode][j],j===4?['#153e39','#101429','#692842'][mode]:['#d3e4db','#33325c','#ffe2d9'][mode]);g.fill()}
if(mode===2){
function branch(x,y,len,ang){let X=x+Math.cos(ang)*len,Y=y+Math.sin(ang)*len;g.strokeStyle='#74374c';g.lineWidth=len*.075;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke();if(len>32){branch(X,Y,len*.74,ang+r()*.8);branch(X,Y,len*.7,ang-r()*.75)}else for(let k=0;k<18;k++)dot(X+(r()-.5)*84,Y+(r()-.5)*70,3+r()*8,['#ff9fb3','#fff4ed','#ffcad7','#ee729b'][k%4])}
branch(460,1210,111,-2.42);for(let j=0;j<40;j++)dot(r()*440,900+r()*570,2+r()*5,'#fff0efaa')
}
if(!mode){for(let j=0;j<7;j++){let x=48+r()*157,y=1013+r()*85;g.strokeStyle='#335651';g.lineWidth=2;g.beginPath();g.moveTo(x-14,y-5);g.quadraticCurveTo(x-6,y-6,x,y);g.quadraticCurveTo(x+3,y-8,x+11,y-9);g.stroke()}
for(let i=0;i<180;i++){let x=r()*440,y=1480+Math.cos(x/84)*94+r()*170;g.fillStyle='#205046';for(let k=0;k<6;k++){g.beginPath();g.moveTo(x,y+k*7);g.lineTo(x-4-k*2,y+17+k*7);g.lineTo(x+4+k*2,y+17+k*7);g.fill()}}}
}
function paint(i){
 const c=$('#skinCover'),g=c.getContext('2d'),W=c.width=2000,H=c.height=400;
 let n=2731;const rand=()=>((n=n*16807%2147483647)/2147483647);
 const rect=(x,y,w,h,f)=>{g.fillStyle=f;g.fillRect(x,y,w,h)};
 function path(d,f,s,l=1){let p=new Path2D(d);if(f){g.fillStyle=f;g.fill(p)}if(s){g.lineWidth=l;g.strokeStyle=s;g.stroke(p)}}
 function circle(x,y,r,f){g.beginPath();g.arc(x,y,r,0,7);g.fillStyle=f;g.fill()}
 function linear(x,y,a,b,...colors){let f=g.createLinearGradient(x,y,a,b);colors.forEach((color,k)=>f.addColorStop(k/(colors.length-1),color));return f}
 const v=(y,h,...s)=>linear(0,y,0,h,...s)
 function glow(x,y,r,f){let p=g.createRadialGradient(x,y,0,x,y,r);p.addColorStop(0,f);p.addColorStop(1,'transparent');circle(x,y,r,p)}
 function line(x,y,a,b,s,l=1){path('M'+x+' '+y+'L'+a+' '+b,null,s,l)}
 if(i===3){
 rect(0,0,W,H,v(0,260,'#75d3ee','#c8f0f2','#ffedc8'));
 circle(1330,155,80,'#fff9dc');
 for(let [x,y,k] of [[940,161,.8],[1540,78,.53],[1890,127,.9],[1100,59,.46]]){
 g.save();g.translate(x,y);g.scale(k,k);
 path('M-240 0L-140 -7Q-120 -29 -94 -25Q-72 -80 -16 -64Q36 -119 90 -36Q128 -36 135 -14L260 1Z','#ffffffcf');
 rect(-215,12,180,3,'#ffffffbb');rect(20,21,145,3,'#ffffffaa');g.restore()}
 path('M600 272Q820 250 875 222L920 219L1020 173L1102 210L1145 215L1200 250L1280 270Z','#81bbcd');
 path('M650 270L964 216L1080 259L1170 270L1480 270L1570 230L1800 195L2050 190V280Z','#5099b5');
 rect(0,265,2000,150,v(265,400,'#259db9','#36c7c7','#097997'));
 for(let j=0;j<660;j++){let x=rand()*W,y=265+rand()*134;rect(x,y,rand()**3*83+2,rand()*3+.3,Math.abs(x-1320)<(rand()*180+18)?'#fff6c7bb':rand()<.5?'#c0fff6a0':'#056b942f')}
 for(let [x,y,k] of [[1140,312,1],[1371,348,.68],[965,367,.5]]){
 g.save();g.translate(x,y);g.scale(k,k);
 path('M-36 0H42L32 10H-26Z','#19405a');path('M0 -92V-6H-34Z','#fffefa');path('M5 -72V-6H36Z','#ffb665');rect(1,-99,2,100,'#354a5d');rect(-32,15,72,3,'#fff8');g.restore()}
 path('M1435 400L1510 355L1594 340L1625 290L1700 258L1865 226L2010 228V410Z','#164461');
 path('M1563 365L1628 292L1708 259L1673 332ZM1750 323L1890 224L1955 227L1830 310Z','#518a99');
 path('M1590 324L1625 288L1700 247L1855 211L2030 208L2010 258L1884 252L1722 282Z','#74ad70');
 path('M1660 270L1696 245L1855 206L2030 201L1935 231L1756 242Z','#c1d97d');
 g.save();g.translate(1748,5);
 path('M-23 97L-41 245L40 235L23 97Z','#fffce3');
 path('M6 98L13 242L40 235L23 97Z','#96bdbb');
 path('M-28 142L29 134L33 166L-32 174Z','#e7583a');path('M9 137L29 134L33 166L10 168Z','#aa4333');
 rect(-34,94,68,10,'#163d53');rect(-20,60,40,34,'#233f59');rect(-15,65,19,25,'#ffe79a');rect(9,65,5,25,'#92c5ca');
 path('M-29 61L0 34L29 61Z','#dc5232');rect(-2,21,4,17,'#18364c');circle(0,21,4,'#163d53');
 for(let j=-34;j<=34;j+=8)rect(j,80,2,15,'#18364c');rect(-34,79,68,2,'#18364c');rect(-7,195,11,16,'#163d53');rect(-7,111,8,13,'#163d53');g.restore();
 path('M1800 240V199L1852 168L1903 199V226Z','#ffefd1');path('M1785 202L1852 162L1918 201H1895L1852 178L1805 202Z','#c74833');rect(1833,204,15,27,'#21566e');rect(1865,204,17,13,'#21566e');
 for(let j=0;j<400;j++){let x=1810+rand()*210,y=310-(x-1810)*.34+rand()*150;circle(x,y,rand()*16+4,['#135661','#095461','#156e66','#24876b','#66a254'][j%5]);if(j%4===0)circle(x,y,rand()*5,'#ffcd52')}
 for(let [x,y,s] of [[1120,113,.8],[1211,78,.53],[1514,170,.64],[1571,142,.35],[1010,100,.38]]){g.save();g.translate(x,y);g.scale(s,s);path('M-40 -15Q-15 -15 0 1Q12 -16 37 -14Q15 -7 0 10Q-20 -9 -40 -15','#164563');g.restore()}
 rect(0,0,1250,H,linear(0,0,1250,0,'#e7f8fc','#e7f8fc','#e7f8fcf5','#e7f8fc99','#e7f8fc00'))
 }
 if(i===4){
 const pc=document.createElement('canvas');pc.width=500;pc.height=100;const b=pc.getContext('2d');
 const box=(x,y,w,h,f)=>{b.fillStyle=f;b.fillRect(Math.floor(x),Math.floor(y),Math.floor(w),Math.floor(h))};
 box(0,0,500,100,v(0,82,'#251653','#7442b2','#ef719f','#ffae7a'));
 for(let j=0;j<116;j++){let x=rand()*500,y=rand()*60;box(x,y,1,1,'#fffabe');if(j%13===0){box(x-1,y,3,1,'#fff2ce');box(x,y-1,1,3,'#fff2ce')}}
 for(let j=-26;j<27;j++){let w=Math.floor(Math.sqrt(26*26-j*j));if(j>=5&&j%4===0)continue;box(365-w,41+j,w*2+1,1,j<2?'#fff1ab':'#ffc77c')}
 for(let k=0;k<25;k++){let x=rand()*500,y=rand()*30+20;for(let j=0;j<8;j++){box(x+rand()*32,y-rand()*4,rand()*12+2,2,'#ffa5c077')}}
 for(let j=0;j<3;j++){let x=0;while(x<500){let w=Math.round(4+rand()*12),y=47+12*j+Math.floor(rand()*32);if(rand()<.17)y-=23;let col=['#784483','#392663','#191836'][j];box(x,y,w,100,col);box(x+1,y-2,w-4,2,col);box(x,y,w,1,'#ff9c9980');if(rand()<.3){box(x+3,y-10,1,10,col);box(x+3,y-10,1,1,'#ff436f')}
 for(let a=x+2;a<x+w-1;a+=3)for(let h=y+3;h<100;h+=4)if(rand()<.5)box(a,h,1+(j>0?1:0),2,['#ffa697','#a478f4','#ffe29c','#4de1d3'][Math.floor(rand()*4)]);x+=w+1}}
 box(369,86,142,20,'#100f2a');box(369,85,142,2,'#be7ce7');box(369,87,142,1,'#564590');
 for(let x=380;x<500;x+=13)box(x,91,9,2,'#362755');
 for(let x=216;x<500;x++){let y=8+Math.floor(14*Math.sin((x-216)*Math.PI/125));if(x>395)box(x,y+6,1,1,'#15122c')}
 box(474,0,3,87,'#181734');box(466,10,18,2,'#181734');box(467,6,1,5,'#181734');box(481,7,1,5,'#181734');
 const cat=['..xx........xx..','..xxx......xxx..','..xoxxxxxxxxox..','..xoooooooooox..','.xoooooooooooox.','.xoooxooooxooox.','.xoooyooooyooox.','.xoooowwwooooox.','..xoooooooooox..','...xppppppppx...','...xoooywooox...','...xoowwwooox...','...xoowwwooox...','..xooowwwrooox..','..xooxwwwxooox..','..xxxxxxxxxxxx..'];
 for(let xi=0;xi<cat.length;xi++)Array.from(cat[xi]).forEach((v,x)=>{if(v!=='.')box(389+x*2,53+xi*2,2,2,({x:'#16122f',o:'#ffc373',w:'#fff5d5',y:'#fff388',p:'#ff508e',r:'#e5865e'})[v])});
 for(let j=0;j<19;j++){let y=81-10*Math.sin(j*.11);box(415+j,y-2,4,7,'#16122f');box(415+j,y,3,3,'#ffc373')}
 for(let x=0;x<270;x++)box(x,0,1,100,'rgba(19,15,47,'+Math.min(1,(270-x)/115)+')');
 g.imageSmoothingEnabled=false;g.drawImage(pc,0,0,W,H)
 }
 if(i===5){
 rect(0,0,W,H,'#f8f4e9');
 for(let j=0;j<42000;j++){rect(rand()*W,rand()*H,rand()*2+1,1,'#67573519')}
 let ink='#252721',red='#c23a24';
 g.save();g.translate(1490,200);
 for(let t=-186;t<=186;t+=6){let q=Math.sqrt(186*186-t*t);rect(-q,t,2*q,1.3,'#bda98e')}
 circle(142,-31,128,red);
 for(let j=0;j<33;j++){
 let x=rand()*780-390,y=rand()*302-151;
 if(j%3===0){line(x-6,y,x+6,y,ink,1.5);line(x,y-6,x,y+6,ink,1.5)}}
 let nodes=[[0,-134],[-184,-24],[178,-24],[-281,98],[-90,98],[92,98],[279,98]];
 for(let k=1;k<7;k++){let a=nodes[k],p=nodes[(k-1)>>1];line(...p,...a,'#f8f4e9',9);line(...p,...a,ink,4)}
 let seq=[0,1,3,4,2,5,6];
 nodes.forEach(([x,y],k)=>{circle(x+5,y+5,32,ink);circle(x,y,32,ink);circle(x,y,29,'#f8f4e9');circle(x,y,25,k===3||k===0?red:ink);g.fillStyle='#fff7e6';g.textAlign='center';g.font='italic bold 32px Georgia';g.fillText(String.fromCharCode(65+k),x,y+11);g.fillStyle=ink;g.font='19px Consolas';if(k>2)g.fillText('0'+(seq.indexOf(k)+1),x,y+69)});
 g.restore();
 for(let x of [1090,1910]){line(x,20,x,380,'#918b7766');for(let y of [30,370]){line(x-10,y,x+10,y,ink,2);line(x,y-10,x,y+10,ink,2)}}
 }
 if(i===6){
 rect(0,0,W,H,v(0,400,'#0c1f29','#2a545a','#15515b'));
 for(let x=720;x<2000;x+=75){let y=80+rand()*150;rect(x,y,76,350,'#122b32cc');for(let u=x+8;u<x+70;u+=18)for(let j=y+5;j<320;j+=30)if(rand()<.4){rect(u,j,9,15,rand()<.6?'#eabd7866':'#89c3b266');glow(u,j,34,'#ffba5d55')}}
 for(let j=0;j<126;j++){let x=740+rand()*1260,y=135+rand()*190,r=rand()*11+2,col=rand()<.6?'#ffbe65':'#73c9ae';circle(x,y,r,col+'66');glow(x,y,r*3,col+'77')}
 for(let k=0;k<940;k++){let x=700+rand()*1300,y=rand()*334;line(x,y,x-4,y+rand()*27,'#bde6de44',rand()*1.5+.3);if(k%4===0)circle(x,y,1+rand()*2,'#d0fffa77')}
 for(let x of [915,1365,1870]){rect(x,0,23,343,'#0b181a');rect(x+24,0,4,343,'#50716b')}
 rect(800,0,1200,15,'#0b181a');rect(800,58,1200,7,'#152428');rect(700,305,1300,35,'#111f20');
 rect(650,330,1400,80,v(330,400,'#955731','#331e16'));
 for(let j=0;j<450;j++)rect(620+rand()*1400,330+rand()*70,rand()*120,rand()*2,'#ffb9702b');
 glow(1580,260,362,'#ee953755');
 for(let j=0;j<3;j++){let x=1150+rand()*50,y=312-j*30;rect(x,y,236,34,['#592f1c','#bd783e','#214038'][j]);rect(x+7,y+5,228,22,'#e4bb81');for(let m=0;m<13;m++)rect(x+6,y+6+rand()*20,228,1,'#99512544');rect(x+166,y+4,10,39,'#ac4628')}
 g.save();g.translate(1752,328);
 path('M-85 12Q-79 -12 -36 -14H44Q78 -12 90 12Z','#141b18','#e0a14d',3);
 path('M0 -12L60 -182L-94 -278',null,'#071216',22);
 path('M-8 -12L52 -182L-96 -274',null,'#c28747',4);
 for(let [x,y] of [[60,-182],[-94,-278],[0,-17]]){circle(x,y,18,'#151e1a');circle(x,y,11,'#bd8847');circle(x,y,5,'#342417')}
 g.translate(-120,-231);g.rotate(.36);
 path('M-87 26L-38 -35Q-22 -56 23 -54L40 -46L103 26Z',linear(-80,0,70,0,'#e3a745','#916634','#5e4024','#261e19'),'#eac27a',3);
 g.beginPath();g.ellipse(8,28,98,12,0,0,7);g.fillStyle='#ffdc85';g.fill();
 circle(-9,31,19,'#fff7bc');glow(0,35,140,'#ffda80bb');g.restore();
 path('M1524 251L1648 174L1740 376H1240Z',v(190,370,'#ffd37b55','#ffd58811'));
 glow(1510,300,190,'#ffac4299');
 g.save();g.translate(1500,270);
 path('M36 11Q89 -1 74 32Q67 53 37 49',null,'#e5a964',10);
 path('M-48 0H48L42 66Q35 80 -33 77Q-45 75 -48 0Z',linear(-48,0,48,0,'#955539','#e49e62','#ffdb95'));
 g.beginPath();g.ellipse(0,0,48,9,0,0,7);g.fillStyle='#442418';g.fill();g.strokeStyle='#ffdc97';g.lineWidth=4;g.stroke();
 for(let j=0;j<3;j++){g.translate(12,0);path('M-21 -16C-46 -52 6 -39 -29 -93',null,'#ffe9b788',3)}g.restore();
 for(let j=0;j<19;j++){g.save();g.translate(1986,321);g.rotate(rand()*2-1.4);let len=100+rand()*173;path('M0 0Q-39 -110 0 -'+len+'Q47 -110 0 0',v(-len,0,'#698b5a','#183c2a','#0e241f'));g.restore()}
 rect(0,0,1300,H,linear(0,0,1300,0,'#101e20','#101e20','#101e20f5','#101e2099','#101e2000'))
 }
}

const en=['MIST & INK','ORBITAL NIGHT','SAKURA DAYS','SEA BREEZE','PIXEL ARCADE','THE DAILY PRESS','AFTER HOURS'];
function decor(i){
 if(i===3)return '<g transform="translate(82,50)" fill="none" stroke="currentColor" stroke-width=".9"><circle r="35"/><circle r="31" stroke-dasharray="1 3"/><path d="M-48 0H48M0 -44V44" opacity=".4"/><g transform="rotate(31)"><path d="M0 -27L-6 0H6Z" fill="#ef734c" stroke="none"/><path d="M0 27L-6 0H6Z" fill="currentColor"/></g><circle r="3" fill="white"/><path d="M-82 9q8 -5 16 0t16 0M-78 15q8 -5 16 0t16 0M49 -8q8 -5 16 0t16 0M56 -2q8 -5 16 0t16 0"/></g>';
 if(i===4)return [0,1,2].map((v)=>'<path transform="translate('+(14+48*v)+' 33) scale(3)" fill="'+['#f988b1','#ffda8e','#80f5d5'][v]+'" d="M1 1h1V0h3v1h1v1h1V1h1V0h3v1h1v1h1v4h-1v1h-1v1h-1v1H9v1H8v1H7v1H6v-1H5v-1H4V9H3V8H2V7H1V6H0V2h1Z"/><path transform="translate('+(20+48*v)+' 39) scale(3)" fill="white" d="M0 0h2v1H1v1H0Z"/>').join('');
 if(i===5)return '<g fill="none" stroke="currentColor" transform="translate(84 48) rotate(-12)"><circle r="40"/><circle r="36"/><path d="M-46 -14H46M-46 14H46"/><g fill="currentColor" stroke="none" text-anchor="middle" font-family="Georgia"><text y="-20" font-size="12">VOL. II</text><text y="9" font-size="27" font-weight="bold">DFS</text><text y="29" font-size="12">C++</text></g></g>';
 if(i===6)return Array.from({length:41},(_,n)=>{let h=4+Math.abs(Math.sin(n*.42)*Math.cos(n*.18))*(85-2.6*Math.abs(20-n));return '<rect x="'+(2+4*n)+'" y="'+(50-h/2)+'" width="2" height="'+h+'" rx="1" opacity="'+(.4+h/110)+'"/>'}).join('');
 return ''
}
function extraSound(m,t,v){
 function tone(f,to,len,amp,wave='sine',delay=0){
 const o=ctx.createOscillator(),a=ctx.createGain(),s=t+delay;o.type=wave;o.frequency.setValueAtTime(f,s);o.frequency.exponentialRampToValueAtTime(to,s+len*.56);
 a.gain.setValueAtTime(.00001,s);a.gain.linearRampToValueAtTime(amp*v+.00001,s+.003);a.gain.exponentialRampToValueAtTime(.00001,s+len);o.connect(a).connect(ctx.destination);o.start(s);o.stop(s+len)}
 function knock(f,d,a,delay){
 let buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*d),ctx.sampleRate),data=buffer.getChannelData(0);
 for(let j=0;j<data.length;j++)data[j]=(Math.random()*2-1)*(1-j/data.length)**3;
 let o=ctx.createBufferSource(),filt=ctx.createBiquadFilter(),gain=ctx.createGain();o.buffer=buffer;filt.type='bandpass';filt.Q.value=1.3;filt.frequency.value=f;gain.gain.value=a*v;o.connect(filt).connect(gain).connect(ctx.destination);o.start(t+delay)}
 const p=[1,1.125,1.5,1.25,1.125,1.5,1.875,1.25][pitch++%8];
 if(m===3){let f=650+Math.random()*105;tone(f,f*2.4,.104,.32);tone(f*2.1,f*3.3,.047,.083);knock(2400,.034,.09,0)}
 if(m===4){tone(392*p,392*p,.060,.107,'square');tone(784*p,784*p,.072,.068,'square',.027)}
 if(m===5){knock(2440,.033,.97,0);knock(670,.084,.96,.009);tone(326,106,.073,.31,'triangle');knock(4820,.028,.44,.046);tone(1750,1590,.032,.076,'sine',.045)}
 if(m===6){tone(220*p,220*p,.31,.29);tone(440*p,440*p,.22,.17);tone(660*p,660*p,.13,.085);knock(990,.046,.34,0)}
}
function extraFx(m,x,y){
 for(let j=0;j<[2,6,3,4][m-3];j++){
 let e=document.createElement('span');e.className='fx';e.style.left=x+'px';e.style.top=y+'px';const s=e.style;s.zIndex=22;
 let dx=(Math.random()-.5)*58,dy=-10-Math.random()*28,rot=(Math.random()-.5)*112,tm=420;
 if(m===3){Object.assign(s,{width:'14px',height:'9px',border:'1px solid #2aaede',borderRadius:'100%'});dx=0;dy=4;rot=0;tm=540}
 if(m===4){Object.assign(s,{background:['#fe95cb','#ffd067','#68e7d3'][j%3],width:'5px',height:'5px'});rot=0;tm=350}
 if(m===5){Object.assign(s,{width:'3px',height:j===1?'11px':'7px',background:'#c54029'});rot=(j-1)*46;dx=rot*.38;dy=-20+Math.abs(rot)*.11;tm=250}
 if(m===6){Object.assign(s,{borderRadius:'50%',width:'4px',height:'4px',background:'#ffba66',boxShadow:'0 0 7px #ffc675'});dy=-40-Math.random()*20;tm=740}
 document.body.append(e);e.animate([{transform:'scale(.45) rotate('+rot+'deg)',opacity:1},{transform:'translate('+dx+'px,'+dy+'px) scale('+(m===3?2.8:.8)+') rotate('+rot+'deg)',opacity:0}],{duration:tm,delay:m===3?j*90:0,easing:'ease-out',fill:'both'}).onfinish=()=>e.remove();
 }
}


function play(force=false,level=1){const mode=+voice.value;
if(!force&&!settings.keyaudio)return;
ctx??=new AudioContext();if(ctx.state==='suspended')ctx.resume();
let t=ctx.currentTime,v=Number($('#volume').value)/100*level;
if(mode===7)return stellarSound(t,v);if(mode>=3)return extraSound(mode,t,v);function note(freq,len,amp,delay,noise){let o=noise?ctx.createBufferSource():ctx.createOscillator(),a=ctx.createGain(),s=t+delay;if(noise){o.buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*len),ctx.sampleRate);let d=o.buffer.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1}else{o.frequency.setValueAtTime(freq*(.96+Math.random()*.08),s);o.frequency.exponentialRampToValueAtTime(freq*.74,s+len)}a.gain.setValueAtTime(.0001,s);a.gain.linearRampToValueAtTime(amp*v+.0001,s+.002);a.gain.exponentialRampToValueAtTime(.0001,s+len);o.connect(a).connect(ctx.destination);o.start(s);o.stop(s+len)}
if(mode===0){note(845,.084,.39,0);note(1630,.043,.15,0);note(0,.022,.18,0,true)}
if(mode===1){note(1150,.065,.19,0);note(1760,.095,.11,.012)}
if(mode===2){note(258,.07,.48,0);note(0,.035,.26,0,true);note(438,.052,.23,.041);note(0,.024,.13,.042,true)}
}
function burst(x,y){const mode=+particle.value;
if(!$('#keyfx').checked||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
if(settings.cinema)return accent(mode,x,y);if(mode===7)return stellarFx(x,y);if(mode>=3)return extraFx(mode,x,y);for(let i=0;i<[2,6,4][mode];i++){let e=document.createElement('span');e.className='fx';e.style.cssText='left:'+x+'px;top:'+y+'px;'+['border-radius:50%;background:#276e6355;width:8px;height:8px;filter:blur(1px)','color:#bfb6ff;text-shadow:0 0 7px #76bcff;font-size:12px','width:8px;height:12px;border-radius:80% 0 80% 40%;background:#f28aa6'][mode];if(mode===1)e.textContent='✦';document.body.append(e);let dx=(Math.random()-.5)*80;e.animate([{opacity:.9,transform:'scale(.6)'},{opacity:0,transform:'translate('+(mode?dx:dx*.3)+'px,'+(mode===2?35+Math.random()*40:-12-Math.random()*32)+'px) rotate('+dx*6+'deg) scale('+(mode?1:4)+')'}],{duration:[470,560,890][mode],easing:'ease-out'}).onfinish=()=>e.remove()}}
const skins=['松烟入墨','星际夜航','樱花手帐','海盐灯塔','像素街机','铅印周刊','雨夜电台','星际典藏'];
const voiceNames=['竹键轻敲','电子脉冲','奶油轴轻响','水滴轻弹','八位游戏音','机械打字机','暖调电钢琴','星弦泛音'];
const fxNames=['淡墨晕开','微光星屑','樱花飘落','双层涟漪','像素碎片','朱红印记','琥珀流萤','星座连线'];
const animations=['竹叶随风','星光与流星','樱花慢落','海鸥与波光','像素爱心','深搜路径','窗雨与热气','七彩流星雨'];
const panel=$('#stellarSettings');
panel.querySelector('strong').textContent='写作皮肤';
panel.querySelector('strong').insertAdjacentHTML('afterend','<div id="skinGrid"></div>');
for(const [id,text] of [['theme','启用皮肤'],['motion','页面动效'],['keyfx','打字特效'],['keyaudio','按键音效']])$('#'+id).parentElement.firstChild.textContent=text;
panel.insertAdjacentHTML('beforeend','<label>特效样式<select id="skinFx"></select></label><label>音色<select id="skinVoice"></select></label><div class="pickActions"><button type="button" id="presetSkin">恢复本款搭配</button><button type="button" id="playSkin">▷ 试听</button></div>');
const voice=$('#skinVoice'),particle=$('#skinFx');
if(!Number.isInteger(settings.skin)||!skins[settings.skin])settings.skin=7;
const saveSkin=()=>{try{localStorage.setItem(prefs,JSON.stringify(settings))}catch{}};
function presetSkin(){settings.voice=settings.particle=-1;voice.value=particle.value=settings.skin;saveSkin()}
skins.forEach((s,i)=>{
 const b=document.createElement('button');b.type='button';b.textContent=s;b.dataset.skinIndex=i;
 b.onclick=()=>{settings.skin=i;$('#theme').checked=settings.theme=true; presetSkin();state()};
 $('#skinGrid').append(b);voice.add(new Option(voiceNames[i],i));particle.add(new Option(fxNames[i],i));
});
voice.value=voiceNames[settings.voice]?settings.voice:settings.skin;
particle.value=fxNames[settings.particle]?settings.particle:settings.skin;
const audition=initSwitches(page,settings,()=>ctx??=new AudioContext({latencyHint:'interactive'}),play)
const scape=initScenery(hero,page,settings),accent=makeAccents()
scape.choice.onchange=()=>{settings.cinema=scape.choice.value==='1';saveSkin();state()}
voice.onchange=()=>{settings.voice=+voice.value;saveSkin();audition()};
particle.onchange=()=>{settings.particle=+particle.value;saveSkin()};
$('#playSkin').onclick=audition;
$('#presetSkin').onclick=presetSkin;
hero.insertAdjacentHTML('afterbegin','<canvas id="skinCover" aria-hidden="true"></canvas>');
$('.sidebar').insertAdjacentHTML('beforeend','<canvas id="skinSide" aria-hidden="true"></canvas>');
$('#outline-panel').insertAdjacentHTML('beforeend','<svg id="skinDecor" viewBox="0 0 168 100" aria-hidden="true"></svg>');
addEventListener('realm-skin',({detail})=>{
 Object.assign(settings,detail);
 for(const key of ['theme','motion','keyfx','keyaudio','strength','volume']){
   const el=$('#'+key);el[el.type==='checkbox'?'checked':'value']=settings[key]
 }
 voice.value=settings.voice>=0?settings.voice:settings.skin;
 particle.value=settings.particle>=0?settings.particle:settings.skin;
 saveSkin();state();dispatchEvent(new Event('realm-fps'))
});
function state(){
 mode=settings.theme?settings.skin:-1;
 const active=mode>=0&&mode<=6;
 document.body.classList.toggle('stars',mode===7);
 document.body.classList.toggle('themed',active);
 if(document.body.dataset.skin!==String(mode)||settings.cinema!==document.body.classList.contains('cinematic')){
 scape.refresh();
 document.body.dataset.skin=mode;
 $('#stellarToggle').textContent='✦ 皮肤';
 $('#motion').parentElement.firstChild.textContent=mode>=0?'动效 · '+(settings.cinema?labels:animations)[mode]:'页面动效';
 [...$('#skinGrid').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===mode)));
 $('.stellar-tag').textContent=mode>=0&&settings.cinema?skins[mode]+'　 /　 '+labels[mode]:mode===7?'✦　星际夜航　 /　 VIII':mode>=0?skins[mode]+'　 /　 '+en[mode]:'';
 if(active){if(!settings.cinema){if(mode<3)scene();else paint(mode);}$('#skinDecor').innerHTML=decor(mode)}
 }
 scape.update();
 if(mode!==7&&$('#skyView').open)$('#skyView').close();
 if(page.hidden)panel.hidePopover();
}

for(const key of ['theme','motion','keyfx','keyaudio','strength','volume']){
 const input=$('#'+key),prop=input.type==='checkbox'?'checked':'value';input[prop]=settings[key];
 input.addEventListener('input',()=>{settings[key]=input[prop];try{localStorage.setItem(prefs,JSON.stringify(settings))}catch{}state()})
}
new MutationObserver(state).observe(page,{attributes:true,attributeFilter:['hidden','class']});state();
let composing=false,commit=0;
function respond(){
 if(mode<0||page.classList.contains('focused-writing'))return;
 
 if(!settings.keyfx||window.mzAllowFX?.('skin')===false)return;
 const sel=getSelection();if(!sel.rangeCount||!ed.contains(sel.anchorNode))return;
 const range=sel.getRangeAt(0).cloneRange();range.collapse(false);const r=range.getBoundingClientRect();if(r.height)burst(r.left,r.top)
}
ed.addEventListener('compositionstart',()=>composing=true);
ed.addEventListener('compositionend',e=>{composing=false;if(e.data)commit=requestAnimationFrame(()=>{commit=0;respond()})});
ed.addEventListener('input',e=>{if(composing||e.isComposing)return;if(commit){cancelAnimationFrame(commit);commit=0}if(e.inputType?.startsWith('insert'))respond()});

function stellarSound(t,v){
 const f=[293.66,440,554.37,659.25,493.88,369.99,440,587.33,739.99,659.25,554.37,440][pitch++%12];
 for(let [harmonic,amp,delay,life] of [[1,.195,0,.54],[2,.091,.009,.31],[3.01,.051,0,.094],[4.009,.027,.004,.062],[1.5,.047,.085,.47]]){
 let o=ctx.createOscillator(),a=ctx.createGain(),pan=ctx.createStereoPanner(),s=t+delay;
 o.frequency.value=f*harmonic;
 pan.pan.value=.42*Math.sin(pitch*.9+delay);
 a.gain.setValueAtTime(0,s);a.gain.linearRampToValueAtTime(amp*v,s+.005);a.gain.exponentialRampToValueAtTime(.00001,s+life);
 o.connect(a).connect(pan).connect(ctx.destination);o.start(s);o.stop(s+life+.015)
 }
}
function stellarFx(x,y){
 const ns='http://www.w3.org/2000/svg',star=document.createElementNS(ns,'svg');
 star.classList.add('fx');star.setAttribute('aria-hidden','true');
 let left=x>innerWidth-100?-1:1;
 Object.assign(star.style,{left:(x-(left<0?97:5))+'px',top:(y-64)+'px',width:'102px',height:'72px',zIndex:24,overflow:'visible',filter:'drop-shadow(0 0 3px #79caff)'});
 let pts=[[5,64],[20,41],[38,45],[54,18],[79,28],[94,8]].map(([a,b],j)=>[a,b+(j?(Math.random()-.5)*16:0)]);
 let shape=document.createElementNS(ns,'g');if(left<0)shape.setAttribute('transform','translate(102,0) scale(-1,1)');
 star.append(shape);
 let l=document.createElementNS(ns,'polyline');l.setAttribute('points',pts.map(t=>t.join(',')).join(' '));l.setAttribute('stroke','#91c9ff');l.setAttribute('stroke-width','.85');l.setAttribute('opacity','.8');shape.append(l);
 l.animate([{strokeDasharray:'0 200'},{strokeDasharray:'190 200'}],{duration:410,fill:'both'});
 pts.forEach(([px,py],k)=>{let s=document.createElementNS(ns,'path');s.setAttribute('d','M0 -6L1 -1L5 0L1 1L0 6L-1 1L-5 0L-1 -1Z');s.setAttribute('transform','translate('+px+' '+py+') scale('+(k%3?.54:.96)+')');s.setAttribute('stroke','none');s.setAttribute('fill',k%3?'#bdeaff':'#ffdfaa');shape.append(s);s.animate([{opacity:0},{opacity:1,offset:.23},{opacity:.7}],{duration:345,delay:k*42,fill:'both'})});
 document.body.append(star);
 star.animate([{opacity:.95,transform:'translateY(3px)'},{opacity:.82,offset:.42},{opacity:0,transform:'translateY(-20px)'}],{duration:810,easing:'ease-out'}).onfinish=()=>star.remove();
}

(()=>{
const scene=$('#cosmos'),sky=$('#cosSky'),planet=$('#cosPlanet'),terrain=$('#cosLand'),lights=$('#lights'),g=lights.getContext('2d');
const dialog=$('#skyView'),view=$('#viewStar'),motion=$('#motion'),power=$('#strength'),mobile=matchMedia('(max-width:570px)');
function loadClassic(){sky.src=$('.astrosky').src='/cos0.webp';planet.src='/cos1.webp';terrain.src='/cos2.webp';}
const {cos,sin,PI,min,max,pow,abs}=Math;
let frame=0,last=0,t=0,mx=0,my=0,sx=0,sy=0,w,h,sunX,sunY,diam,topLand,shower=-50,viewable=true,dirty=true;
let seed=92;const rand=()=> (seed=seed*16807%2147483647)/2147483647;
let stars=Array.from({length:335},(_,i)=>[rand(),rand(),rand()*6,rand(),rand(),i%4]);
const moons=document.querySelectorAll('.moon');
const moving=()=>window.mzFPS!==0&&!page.hidden&&motion.checked&&mode===7&&!document.hidden&&!page.classList.contains('focused-writing');
function progress(){const a=paper;$('#readout').textContent=Math.min(100,Math.round(a.scrollTop*100/Math.max(1,a.scrollHeight-a.clientHeight)))+'%'}
paper.addEventListener('scroll',progress,{passive:true});
function geometry(){
 w=scene.clientWidth;h=scene.clientHeight;
 if(!w||!h)return;
 const full=dialog.open,narrow=w/h<2.6;
 const ratio=Math.min(window.devicePixelRatio*1.2,2,Math.sqrt(3300000/w/h));
 lights.width=w*ratio;lights.height=h*ratio;g.setTransform(ratio,0,0,ratio,0,0);
 function size(im,x,y,a,b){Object.assign(im.style,{left:x+'px',top:y+'px',width:a+'px',height:b+'px'})}
 let sw=max(w*1.12,h*1.96*1.12),sh=sw/1.92;
 size(sky,(w-sw)*.52,(h-sh)*.52,sw,sh);
 let portrait=full&&w/h<1;
 diam=full?min(w*.373,h*.514,(w*(portrait?.47:.38))/1.31):min(h*.76,w*.214);
 sunX=w*(full?(portrait?.509:.596):narrow?.696:.723);
 sunY=h*(full?.417:narrow?.357:.449);
 let pw=diam*1792/650,ph=diam*880/650;
 size(planet,sunX-pw/2,sunY-ph/2,pw,ph);
 topLand=h*(full?.68:.765);
 let groundW=max(w*1.08,h*(full?1.73:1.22));
 size(terrain,(w-groundW)*.5,topLand,groundW,h*(full?.395:.295));
 dirty=false;progress()
}
function glow(x,y,r,c){const f=g.createRadialGradient(x,y,0,x,y,r);f.addColorStop(0,c);f.addColorStop(1,'transparent');g.fillStyle=f;g.fillRect(x-r,y-r,2*r,2*r)}
function sparkle(x,y,s,c){
 glow(x,y,s*2.6,c+'4d');g.fillStyle=c;g.beginPath();g.moveTo(x,y-s);g.lineTo(x+.16*s,y-.13*s);g.lineTo(x+s*.78,y);g.lineTo(x+.12*s,y+.13*s);g.lineTo(x,y+s);g.lineTo(x-.15*s,y+.1*s);g.lineTo(x-s*.78,y);g.lineTo(x-.13*s,y-.1*s);g.fill()
}
function meteor(p,f,sh){
 if(f<=0||f>=1)return;
 let reach=min(w*.42,h*1.25),x=w*(.23+p[0]*.92)-reach*f,y=h*(p[1]*.52-.18)+reach*(.23+.36*p[4])*f;
 if(Math.hypot(x-sunX,y-sunY)<diam*.49&&!sh)return;
 let len=reach*(.3+.31*p[3]),dy=len*(.23+.36*p[4]);
 let trail=g.createLinearGradient(x,y,x+len,y-dy);trail.addColorStop(0,'#fff7e5');trail.addColorStop(.15,p[5]===2?'#ffc190cc':'#a2dcffcc');trail.addColorStop(1,'#778aff00');
 g.save();g.globalAlpha*=sin(PI*f)*.9;g.strokeStyle=trail;g.lineWidth=sh?1.6:1.05;g.beginPath();g.moveTo(x,y);g.lineTo(x+len,y-dy);g.stroke();sparkle(x,y,sh?5:3,'#fff7e6');g.restore()
}
function render(still){
 if(dirty)geometry();if(!w||!h)return;
 const a=still?0:+power.value/100;
 sx=still?0:sx+(mx-sx)*.072;sy=still?0:sy+(my-sy)*.072;
 let px=(sx*min(17,w*.017)+5*sin(t*.28))*a,py=(sy*min(11,h*.02)+3*sin(t*.5))*a;
 const shift=(img,x,y)=>img.style.transform='translate3d('+x+'px,'+y+'px,0)';
 shift(sky,px*.35,py*.42);shift(planet,px,py);shift(terrain,-px*1.5,-py*.84);
 g.clearRect(0,0,w,h);g.globalCompositeOperation='lighter';
 const cx=sunX+px,cy=sunY+py;
 for(let i=0;i<(dialog.open?335:124);i++){
 let [u,v,p,k,b,kind]=stars[i],x=u*w+px*(k+.2)+a*sin(u*9+t*.24)*6,y=v*h*.89+py*b;
 if(Math.hypot(x-cx,y-cy)<diam*.51)continue;
 let twinkle=(1+sin(p+t*(.52+1.3*b)))*.5;
 g.globalAlpha=.2+a*.76*twinkle;
 if(k>.895)sparkle(x,y,(dialog.open?2.5:1.6)+twinkle*(dialog.open?4:2.8),kind===2?'#ffdfb1':'#bde1ff');
 else{g.fillStyle='#c1dfff';g.fillRect(x,y,.6+b,.6+b)}
 }
 g.globalAlpha=.54+a*(.32+.14*sin(t*1.66));
 let fx=cx-diam*.492,fy=cy+diam*.042;
 glow(fx,fy,diam*.25,'#ffad555a');sparkle(fx,fy,diam*.086,'#ffedce');
 g.save();g.translate(fx,fy);g.rotate(-.265);g.scale(1,.025);glow(0,0,diam*.76,'#ffcc8639');g.restore();
 if(!still){
 for(let j=0;j<36;j++){
 const angle=t*(.113+.044*stars[j][4])+j*2.4,r=diam*(.84+.316*stars[j][2]/6);
 const u=r*cos(angle),v=r*.185*sin(angle);
 if(v<0&&Math.hypot(u,v)<diam*.503)continue;
 const rx=cx+.966*u+.26*v,ry=cy-.26*u+.966*v;
 const flicker=pow((1+cos(t*1.7+j*27))*.5,4);
 g.globalAlpha=a*(.18+.79*flicker);
 sparkle(rx,ry,(dialog.open?1.3:.7)+flicker*(dialog.open?3.6:1.8),j%2?'#b5dcff':'#ffe7c3')
 }
 g.save();g.beginPath();g.rect(0,0,w,h);g.arc(cx,cy,diam*.5,0,2*PI);g.clip('evenodd');
 g.globalAlpha=a;
 if(!dialog.open||t-shower>5)meteor(stars[20+Math.floor(t/4.3)%47],t%4.3/1.38,false);
 if(dialog.open&&t-shower<5.2)for(let k=0;k<32;k++)meteor(stars[k+47],(t-shower-k*.111)/(.76+stars[k][3]*.93),true);
 g.restore()
 }
 g.globalAlpha=1;
}
function tick(now){
 if(now-last>(1000/(window.mzFPS||30)-1)){
 t+=min(.10,(now-last)*.001)*(window.realmSpeed??1);last=now;
 if(viewable||dialog.open)render(false);
 if(!dialog.open&&innerWidth>1100)moons.forEach((m,j)=>{let k=t*(.35-j*.088)+[2.7,5.85,1][j];m.setAttribute('cx',cos(k)*[33,59,86][j]);m.setAttribute('cy',sin(k)*[16,29,42][j])});
 }
 frame=requestAnimationFrame(tick)
}
function sync(){
 cancelAnimationFrame(frame);dirty=true;last=performance.now();
 if(mode!==7||page.hidden||document.hidden||settings.cinema&&!dialog.open)return;
 if(!sky.src)loadClassic();
 $('#meteor').hidden=!motion.checked||window.mzFPS===0;progress();
 if(moving())frame=requestAnimationFrame(tick);else render(true);
}
document.addEventListener('pointermove',e=>{mx=e.clientX/innerWidth*2-1;my=e.clientY/innerHeight*2-1},{passive:true});
document.addEventListener('pointerleave',()=>{mx=my=0});
view.onclick=()=>{dialog.append(scene);dialog.showModal();shower=-50;mx=my=0;sync()};
$('#exitStars').onclick=()=>dialog.close();
dialog.onclose=()=>{hero.prepend(scene);shower=-50;mx=my=0;sync();view.focus({preventScroll:true})};
$('#meteor').onclick=()=>{shower=t;};
addEventListener('realm-fps',sync);motion.addEventListener('change',sync);document.addEventListener('visibilitychange',sync);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>requestAnimationFrame(sync));
new ResizeObserver(sync).observe(scene);
new IntersectionObserver(entries=>{viewable=entries[0].isIntersecting}).observe(scene);
new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['class','hidden']});new ResizeObserver(progress).observe(ed);
sync();
})();

(()=>{
const layer=document.createElement('canvas');
layer.id='weather';layer.setAttribute('aria-hidden','true');document.body.append(layer);
const g=layer.getContext('2d'),toggle=$('#motion'),strength=$('#strength'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
const modes=['风过竹林','星光与流星','樱花慢落','海鸥与波光','霓虹与爱心','深搜路径','窗雨与热气'];
const TAU=2*Math.PI,{sin,cos}=Math;
const seeds=Array.from({length:180},(_,i)=>({u:(i*.618034+Math.random()*.1)%1,v:Math.random(),s:Math.random(),a:Math.random()*TAU,b:Math.random()}));
let W,H,ratio,frame,last=0,t=0,dirty=true,box,clip,bodyBox,side,topEdge;
function layout(){
 W=innerWidth;H=innerHeight;ratio=Math.min(devicePixelRatio,window.mzFPS<=15?1:1.5,Math.sqrt(3200000/W/H));
 const w=Math.round(W*ratio),h=Math.round(H*ratio);
 if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h}
 g.setTransform(ratio,0,0,ratio,0,0);
 box=hero.getBoundingClientRect();clip=paper.getBoundingClientRect();bodyBox=ed.getBoundingClientRect();side=$('aside').getBoundingClientRect();topEdge=$('.draft-actions').getBoundingClientRect().bottom;
 dirty=false;
}
function dot(x,y,r,c){g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,TAU);g.fill()}
function line(x,y,X,Y,c,w=1){g.strokeStyle=c;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke()}
function shine(x,y,r,c){let f=g.createRadialGradient(x,y,0,x,y,r);f.addColorStop(0,c);f.addColorStop(1,'transparent');dot(x,y,r,f)}
function spark(x,y,r,c){line(x-r,y,x+r,y,c,1.2);line(x,y-r,x,y+r,c,1.2)}
function overText(x,y){return x>clip.left+15&&x<clip.right-15&&y>Math.max(clip.top,bodyBox.top-15)&&y<clip.bottom}
const petal=new Path2D('M0 9 C-4 6 -12 -4 -3 -10 Q-1 -9 0 -6 Q2 -10 4 -9 C11 -5 5 6 0 9');
const leaf=new Path2D('M-15 1 Q-3 -9 16 -3 Q3 5 -15 1');
function drifting(p,j,sakura){
 let z=.45+p.s*.66,phase=(p.v+t*(.029+.033*p.s))%1,
 y=topEdge-20+phase*(H-topEdge+45),
 x=p.u*W+sin(t*.77+p.a)*(24+p.b*42)+sin(phase*TAU+p.a)*42;
 if(x< -20)x+=W+40;if(x>W+20)x-=W+40;
 g.save();g.translate(x,y);
 let turn=sin(t*(1.26+p.b)+p.a);
 g.rotate(p.a+t*(p.b-.46)*1.9+.36*turn);g.scale(z*(.32+.68*Math.abs(turn)),z);
 g.globalAlpha*=(overText(x,y)?(sakura?.28:.15):.82)*(.68+.32*p.s);
 if(sakura){
 g.fillStyle=['#fb729c','#ffa6bf','#f489a6','#e95e87'][j%4];g.fill(petal);
 g.fillStyle='#fff6';g.fill(new Path2D('M0 9Q-9 0 -3 -9Q-1 -8 0 -6Q-2 0 0 9'));
 }else{g.fillStyle=['#367d69','#779849','#408a79'][j%3];g.fill(leaf);line(-14,1,11,-2,'#f3ebd6',.6)}
 g.restore()
}
function sky(){
 for(let j=0;j<100;j++){
 let p=seeds[j],x=p.u*W,y=p.v*H;if(overText(x,y))continue;
 let a=(.5+.5*sin(t*(.85+p.b)+p.a))**2;
 g.save();g.globalAlpha*=.12+a*.72;dot(x,y,p.s*1.6+.35,'#dbeaff');if(p.s>.86){spark(x,y,1+4*a,'#b3caff');shine(x,y,9,'#998bff99')}g.restore()
 }
 const f=t%6.8;
 if(f<1.65){let x=(.9+.05*sin(Math.floor(t/6.8)*3))*W-f*240,y=topEdge+14+f*151;
 g.save();g.globalAlpha*=sin(f/1.65*Math.PI)*.94;
 let fill=g.createLinearGradient(x,y,x+130,y-82);fill.addColorStop(0,'#e9f7ff');fill.addColorStop(1,'#ab97ff00');line(x,y,x+130,y-82,fill,2);shine(x,y,9,'#b8cfff');g.restore()}
}
function banner(){
 if(!box.width||box.bottom<=clip.top)return;
 g.save();g.beginPath();g.rect(clip.left,clip.top,clip.width,clip.height);g.clip();g.translate(box.left,box.top);g.scale(box.width/2000,box.height/400);
 g.beginPath();g.rect(0,0,2000,400);g.clip();
 if(mode===3){
 for(let k=0;k<65;k++){
 let p=seeds[k],x=900+p.u*620+sin(p.a+t)*14,y=274+p.v*116;
 let s=(.5+.5*cos(p.a+t*(1+p.s*2)))**3;
 line(x,y,x+34*s,y,'#fffbd4',2.6);if(k%4===0)spark(x,y,11*s,'#fffbe5')
 }
 for(let k=0;k<3;k++){
 let x=900+((t*47+110*k)%1310),y=64+23*k+15*sin(t*.65+k);
 g.save();g.globalAlpha*=Math.min(1,(x-900)/170);g.translate(x,y);g.scale(1-.15*k,1-.15*k);g.beginPath();g.moveTo(-25,-5+12*sin(t*3+k));g.quadraticCurveTo(-9,-8,0,3);g.quadraticCurveTo(9,-8,25,-5+12*sin(t*3+k));g.strokeStyle='#285670';g.lineWidth=3;g.stroke();g.restore()
 }
 shine(1740,84,50+14*sin(t*2),'#fff6afee')
 }
 if(mode===4){
 for(let k=0;k<68;k++){let p=seeds[k],x=Math.round((1030+p.u*940)/4)*4,y=Math.round((p.v*153+3)/4)*4;
 if(sin(p.a+t*1.7)>.83){g.fillStyle=k%2?'#fffaba':'#89ffed';g.fillRect(x,y,4,4);if(k%6===0){g.fillRect(x-5,y,14,4);g.fillRect(x,y-5,4,14)}}}
 const d=(t%4)/4;
 g.save();g.globalAlpha*=Math.min(1,d*9,(1-d)*6);g.fillStyle='#ff82b8';let y=185-4*Math.floor(d*19),x=1620+4*Math.floor(sin(d*6)*3);
 ['0110110','1111111','1111111','0111110','0011100','0001000'].forEach((row,j)=>[...row].forEach((b,k)=>{if(b==='1')g.fillRect(x+k*6,y+j*6,6,6)}));g.restore();
 for(let j=0;j<15;j++){let p=seeds[j];if(sin(t+p.a)>.28){g.fillStyle=j%2?'#ffb890':'#69f6ee';g.fillRect(1120+8*Math.floor(p.u*50),285+8*Math.floor(p.v*13),8,8)}}
 }
 if(mode===5){
 const nodes=[[0,-134],[-184,-24],[178,-24],[-281,98],[-90,98],[92,98],[279,98]],walk=[0,1,3,1,4,1,0,2,5,2,6,2,0];
 g.translate(1490,200);let step=t*.82%12,j=Math.floor(step),a=nodes[walk[j]],b=nodes[walk[j+1]],s=Math.min(1,(step-j)*1.6);
 g.strokeStyle='#cb392a';g.lineWidth=4;g.beginPath();g.arc(...(s<.5?a:b),40+3*sin(t*5),0,TAU);g.stroke();
 if(s<1){let f=.19+.62*s;let x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f;dot(x,y,11,'#fff2d7');dot(x,y,8,'#bd301d')}
 }
 if(mode===6){
 for(let j=0;j<175*(window.mzCount??1);j++){let p=seeds[j],y=(p.v*365+t*(120+p.s*300))%365-40,x=843+p.u*1160-y*.16;
 if((x>1415&&x<1850&&y>105)||(x<1430&&y>230)||x>1900)continue;
 line(x,y,x-4,y+22*p.b+7,'#c4eafd59',1.5)}
 shine(1612,127,126+6*sin(t*2.1),'#ffd18360');
 for(let j=0;j<3;j++){let f=(t*.26+j/3)%1;g.save();g.globalAlpha*=sin(f*Math.PI)*.7;g.strokeStyle='#fff0c7';g.lineWidth=3;g.beginPath();for(let k=0;k<38;k++){g.lineTo(1492+j*11+8*sin(t*2+k/13+j),260-f*86-k)}g.stroke();g.restore()}
 }
 g.restore()
}
function field(){if(mode===7)return rain();
 if(mode===0||mode===2){
 const count=Math.round((mode===2?38:15)*Math.min(1.5,Math.max(.4,W*H/1290000)));
 for(let j=0;j<Math.min(seeds.length,count*(window.mzCount??1)*(window.mzFPS<=15?.5:1));j++)drifting(seeds[j],j,mode===2)
 }else if(mode===1)sky();
 else{
 banner();
 for(let j=0;j<40;j++){
 let p=seeds[j],x=p.u*W,y=(p.v*H+H-t*(5+p.s*12)%H)%H;
 if(x>clip.left-5&&x<clip.right+5)continue;
 g.save();g.globalAlpha*=.18+.4*(1+sin(t+p.a))*.5;
 if(mode===3){g.beginPath();g.arc(x,y,2+p.b*6,0,TAU);g.strokeStyle='#36abe1aa';g.stroke()}
 if(mode===4){g.fillStyle=['#ec9ada','#6cefd6','#ffdc82'][j%3];g.fillRect(x,y,2+p.s*3,2+p.s*3)}
 if(mode===5){dot(x,y,.75+p.b,'#a88e6b88')}
 if(mode===6){shine(x+12*sin(t*.56+p.a),y,6,'#ffaf51aa');dot(x+12*sin(t*.56+p.a),y,1.35,'#ffd198')}
 g.restore()
 }
 }
}

const spectrum=['#ff6ba5','#58edff','#ffd16b','#a88bff','#52ffc2','#ff9260','#619fff','#f78fff'];
const pano=$('#skyView');
new MutationObserver(()=>{(pano.open?pano:document.body).append(layer);dirty=true;syncMotion()}).observe(pano,{attributes:true,attributeFilter:['open']});
function rain(){
 const full=pano.open, scale=Math.min(1.35,Math.max(.56,W/1330)),span=Math.min(W*.84,H*1.14);
 const count=Math.round((full?28:18)*Math.min(1.2,Math.max(.65,W/1150)));
 g.save();g.globalCompositeOperation='lighter';
 for(let j=0;j<Math.min(seeds.length,count*(window.mzCount??1)*(window.mzFPS<=15?.5:1));j++){
 const p=seeds[j],clock=t/(2.25+p.s*1.65)+j*.61803,lap=Math.floor(clock),f=(clock-lap)/.69;
 if(f>=1)continue;
 const x=W*(.22+.56*((p.u+lap*.327)%1))+(.5-f)*span;
 const angle=.49+p.b*.26;
 const y=H*(.26+.48*((p.v+lap*.427)%1))+(f-.5)*span*Math.tan(angle);
 const len=scale*(100+158*p.s),size=scale*(.8+1.3*p.b),col=spectrum[(j*3+lap)%8];
 const visible=full?.94:overText(x,y)?.52:.78;
 g.save();g.globalAlpha*=visible*Math.sin(f*Math.PI)**.68;
 g.translate(x,y);g.rotate(-angle);
 const trail=g.createLinearGradient(0,0,len,0);
 trail.addColorStop(0,'#ffffff');trail.addColorStop(.045,col);trail.addColorStop(.38,col+'bb');trail.addColorStop(1,col+'00');
 g.strokeStyle=trail;
 for(const [width,alpha] of [[9,.055],[4,.13],[1,1]]){
 g.save();g.globalAlpha*=alpha;g.lineWidth=size*width;g.beginPath();g.moveTo(0,0);g.lineTo(len,0);g.stroke();g.restore()}
 shine(0,0,13*size,col+'bb');shine(0,0,4*size,col);dot(0,0,size*1.3,'#fff');
 for(let k=1;k<=12;k++){let u=(k*.392+t*.83+p.u)%1;g.save();g.globalAlpha*=(1-u)*.9;dot(u*len*.68,Math.sin(k*8+p.a)*u*13*scale,size*.61,col);g.restore()}
 g.rotate(angle);spark(0,0,size*4.5,'#ffffffcc',1);g.restore()
 }
 g.restore()
}


function draw(now){
 if(now-last>(1000/(window.mzFPS||30)-1)){
 if(dirty)layout();
 t+=Math.min(.10,(now-last)/1000)*(window.mzSpeed??1)*(window.realmSpeed??1);last=now;
 g.clearRect(0,0,W,H);g.save();g.beginPath();g.rect(0,pano.open?0:topEdge,W,H);g.clip();
 // Keep effects over the banner and outer margins, clear of manuscript text.
 if(!pano.open){
   const y=Math.max(bodyBox.top,clip.top);
   g.beginPath();g.rect(0,0,W,H);
   g.rect(clip.left,y,clip.width,Math.max(0,clip.bottom-y));g.clip('evenodd');
 }
 g.globalAlpha=Number(strength.value)/100;field();g.restore()
 }
 frame=requestAnimationFrame(draw)
}
function syncMotion(){
 cancelAnimationFrame(frame);dirty=true;
 g.clearRect(0,0,layer.width,layer.height);
 if((!settings.cinema||pano.open)&&window.mzFPS!==0&&!page.hidden&&mode>=0&&!document.hidden&&toggle.checked&&!page.classList.contains('focused-writing')){
 last=performance.now();frame=requestAnimationFrame(draw)
 }
}
addEventListener('realm-fps',syncMotion);toggle.addEventListener('change',syncMotion);new MutationObserver(syncMotion).observe(page,{attributes:true,attributeFilter:['hidden','class']});document.addEventListener('visibilitychange',syncMotion);
new MutationObserver(syncMotion).observe(document.body,{attributes:true,attributeFilter:['data-skin','class']});
const refreshLayout=()=>{dirty=true};
addEventListener('resize',refreshLayout);
paper.addEventListener('scroll',refreshLayout,{passive:true});
new ResizeObserver(refreshLayout).observe(paper);syncMotion();
})();

})();
;(()=>{
document.querySelector('#stellarToggle').insertAdjacentHTML('afterend','<button type="button" class="quiet" id="openFont">Aa 字体</button>');
document.body.insertAdjacentHTML('beforeend',"<dialog id=\"typeLab\" aria-label=\"字体试样\">\n<div class=\"heading\"><b>墨栈 · 字体试样</b><span>TYPE STUDIES　 /　 01 — 06</span><button id=\"returnEditor\">完成</button></div>\n<div class=\"adjust\"><input type=\"text\" id=\"sentence\" aria-label=\"替换试读文字\" placeholder=\"输入你想对比的句子\" maxlength=\"96\"><label>字号<input type=\"range\" min=\"15\" max=\"24\" value=\"18\" id=\"fontPx\"><output id=\"ftPx\"></output></label><label>行距<input type=\"range\" min=\"1.4\" max=\"2.4\" step=\".1\" value=\"1.8\" id=\"fontSpace\"><output id=\"ftSp\"></output></label><button id=\"switchPaper\">深色试读</button><button id=\"typeReset\">恢复默认</button></div>\n<div class=\"samples\"></div><p class=\"hint\">点击任意字体即可应用。排版仅影响本机编辑显示，不改变文章内容。</p>\n</dialog>\n");
const lab=document.querySelector('#typeLab'),q=s=>document.querySelector(s);
const styles=[
['极简黑','技术教程','Noto Sans SC','Noto Sans SC','JetBrains Mono',900],
['书卷宋','深度长文','Noto Serif SC','Noto Serif SC','Consolas',800],
['行云楷','学习随笔','华文行楷','华文楷体','Cascadia Mono',400],
['锋芒黑','算法题解','优设标题黑','微软雅黑','JetBrains Mono',400],
['软糖圆','手帐日记','幼圆','幼圆','Cascadia Code',700],
['古籍风','人文笔记','华文新魏','仿宋','Consolas',400]
];
const page=q('#write'),key='article-studio.fonts.v1';
let selected=-1,lead=null;
try{const saved=JSON.parse(localStorage.getItem(key));if(Number.isInteger(saved?.selected)&&styles[saved.selected])selected=saved.selected;if(saved?.lead>=1.4&&saved.lead<=2.4)lead=saved.lead}catch{}
function persist(){try{localStorage.setItem(key,JSON.stringify({selected,lead}))}catch{}}
function apply(){
page.classList.toggle('fontSet',selected>=0);if(selected>=0)family(page,selected);
page.classList.toggle('customLead',lead!==null);
if(lead!==null)page.style.setProperty('--typeLead',lead);
q('#openFont').textContent='Aa '+(selected>=0?styles[selected][0]:'字体');
[...lab.querySelectorAll('.spec')].forEach((b,j)=>b.setAttribute('aria-pressed',String(selected===j)));
}
function setSize(){
const delta=+q('#fontPx').value-(parseInt(q('#type-value').textContent)||18);
for(let i=0;i<Math.abs(delta);i++)q(delta>0?'#type-up':'#type-down').click()
}
const sentence='沿着一条路走到底，再回到上一个岔路口。这就是深度优先搜索。';
function family(el,i){
const [name,use,h,b,c,w]=styles[i];
for(const [key,value] of Object.entries({headFace:'"'+h+'","Microsoft YaHei",sans-serif',bodyFace:'"'+b+'","Microsoft YaHei",sans-serif',codeFace:'"'+c+'",monospace',titleWeight:w}))el.style.setProperty('--'+key,value);
}
addEventListener('realm-type',({detail})=>{
 selected=detail.selected;lead=detail.lead;
 q('#fontPx').value=detail.size;setSize();apply();persist()
});
function choose(i){selected=i;lead=+q("#fontSpace").value;apply();persist()}
styles.forEach(([name,use,h,b,c],i)=>{
const el=document.createElement('button');el.className='spec';family(el,i);
el.innerHTML='<span class="info"><b>0'+(i+1)+'</b>'+name+'<small>'+use+'</small></span><span class="demo-title">从一条路径说起</span><span class="demo-para"></span><span class="exampleCode"><span>if</span> (!seen[i]) dfs(i);</span><span class="foot"><span>'+[...new Set([h,b])].join(' / ')+'<br>'+c+'</span><strong>应用 ↗</strong></span>';
el.onclick=()=>{choose(i);lab.close()};lab.querySelector('.samples').append(el)
});
function update(){
const px=q('#fontPx').value+'px',sp=Number(q('#fontSpace').value).toFixed(1);
q('#ftPx').textContent=px;q('#ftSp').textContent=sp;
lab.style.setProperty('--typeSize',px);lab.style.setProperty('--typeLead',sp);
lab.querySelectorAll('.demo-para').forEach(p=>p.textContent=q('#sentence').value||sentence)
}

lab.oninput=e=>{update();if(e.target.id==='fontPx')setSize();if(e.target.id==='fontSpace'){lead=+e.target.value;apply();persist()}};
q('#typeReset').onclick=()=>{selected=-1;lead=null;q('#fontPx').value=18;q('#fontSpace').value=1.9;q('#sentence').value='';setSize();update();apply();persist()};
q('#switchPaper').onclick=e=>{e.target.textContent=lab.classList.toggle('dark')?'浅色试读':'深色试读'};
q('#returnEditor').onclick=()=>lab.close();
q('#openFont').onclick=()=>{q('#fontPx').value=parseInt(q('#type-value').textContent)||18;q('#fontSpace').value=lead??1.9;update();lab.showModal();lab.scrollTop=0};
lab.addEventListener('keydown',e=>e.stopPropagation());
apply();
})();
import {initScenery,labels,makeAccents} from './landscape.js';
import {initSwitches} from './keys.js';
import {initRealm} from './realm.js';
initRealm(writer,toast);
if(window.chrome?.webview){$('toggle-menu').hidden=false;$('toggle-menu').onclick=()=>window.chrome.webview.postMessage({type:'studio-menu'})}

