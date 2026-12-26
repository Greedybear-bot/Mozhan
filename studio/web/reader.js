import { isLocalImage } from './local-images.js';
import { createFigure } from './visuals.js';

export const categories = ['key', 'structure', 'wording', 'punctuation', 'pitfall', 'visual'];
export const categoryLabel = (key) => ({ key: '重点', structure: '结构', wording: '用词', punctuation: '标点', pitfall: '注意', visual: '图表' })[key] || key;
const selector = 'h1,h2,h3,h4,h5,h6,p,li,td,th,dt,dd';
const icons = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const make = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

function parser() {
  const md = window.markdownit({ html: false, linkify: false, typographer: false });
  md.validateLink = (url) => isLocalImage(url) || /^(?:https?:\/\/[^\s]+|#[^\s]*)$/i.test(url);
  const renderToken = md.renderer.renderToken.bind(md.renderer);
  md.renderer.rules.image = (tokens, idx, _options, env, self) => {
    const token = tokens[idx];
    token.attrSet('alt', self.renderInlineAsText(token.children, _options, env));
    const src = token.attrGet('src');
    return `<img data-source="${md.utils.escapeHtml(src || '')}" alt="${md.utils.escapeHtml(token.attrGet('alt') || '')}">`;
  };
  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const token = tokens[idx];
    if (/^https?:/i.test(token.attrGet('href') || '')) {
      token.attrSet('target', '_blank'); token.attrSet('rel', 'noopener noreferrer');
    }
    return self.renderToken(tokens, idx, options);
  };
  for (const tag of ['td_open', 'th_open']) md.renderer.rules[tag] = (tokens, idx, options) => {
    const token = tokens[idx];
    const align = /text-align:(left|right|center)/.exec(token.attrGet('style') || '')?.[1];
    if (token.attrs) token.attrs = token.attrs.filter(([key]) => key !== 'style');
    if (align) token.attrSet('class', `align-${align}`);
    if (tag === 'th_open') token.attrSet('scope', 'col');
    return renderToken(tokens, idx, options);
  };
  return md;
}

function annotate(element, items, onAnnotation) {
  const map = new Map();
  for (const item of items) {
    if (!map.has(item.block)) map.set(item.block, []);
    map.get(item.block).push(item);
  }
  const blocks = [...element.querySelectorAll(selector)].filter((node) => !node.querySelector(selector) && !node.closest('pre'));
  const seen = new Set();
  for (const [index, annotations] of map) {
    const block = blocks[index];
    if (!block) continue;
    const valid = annotations.filter((x) => block.textContent.slice(x.start, x.end) === x.focus).sort((a, b) => a.start - b.start);
    if (!valid.length) continue;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const parts = [];
    let cursor = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      parts.push({ node, start: cursor, end: cursor + node.length });
      cursor += node.length;
    }
    for (const part of parts) {
      const content = part.node.nodeValue;
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const note of valid) {
        const start = Math.max(part.start, note.start) - part.start;
        const end = Math.min(part.end, note.end) - part.start;
        if (start >= end) continue;
        frag.append(content.slice(last, start));
        const mark = make('mark', content.slice(start, end));
        mark.dataset.noteId = note.id;
        mark.dataset.category = note.category;
        mark.title = `${categoryLabel(note.category)} · ${note.note}`;
        if (!seen.has(note.id) && !part.node.parentElement?.closest('a')) {
          mark.tabIndex = 0;
          mark.setAttribute('aria-label', `${note.focus}，${categoryLabel(note.category)}：${note.note}`);
          seen.add(note.id);
        }
        mark.addEventListener('click', (event) => { if (!mark.classList.contains('unmarked')) { event.preventDefault(); onAnnotation(note.id); } });
        mark.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && !mark.classList.contains('unmarked')) { event.preventDefault(); onAnnotation(note.id); } });
        frag.append(mark);
        last = end;
      }
      if (last) { frag.append(content.slice(last)); part.node.replaceWith(frag); }
    }
  }
}

function previewImages(element) {
  for (const image of element.querySelectorAll('img[data-source]')) {
    const alt = image.alt || '文章图片';
    const url = image.dataset.source;
    if (isLocalImage(url)) { image.src = url; image.loading = 'lazy'; continue; }
    if (!/^https?:\/\//i.test(url)) { image.replaceWith(make('span', alt)); continue; }
    const button = make('button', null, 'secondary show-image'); button.type = 'button';
    button.innerHTML = icons('image'); button.append(document.createTextNode(`显示图片 · ${alt}`));
    button.addEventListener('click', (event) => {
      event.preventDefault(); image.alt = alt; image.referrerPolicy = 'no-referrer'; image.loading = 'lazy';
      image.addEventListener('error', () => { button.textContent = `图片无法加载 · ${alt}`; image.replaceWith(button); }, { once: true });
      button.replaceWith(image); image.src = url;
    });
    image.replaceWith(button);
  }
}

import { colorPreview } from './editor-vendor.js';

export function renderArticle(article, { annotations = [], diagrams = [], onAnnotation = () => {} } = {}) {
  const section = make('div', null, 'article');
  section.innerHTML = parser().render(article?.markdown || '');
  annotate(section, annotations, onAnnotation);
  previewImages(section);
  section.querySelectorAll('pre > code').forEach(colorPreview);
  for (const table of section.querySelectorAll('table')) { const wrapper = make('div', null, 'table-wrap'); table.replaceWith(wrapper); wrapper.append(table); }
  const figures = new Map(diagrams.map((d) => [d.id, d]));
  for (const p of section.querySelectorAll('p')) {
    const match = /^\[\[图表:(\d+)\]\]$/.exec(p.textContent.trim());
    if (!match) continue;
    const diagram = figures.get(Number(match[1]));
    if (diagram) { p.replaceWith(createFigure(diagram)); figures.delete(diagram.id); } else p.remove();
  }
  return section;
}

export function getAnnotationLegend(items, onToggle) {
  const wrap = make('div', null, 'legend');
  const present = new Set(items.map((x) => x.category));
  for (const category of categories) if (present.has(category)) {
    const button = make('button', categoryLabel(category), 'cat'); button.type = 'button'; button.dataset.category = category;
    button.setAttribute('aria-pressed', 'true'); button.addEventListener('click', () => onToggle(category, button));
    wrap.append(button);
  }
  return wrap;
}
