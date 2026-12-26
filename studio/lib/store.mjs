import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { dataHome, StudioError } from './runtime.mjs';

export const cleanKey = (s) => s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '');
const digest = (s) => createHash('sha256').update(s).digest('hex').slice(0, 20);
const initial = () => ({ version: 1, learning: [], history: [], drafts: [] });

export function sourceKey(article) {
  if (article.url) {
    const u = new URL(article.url);
    const id = /\/article\/details\/(\d+)/.exec(u.pathname)?.[1];
    if (id && (u.hostname === 'blog.csdn.net' || u.hostname.endsWith('.blog.csdn.net'))) return `csdn-${id}`;
    u.hash = '';
    for (const name of [...u.searchParams.keys()]) if (/^(utm_|spm$|share_token$)/i.test(name)) u.searchParams.delete(name);
    u.searchParams.sort();
    return `link-${digest(u.href)}`;
  }
  return `text-${digest(article.markdown.replace(/\s+/g, ' ').trim())}`;
}

export function createStore(directory = dataHome) {
  const stateFile = join(directory, 'studio-state.json');
  const lockFile = join(directory, 'studio-state.lock');

  async function read() {
    try {
      const value = JSON.parse(await readFile(stateFile, 'utf8'));
      if (value?.version !== 1 || !Array.isArray(value.learning) || !Array.isArray(value.history)) throw new Error('schema');
      return { ...value, drafts: Array.isArray(value.drafts) ? value.drafts : [] };
    } catch (error) {
      if (error.code === 'ENOENT') return initial();
      throw new StudioError('无法读取本地档案。工作台保留了原始档案文件，请先检查文件内容。', 'state_read', 500);
    }
  }

  async function write(fn) {
    await mkdir(directory, { recursive: true });
    let lock;
    for (let attempt = 0; attempt < 50; attempt++) {
      try { lock = await open(lockFile, 'wx'); break; }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const entry = await stat(lockFile).catch(() => null);
        if (entry && Date.now() - entry.mtimeMs > 90000) await unlink(lockFile).catch(() => null);
        await pause(100);
      }
    }
    if (!lock) throw new StudioError('本地档案正在写入，请稍后重试。', 'state_busy', 503);
    const temp = join(directory, `state-${randomUUID()}.tmp`);
    try {
      const draft = await read();
      const output = await fn(draft);
      await writeFile(temp, JSON.stringify(draft, null, 2), { encoding: 'utf8', mode: 0o600 });
      for (let i = 0; ; i++) {
        try { await rename(temp, stateFile); break; }
        catch (error) {
          if (i >= 4 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
          await pause(60 * (i + 1));
        }
      }
      return output;
    } finally {
      await unlink(temp).catch(() => null);
      await lock.close();
      await unlink(lockFile).catch(() => null);
    }
  }

  function saveLearning(state, article, output, now) {
    const id = sourceKey(article);
    const old = state.learning.find((item) => item.id === id);
    const active = new Map(old?.rules.map((rule) => [rule.id, rule.enabled]) || []);
    const seen = new Set();
    const rules = [];
    for (const item of output.rules) {
      const ruleId = digest(`${item.category}|${cleanKey(item.label)}|${cleanKey(item.rule)}`);
      if (seen.has(ruleId)) continue;
      seen.add(ruleId);
      rules.push({ ...item, id: ruleId, enabled: active.get(ruleId) ?? true });
    }
    if (!rules.length) return null;
    const record = { id, url: article.url, title: article.title, learnedAt: now, enabled: old?.enabled ?? true, rules };
    state.learning = [record, ...state.learning.filter((item) => item.id !== id)];
    return record;
  }

  async function commit({ id, article, output, mode, signal, saveHistory = true }) {
    return write((state) => {
      signal?.throwIfAborted();
      const createdAt = new Date().toISOString();
      const learning = mode === 'learn' ? saveLearning(state, article, output, createdAt) : null;
      if (saveHistory) {
        const history = { id, title: output.title || article.title, url: article.url, createdAt, mode };
        if (mode === 'optimize') history.result = { id, createdAt, article, ...output, mode };
        else Object.assign(history, { ruleCount: learning?.rules.length || 0, sourceId: learning?.id || null });
        state.history = [history, ...state.history.filter((item) => item.id !== id)].slice(0, 30);
      }
      return { id, createdAt, article, ...output, mode, learning };
    });
  }

  async function changeLearning(sourceId, { action, ruleId, enabled }) {
    return write((state) => {
      const source = state.learning.find((item) => item.id === sourceId);
      if (!source) throw new StudioError('学习档案里没有这篇文章。', 'missing_source', 404);
      if (action === 'remove') state.learning = state.learning.filter((item) => item.id !== sourceId);
      else if (typeof enabled === 'boolean' && ruleId) {
        const rule = source.rules.find((item) => item.id === ruleId);
        if (!rule) throw new StudioError('没找到这条建议。', 'missing_rule', 404);
        rule.enabled = enabled;
      } else if (typeof enabled === 'boolean') source.enabled = enabled;
      else throw new StudioError('无法识别这项更改。', 'invalid_action');
      return state.learning;
    });
  }

  function clearHistory(id) {
    return write((state) => {
      state.history = id ? state.history.filter((item) => item.id !== id) : [];
      return state.history.length;
    });
  }

  function saveDraft(id, content, fromVersion) {
    return write((state) => {
      const current = state.drafts.find((draft) => draft.id === id);
      if ((current?.revision || 0) !== fromVersion) throw new StudioError('这份草稿在另一个页面被改动。当前内容可另存为新草稿。', 'draft_conflict', 409);
      const stamp = new Date().toISOString();
      const record = { id, ...content, revision: fromVersion + 1, createdAt: current?.createdAt || stamp, updatedAt: stamp };
      state.versions??={};
      const past=state.versions[id]||[];
      if(current){
        const prev=past[0];
        if(!prev||Date.parse(stamp)-Date.parse(prev.updatedAt)>60000||current.title!==record.title||Math.abs(current.html.length-record.html.length)>120)past.unshift(current);
        else if(past.length>1) past.splice(0,1,current); else past.unshift(current);
        state.versions[id]=past.slice(0,40);
      }
      state.activity??={};
      const day=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
      state.activity[day]=(state.activity[day]||0)+1;
      state.drafts = [record, ...state.drafts.filter((draft) => draft.id !== id)];
      return record;
    });
  }

  function deleteDraft(id, version) {
    return write((state) => {
      const current = state.drafts.find((draft) => draft.id === id);
      if (!current) throw new StudioError('找不到这份草稿。', 'draft_missing', 404);
      if (current.revision !== version) throw new StudioError('这篇草稿已被其他页面更新。刷新草稿列表后再删除。', 'draft_conflict', 409);
      if(state.versions)delete state.versions[id];
      state.drafts = state.drafts.filter((draft) => draft.id !== id);
      return true;
    });
  }

  return { read, commit, changeLearning, clearHistory, saveDraft, deleteDraft };
}

export function activeRules(learning, article, max = 18) {
  const words = new Set(`${article.title} ${article.markdown.slice(0, 3000)}`.toLowerCase().match(/[a-z][a-z0-9_-]{2,}|[\p{Script=Han}]{2}/gu) || []);
  const signal = (rule) => (rule.applies.toLowerCase().match(/[a-z][a-z0-9_-]{2,}|[\p{Script=Han}]{2}/gu) || [])
    .reduce((sum, word) => sum + Number(words.has(word)), 0);
  const seen = new Set();
  const items = learning.filter((source) => source.enabled).flatMap((source) => source.rules.filter((rule) => rule.enabled)
    .map((rule) => ({ id: rule.id, category: rule.category, label: rule.label, rule: rule.rule, applies: rule.applies, source: source.title })));
  return items.filter((rule) => {
    const k = `${rule.category}:${cleanKey(rule.rule)}`;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  }).sort((a, b) => signal(b) - signal(a)).slice(0, max);
}
