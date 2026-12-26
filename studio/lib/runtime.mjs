import { readFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const port = Number(process.env.CSDN_STUDIO_PORT || 43192);
export const host = '127.0.0.1';
export const origin = `http://${host}:${port}`;
export const dataHome = resolve(process.env.CSDN_STUDIO_HOME || join(
  process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'),
  'CSDNArticleStudio',
));
export const baseline = JSON.parse(await readFile(join(root, 'skill/csdn-article-editor/references/baseline.json'), 'utf8'));
export const appId = 'csdn-article-studio/1';
export const maxArticle = 52000;
export const ensureDataHome = () => mkdir(dataHome, { recursive: true });

export class StudioError extends Error {
  constructor(message, code = 'studio_error', status = 422) {
    super(message);
    this.name = 'StudioError';
    this.code = code;
    this.status = status;
  }
}

export { chatConfig as engineConfig } from './chatgpt.mjs';
