import { isLocalImage } from './local-images.mjs';
import MarkdownIt from 'markdown-it';
import * as cheerio from 'cheerio';

export const categories = ['key', 'structure', 'wording', 'punctuation', 'pitfall', 'visual'];
export const blockSelector = 'h1,h2,h3,h4,h5,h6,p,li,td,th,dt,dd';
export const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
md.validateLink = (url) => isLocalImage(url) || /^(?:https?:\/\/[^\s]+|#[^\s]*)$/i.test(url);
const marker = /^\[\[图表:(\d{1,2})\]\]$/u;
const trim = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const punctuation = /[，；：。、？！“”‘’（）…—《》〈〉,.!?;:()[\]"']/u;
const units = '次\\/秒|请求\\/秒|requests\\/s|毫秒|微秒|分钟|小时|字节|Mbps|MB\\/s|QPS|TPS|MiB|GiB|GB|MB|KB|kHz|MHz|GHz|ms|µs|μs|%|‰|秒|元|千瓦';
const metricPattern = new RegExp(`(?<![A-Za-z\\d_.])[-+]?\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:${units})(?![a-z])`, 'gu');
const unitHeader = new RegExp(`(?:[（(]\\s*(?:单位\\s*[:：]\\s*)?(${units})\\s*[)）]|(?:单位\\s*[:：]|[/／])\\s*(${units}))\\s*$`, 'u');
const unitExact = new RegExp(`^(?:${units})$`, 'u');
const numberLiteral = /^[-+]?\d+(?:,\d{3})*(?:\.\d+)?$/u;

const metricKey = (s) => s.normalize('NFKC').replace(/[\s,]/gu, '');

export function readingBlocks(markdown) {
  const $ = cheerio.load(md.render(markdown), {}, false);
  return $(blockSelector).toArray().filter((el) => !$(el).find(blockSelector).length && !$(el).parents('pre').length)
    .map((el, index) => ({ index, tag: el.tagName, text: $(el).text() }));
}

export function locate(blocks, quote, block = -1) {
  if (!quote) return null;
  const search = (entry) => {
    const start = entry.text.indexOf(quote);
    return start !== -1 && entry.text.indexOf(quote, start + 1) === -1 ? { block: entry.index, start } : null;
  };
  if (Number.isInteger(block) && block >= 0 && blocks[block]) {
    const preferred = search(blocks[block]);
    if (preferred) return preferred;
  }
  const hits = [];
  for (const item of blocks) {
    if (!item.text.includes(quote)) continue;
    hits.push(search(item));
    if (hits.length > 1) return null;
  }
  return hits.length === 1 ? hits[0] : null;
}

export function verifyAnnotations(raw, markdown) {
  if (!Array.isArray(raw)) return [];
  const blocks = readingBlocks(markdown);
  const annotations = [];
  const candidates = raw.slice(0, 40).sort((a, b) => Number(b?.category === 'punctuation') - Number(a?.category === 'punctuation'));
  for (const item of candidates) {
    const category = item?.category;
    const quote = trim(item?.quote, 130);
    const focus = trim(item?.focus, 95) || quote;
    const note = trim(item?.note, 300);
    if (!categories.includes(category) || !note || quote.length < 2 || !quote.includes(focus)) continue;
    if (category === 'punctuation' && (focus.length > 8 || !punctuation.test(focus))) continue;
    const contained = quote.indexOf(focus);
    if (quote.indexOf(focus, contained + 1) !== -1) continue;
    const found = locate(blocks, quote, item.block);
    if (!found) continue;
    const start = found.start + contained;
    const end = start + focus.length;
    if (annotations.some((other) => other.block === found.block && start < other.end && end > other.start)) continue;
    annotations.push({ id: `note-${annotations.length + 1}`, category, quote, focus, note, block: found.block, start, end });
  }
  return annotations.sort((a, b) => a.block - b.block || a.start - b.start);
}

export function punctuationEvidence(markdown) {
  const forms = [
    { pattern: /[\p{Script=Han}\w]：(?=[「“\p{Script=Han}\w])/u, at: (s) => s.indexOf('：'), note: '冒号把前面的提示和后面要展开的内容分开，提示读者继续读具体说明。' },
    { pattern: /（[^（）\n]{2,42}）/u, at: () => 0, note: '括号把补充信息放在主句旁边，读者可以先读主句，再回来查看细节。' },
    { pattern: /[\p{Script=Han}\w]、(?=[\p{Script=Han}\w])/u, at: (s) => s.indexOf('、'), note: '顿号分开同一句里的并列项，便于读者逐项扫读。' },
    { pattern: /「[^「」\n]{2,28}」|“[^“”\n]{2,28}”/u, at: () => 0, note: '引号把具体说法从叙述中标出来，方便读者识别正在讨论的短语。' },
  ];
  const source = readingBlocks(markdown);
  const result = [];
  for (const { pattern, at, note } of forms) {
    for (const block of source) {
      if (!['p', 'li', 'td'].includes(block.tag) || block.text.length < 9) continue;
      const match = pattern.exec(block.text);
      if (!match) continue;
      const index = match.index + at(match[0]);
      const focus = block.text.charAt(index);
      for (const size of [12, 9, 7, 5, 3]) {
        const quote = block.text.slice(Math.max(0, index - size), index + size + 1).trim();
        const relative = quote.indexOf(focus);
        if (quote.length < 4 || relative < 0 || quote.indexOf(focus, relative + 1) !== -1 || !locate(source, quote, block.index)) continue;
        result.push({ category: 'punctuation', quote, focus, note, block: block.index });
        break;
      }
      if (result.some((entry) => entry.note === note)) break;
    }
  }
  return result.slice(0, 2);
}

export function verifyRules(raw, markdown) {
  if (!Array.isArray(raw)) return [];
  const blocks = readingBlocks(markdown);
  const seen = new Set();
  const verified = [];
  for (const item of raw.slice(0, 12)) {
    const category = item?.category;
    const label = trim(item?.label, 48);
    const applies = trim(item?.applies, 130);
    const rule = trim(item?.rule, 240);
    const evidence = trim(item?.evidence, 85);
    if (!categories.includes(category) || !label || !applies || !rule || evidence.length < 4 || seen.has(`${category}:${label}`)) continue;
    if (category === 'punctuation' && !punctuation.test(evidence)) continue;
    const pos = locate(blocks, evidence, item.block);
    if (!pos) continue;
    verified.push({ category, label, applies, rule, evidence, block: pos.block });
    seen.add(`${category}:${label}`);
  }
  return verified;
}

function tokenFacts(markdown) {
  const facts = { localPictures: [], code: new Set(), inline: new Set(), links: new Set(), images: new Set(), metrics: new Set(), versions: new Set(), formulas: new Set(), numbers: new Set() };
  const tokens = md.parse(markdown, {});
  for (const token of tokens) {
    if (token.type === 'fence' || token.type === 'code_block') facts.code.add(token.content);
    for (const inner of token.children || []) {
      if (inner.type === 'code_inline') facts.inline.add(inner.content);
      if (inner.type === 'link_open' && /^https?:/.test(inner.attrGet('href') || '')) facts.links.add(inner.attrGet('href'));
      if (inner.type === 'image' && isLocalImage(inner.attrGet('src'))) facts.localPictures.push(inner.attrGet('src'));
      if (inner.type === 'image' && (isLocalImage(inner.attrGet('src')) || /^https?:/.test(inner.attrGet('src') || ''))) facts.images.add(inner.attrGet('src'));
    }
  }
  for (const block of readingBlocks(markdown)) {
    const normalized = block.text.replace(/^\s*\d+(?:\.\d+)*[、.)]?\s+/u, '').normalize('NFKC');
    for (const match of normalized.matchAll(metricPattern)) facts.metrics.add(metricKey(match[0]));
    for (const match of normalized.matchAll(/(?<![\d.])v?\d+(?:\.\d+){2,3}(?:-[A-Za-z][A-Za-z\d.-]*)?(?![\d.])/g)) facts.versions.add(match[0]);
    for (const match of normalized.matchAll(/(?<!\$)\$\$[^$\n]+\$\$|(?<!\$)\$[^$\n]+\$(?!\$)/gu)) facts.formulas.add(match[0]);
    if (block.tag === 'td' && /^[-+]?\d+(?:[,\d]*)(?:\.\d+)?$/u.test(normalized)) facts.numbers.add(normalized.replace(/,/g, ''));
  }
  const $ = cheerio.load(md.render(markdown), {}, false);
  for (const table of $('table').toArray()) {
    const headers = $(table).find('thead tr').first().children('th').toArray().map((cell) => $(cell).text().normalize('NFKC').trim());
    const singleUnitColumn = headers.findIndex((header) => /^单位$/u.test(header));
    const metricHeaders = headers.map((header) => {
      const match = unitHeader.exec(header);
      return match?.[1] || match?.[2] || (unitExact.test(header) ? header : '');
    });
    for (const row of $(table).find('tbody tr').toArray()) {
      const values = $(row).children('td').toArray().map((cell) => $(cell).text().normalize('NFKC').trim());
      const rowUnit = singleUnitColumn >= 0 && unitExact.test(values[singleUnitColumn] || '') ? values[singleUnitColumn] : '';
      for (const [i, value] of values.entries()) {
        const unit = metricHeaders[i] || (rowUnit && /数值|耗时|时间|测量|结果|大小|速率|比例/.test(headers[i] || '') ? rowUnit : '');
        if (unit && numberLiteral.test(value)) facts.metrics.add(metricKey(`${value}${unit}`));
      }
    }
  }
  return facts;
}

export function diagramMarkers(markdown) {
  const hits = [];
  const tokens = md.parse(markdown, {});
  for (let i = 0; i < tokens.length - 1; i++) {
    const item = tokens[i];
    if (item.type !== 'paragraph_open' || item.level !== 0 || item.map[1] - item.map[0] !== 1) continue;
    const next = tokens[i + 1];
    const found = marker.exec(next.content.trim());
    if (found) hits.push({ line: item.map[0], id: Number(found[1]) });
  }
  return hits;
}

export function rewriteMarkers(markdown, fn) {
  const lines = markdown.split('\n');
  for (const { line, id } of diagramMarkers(markdown)) lines[line] = fn(lines[line], id);
  return lines.join('\n');
}

export function compareDraft(source, draft, diagrams = []) {
  const a = tokenFacts(source);
  const b = tokenFacts(draft);
  for (const item of diagrams) if (item.kind === 'bar' && unitExact.test(item.unit.normalize('NFKC'))) {
    for (const node of item.nodes) if (numberLiteral.test(node.value)) {
      b.metrics.add(metricKey(`${node.value}${item.unit}`));
      b.numbers.add(metricKey(node.value));
    }
  }
  const issues = [];
  if (a.localPictures.join() !== b.localPictures.join()) issues.push('本地图片的数量、顺序或地址有变化，请对照原稿检查。');
  const excerpt = (s) => s.length > 110 ? `${s.slice(0, 107)}…` : s;
  const diff = (keep, got, message, condition = () => false) => {
    for (const item of keep) if (!got.has(item) && !condition(item)) issues.push(`${message} ${excerpt(item).replace(/\n/g, ' ↵ ')}`);
  };
  diff(a.code, b.code, '原代码块缺失或变更');
  diff(b.code, a.code, '新增代码块需要核对');
  diff(a.inline, b.inline, '原行内代码需要核对', (item) => draft.includes(item));
  diff(a.links, b.links, '原引用链接缺失');
  diff(b.links, a.links, '新增链接需要核对', (item) => a.images.has(item));
  diff(a.images, b.images, '原图片链接缺失');
  diff(b.images, a.images, '新增图片链接需要核对');
  diff(a.metrics, b.metrics, '原数值或单位需要核对');
  diff(b.metrics, a.metrics, '新增数值或单位需要核对');
  diff(a.versions, b.versions, '原版本或地址需要核对');
  diff(b.versions, a.versions, '新增版本或地址需要核对');
  diff(a.formulas, b.formulas, '原有公式需要核对');
  diff(b.formulas, a.formulas, '新增公式需要核对');
  diff(a.numbers, b.numbers, '原数据表数值需要核对', (item) => new RegExp(`(?<![\\d.])${item.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')}(?![\\d.])`, 'u').test(draft.replace(/(?<=\d),(?=\d)/g, '')));
  return issues.slice(0, 35);
}

const diagramLabel = (s, limit = 70) => trim(s, limit).replace(/[\r\n\t]/g, ' ');
const numeric = (s) => /^[-+]?\d{1,15}(?:,\d{3})*(?:\.\d{1,12})?$/u.test(s) ? Number(s.replace(/,/g, '')) : NaN;
const evidenceNumbers = (s) => [...s.normalize('NFKC').matchAll(/(?<![\d.])[-+]?\d+(?:,\d{3})*(?:\.\d+)?(?![\d.])/gu)].map((m) => numeric(m[0]));

export function verifyDiagrams(raw, source, draft) {
  const blocks = readingBlocks(source);
  const valid = [];
  const requested = new Set(diagramMarkers(draft).map((m) => m.id));
  for (const item of (Array.isArray(raw) ? raw.slice(0, 6) : [])) {
    const id = item?.id;
    const kind = item?.kind;
    const title = diagramLabel(item?.title);
    const unit = diagramLabel(item?.unit, 24);
    if (!requested.has(id) || valid.some((f) => f.id === id) || !title || !Array.isArray(item.items) || item.items.length > 8) continue;
    if (!['flow', 'bar'].includes(kind)) continue;
    const nodes = [];
    for (const [i, node] of item.items.entries()) {
      const label = diagramLabel(node?.label);
      const evidence = trim(node?.evidence, 135);
      const value = diagramLabel(node?.value, 30);
      const found = locate(blocks, evidence, node?.block);
      if (!label || evidence.length < 3 || !found) continue;
      if (kind === 'bar' && (!Number.isFinite(numeric(value)) || !evidenceNumbers(evidence).includes(numeric(value)))) continue;
      nodes.push({ index: i, label, value: kind === 'bar' ? value : '', evidence, block: found.block });
    }
    if (nodes.length !== item.items.length || nodes.length < (kind === 'bar' ? 2 : 3)) continue;
    if (kind === 'bar') {
      if (!unit || !source.normalize('NFKC').includes(unit.normalize('NFKC'))) continue;
      const names = new Set(nodes.map((n) => n.label));
      if (names.size !== nodes.length) continue;
      valid.push({ id, kind, title, unit, nodes, edges: [] });
    } else {
      let missingEdge = false;
      const edges = [];
      const pairs = new Set();
      for (const edge of (Array.isArray(item.edges) ? item.edges.slice(0, 15) : [])) {
        const evidence = trim(edge?.evidence, 135);
        const coords = `${edge?.from}:${edge?.to}`;
        if (!Number.isInteger(edge?.from) || !Number.isInteger(edge?.to) || pairs.has(coords) || edge.from === edge.to
          || !nodes[edge.from] || !nodes[edge.to] || !locate(blocks, evidence, edge.block) || evidence.length < 3) { missingEdge = true; continue; }
        pairs.add(coords);
        edges.push({ from: edge.from, to: edge.to, label: diagramLabel(edge.label, 45), evidence });
      }
      const connected = new Set([0]);
      for (let i = 0; i < nodes.length; i++) for (const { from, to } of edges) if (connected.has(from) || connected.has(to)) { connected.add(from); connected.add(to); }
      if (missingEdge || connected.size !== nodes.length) continue;
      valid.push({ id, kind, title, unit: '', nodes, edges });
    }
  }
  return { diagrams: valid, removed: [...requested].filter((id) => !valid.some((d) => d.id === id)) };
}

const mermaidLabel = (s) => s.replace(/"/g, '”').replace(/</g, '＜').replace(/>/g, '＞').replace(/\[/g, '［').replace(/\]/g, '］').replace(/\|/g, '｜').replace(/[&#]/g, '');
const cell = (s) => s.replace(/([\\|])/g, '\\$1').replace(/\n/g, ' ');
const plain = (s) => s.replace(/([\\_*`\[\]<>])/g, '\\$1');

export function publishMarkdown(title, draft, diagrams) {
  const byId = new Map(diagrams.map((d) => [d.id, d]));
  const uses = new Set();
  const markdown = rewriteMarkers(draft, (_all, id) => {
    const diagram = byId.get(id);
    if (!diagram || uses.has(id)) return '';
    uses.add(id);
    const heading = `\n\n**${plain(diagram.title)}**\n\n`;
    if (diagram.kind === 'bar') return `${heading}| 项目 | 数值（${cell(diagram.unit)}） |\n| --- | ---: |\n${diagram.nodes.map((n) => `| ${cell(n.label)} | ${cell(n.value)} |`).join('\n')}\n\n`;
    const chart = ['```mermaid', 'graph TD', ...diagram.nodes.map((n) => `  N${n.index}["${mermaidLabel(n.label)}"]`),
      ...diagram.edges.map((e) => `  N${e.from} -->${e.label ? `|${mermaidLabel(e.label)}|` : ''} N${e.to}`), '```'].join('\n');
    const summary = diagram.edges.map((e) => `${plain(diagram.nodes[e.from].label)} → ${plain(diagram.nodes[e.to].label)}${e.label ? `（${plain(e.label)}）` : ''}`).join('；');
    return `${heading}${chart}\n\n流程关系为 ${summary}。\n\n`;
  }).trim();
  const first = /^#\s+([^\n]+)/.exec(markdown)?.[1]?.trim();
  return first === title ? `${markdown}\n` : `# ${plain(title)}\n\n${markdown}\n`;
}
