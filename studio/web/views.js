import { publication, imageGuide, articleBundle } from './local-images.js';
import { categoryLabel, getAnnotationLegend, renderArticle } from './reader.js';
import { downloadBlob } from './visuals.js';

export const esc = (value) => String(value ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c]);
const fmtDate = (value) => value ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '';
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const empty = (text) => `<div class="empty">${esc(text)}</div>`;
const category = (key) => `<span class="cat" data-category="${esc(key)}">${esc(categoryLabel(key))}</span>`;
const elements = (tag, css, html) => { const el = document.createElement(tag); if (css) el.className = css; if (html) el.innerHTML = html; return el; };
const link = (url, label) => /^https?:\/\//i.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ${icon('external')}</a>` : '';
const alertList = (title, items) => items?.length ? `<div class="notice"><strong>${esc(title)}</strong><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';

function report(result) {
  return [
    `# ${result.title} · 学习笔记`, result.article?.url ? `来源 ${result.article.url}` : '', result.summary || '',
    ...((result.rules || []).map((rule) => `## ${rule.label}\n\n${rule.rule}\n\n适用情形 ${rule.applies}\n\n> ${rule.evidence}`)),
    ...(result.limits?.length ? [`## 使用时注意\n\n${result.limits.map((s) => `- ${s}`).join('\n')}`] : []),
  ].filter(Boolean).join('\n\n');
}

export function renderResult(result, { copy, goProfile, toast } = {}) {
  const root = elements('div', 'surface');
  const article = result.article || { title: result.title, url: '', markdown: '' };
  const learning = result.mode === 'learn';
  const marked = result.annotations || [];
  const modeLabel = learning ? '学习结果' : '优化草稿';
  const inputMarkdown = learning ? article.markdown : result.markdown;
  const diagrams = learning ? [] : result.diagrams || [];
  const copyText = learning ? report(result) : result.publishMarkdown;
  const { text, pictures } = learning ? { text: copyText, pictures: [] } : publication(copyText);
  const count = learning ? `${result.rules?.length || 0} 条可复用建议` : `${marked.length} 处阅读标记`;
  const stored = learning && result.learning ? '<span class="result-stamp">已写入写作档案</span>' : '';
  const head = elements('div', 'result-head', `<p class="kicker"><span>${learning ? '03' : '02'}</span> ${modeLabel}</p><h2 tabindex="-1">${esc(result.title || article.title)}</h2><p class="summary">${esc(result.summary || '')}</p><div class="result-meta">${link(article.url, '查看来源')}<span>${count}</span>${stored}</div>${result.storageWarning ? alertList('保存提醒', [result.storageWarning]) : ''}`);
  const tools = elements('div', 'result-tools');
  const buttons = elements('div', 'buttons');
  const copyBtn = elements('button', 'primary', `${icon('copy')}${learning ? '复制学习笔记' : '一键复制 Markdown'}`); copyBtn.type = 'button';
  copyBtn.addEventListener('click', () => copy?.(text, pictures.length ? '已复制正文，请按编号在 CSDN 补入本地图片' : learning ? '已复制学习笔记' : '已复制 Markdown，可粘贴到 CSDN'));
  const download = elements('button', 'quiet', `${icon('download')}下载 Markdown`); download.type = 'button';
  if (pictures.length) download.textContent = '下载 Markdown 和图片（ZIP）';
  download.addEventListener('click', async () => {
    if (pictures.length) {
      download.disabled = true;
      try { downloadBlob(await articleBundle(copyText, pictures), (result.title || '文章') + '-含图片.zip'); }
      catch (err) { toast?.(err.message || '打包失败，请检查本地图片'); }
      finally { download.disabled = false; }
      return;
    } downloadBlob(new Blob([copyText], { type: 'text/markdown;charset=utf-8' }), `${result.title || '文章'}${learning ? '-学习笔记' : '-优化稿'}.md`); toast?.('已下载 Markdown 文件'); });
  buttons.append(copyBtn, download);
  if (learning && result.learning) { const profile = elements('button', 'quiet', '查看写作档案'); profile.type = 'button'; profile.addEventListener('click', goProfile); buttons.append(profile); }
  const segments = elements('div', 'segments result-tabs'); segments.setAttribute('role', 'group'); segments.setAttribute('aria-label', '结果显示方式');
  const tabs = learning ? { preview: '标记原文', evidence: '学习建议' } : { preview: '优化预览', compare: '原文对照', markdown: 'Markdown' };
  for (const [key, text] of Object.entries(tabs)) {
    const button = elements('button', '', text); button.type = 'button'; button.dataset.tab = key;
    button.setAttribute('aria-pressed', String(key === 'preview')); button.addEventListener('click', () => selectTab(key)); segments.append(button);
  }
  tools.append(buttons, segments);
  const body = elements('div', 'result-body');
  const documentPane = elements('div', 'result-document');
  const notesPane = elements('aside', 'margin-notes');
  const preview = elements('div', ''); preview.dataset.pane = 'preview';
  preview.append(renderArticle({ markdown: inputMarkdown }, { annotations: marked, diagrams, onAnnotation: (id) => selectNote(id, false) }));
  documentPane.append(preview);
  if (!learning) {
    const pane = elements('div', 'result-compare'); pane.dataset.pane = 'compare'; pane.hidden = true;
    const left = elements('section', '', '<h3>原文</h3>'); left.append(renderArticle(article));
    const right = elements('section', '', '<h3>优化稿</h3>'); right.append(renderArticle({ markdown: inputMarkdown }, { diagrams }));
    pane.append(left, right); documentPane.append(pane);
    const markdownPane = elements('div', 'markdown-copy', '<label>可发布的 Markdown<textarea readonly spellcheck="false"></textarea></label>');
    markdownPane.dataset.pane = 'markdown'; markdownPane.hidden = true; markdownPane.querySelector('textarea').value = text; documentPane.append(markdownPane);
  } else {
    const evidencePane = elements('div', '', '<h3 class="evidence-heading">可以用在下一篇文章的方法</h3>');
    evidencePane.dataset.pane = 'evidence'; evidencePane.hidden = true;
    const list = elements('div', 'rule-grid');
    for (const rule of result.rules || []) list.append(ruleCard(rule, true));
    if (list.children.length) evidencePane.append(list); else evidencePane.insertAdjacentHTML('beforeend', empty('这篇文章没有产生可核实的学习建议。'));
    evidencePane.insertAdjacentHTML('beforeend', alertList('使用时注意', result.limits)); documentPane.append(evidencePane);
  }

  notesPane.innerHTML = `<h3>${learning ? '彩色批注' : '编辑标记'}</h3><p>${learning ? '点击批注定位原句。标点会标到实际符号。' : '点击批注定位改稿中的读者提示。'}</p>`;
  const legend = getAnnotationLegend(marked, (key, button) => {
    const visible = button.getAttribute('aria-pressed') === 'true'; button.setAttribute('aria-pressed', String(!visible));
    notesPane.querySelectorAll(`.annotation[data-category="${CSS.escape(key)}"]`).forEach((node) => { node.hidden = visible; });
    preview.querySelectorAll(`mark[data-category="${CSS.escape(key)}"]`).forEach((node) => {
      node.classList.toggle('unmarked', visible);
      if (visible && node.hasAttribute('tabindex')) { node.dataset.canFocus = 'true'; node.removeAttribute('tabindex'); }
      if (!visible && node.dataset.canFocus) node.tabIndex = 0;
    });
  });
  notesPane.append(legend);
  const notes = elements('div', 'notes-group');
  for (const note of marked) {
    const example = note.focus === note.quote ? '' : `<span class="note-quote">${esc(note.quote)}</span>`;
    const button = elements('button', 'annotation', `${category(note.category)}<strong>${esc(note.focus || note.quote)}</strong>${example}<span>${esc(note.note)}</span>`);
    button.type = 'button'; button.dataset.noteId = note.id; button.dataset.category = note.category;
    button.addEventListener('click', () => selectNote(note.id, true)); notes.append(button);
  }
  if (!marked.length) notes.innerHTML = empty('这次没有可在正文逐字定位的标记。');
  notesPane.append(notes);
  if (result.checks?.length) notesPane.insertAdjacentHTML('beforeend', alertList('复制前请核对', result.checks));
  if (result.review?.length) notesPane.insertAdjacentHTML('beforeend', alertList('编辑提醒', result.review));
  if (result.changes?.length) {
    notesPane.insertAdjacentHTML('beforeend', `<h3>调整内容</h3><ul class="edition-list">${result.changes.map((x) => `<li><strong>${esc(x.location)}</strong>${esc(x.detail)}</li>`).join('')}</ul>`);
  }
  if (result.appliedRules?.length) notesPane.insertAdjacentHTML('beforeend', `<h3>采用的写作手法</h3><ul class="edition-list">${result.appliedRules.map((rule) => `<li><strong>${esc(rule.label)}</strong>${esc(/xieliyu/i.test(rule.source)?'基础写作建议':rule.source)}</li>`).join('')}</ul>`);
  body.append(documentPane, notesPane); root.append(head, tools);
  if (pictures.length) root.append(imageGuide(pictures, toast));
  root.append(body);

  function selectTab(key) {
    for (const pane of root.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== key;
    for (const button of root.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', String(button.dataset.tab === key));
  }
  function selectNote(id, goToText) {
    if (!id) return;
    const key = CSS.escape(id);
    if (!goToText) {
      const card = notes.querySelector(`[data-note-id="${key}"]`);
      card?.focus({ preventScroll: true }); card?.scrollIntoView({ block: 'nearest' });
      return;
    }
    selectTab('preview');
    const hits = [...preview.querySelectorAll(`mark[data-note-id="${key}"]`)];
    if (!hits.length) return;
    (hits.find((x) => x.hasAttribute('tabindex')) || hits[0]).focus({ preventScroll: true });
    hits[0].scrollIntoView({ block: 'center' });
    hits.forEach((hit) => hit.classList.add('active'));
    setTimeout(() => hits.forEach((hit) => hit.classList.remove('active')), 1350);
  }
  return root;
}

function ruleCard(rule, evidence = false) {
  return elements('article', 'rule', `${category(rule.category)}<h3>${esc(rule.label)}</h3><p>${esc(rule.rule)}</p><p><strong>适用</strong> ${esc(rule.applies)}</p>${evidence && rule.evidence ? `<blockquote>“${esc(rule.evidence)}”</blockquote>` : ''}`);
}

export function renderProfile(data, { onChange, confirmRemove } = {}) {
  const root = elements('div', '', '<header class="page-head"><p class="kicker"><span>05</span> 写作资料</p><h1>写作档案</h1><p>管理优化文章时采用的写作建议。</p></header>');
  const base = data.baseline;
  if (!base) { root.insertAdjacentHTML('beforeend', empty('还没有读到默认参考，重新打开此页再试。')); return root; }
  const standard = elements('section', 'surface profile-section', `<h2>${icon('bookmark')}基础写作建议</h2><p class="section-intro">已读 ${base.sources.length} 篇样文。借鉴的是讲解方法，编辑时优先保留你的表达和原文事实。</p>`);
  const grid = elements('div', 'rule-grid');
  for (const rule of base.rules) grid.append(ruleCard(rule));
  const sources = elements('details', 'subdetails', `<summary>样文出处和阅读记录 · ${base.sources.length} 篇</summary><ol class="source-list">${base.sources.map((entry) => `<li>${link(entry.url, entry.title)} <small>· ${esc(entry.origin)}</small><p>${esc(entry.observation)}</p></li>`).join('')}</ol>`);
  standard.append(grid, sources);
  const learned = elements('section', 'surface profile-section', `<h2>${icon('learn')}从文章中学到的建议</h2><p class="section-intro">启用的建议会参与后续优化。学习时保留来源和证据，已有草稿保持不变。</p>`);
  if (!data.learning.length) learned.insertAdjacentHTML('beforeend', empty('还没有新增建议。可在「学习文章」中选择一篇参考稿。'));
  else {
    const list = elements('div', 'article-list');
    for (const source of data.learning) {
      const item = elements('details', 'library-entry', `<summary>${esc(source.title)}</summary><div class="entry-meta"><span>${fmtDate(source.learnedAt)}</span><span>${source.rules.length} 条建议</span>${link(source.url, '原文')}</div>`);
      item.dataset.sourceId = source.id;
      const actions = elements('div', 'row-actions');
      const status = elements('label', 'checkline', '<input type="checkbox">整篇启用');
      const toggle = status.querySelector('input'); toggle.checked = source.enabled; toggle.setAttribute('aria-label', `启用 ${source.title} 的学习建议`);
      toggle.addEventListener('change', () => onChange(source.id, { enabled: toggle.checked }));
      const remove = elements('button', 'quiet', `${icon('bin')}删除学习档案`); remove.type = 'button'; remove.addEventListener('click', () => confirmRemove(source));
      actions.append(status, remove); item.append(actions);
      const rules = elements('div', 'rule-grid');
      for (const rule of source.rules) {
        const card = ruleCard(rule, true);
        const option = elements('label', 'checkline', '<input type="checkbox">使用这条建议'); const field = option.querySelector('input');
        field.checked = rule.enabled; field.setAttribute('aria-label', `启用 ${rule.label}`);
        field.addEventListener('change', () => onChange(source.id, { ruleId: rule.id, enabled: field.checked }));
        card.append(option); rules.append(card);
      }
      item.append(rules); list.append(item);
    }
    learned.append(list);
  }
  root.append(standard, learned);
  return root;
}

export function renderHistory(history, { onOpen, onRemove, onClear, goProfile } = {}) {
  const root = elements('div', '', '<header class="page-head"><p class="kicker"><span>06</span> 写作资料</p><h1>处理历史</h1><p>最多保留最近 30 条处理记录。草稿箱和写作档案单独保存。</p></header>');
  const section = elements('section', 'surface profile-section');
  const clear = elements('button', 'danger', '清空处理历史'); clear.type = 'button'; clear.disabled = !history.length; clear.addEventListener('click', onClear);
  const list = elements('div', 'article-list');
  list.classList.add('history-list');
  if (!history.length) list.innerHTML = empty('还没有处理记录。完成一次优化或学习后，会在这里留下记录。');
  for (const item of history) {
    const row = elements('div', 'history-row', `<div><h3>${esc(item.title || '未命名文章')}</h3><div class="entry-meta"><span>${item.mode === 'learn' ? '学习文章' : '优化文章'}</span><span>${fmtDate(item.createdAt)}</span></div></div>`);
    const buttons = elements('div', 'row-actions');
    const open = elements('button', 'secondary', item.hasDraft ? '打开优化稿' : '查看写作档案'); open.type = 'button';
    open.addEventListener('click', () => item.hasDraft ? onOpen(item.id) : goProfile(item.sourceId));
    const remove = elements('button', 'quiet', '删除记录'); remove.type = 'button'; remove.addEventListener('click', () => onRemove(item));
    buttons.append(open, remove); row.append(buttons); list.append(row);
  }
  section.append(clear, list); root.append(section);
  return root;
}
