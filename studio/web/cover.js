import { downloadBlob } from './visuals.js';

const themes = {
  journal: { label: '松绿', canvas: '#173e35', panel: '#25584b', line: '#6bbca4', ink: '#fff7e3', sub: '#cde7d7', mark: '#e6bd78' },
  paper: { label: '米白', canvas: '#f3edda', panel: '#dce7d8', line: '#649980', ink: '#20463c', sub: '#436459', mark: '#9b532b' },
  ink: { label: '墨蓝', canvas: '#172c44', panel: '#254664', line: '#7cafd2', ink: '#f9f7ec', sub: '#d1dde9', mark: '#e6bb71' },
};
const family = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
const mono = '"Cascadia Code", "SFMono-Regular", Consolas, monospace';

function clean(value) { return value.replace(/\s+/g, ' ').trim(); }

function breakLines(ctx, text, width, max) {
  const lines = [];
  let buffer = '';
  let more = false;
  const chunks = text.match(/[\p{Script=Han}\p{P}]|[^\p{Script=Han}\p{P}\s]+|\s+/gu) || [];
  const push = (chunk) => {
    if (ctx.measureText(buffer + chunk).width > width && buffer.trim()) { lines.push(buffer.trim()); buffer = ''; }
    if (lines.length >= max) { more = true; return false; }
    buffer += chunk;
    return true;
  };
  for (const chunk of chunks) {
    if (ctx.measureText(chunk).width > width) { for (const c of chunk) if (!push(c)) break; }
    else push(chunk);
    if (more) break;
  }
  if (buffer.trim() && lines.length < max) lines.push(buffer.trim());
  if (more) {
    let last = lines.at(-1) || '';
    while (last && ctx.measureText(`${last}…`).width > width) last = Array.from(last).slice(0, -1).join('');
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines, more };
}

function visualContext(text) {
  if (/故障|错误|日志|修复|排[错障]|bug/i.test(text)) return { tag: '问题记录', signature: '01 / 现象   02 / 过程   03 / 核对', kind: 'trace' };
  if (/部署|配置|命令|安装|搭建|linux|docker/i.test(text)) return { tag: '操作笔记', signature: '01 / 准备   02 / 操作   03 / 验证', kind: 'stack' };
  if (/方案|对比|测试|数据|观察|测量/i.test(text)) return { tag: '对比与观察', signature: '01 / 场景   02 / 对照   03 / 观察', kind: 'compare' };
  if (/代码|编程|开发|python|java|前端|函数/i.test(text)) return { tag: '开发笔记', signature: '01 / 问题   02 / 过程   03 / 记录', kind: 'stack' };
  return { tag: '博客笔记', signature: 'ARTICLE  /  CSDN', kind: 'trace' };
}

function rounded(ctx, x, y, w, h, r, fill, outline) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (outline) { ctx.strokeStyle = outline; ctx.lineWidth = 2; ctx.stroke(); }
}

function motifs(ctx, palette, kind) {
  const px = 875, py = 166, w = 240, h = 337;
  rounded(ctx, px, py, w, h, 16, palette.panel);
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  ctx.globalAlpha = .4;
  for (let x = px + 20; x < px + w - 10; x += 25) { ctx.beginPath(); ctx.moveTo(x, py + 17); ctx.lineTo(x, py + h - 15); ctx.stroke(); }
  for (let y = py + 18; y < py + h - 10; y += 25) { ctx.beginPath(); ctx.moveTo(px + 16, y); ctx.lineTo(px + w - 16, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  if (kind === 'stack') {
    for (let i = 0; i < 3; i++) {
      const y = py + 58 + i * 76;
      rounded(ctx, px + 34, y, 172, 45, 6, palette.canvas, palette.line);
      rounded(ctx, px + 50, y + 13, 20, 18, 3, i === 2 ? palette.mark : palette.line);
      rounded(ctx, px + 82, y + 19, 75 + i * 8, 5, 2, palette.line);
      if (i < 2) { ctx.strokeStyle = palette.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px + 120, y + 44); ctx.lineTo(px + 120, y + 74); ctx.stroke(); }
    }
  } else if (kind === 'compare') {
    rounded(ctx, px + 38, py + 57, 70, 218, 8, palette.canvas, palette.line);
    rounded(ctx, px + 131, py + 57, 70, 218, 8, palette.canvas, palette.line);
    for (let i = 0; i < 4; i++) for (const column of [0, 1]) rounded(ctx, px + 51 + column * 93, py + 85 + i * 48, 44 - ((i + column) % 3) * 5, 7, 3, i === column ? palette.mark : palette.line);
  } else {
    const points = [[px + 45, py + 238], [px + 99, py + 238], [px + 99, py + 157], [px + 143, py + 157], [px + 143, py + 97], [px + 189, py + 97]];
    ctx.strokeStyle = palette.line; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    for (const [i, [x, y]] of points.entries()) if (i === 0 || i === points.length - 1 || i === 2 || i === 4) {
      ctx.beginPath(); ctx.arc(x, y, i === points.length - 1 ? 12 : 8, 0, Math.PI * 2); ctx.fillStyle = i === points.length - 1 ? palette.mark : palette.ink; ctx.fill();
    }
  }
  ctx.fillStyle = palette.mark; ctx.font = `500 15px ${mono}`; ctx.fillText('FIG. 01', px + 13, py + h + 31);
}

function paint(canvas, title, body, theme) {
  const p = themes[theme];
  const ctx = canvas.getContext('2d');
  const context = visualContext(`${title} ${body.slice(0, 210)}`);
  ctx.clearRect(0, 0, 1200, 675);
  ctx.fillStyle = p.canvas; ctx.fillRect(0, 0, 1200, 675);
  ctx.strokeStyle = p.line; ctx.lineWidth = 1.25; ctx.globalAlpha = .58;
  ctx.strokeRect(43, 42, 1114, 591);
  ctx.beginPath(); ctx.moveTo(74, 107); ctx.lineTo(1125, 107); ctx.moveTo(74, 571); ctx.lineTo(1125, 571); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = p.mark; ctx.fillRect(74, 66, 12, 12);
  ctx.fillStyle = p.sub; ctx.font = `600 22px ${family}`; ctx.fillText(context.tag, 102, 80);
  ctx.fillStyle = p.sub; ctx.font = `600 19px ${mono}`; ctx.textAlign = 'right'; ctx.fillText('CSDN  /  ARTICLE', 1124, 79); ctx.textAlign = 'left';
  motifs(ctx, p, context.kind);

  let size = 76;
  let result;
  for (; size >= 42; size -= 2) {
    ctx.font = `750 ${size}px ${family}`;
    result = breakLines(ctx, title, 753, 4);
    if (!result.more && result.lines.length * size * 1.21 <= 363) break;
  }
  const lineHeight = size * 1.25;
  const start = 336 - (result.lines.length - 1) * lineHeight / 2 + size * .3;
  ctx.fillStyle = p.ink;
  result.lines.forEach((line, i) => ctx.fillText(line, 73, start + lineHeight * i));
  ctx.fillStyle = p.sub; ctx.font = `540 19px ${family}`; ctx.fillText(context.signature, 75, 602);
  ctx.fillStyle = p.mark; ctx.textAlign = 'right'; ctx.font = `600 19px ${mono}`; ctx.fillText('1200 × 675', 1124, 602); ctx.textAlign = 'left';
  return result.more;
}

export function mountCover(target, { title, body, onToast }) {
  const sourceTitle = clean(title) || clean(body).split(/[。！？\n]/)[0].slice(0, 65) || '未命名文章';
  target.innerHTML = '<h2>文章封面</h2><div class="segments" role="group" aria-label="封面配色"></div><canvas width="1200" height="675" role="img"></canvas><p class="cover-note"></p><div class="row-actions"><button type="button" class="secondary" data-cover-copy>复制图片</button><button type="button" class="quiet" data-cover-download>下载 PNG</button></div>';
  const canvas = target.querySelector('canvas');
  canvas.setAttribute('aria-label', `封面预览：${sourceTitle}`);
  const options = target.querySelector('.segments');
  const note = target.querySelector('.cover-note');
  const draw = (key) => {
    const truncated = paint(canvas, sourceTitle, body, key);
    note.textContent = truncated ? '封面缩短了显示标题。发布时可用更短的标题重新生成。' : '1200 × 675 PNG，可下载后上传到 CSDN。';
    for (const b of options.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.theme === key));
  };
  for (const [key, item] of Object.entries(themes)) {
    const button = document.createElement('button'); button.type = 'button'; button.dataset.theme = key; button.textContent = item.label;
    button.addEventListener('click', () => draw(key)); options.append(button);
  }
  draw('journal');
  const asBlob = () => new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('image')), 'image/png'));
  target.querySelector('[data-cover-download]').addEventListener('click', async () => {
    try { downloadBlob(await asBlob(), `${sourceTitle.slice(0, 70)}-封面.png`); onToast('已下载文章封面'); }
    catch { onToast('暂时无法下载封面，请重新生成'); }
  });
  target.querySelector('[data-cover-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': asBlob() })]); onToast('已复制封面图片'); }
    catch { onToast('当前浏览器无法复制图片，可以下载 PNG'); }
  });
  target.hidden = false;
}
