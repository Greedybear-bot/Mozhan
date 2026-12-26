const NS = 'http://www.w3.org/2000/svg';
let instance = 0;
const fill = { line: '#648675', text: '#1c493c', node: '#fbfdf7', edge: '#24775b', guide: '#cbded0', bar: '#318367', neg: '#a75444' };

function svgElement(name, props, content) {
  const item = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(props || {})) item.setAttribute(key, value);
  if (content != null) item.textContent = content;
  return item;
}

function label(svg, value, x, y, opt = {}) {
  const t = svgElement('text', {
    x, y, fill: opt.color || fill.text, 'text-anchor': opt.anchor || 'middle', 'font-size': opt.size || 13,
    'font-weight': opt.weight || 600, 'font-family': 'Segoe UI, Microsoft YaHei, PingFang SC, sans-serif',
  }, value);
  svg.append(t);
  return t;
}

function wrap(value, length, lines = 2) {
  const chars = Array.from(value);
  const output = [];
  for (let i = 0; i < chars.length && output.length < lines; i += length) output.push(chars.slice(i, i + length).join(''));
  if (chars.length > length * lines) output[output.length - 1] = `${output.at(-1).slice(0, -1)}…`;
  return output;
}

function canvas(width, height, title) {
  const svg = svgElement('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'canvas', role: 'img', 'aria-label': title });
  svg.append(svgElement('title', {}, title));
  return svg;
}

function flow(diagram) {
  const width = 640;
  const groups = new Map();
  const incoming = diagram.nodes.map(() => 0);
  const levels = diagram.nodes.map(() => 0);
  for (const e of diagram.edges) incoming[e.to]++;
  const queue = incoming.flatMap((n, i) => n ? [] : [i]);
  let visited = 0;
  for (; visited < queue.length; visited++) {
    const from = queue[visited];
    for (const edge of diagram.edges.filter((e) => e.from === from)) {
      levels[edge.to] = Math.max(levels[edge.to], levels[from] + 1);
      if (!--incoming[edge.to]) queue.push(edge.to);
    }
  }
  if (visited !== diagram.nodes.length) levels.forEach((_x, i) => { levels[i] = i; });
  for (const node of diagram.nodes) {
    const group = groups.get(levels[node.index]) || [];
    group.push(node);
    groups.set(levels[node.index], group);
  }
  const positions = [];
  const gap = 88;
  const nheight = 43;
  for (const [level, group] of groups) {
    const space = (width - 40) / group.length;
    const nwidth = Math.min(350, space - 13);
    group.forEach((node, i) => { positions[node.index] = { x: 20 + space * (i + .5), y: 13 + level * gap, w: nwidth }; });
  }
  const svg = canvas(width, 24 + Math.max(...levels) * gap + nheight, diagram.title);
  const markerId = `arrowhead-${++instance}`;
  const defs = svgElement('defs');
  const arrow = svgElement('marker', { id: markerId, viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6.5', markerHeight: '6.5', orient: 'auto-start-reverse' });
  arrow.append(svgElement('path', { d: 'M1 1 7 4 1 7Z', fill: fill.edge }));
  defs.append(arrow); svg.append(defs);
  for (const edge of diagram.edges) {
    const a = positions[edge.from];
    const b = positions[edge.to];
    let d, x, y;
    if (b.y > a.y) {
      const start = a.y + nheight;
      const end = b.y - 2;
      const mid = (start + end) / 2;
      d = `M${a.x},${start} C${a.x},${mid} ${b.x},${mid} ${b.x},${end}`;
      x = a.x === b.x ? a.x + 11 : (a.x + b.x) / 2 + (b.x > a.x ? 5 : -5);
      y = mid + (a.x === b.x ? 3 : -5);
    } else {
      const sx = a.x + a.w / 2;
      const tx = b.x + b.w / 2;
      const elbow = Math.min(width - 12, Math.max(sx, tx) + 33);
      d = `M${sx},${a.y + 21} H${elbow} V${b.y + 21} H${tx + 2}`;
      x = elbow - 6; y = (a.y + b.y) / 2 + 18;
    }
    svg.append(svgElement('path', { d, fill: 'none', stroke: fill.edge, 'stroke-width': '1.65', 'marker-end': `url(#${markerId})` }));
    if (edge.label) label(svg, wrap(edge.label, 13, 1)[0], x, y, { size: 11, anchor: 'start', color: '#436356' });
  }
  for (const node of diagram.nodes) {
    const p = positions[node.index];
    svg.append(svgElement('rect', { x: p.x - p.w / 2, y: p.y, width: p.w, height: nheight, rx: 7, fill: fill.node, stroke: fill.line, 'stroke-width': '1.1' }));
    const text = wrap(node.label, Math.max(4, Math.floor((p.w - 14) / 13)), 2);
    text.forEach((line, i) => label(svg, line, p.x, p.y + (text.length === 1 ? 27 : 19 + i * 15)));
  }
  return svg;
}

function bars(diagram) {
  const w = 640;
  const h = diagram.nodes.length * 43 + 60;
  const svg = canvas(w, h, diagram.title);
  const numeric = diagram.nodes.map((n) => Number(n.value.replace(/,/g, '')));
  const floor = Math.min(0, ...numeric);
  const ceiling = Math.max(0, ...numeric);
  const x = (n) => 146 + (n - floor) / (ceiling - floor || 1) * 355;
  const zero = x(0);
  label(svg, `单位  ${diagram.unit}`, 593, 19, { anchor: 'end', size: 12 });
  svg.append(svgElement('line', { x1: zero, x2: zero, y1: 30, y2: h - 25, stroke: fill.guide, 'stroke-width': 1.3 }));
  diagram.nodes.forEach((n, i) => {
    const y = 36 + i * 43;
    const v = numeric[i];
    label(svg, wrap(n.label, 11, 1)[0], 132, y + 15, { anchor: 'end' });
    if (v) svg.append(svgElement('rect', { x: Math.min(zero, x(v)), y, width: Math.max(.75, Math.abs(x(v) - zero)), height: 20, rx: 3, fill: v < 0 ? fill.neg : fill.bar }));
    else svg.append(svgElement('circle', { cx: zero, cy: y + 10, r: 3, fill: fill.bar }));
    label(svg, n.value, 517, y + 15, { anchor: 'start' });
  });
  label(svg, '0', zero, h - 7, { size: 11, color: '#496659' });
  return svg;
}

const html = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(-135);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function exportSvg(svg, title) {
  const clone = svg.cloneNode(true);
  const box = clone.viewBox.baseVal;
  const backing = svgElement('rect', { width: box.width, height: box.height, fill: '#f7fbf3' });
  clone.insertBefore(backing, clone.children[1] || null);
  const heading = svgElement('text', { x: '16', y: '22', fill: fill.text, 'font-size': '16', 'font-weight': '700', 'font-family': 'Segoe UI, Microsoft YaHei, sans-serif' }, title);
  if (box.width) {
    const group = svgElement('g', { transform: 'translate(0 29)' });
    for (const child of [...clone.children]) if (!['title', 'defs'].includes(child.localName)) group.append(child);
    clone.setAttribute('height', box.height + 34);
    clone.setAttribute('viewBox', `0 0 ${box.width} ${box.height + 34}`);
    const frame = svgElement('rect', { width: box.width, height: box.height + 34, fill: '#f7fbf3' });
    clone.append(frame, heading, group);
  }
  return new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
}

export function createFigure(diagram) {
  const fig = html('figure', '', 'figure');
  const svg = diagram.kind === 'bar' ? bars(diagram) : flow(diagram);
  const caption = html('figcaption', diagram.title);
  const data = html('details');
  data.append(html('summary', diagram.kind === 'bar' ? '查看数值及原文依据' : '查看流程关系及原文依据'));
  if (diagram.kind === 'bar') {
    const table = html('table');
    const head = html('thead');
    const row = html('tr');
    for (const name of ['项目', `数值（${diagram.unit}）`, '原文依据']) { const th = html('th', name); th.scope = 'col'; row.append(th); }
    head.append(row);
    const body = html('tbody');
    for (const n of diagram.nodes) { const tr = html('tr'); tr.append(html('td', n.label), html('td', n.value), html('td', n.evidence)); body.append(tr); }
    table.append(head, body); data.append(table);
  } else {
    const list = html('ul');
    for (const e of diagram.edges) list.append(html('li', `${diagram.nodes[e.from].label} → ${diagram.nodes[e.to].label}${e.label ? `（${e.label}）` : ''}。依据为「${e.evidence}」`));
    data.append(list);
  }
  const tools = html('div', '', 'figure-tools');
  const download = html('button', '下载图表 SVG', 'quiet');
  download.type = 'button';
  download.addEventListener('click', () => downloadBlob(exportSvg(svg, diagram.title), `${diagram.title}.svg`));
  tools.append(download);
  fig.append(caption, svg, tools, data);
  return fig;
}
