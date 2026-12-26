export const isLocalImage = value => /^images\/[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(value);
const types = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

async function persist(file) {
  if (!types.includes(file.type)) throw new Error('支持 PNG、JPEG、GIF 和 WebP 图片');
  if (file.size > 15 * 1024 * 1024) throw new Error('单张图片不能超过 15 MB');
  const url = URL.createObjectURL(file);
  try {
    const test = new Image();
    test.src = url;
    await test.decode().catch(() => { throw new Error('无法读取图片，请换一张重试'); });
  } finally { URL.revokeObjectURL(url); }
  const response = await fetch('/api/images', { method: 'POST', body: file, headers: { 'Content-Type': file.type }, signal: AbortSignal.timeout(30000) });
  const data = await response.json();
  if (!response.ok || !isLocalImage(data.src)) throw new Error('图片保存失败，请检查本机工作台');
  return data.src;
}

export function pictureTransfer(data) {
  const files = Array.from(data?.files || []).filter(file => file.type.startsWith('image/'));
  const html = data?.getData('text/html') || '';
  if (!files.length && !/<img\b[^>]*\bsrc=["']data:image\//i.test(html)) return;
  if (!html) return { files };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const images = Array.from(doc.images);
  if (files.length && !doc.body.textContent.trim() && images.length <= 1) return { files };
  const inline = images.filter(img => /^data:image\//i.test(img.getAttribute('src') || ''));
  if (inline.length) return { embedded: inline, doc };
  if (files.length && images.length === files.length) return { files, embedded: images, doc };
  return images.length ? null : { files };
}

function inlineFile(img) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,([\s\S]+)$/i.exec(img.getAttribute('src'));
  if (!m || m[2].length > 22 * 1024 * 1024) throw new Error('图片过大或格式不支持');
  const raw = atob(m[2]);
  return new Blob([Uint8Array.from(raw, c => c.charCodeAt(0))], { type: m[1] });
}

export function enableImages(editor, cleanPaste, toast) {
  const pending = new Set();
  editor.on('transaction', ({ transaction }) => {
    if (!transaction.docChanged) return;
    for (const range of pending) {
      const empty = range.from === range.to;
      range.from = transaction.mapping.map(range.from, 1);
      range.to = empty ? range.from : Math.max(range.from, transaction.mapping.map(range.to, -1));
    }
  });
  let queue = Promise.resolve(true);
  editor.waitImages = async () => {
    while (pending.size) if (!await queue) return false;
    return true;
  };
  editor.addPictures = (transfer, pos) => {
    const { from, to } = editor.state.selection;
    const range = { from: pos ?? from, to: pos ?? to };
    pending.add(range);
    queue = queue.then(async () => {
      try {
        const { files, embedded, doc } = transfer;
        const nodes = [];
        for (const [i, item] of (files || embedded).entries()) {
          const src = await persist(files ? item : inlineFile(item));
          if (embedded) embedded[i].setAttribute('src', src);
          nodes.push({ type: 'image', attrs: { src, alt: '本地图片' } });
        }
        if (editor.isDestroyed) return false;
        const content = doc ? cleanPaste(doc.body.innerHTML) : nodes;
        const cursor = editor.state.selection;
        const follow = cursor.from === range.from && cursor.to === range.to;
        pending.delete(range);
        const ok = editor.commands.insertContentAt(range, content, { updateSelection: follow });
        if (!ok) throw new Error('请在正文段落中插入图片');
        if (follow) editor.commands.focus();
        toast('已插入 ' + nodes.length + ' 张图片，原图已保存在本机');
        return true;
      } catch (err) {
        toast(err instanceof TypeError ? '图片保存失败，请检查工作台连接' : err.message);
        return false;
      } finally { pending.delete(range); }
    });
  };
  const input = document.getElementById('picture-files');
  document.getElementById('picture-pick').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) editor.addPictures({ files });
  });
}

// CSDN cannot retrieve local images. Use numbered positions for the publishing copy.
export function publication(markdown) {
  const pictures = [];
  let fence = '';
  const text = markdown.split('\n').map(line => {
    if (fence) {
      if (line.trim().startsWith(fence)) fence = '';
      return line;
    }
    const start = /^\s*([~]{3,}|[\x60]{3,})/.exec(line);
    if (start) { fence = start[1]; return line; }
    return line.replace(/!\[(?:\\.|[^\]\\])*\]\(<?(images\/[0-9a-f]{64}\.(?:jpg|png|webp|gif))>?\)/g, (_, src) => {
      pictures.push(src);
      return '【插图 ' + pictures.length + '】';
    });
  }).join('\n');
  return { text, pictures };
}

async function png(src) {
  const response = await fetch(src);
  if (!response.ok) throw new Error('missing');
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0); bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(), 'image/png'));
}

export function imageGuide(pictures, toast) {
  const details = document.createElement('details');
  details.className = 'picture-guide';
  details.open = true;
  const title = document.createElement('summary');
  title.textContent = '本地图片 · ' + pictures.length + ' 处';
  const note = document.createElement('p');
  note.textContent = '复制 Markdown 后，在 CSDN 里选中对应的【插图 1】等标记，再粘贴图片。动图请保存原图后上传。';
  details.append(title, note);
  pictures.forEach((src, i) => {
    const row = document.createElement('div');
    const img = document.createElement('img');
    img.src = src; img.alt = '插图 ' + (i + 1); img.loading = 'lazy';
    const copy = document.createElement('button');
    copy.type = 'button'; copy.className = 'secondary'; copy.textContent = '复制插图 ' + (i + 1);
    copy.onclick = async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(src) })]);
        toast('已复制插图 ' + (i + 1) + '，可在 CSDN 粘贴');
      } catch { toast('复制失败，请保存原图后上传'); }
    };
    const save = document.createElement('a');
    save.href = src; save.download = src.slice(7); save.textContent = '保存原图';
    row.append(img, copy, save); details.append(row);
  });
  return details;
}

// A portable, uncompressed ZIP keeps the Markdown and its relative images together.
export async function articleBundle(markdown, pictures) {
  const enc = new TextEncoder();
  const entries = [['article.md', enc.encode(markdown)]];
  let total = 0;
  for (const src of new Set(pictures)) {
    if (!isLocalImage(src)) throw new Error('图片地址异常');
    const response = await fetch(src);
    if (!response.ok) throw new Error('缺少本地图片，请检查原稿');
    const bytes = new Uint8Array(await response.arrayBuffer());
    total += bytes.length;
    if (total > 256 * 1024 * 1024) throw new Error('图片合计超过 256 MB，请分篇导出');
    entries.push([src, bytes]);
  }
  const table = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });
  const header = (size, fields) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [offset, value, wide] of fields) {
      if (wide) view.setUint32(offset, value, true);
      else view.setUint16(offset, value, true);
    }
    return new Uint8Array(view.buffer);
  };
  const files = [], index = [];
  let offset = 0, indexSize = 0;
  for (const [filename, bytes] of entries) {
    const name = enc.encode(filename);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
    const local = header(30, [[0,0x04034b50,1],[4,20],[12,33],[14,~crc,1],[18,bytes.length,1],[22,bytes.length,1],[26,name.length]]);
    const central = header(46, [[0,0x02014b50,1],[4,20],[42,offset,1]]);
    central.set(local.subarray(4), 6);
    files.push(local, name, bytes);
    index.push(central, name);
    offset += local.length + name.length + bytes.length;
    indexSize += central.length + name.length;
  }
  const end = header(22, [[0,0x06054b50,1],[8,entries.length],[10,entries.length],[12,indexSize,1],[16,offset,1]]);
  return new Blob([...files, ...index, end], { type: 'application/zip' });
}
