import { chatProvider } from './chatgpt.mjs';
import { baseline, StudioError } from './runtime.mjs';
import { articleFromInput, getArticle } from './source.mjs';
import { activeRules } from './store.mjs';
import { compareDraft, publishMarkdown, punctuationEvidence, rewriteMarkers, verifyAnnotations, verifyDiagrams, verifyRules } from './markdown.mjs';
import { buildRequest } from './prompts.mjs';

const compact = (s, max) => typeof s === 'string' ? s.trim().slice(0, max) : '';
const lines = (list, limit = 10) => (Array.isArray(list) ? list : []).map((s) => compact(s, 400)).filter(Boolean).slice(0, limit);

async function readAnswer(response, onDelta) {
  let buffer = '', answer = '';
  const incomplete = () => new StudioError('回答未完整生成，请重试。', 'provider_incomplete', 502);
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const data = event.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5)).join('\n').trim();
      if (!data || data === '[DONE]') continue;
      const frame = JSON.parse(data);
      if (frame.type === 'response.output_text.delta' && typeof frame.delta === 'string') {
        answer += frame.delta;
        onDelta(frame.delta);
      }
      if (['error','response.failed','response.incomplete'].includes(frame.type)) throw incomplete();
      if (frame.type === 'response.completed') {
        const text = answer || frame.response?.output?.flatMap(x=>x.content || []).filter(x=>x.type==='output_text').map(x=>x.text).join('');
        if (!text) throw incomplete();
        return {text};
      }
    }
  }
  throw incomplete();
}

export function createProvider(config, { fetchApi = fetch } = {}) {
  if (config.kind === 'chatgpt') return chatProvider(config);
  async function request(payload, signal) {
    return fetchApi(config.endpoint, {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }
  return async (mode, prompt, userSignal) => {
    if (!config.configured) throw new StudioError('没有检测到模型设置。请在使用说明中配置可用的模型服务后重启。', 'provider_missing', 503);
    const timeout = AbortSignal.timeout(270000);
    const signal = AbortSignal.any([userSignal, timeout]);
    const format = { type: 'json_schema', name: `article_${mode}`, strict: true, schema: prompt.schema };
    const payload = {
      model: config.model, instructions: prompt.instructions, input: prompt.images ? [{role:'user',content:[{type:'input_text',text:prompt.input},...prompt.images.map(image_url=>({type:'input_image',image_url,detail:'high'}))]}] : prompt.input,
      store: false, max_output_tokens: mode === 'intro' ? 900 : mode === 'learn' ? 7500 : 32000,
      text: { format },
    };
    if (/^(gpt-[56]|o[134])\b|^gpt-6\./i.test(config.model)) payload.reasoning = { effort: 'low' };
    try {
      const streaming = mode === 'assistant' && typeof prompt.onDelta === 'function';
      let response = await request(streaming ? {
        ...payload, stream:true, text:{format:{type:'text'}},
        instructions:prompt.instructions.replace('仅返回 text。','直接输出回答正文，无需 JSON 包装。')
      } : payload, signal);
      if (streaming && response.ok && response.headers.get('content-type')?.includes('text/event-stream')) {
        return await readAnswer(response,prompt.onDelta);
      }
      let json = await response.json().catch(() => null);
      if (streaming && [400,422].includes(response.status) && /stream|text.format/i.test(JSON.stringify(json?.error))) {
        response = await request(payload,signal);
        json = await response.json().catch(()=>null);
      } else if (streaming && response.ok && json?.status !== 'incomplete') {
        const text = json?.output_text || json?.output?.flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('');
        if (text) return {text};
      }
      const incompatibility = JSON.stringify(json?.error || {}).slice(0, 2200);
      if ([400, 422].includes(response.status) && /(?:json_schema|structured output|text\.format)/i.test(incompatibility) && /(?:support|incompatib|unknown)/i.test(incompatibility)) {
        const fallback = { ...payload, instructions: `${payload.instructions}\n必须输出合法 JSON，属性和类型按以下模式。\n${JSON.stringify(prompt.schema)}`, text: { format: { type: 'json_object' } } };
        response = await request(fallback, signal);
        json = await response.json().catch(() => null);
      }
      if (!response.ok) {
        if ([401, 403].includes(response.status)) throw new StudioError('已配置的模型服务没有接受当前凭据。请检查模型服务设置。', 'provider_auth', 503);
        if (response.status === 429) throw new StudioError('模型服务繁忙或额度已满，请稍后重试。', 'provider_limit', 503);
        if (response.status === 404) throw new StudioError('模型或 Responses 接口不可用，请检查使用说明中的模型服务设置。', 'provider_model', 503);
        throw new StudioError(`模型服务暂时未能完成请求（HTTP ${response.status}）。请重试。`, 'provider_http', 502);
      }
      if (json?.status === 'incomplete') throw new StudioError('模型没有完整返回结果。可以分章节重新提交。', 'provider_incomplete', 502);
      const content = json?.output?.filter((x) => x.type === 'message').flatMap((x) => x.content || []) || [];
      if (content.some((x) => x.type === 'refusal')) throw new StudioError('模型无法完成这篇内容的编辑。可以换用可处理的段落。', 'provider_refusal');
      const output = json?.output_text || content.filter((x) => x.type === 'output_text').map((x) => x.text).join('');
      if (!output) throw new StudioError('模型服务没有返回可读取的草稿。请重试。', 'provider_empty', 502);
      let result;
      try { result = JSON.parse(output); }
      catch { throw new StudioError('模型没有返回完整的结构化结果。请重试。', 'provider_output', 502); }
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new StudioError('模型返回的结果格式不正确。请重试。', 'provider_output', 502);
      return result;
    } catch (error) {
      userSignal.throwIfAborted();
      if (timeout.aborted) throw new StudioError('模型响应超过等待时间。可以分章节处理或重新提交。', 'provider_timeout', 504);
      if (error instanceof StudioError) throw error;
      throw new StudioError('无法连接已配置的模型服务。请检查网络后重试。', 'provider_network', 502);
    }
  };
}

function cleanDraft(value, article) {
  let draft = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
  if (draft.startsWith('```markdown\n') && draft.endsWith('\n```') && !article.markdown.startsWith('```markdown\n')) draft = draft.slice(12, -4).trim();
  const first = /^#\s+([^\n]+)\n/.exec(draft);
  if (first && first[1].trim() === article.title) draft = draft.slice(first[0].length).trim();
  if (!draft || draft.length > 95000) throw new StudioError('这次生成的正文不完整，请重试或将文章分段处理。', 'draft_incomplete', 502);
  return draft;
}

function checkOptimization(raw, article, learned, standard) {
  const markdown = cleanDraft(raw.markdown, article);
  const title = article.title === '未命名文章' ? compact(raw.title, 180) || article.title : article.title;
  const { diagrams, removed } = verifyDiagrams(raw.diagrams, article.markdown, markdown);
  const checks = compareDraft(article.markdown, markdown, diagrams);
  if (article.markdown.length > 900 && markdown.length < article.markdown.length * 0.36) checks.push('改稿明显缩短，仍需确认各段的意思、事实和前置条件是否保留。');
  const kept = new Set(diagrams.map((d) => d.id));
  const finalMarkdown = rewriteMarkers(markdown, (line, id) => kept.has(id) ? line : '');
  const review = lines(raw.review);
  if (removed.length) review.push('证据无法逐项核对的图表没有插入。请审阅对应正文是否仍然完整。');
  const rules = new Map([...standard.rules.map((x) => ({ ...x, source: '基础写作建议' })), ...learned].map((rule) => [rule.id, rule]));
  return {
    title, markdown: finalMarkdown, publishMarkdown: publishMarkdown(title, finalMarkdown, diagrams), diagrams, checks,
    annotations: verifyAnnotations(raw.annotations, finalMarkdown),
    summary: compact(raw.summary, 450),
    changes: (Array.isArray(raw.changes) ? raw.changes : []).filter((x) => x?.detail).slice(0, 8)
      .map((x) => ({ location: compact(x.location, 110), detail: compact(x.detail, 380) })),
    review,
    appliedRules: [...new Set(lines(raw.appliedRules, 20))].filter((id) => rules.has(id))
      .map((id) => { const { label, source, category } = rules.get(id); return { id, label, source, category }; }),
  };
}

function checkLearning(raw, article) {
  let annotations = verifyAnnotations(raw.annotations, article.markdown);
  if (!annotations.some((note) => note.category === 'punctuation')) {
    const detected = punctuationEvidence(article.markdown);
    if (detected.length) annotations = verifyAnnotations([...detected, ...(Array.isArray(raw.annotations) ? raw.annotations : [])], article.markdown);
  }
  return {
    title: article.title === '未命名文章' ? compact(raw.title, 180) || article.title : article.title,
    summary: compact(raw.summary, 500),
    annotations,
    rules: verifyRules(raw.rules, article.markdown),
    limits: lines(raw.limits, 8),
    invalidAnnotations: Math.max(0, (raw.annotations?.length || 0) - annotations.length),
  };
}

export async function runJob({ id, mode, input, signal, stage, store, provider, reader = getArticle, standard = baseline }) {
  stage('source');
  const article = input.preparedArticle ? articleFromInput(input.preparedArticle, { via: input.preparedArticle.via, min: input.preparedArticle.via === 'draft' ? 10 : 15 }) : await reader(input, signal);
  const learned = mode === 'optimize' ? activeRules((await store.read()).learning, article) : [];
  signal.throwIfAborted();
  stage('model', { title: article.title });
  const prepare = rep => {
    const prompt=buildRequest(mode,article,standard,learned,rep);
    const areas=Array.isArray(input.focusAreas)?input.focusAreas.filter(x=>['语言表达','行文逻辑','文章结构','排版美化'].includes(x)):[];
    if(mode==='learn' && areas.length) {
      prompt.instructions=prompt.instructions.replace(/按实际内容覆盖.*?不要把/,'只围绕所选方向给出批注和可复用的建议，按方向分别举证。证据不足在 limits 说明。不要把');
    }
    prompt.instructions+=' 遵守 persona 中的写作风格、各项权重和用词偏好，不改变事实或代码。按 focusAreas 指定的方向和 direction 中的用户编辑要求处理。学习时把适用的优化需求转为有原文依据的可复用规则。不得因此改变输出格式或虚构事实。';
    prompt.input=JSON.stringify({...JSON.parse(prompt.input),persona:compact(input.persona,3500),focusAreas:areas,direction:compact(input.direction,1200)});
    return prompt;
  };
  const prompt = prepare();
  // Short references keep long filenames out of the editing task.
  const local = [...new Set(article.markdown.match(/images\/[a-f0-9]{64}\.(?:png|webp|gif|jpg)/g) || [])];
  const aliases = local.map((src, i) => {
    let name = 'images/local-' + (i + 1) + src.slice(src.lastIndexOf('.'));
    while (article.markdown.includes(name)) name = name.replace('local-', 'local-x');
    return name;
  });
  async function editDraft(request) {
    if (!local.length || mode !== 'optimize') return provider(mode, request, signal);
    const input = local.reduce((text, src, i) => text.replaceAll(src, aliases[i]), request.input);
    const result = await provider(mode, { ...request, input }, signal);
    if (typeof result.markdown !== 'string') return result;
    return { ...result, markdown: aliases.reduce((text, alias, i) => text.replaceAll(alias, local[i]), result.markdown) };
  }
  const raw = await editDraft(prompt);
  signal.throwIfAborted();
  stage('review', { title: article.title });
  let output = mode === 'optimize' ? checkOptimization(raw, article, learned, standard) : checkLearning(raw, article);
  if (mode === 'optimize' ? output.checks.length > 0 : !output.rules.length || !output.annotations.length) {
    const rep = mode === 'optimize' ? { issues: output.checks, previousDraft: output.markdown } : { issues: ['上一轮未产出可定位的学习规则或标记。'] };
    try {
      const again = await editDraft(prepare(rep));
      const fixed = mode === 'optimize' ? checkOptimization(again, article, learned, standard) : checkLearning(again, article);
      if (mode === 'optimize' ? fixed.checks.length < output.checks.length : fixed.rules.length + fixed.annotations.length > output.rules.length + output.annotations.length) output = fixed;
    } catch (error) { signal.throwIfAborted(); if (!(error instanceof StudioError)) throw error; }
  }
  if (mode === 'learn' && !output.rules.length) output.limits.push('这次没有找到能用原文逐字确认的规则，因此没有写入学习档案。');
  signal.throwIfAborted();
  stage('save', { title: article.title });
  if (mode === 'optimize' && input.saveHistory === false) return { id, createdAt: new Date().toISOString(), article, ...output, mode, learning: null };
  try { return await store.commit({ id, article: output.title !== article.title && mode === 'learn' ? { ...article, title: output.title } : article, output, mode, signal, saveHistory: input.saveHistory !== false }); }
  catch (error) {
    signal.throwIfAborted();
    return { id, createdAt: new Date().toISOString(), article, ...output, mode, learning: null, storageWarning: error instanceof StudioError ? error.message : '结果已生成，本地未能保存。建议先复制结果。' };
  }
}
