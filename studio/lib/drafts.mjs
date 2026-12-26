import { isLocalImage } from './local-images.mjs';
import * as cheerio from 'cheerio';
import { fromHtml } from './source.mjs';
import { StudioError } from './runtime.mjs';

export const maxDraftHtml = 340_000;
export const draftId = (s) => typeof s === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s);
const allowed = new Set('p h1 h2 h3 h4 h5 h6 div br hr blockquote ul ol li a img pre code strong b em i s del u table thead tbody tfoot tr th td span mark sub sup'.split(' '));
const supportedLinks = (value, isImage) => {
  if (isImage && isLocalImage(value)) return value;
  if (!isImage && /^#[^\s]*$/.test(value)) return value;
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port || !u.hostname.includes('.') || u.hostname === 'localhost'
      || /(^|\.)(?:localhost|local|internal|test|invalid|onion|lan|home\.arpa)$/iu.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) return '';
    return u.href;
  } catch { return ''; }
};

export function cleanRichHtml(input) {
  if (typeof input !== 'string' || input.length > maxDraftHtml) throw new StudioError('正文过大，建议将很长的文章分章节保存。', 'draft_large', 413);
  const $ = cheerio.load(input, {}, false);
  $('script,style,template,iframe,object,embed,svg,math,meta,link,form,input,button,canvas,base,video,audio,source,textarea,select').remove();
  $('*').each((_i, el) => {
    const node = $(el); const tag = el.tagName;
    if (!allowed.has(tag)) { node.replaceWith(node.contents()); return; }
    const attrs = { ...el.attribs };
    for (const name of Object.keys(attrs)) node.removeAttr(name);
    if (tag === 'a') {
      const href = supportedLinks(attrs.href || '', false);
      if (href) node.attr('href', href); else { node.replaceWith(node.contents()); return; }
    }
    if (tag === 'img') {
      const src = supportedLinks(attrs.src || '', true);
      if (!src) { node.replaceWith(attrs.alt ? $('<span/>').text(attrs.alt.slice(0, 240)) : ''); return; }
      node.attr({ src, alt: (attrs.alt || '').slice(0, 240) });
      if (attrs.title) node.attr('title', attrs.title.slice(0, 160));
    }
    if (tag === 'code' && /^language-[\w+#.-]{1,28}$/iu.test(attrs.class || '')) node.attr('class', attrs.class);
    if (tag === 'ol' && /^\d{1,5}$/.test(attrs.start || '')) node.attr('start', attrs.start);
    if (tag === 'th' || tag === 'td') {
      for (const name of ['rowspan', 'colspan']) if (/^[1-9]\d?$/.test(attrs[name] || '')) node.attr(name, attrs[name]);
      if (/^\d{1,4}(?:,\d{1,4}){0,12}$/.test(attrs['data-colwidth'] || '')) node.attr('data-colwidth', attrs['data-colwidth']);
    }
  });
  return $.html();
}

export function draftFields(input) {
  const title = typeof input.title === 'string' ? input.title.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
  const html = cleanRichHtml(input.html);
  return { title, html };
}

export function draftArticle(input) {
  const draft = draftFields(input);
  if (!draft.title && !draft.html.replace(/<[^>]+>/g, '').trim()) throw new StudioError('请先写一些正文。', 'empty_draft');
  return fromHtml(draft.html, 'https://example.com/', { fragment: true, localDraft: true, title: draft.title || '未命名文章' });
}
