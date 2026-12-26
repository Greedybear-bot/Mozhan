import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { articleFromInput } from './lib/source.mjs';
import { verifyRules } from './lib/markdown.mjs';
import { createStore } from './lib/store.mjs';

const [mode, option, path] = process.argv.slice(2);
const store = createStore();
try {
  if (mode === 'list') {
    const { learning } = await store.read();
    process.stdout.write(`${JSON.stringify(learning, null, 2)}\n`);
  } else if (mode === 'learn' && option === '--file' && path) {
    const input = JSON.parse((await readFile(path, 'utf8')).replace(/^\ufeff/, ''));
    const article = articleFromInput(input.article || {});
    const rules = verifyRules(input.rules, article.markdown);
    if (!rules.length) throw new Error('未找到可在原文定位的规则。学习档案保持原样。');
    const saved = await store.commit({ id: randomUUID(), article, output: { title: article.title, rules }, mode: 'learn', saveHistory: false });
    process.stdout.write(`${JSON.stringify({ saved: saved.learning.rules.length, sourceId: saved.learning.id }, null, 2)}\n`);
  } else throw new Error('用法为 node profile-cli.mjs list 或 node profile-cli.mjs learn --file <JSON>。');
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
