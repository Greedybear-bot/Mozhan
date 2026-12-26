import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { appId, dataHome, origin, port } from './lib/runtime.mjs';

const root = fileURLToPath(new URL('./', import.meta.url));
const args = new Set(process.argv.slice(2));
const address = `${origin}/#write`;
const running = async () => {
  try {
    const response = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(800), redirect: 'error' });
    return response.ok && (await response.json()).id === appId;
  } catch { return false; }
};

try {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('请将 CSDN_STUDIO_PORT 设为 1024 至 65535 之间的端口。');
  if (!await running()) {
    await Promise.all(['node_modules/cheerio/package.json', 'web/editor-vendor.js'].map((f) => access(join(root, f)))).catch(() => { throw new Error('安装包文件不完整。请完整解压后再次启动。'); });
    mkdirSync(dataHome, { recursive: true });
    const log = openSync(join(dataHome, 'studio-service.log'), 'a');
    try {
      const worker = spawn(process.execPath, [join(root, 'server.mjs')], { cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
      worker.on('error', () => undefined); worker.unref();
    } finally { closeSync(log); }
    let online = false;
    const waitUntil = Date.now() + 48000;
    while (Date.now() < waitUntil) {
      if (await running()) { online = true; break; }
      await pause(350);
    }
    if (!online) throw new Error(`本机端口 ${port} 未能启动。请检查档案目录下的 studio-service.log。`);
  }
  console.log(address);
  if (!args.has('--no-browser')) {
    const command = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const launchArgs = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', address] : [address];
    const browser = spawn(command, launchArgs, { stdio: 'ignore', detached: true, windowsHide: true });
    browser.on('error', () => console.log(`请在浏览器打开 ${address}`)); browser.unref();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
