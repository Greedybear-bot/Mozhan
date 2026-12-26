import { isLocalImage } from './local-images.mjs';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import * as cheerio from 'cheerio';
import ipaddr from 'ipaddr.js';
import Turndown from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { maxArticle, StudioError } from './runtime.mjs';

const maxBytes = 5_000_000;
const textRun = (s) => s.replace(/\s+/g, ' ').trim();
export const isCsdn = (u) => u.hostname === 'blog.csdn.net' || u.hostname.endsWith('.blog.csdn.net');
const suppliedTitle = (s) => textRun(s).slice(0, 180);
const editorialTitle = (s) => textRun(s).replace(/(?:[_\s-]+CSDN博客|[ _]+CSDN)$/i, '').slice(0, 180);
const articleError = (text, code = 'source_body') => new StudioError(text, code);

export function isPublicIp(text) {
  try {
    const address = ipaddr.process(text.split('%')[0]);
    if (address.range() !== 'unicast') return false;
    if (address.kind() === 'ipv6') return address.match(ipaddr.parse('2000::'), 3);
    return !address.match(ipaddr.parse('192.0.0.0'), 24) && !address.match(ipaddr.parse('192.88.99.0'), 24)
      && !address.match(ipaddr.parse('198.18.0.0'), 15);
  } catch { return false; }
}

export function publicUrl(input) {
  let url;
  try { url = new URL(input.trim().replace(/^<|>$/g, '')); }
  catch { throw articleError('请输入一篇完整的 HTTP 或 HTTPS 文章链接。', 'invalid_url'); }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2400
    || (!isIP(hostname) && (!hostname.includes('.') || /(^|\.)(localhost|local|internal|test|invalid|onion|lan|home\.arpa)$/.test(hostname)))
    || (isIP(hostname) && !isPublicIp(hostname))) {
    throw articleError('工作台只读取无需凭据的公开网页地址。', 'non_public_url');
  }
  url.hash = '';
  return url;
}

async function getAddress(url, signal) {
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host)) return { address: host, family: isIP(host) };
  signal.throwIfAborted();
  const answers = await lookup(host, { all: true });
  signal.throwIfAborted();
  if (!answers.length || answers.some((result) => !isPublicIp(result.address))) {
    throw articleError('文章地址解析到了非公开网络，请使用公开链接或粘贴正文。', 'non_public_url');
  }
  return answers.find((x) => x.family === 4) || answers[0];
}

function openPublicPage(url, address, signal) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method: 'GET', signal, agent: false, family: address.family, autoSelectFamily: false,
      lookup(_host, options, callback) {
        if (options?.all) callback(null, [address]);
        else callback(null, address.address, address.family);
      },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ArticleStudio/1.0',
        Accept: 'text/html,application/xhtml+xml,text/markdown,text/plain;q=0.9',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
        'Accept-Encoding': 'gzip, br, deflate',
      },
    }, resolve);
    req.once('error', reject);
    req.setTimeout(11000, () => req.destroy(new Error('timeout')));
    req.end();
  });
}

async function bodyBytes(res) {
  const encoding = res.headers['content-encoding'];
  const decoder = encoding === 'gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : encoding === 'deflate' ? createInflate() : null;
  const content = decoder ? res.pipe(decoder) : res;
  if (decoder) res.once('error', (error) => decoder.destroy(error));
  let size = 0;
  const buffers = [];
  for await (const block of content) {
    size += block.length;
    if (size > maxBytes) {
      res.destroy();
      throw articleError('网页文件过大，请粘贴文章正文再继续。', 'source_large');
    }
    buffers.push(block);
  }
  return Buffer.concat(buffers);
}

export async function fetchPublicPage(target, userSignal) {
  const signal = AbortSignal.any([userSignal ?? new AbortController().signal, AbortSignal.timeout(20000)]);
  let url = publicUrl(target);
  for (let i = 0; i < 5; i++) {
    signal.throwIfAborted();
    const resolved = await getAddress(url, signal);
    const res = await openPublicPage(url, resolved, signal);
    const type = String(res.headers['content-type'] || '');
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.destroy();
      const next = publicUrl(new URL(res.headers.location, url).href);
      if (url.protocol === 'https:' && next.protocol !== 'https:') throw articleError('链接重定向到了非加密地址，请粘贴正文。', 'source_redirect');
      url = next;
      continue;
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      res.destroy();
      const status = res.statusCode;
      if ([401, 403, 412, 418, 429, 521].includes(status)) throw articleError(`站点限制了直接读取（HTTP ${status}）。可在浏览器打开原文，再从侧栏导入或粘贴正文。`, 'source_blocked');
      if ([404, 410].includes(status)) throw articleError('这个页面已找不到。请确认链接，或粘贴可以访问的正文。', 'source_missing');
      throw articleError(`页面暂时无法读取（HTTP ${status}）。可稍后重试或粘贴正文。`, 'source_http');
    }
    if (type && !/^(text\/(?:html|plain|markdown)\b|application\/xhtml\+xml\b)/i.test(type)) {
      res.destroy(); throw articleError('当前链接不是可读取的网页或 Markdown 正文。', 'source_format');
    }
    const bytes = await bodyBytes(res);
    const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1]
      || /charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString('latin1'))?.[1] || 'utf-8';
    let body;
    try { body = new TextDecoder(charset).decode(bytes); }
    catch { body = bytes.toString('utf8'); }
    return { url: url.href, body, type };
  }
  throw articleError('文章链接重定向次数过多。请直接提供最终文章链接。', 'source_redirect');
}

const noise = 'script,style,noscript,template,iframe,nav,footer,form,button,svg,canvas,.hljs-button,.hide-article-box,.article-recommend,.recommend-box,.toolbar-advert,.passport-login-container,.copy-btn,.line-numbers-rows,.code-line-numbers,.code-language-label';
const turn = new Turndown({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-', emDelimiter: '*', strongDelimiter: '**' });
turn.use(gfm);
turn.addRule('siteCode', {
  filter: 'pre',
  replacement(_content, node) {
    const raw = node.querySelector('code')?.textContent ?? node.textContent;
    const combined = `${node.className} ${node.querySelector('code')?.className || ''}`;
    const language = /(?:lang(?:uage)?-)([\w+#.\-]+)/i.exec(combined)?.[1] || /\bprettyprint\s+([a-z0-9_+#.-]+)/i.exec(combined)?.[1] || '';
    const text = raw.replace(/\r\n?/g, '\n').replace(/^\n/, '').replace(/\n$/, '');
    const delimiter = '`'.repeat(Math.max(3, 1 + Math.max(0, ...(text.match(/`+/g) || []).map((s) => s.length))));
    return `\n\n${delimiter}${language}\n${text}\n${delimiter}\n\n`;
  },
});

turn.addRule('remoteImage', {
  filter: 'img',
  replacement(_content, node) {
    const src = node.getAttribute('src');
    if (!src) return (node.getAttribute('alt') || '').replace(/[\n\r]+/g, ' ');
    const alt = (node.getAttribute('alt') || '').replace(/[\n\r]+/g, ' ').replace(/([\\\[\]])/g, '\\$1');
    // CSDN 的转存判断直接检查圆括号内的前缀，不会先剥掉尖括号。
    const direct = isLocalImage(src) || /^https?:\/\/(?:i-blog\.csdnimg\.cn|img-blog\.csdnimg\.cn|img-blog\.csdn\.net|imgconvert\.csdnimg\.cn|img-service\.csdnimg\.cn)\/[^\s()<>\\]*$/i.test(src);
    return `![${alt}](${direct ? src : `<${src}>`})`;
  },
});

function normalizeReference(value, url) {
  if (!value || value.startsWith('#')) return value;
  try {
    const target = new URL(value, url);
    return ['https:', 'http:'].includes(target.protocol) && !target.username && !target.password ? target.href : '';
  } catch { return ''; }
}

function pickArticle($, csdn) {
  const selectors = csdn ? ['#content_views', '#article_content', '.blog-content-box article', 'article'] :
    ['[itemprop="articleBody"]', 'article .post-content', 'article', '.markdown-body', '.entry-content', '.post-content', '.article-content', 'main'];
  const measured = (el) => textRun(el.text()).length;
  for (const selector of selectors) {
    const candidates = $(selector).toArray().map((el) => $(el)).filter((el) => measured(el) >= 45);
    if (candidates.length) return candidates.sort((a, b) => measured(b) - measured(a))[0];
  }
  if (csdn) return null;
  const candidates = $('section, div').toArray().map((node) => $(node)).filter((el) => el.children('p,pre,blockquote').length >= 3 && measured(el) >= 250);
  return candidates.sort((a, b) => measured(b) - measured(a))[0] || null;
}

export function fromHtml(html, url, options = {}) {
  const $ = cheerio.load(html);
  const csdn = isCsdn(new URL(url));
  const title = (options.localDraft ? suppliedTitle : editorialTitle)(options.title || $('h1.title-article').first().text() || $('meta[property="og:title"]').attr('content') || $('article h1').first().text() || $('title').first().text());
  $(noise).remove();
  const body = options.fragment ? $('body') : pickArticle($, csdn);
  if (!body || /^(登录|验证码|访问受限|Just a moment|Access Denied|Security Check)/i.test(title)) {
    throw articleError('没有读到文章正文。请在浏览器确认页面已显示完整正文，再导入或粘贴。');
  }
  if (body.find('.hide-article-box,.article-copyright,.login-required,.member-content-mask').filter('.login-required,.member-content-mask').length) {
    throw articleError('正文可能只显示了预览，请使用有权查看的完整正文。', 'source_incomplete');
  }
  body.find('h1').first().each((_i, el) => { if ((options.localDraft ? suppliedTitle : editorialTitle)($(el).text()) === title) $(el).remove(); });
  body.find('.katex-display,.katex').each((_i, el) => {
    const node = $(el);
    if (!node.parent().length || node.parents('.katex-display').length) return;
    const tex = node.find('annotation[encoding="application/x-tex"]').first().text().trim();
    if (!tex || tex.includes('$$')) return;
    if (node.hasClass('katex-display')) node.replaceWith($('<p/>').text(`$$${tex}$$`));
    else node.replaceWith($('<span/>').text(`$${tex}$`));
  });
  body.find('a').each((_i, el) => {
    const link = $(el);
    const value = normalizeReference(link.attr('href'), url);
    if (value) link.attr('href', value);
    else link.replaceWith(link.contents());
  });
  body.find('img').each((_i, el) => {
    const img = $(el);
    const value = options.localDraft && isLocalImage(img.attr('src')) ? img.attr('src') : normalizeReference(img.attr('data-original') || img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src'), url);
    if (value && !value.startsWith('#')) img.attr('src', value);
    else img.removeAttr('src');
  });
  const markdown = turn.turndown(body.html() || '').trim();
  return articleFromInput({ url: options.localDraft ? '' : url, title, markdown }, { via: options.localDraft ? 'draft' : options.fragment ? 'browser' : 'link', min: options.localDraft ? 10 : options.fragment ? 25 : 45 });
}

function canonical(url) {
  const result = new URL(url.href);
  for (const key of [...result.searchParams.keys()]) if (/^(spm|share_token|utm_.*)$/i.test(key)) result.searchParams.delete(key);
  return result;
}

export function articleFromInput(input, options = {}) {
  const url = typeof input.url === 'string' && input.url.trim() ? canonical(publicUrl(input.url)).href : '';
  let markdown = typeof input.markdown === 'string' ? input.markdown.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trim() : '';
  if (markdown.length < (options.min ?? 15)) throw articleError('正文内容太少，请提供更完整的文字。', 'source_short');
  if (markdown.length > maxArticle) throw articleError(`正文超过 ${maxArticle.toLocaleString('zh-CN')} 个字符。请按章节分次提交，避免遗漏。`, 'source_large');
  const explicit = typeof input.title === 'string' ? input.title : '';
  const first = /^#\s+([^\n]+)\n/.exec(markdown)?.[1];
  const title = suppliedTitle(explicit || first || '') || '未命名文章';
  if (first && suppliedTitle(first) === title) markdown = markdown.slice(markdown.indexOf('\n') + 1).trim();
  if (!markdown) throw articleError('标题下面还没有正文。', 'source_short');
  return { title, url, markdown, via: options.via || 'paste' };
}

export async function getArticle(input, signal) {
  if (typeof input.markdown === 'string' && input.markdown.trim()) return articleFromInput(input);
  if (typeof input.url !== 'string' || !input.url.trim()) throw articleError('请先贴入一篇文章链接，或切换到粘贴正文。', 'source_missing');
  const u = publicUrl(input.url);
  if (isCsdn(u) && !/\/article\/details\/\d+/.test(u.pathname)) throw articleError('这是博客主页。请粘贴具体文章详情页的链接。', 'article_url_required');
  const candidates = [canonical(u).href, u.href];
  if (/^(xieliyu\.blog\.csdn\.net|blog\.csdn\.net)$/.test(u.hostname) && /(?:2502_93799892\/)?article\/details\/(\d+)/.test(u.pathname)) {
    const id = /\/article\/details\/(\d+)/.exec(u.pathname)[1];
    if (u.hostname === 'xieliyu.blog.csdn.net') candidates.push(`https://blog.csdn.net/2502_93799892/article/details/${id}`);
    else if (u.pathname.startsWith('/2502_93799892/')) candidates.push(`https://xieliyu.blog.csdn.net/article/details/${id}`);
  }
  let failure;
  for (const target of new Set(candidates)) {
    signal?.throwIfAborted();
    try {
      const page = await fetchPublicPage(target, signal);
      if (/^text\/(?:markdown|plain)\b/i.test(page.type)) return articleFromInput({ url: page.url, markdown: page.body }, { via: 'link' });
      return fromHtml(page.body, page.url);
    } catch (error) {
      signal?.throwIfAborted();
      failure ??= error;
      if (['non_public_url', 'source_large', 'source_incomplete'].includes(error.code)) throw error;
    }
  }
  if (failure instanceof StudioError) throw failure;
  throw articleError('当前网络未能读取这篇文章。你可以在浏览器打开后从侧栏导入，或粘贴正文重试。', 'source_network');
}
