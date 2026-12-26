const STORAGE_KEY = 'article-studio.outline-collapsed.v1';

export function mountOutline(editor) {
  const $ = (id) => document.getElementById(id);
  const page = $('write');
  const panel = $('outline-panel');
  const list = $('outline-list');
  const empty = $('outline-empty');
  const paper = page?.querySelector('.editor-paper');
  const toggleBtn = $('outline-toggle');
  if (!page || !panel || !list || !empty || !paper) return { refresh() {} };

  const narrow = window.matchMedia('(max-width: 860px)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let headings = [];
  let activePos = null;
  let collapsed = false;
  let renderFrame = 0;
  let scrollFrame = 0;
  let signature = '';
  let lockUntil = 0;
  let unlockTimer = 0;

  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch {}
  let desktopPref = saved === '1';

  function applyCollapsed(value, { persist = true } = {}) {
    collapsed = Boolean(value);
    page.classList.toggle('outline-collapsed', collapsed);
    toggleBtn?.setAttribute('aria-pressed', String(!collapsed));
    if (toggleBtn) toggleBtn.title = collapsed ? '显示文章目录' : '隐藏文章目录';
    if (persist) {
      desktopPref = collapsed;
      try { localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0'); } catch {}
    }
    if (!collapsed) {
      paintActive();
      syncFromScroll();
    }
  }

  function headingElement(pos) {
    try {
      const dom = editor.view.nodeDOM(pos);
      if (!dom) return null;
      return dom.nodeType === Node.ELEMENT_NODE ? dom : dom.parentElement;
    } catch { return null; }
  }

  function collect() {
    const items = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'heading') return;
      const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 2));
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      items.push({ pos, level, text: text || '未命名标题' });
    });
    return items;
  }

  function paintActive() {
    const buttons = list.querySelectorAll('.outline-item');
    let current = null;
    for (const button of buttons) {
      const on = Number(button.dataset.pos) === activePos;
      button.classList.toggle('is-active', on);
      if (on) { button.setAttribute('aria-current', 'location'); current = button; }
      else button.removeAttribute('aria-current');
    }
    if (current && !collapsed) revealInPanel(current);
  }

  function revealInPanel(button) {
    const box = list.getBoundingClientRect();
    const item = button.getBoundingClientRect();
    if (item.top < box.top + 4) list.scrollTop += item.top - box.top - 4;
    else if (item.bottom > box.bottom - 4) list.scrollTop += item.bottom - box.bottom + 4;
  }

  function setActive(pos) {
    if (pos === activePos) { paintActive(); return; }
    activePos = pos;
    paintActive();
  }

  function syncFromSelection() {
    if (!headings.length) return;
    const from = editor.state.selection.from;
    let current = headings[0];
    for (const heading of headings) {
      if (heading.pos <= from) current = heading; else break;
    }
    setActive(current.pos);
  }

  function syncFromScroll() {
    if (!headings.length || collapsed) return;
    if (performance.now() < lockUntil) return;
    let current = headings[0];
    if (paper.scrollHeight - paper.scrollTop - paper.clientHeight < 16) {
      current = headings[headings.length - 1];
    } else {
      const line = paper.getBoundingClientRect().top + 96;
      for (const heading of headings) {
        const el = headingElement(heading.pos);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= line) current = heading; else break;
      }
    }
    setActive(current.pos);
  }

  function render() {
    const next = collect();
    headings = next;
    const nextSignature = next.map((h) => `${h.pos}:${h.level}:${h.text}`).join('|');
    empty.hidden = next.length > 0;
    list.hidden = next.length === 0;
    panel.classList.toggle('is-empty', next.length === 0);
    if (!next.length) {
      signature = '';
      activePos = null;
      list.replaceChildren();
      return;
    }
    if (nextSignature !== signature) {
      signature = nextSignature;
      const minLevel = Math.min(...next.map((h) => h.level));
      const fragment = document.createDocumentFragment();
      for (const heading of next) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'outline-item';
        const depth = Math.min(4, Math.max(0, heading.level - minLevel));
        button.dataset.pos = String(heading.pos);
        button.dataset.level = String(heading.level);
        button.dataset.depth = String(depth);
        button.title = heading.text;
        const text = document.createElement('span');
        text.className = 'outline-text';
        text.textContent = heading.text;
        button.append(text);
        fragment.append(button);
      }
      list.replaceChildren(fragment);
      if (!next.some((h) => h.pos === activePos)) activePos = null;
    }
    if (activePos === null) syncFromSelection();
    else paintActive();
  }

  function scheduleRender() {
    if (renderFrame) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      render();
    });
  }

  list.addEventListener('click', (event) => {
    const button = event.target.closest('.outline-item');
    if (!button) return;
    const pos = Number(button.dataset.pos);
    const el = headingElement(pos);
    if (!el) return;
    const top = paper.scrollTop + el.getBoundingClientRect().top - paper.getBoundingClientRect().top - 20;
    const instant = reduced.matches;
    lockUntil = performance.now() + (instant ? 80 : 620);
    clearTimeout(unlockTimer);
    unlockTimer = setTimeout(() => { lockUntil = 0; syncFromScroll(); }, instant ? 90 : 660);
    setActive(pos);
    paper.scrollTo({ top: Math.max(0, top), behavior: instant ? 'auto' : 'smooth' });
  });

  paper.addEventListener('scroll', () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      syncFromScroll();
    });
  }, { passive: true });

  $('outline-toggle')?.addEventListener('click', () => applyCollapsed(!collapsed, { persist: !narrow.matches }));
  $('outline-close')?.addEventListener('click', () => {
    applyCollapsed(true, { persist: !narrow.matches });
    $('outline-toggle')?.focus({ preventScroll: true });
  });
  narrow.addEventListener('change', (event) => {
    if (event.matches) { if (!collapsed) applyCollapsed(true, { persist: false }); }
    else applyCollapsed(desktopPref, { persist: false });
  });
  document.addEventListener('pointerdown', (event) => {
    if (!narrow.matches || collapsed) return;
    if (event.target.closest?.('#outline-panel, #outline-toggle')) return;
    applyCollapsed(true, { persist: false });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !narrow.matches || collapsed || $('dialog')?.open) return;
    applyCollapsed(true, { persist: false });
    toggleBtn?.focus({ preventScroll: true });
  });

  editor.on('transaction', scheduleRender);
  // 窄屏默认收起为抽屉，避免遮挡正文；桌面端沿用上次的展开偏好。
  applyCollapsed(narrow.matches ? true : saved === '1', { persist: false });
  scheduleRender();

  return {
    refresh() { signature = ''; scheduleRender(); },
    get collapsed() { return collapsed; },
  };
}
