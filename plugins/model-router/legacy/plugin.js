'use strict';

const { randomUUID } = require('node:crypto');
const OPENCODE_SESSION = 'whale-model-router-' + randomUUID();
const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal|[a-z0-9-]+\.local|(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3})$/i;

// Channel defaults from WhaleGirl 4.2.1. The market plugin runs independently of host files.
const PROVIDERS = {
  gemini: {"baseUrl":"https://generativelanguage.googleapis.com/v1beta/openai","model":"gemini-4-hydrogen","needsKey":true},
  deepseek: {"baseUrl":"https://api.deepseek.com","model":"deepseek-flash","needsKey":true},
  zhipu: {"baseUrl":"https://open.bigmodel.cn/api/paas/v4","model":"glm-4.7-flash","needsKey":true},
  siliconflow: {"baseUrl":"https://api.siliconflow.cn/v1","model":"deepseek-ai/DeepSeek-V4.1-Flash","needsKey":true},
  qwen: {"baseUrl":"https://dashscope.aliyuncs.com/compatible-mode/v1","model":"qwen3.8-flash","needsKey":true},
  doubao: {"baseUrl":"https://ark.cn-beijing.volces.com/api/v3","model":"doubao-seed-1-8-251228","needsKey":true},
  tju: {"baseUrl":"https://ai.tju.edu.cn/api/v3","model":"tju-llm","needsKey":true},
  ollama: {"baseUrl":"http://127.0.0.1:11434/v1","model":"qwen3:8b","needsKey":false},
  custom: {"baseUrl":"","model":"","needsKey":true},
  opencode: {"baseUrl":"https://opencode.ai/inference/go/openai/v1","model":"deepseek-v4.1-flash","needsKey":true},
};

const DEFAULT_SYSTEM = 'You are a concise chat assistant. Reply in the same language as the user. Keep casual conversation natural and brief. Do not claim to have searched the web or accessed files.';
const COMPLEX = /解释|分析|比较|对比|总结|归纳|计划|方案|步骤|教程|建议|推荐|为什么|原理|详细|证明|推导|代码|编程|算法|数学|公式|计算|算式|研究|论文|报告|翻译.*(合同|论文)|法律|合同|医疗|药物|症状|诊断|投资|股票|税务|新闻|天气|汇率|价格|股价|比分|最新|目前|现在|今天|明天|昨天|实时|搜索|查一下|查找|联网|网页|图片|照片|视频|语音|文件|附件|截图|表格|文档|链接|http[s]?:\/\/|```|~~~|[+*\/=<>]{1,}/iu;
const BAD_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
const MENTION_ALL = /[@＠][\s\u200B-\u200D\u2060\uFEFF]*(?:所有人|全体成员|all)(?![\p{L}\p{N}.])/iu;
const MAX_RESPONSE_BYTES = 1024 * 1024;

function setting(ctx, key, fallback) {
  const value = ctx && ctx.settings && ctx.settings[key];
  return value === undefined || value === null ? fallback : value;
}
function boolSetting(ctx, key, fallback) {
  const value = setting(ctx, key, fallback);
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return /^(?:true|1|yes|on)$/i.test(value.trim());
  return fallback;
}
function boundedNumber(ctx, key, fallback, min, max) {
  const value = setting(ctx, key, fallback);
  const number = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.floor(number))) : fallback;
}
function parseChannels(raw) {
  try {
    const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(list)) return [];
    return list.filter((item) => item && typeof item === 'object'
      && /^[a-z0-9_-]{1,40}$/i.test(String(item.id || ''))
      && (item.provider === undefined || typeof item.provider === 'string'));
  } catch { return []; }
}
function targetUrl(raw) {
  const address = raw.trim();
  const host = address.match(/^(\[[^\]]+\]|[^:/?#]+)(?::\d+)?(?:[/?#]|$)/)?.[1];
  const base = new URL(LOCAL_HOST.test(host || '') ? 'http://' + address : address);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOCAL_HOST.test(base.hostname)))
    throw Error('unsupported_protocol');
  if (base.username || base.password || base.search || base.hash) throw Error('invalid_endpoint');
  const path = base.pathname.replace(/\/+$/, '');
  base.pathname = /\/chat\/completions$/.test(path) ? path : path + '/chat/completions';
  return base;
}
function resolveChannel(item) {
  const provider = item.provider || (Object.hasOwn(PROVIDERS, item.id) ? item.id : 'custom');
  if (!Object.hasOwn(PROVIDERS, provider)) return null;
  const preset = PROVIDERS[provider];
  if (['baseUrl', 'model', 'apiKey'].some(key => item[key] !== undefined && typeof item[key] !== 'string')) return null;
  const model = item.model?.trim() || preset.model;
  if (!model) return null;
  const url = targetUrl(item.baseUrl?.trim() || preset.baseUrl);
  const apiKey = item.apiKey?.trim();
  if (!apiKey && preset.needsKey && !LOCAL_HOST.test(url.hostname)) return null;
  return { url, model, apiKey };
}
function requestOptions(profile, messages, signal) {
  const { url, model, apiKey } = profile;
  const headers = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = 'Bearer ' + apiKey;
  if (/(^|\.)opencode\.ai$/i.test(url.hostname)) {
    headers['x-opencode-session'] = OPENCODE_SESSION;
    headers['user-agent'] = 'whale-model-router/1.1.0';
  }
  const payload = { model, messages };
  if (/^(?:gpt-5|gpt5|o[134](?:-|$)|chatgpt)/i.test(model)) {
    payload.max_completion_tokens = 2048;
  } else {
    payload.max_tokens = 700;
    payload.temperature = 0.35;
    if (url.hostname === 'api.deepseek.com') payload.thinking = { type: 'disabled' };
    if (url.hostname === 'generativelanguage.googleapis.com' && /^gemini-/i.test(model)) {
      payload.reasoning_effort = 'low';
      payload.max_tokens = 2048;
    }
  }
  return { method: 'POST', redirect: 'error', headers, body: JSON.stringify(payload), signal };
}
function isSimple(text, maxChars) {
  const value = String(text || '').trim();
  if (!value || Array.from(value).length > maxChars || /[\r\n]/u.test(value) || BAD_CONTROL.test(value)) return false;
  if (COMPLEX.test(value)) return false;
  if (/^\s*(?:\/|!|#)/u.test(value)) return false;
  return true;
}
function recentTurns(history, current, count) {
  const turns = count && Array.isArray(history) ? history
    .filter((item) => item && ['user', 'assistant'].includes(item.role) && typeof item.text === 'string' && item.text.trim())
    .map((item) => ({ role: item.role, content: item.text.trim().slice(0, 1200) })) : [];
  if (turns.length && turns[turns.length - 1].role === 'user' && turns[turns.length - 1].content === current)
    turns.pop();
  return [...(count ? turns.slice(-count) : []), { role: 'user', content: current }];
}
async function ask(channel, messages, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const profile = resolveChannel(channel);
    if (!profile) return '';
    const options = requestOptions(profile, messages, controller.signal);
    const { url } = profile;
    let response = await fetch(url.href, options);
    if (response.status === 404 && LOCAL_HOST.test(url.hostname)) {
      await response.body?.cancel();
      const path = url.pathname;
      url.pathname = path.endsWith('/v1/chat/completions')
        ? path.replace(/\/v1\/chat\/completions$/, '/chat/completions')
        : path.replace(/\/chat\/completions$/, '/v1/chat/completions');
      response = await fetch(url.href, options);
    }
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
      await response.body?.cancel();
      return '';
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_RESPONSE_BYTES) return '';
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
    const content = data && data.choices && data.choices[0] && data.choices[0].message
      && data.choices[0].message.content;
    const text = Array.isArray(content) ? content.map((part) => typeof part?.text === 'string' ? part.text : '').join('') : content;
    if (typeof text !== 'string') return '';
    const answer = text.trim();
    if (!answer || answer.length > 16000 || BAD_CONTROL.test(answer) || MENTION_ALL.test(answer)) return '';
    return answer;
  } catch { return ''; }
  finally { clearTimeout(timer); }
}

exports.hooks = {
  'chat.generate': async (ctx) => {
    if (!ctx || !boolSetting(ctx, 'enabled', true) || ctx.text !== undefined || ctx.search?.text || ctx.webText) return {};
    const message = ctx.message || {};
    const current = typeof message.text === 'string' ? message.text.trim() : '';
    const maxChars = boundedNumber(ctx, 'simpleMaxChars', 180, 20, 1000);
    if (!isSimple(current, maxChars)) return {};
    const profiles = parseChannels(setting(ctx, 'channels', setting(ctx, 'channelsJson', [])));
    const chosen = String(setting(ctx, 'simpleChannelId', 'deepseek')).trim();
    const profile = profiles.find((item) => item.id === chosen);
    if (!profile) return {};
    const timeoutMs = boundedNumber(ctx, 'timeoutSeconds', 12, 1, 18) * 1000;
    const historyLimit = boundedNumber(ctx, 'historyLimit', 0, 0, 5);
    const prompt = setting(ctx, 'fallbackSystemPrompt', DEFAULT_SYSTEM);
    const system = typeof prompt === 'string' && prompt.trim() ? prompt.trim().slice(0, 2000) : DEFAULT_SYSTEM;
    const messages = [{ role: 'system', content: system }, ...recentTurns(ctx.history, current, historyLimit)];
    const answer = await ask(profile, messages, timeoutMs);
    return answer ? { text: answer } : {};
  },
};
