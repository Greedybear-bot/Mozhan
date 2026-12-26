import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dataHome, StudioError } from './runtime.mjs';

const limit = 15 * 1024 * 1024;
const types = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export const isLocalImage = value => /^images\/[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(value);

function format(bytes) {
  const head = bytes.subarray(0, 12).toString('hex');
  if (head.startsWith('89504e470d0a1a0a')) return 'png';
  if (head.startsWith('ffd8ff')) return 'jpg';
  if (/^47494638(37|39)61/.test(head)) return 'gif';
  if (/^52494646.{8}57454250/.test(head)) return 'webp';
}

export async function saveImage(req, home = dataHome) {
  const chunks = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    if (length > limit) throw new StudioError('每张图片最多 15 MB。', 'image_size', 413);
    chunks.push(part);
  }
  const bytes = Buffer.concat(chunks);
  const ext = format(bytes);
  if (!ext || types[ext] !== req.headers['content-type']) throw new StudioError('请选择 PNG、JPEG、GIF 或 WebP 图片。', 'image_type', 415);
  const src = 'images/' + createHash('sha256').update(bytes).digest('hex') + '.' + ext;
  await mkdir(join(home, 'images'), { recursive: true });
  await writeFile(join(home, src), bytes, { flag: 'wx', mode: 0o600 }).catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  return { src };
}

export async function sendImage(res, src, home = dataHome) {
  if (!isLocalImage(src)) throw new StudioError('图片不存在。', 'image_missing', 404);
  const bytes = await readFile(join(home, src)).catch(() => null);
  if (!bytes) throw new StudioError('本机未找到这张图片。', 'image_missing', 404);
  res.writeHead(200, { 'Content-Type': types[src.split('.').pop()], 'Cache-Control': 'private, no-store' });
  res.end(bytes);
}
