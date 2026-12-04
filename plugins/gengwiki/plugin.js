'use strict';

const BASE = 'https://api.gengwiki.com/v1';
const MAX_RESPONSE = 256 * 1024;
const TIMEOUT_MS = 8000;
const messages = {
  invalid_input: '请输入关键词，或提供搜索结果中的有效 slug。',
  unauthorized: 'API Key 无效，请在插件设置中检查。',
  forbidden: '此 Key 没有梗读取权限，请在梗 Wiki 检查授权范围。',
  not_found: '词条不存在，或不在此 Key 的范围内。',
  rate_limited: '查询过于频繁，请稍后再试。',
  service_error: '梗 Wiki 服务暂不可用，请稍后重试。',
  timeout: '梗 Wiki 查询超时，请稍后重试。',
  aborted: '查询已取消。',
  network_error: '无法连接梗 Wiki，请检查网络。',
  invalid_response: '梗 Wiki 返回格式异常。',
  response_too_large: '梗 Wiki 返回内容过大，已停止读取。',
  redirect_blocked: '梗 Wiki 返回了重定向，已为保护 Key 拒绝跟随。',
  agent_disabled: '聊天自动查询未开启。',
};
const fail = (code, status) => Object.assign(new Error(code), { code, status });
const failure = err => ({ status: 'error', code: messages[err?.code] ? err.code : 'network_error',
  message: messages[err?.code] || messages.network_error, ...(Number.isInteger(err?.status) ? { httpStatus: err.status } : {}) });
const clean = (s, max) => typeof s === 'string' ? [...s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')].slice(0, max).join('') : '';
const validSlug = s => typeof s === 'string' && s.length > 0 && [...s].length <= 160
  && s.trim() === s && !/[\s/\\?#%\x00-\x1f\x7f]/.test(s) && s !== '.' && s !== '..';
const source = slug => `${BASE}/memes/${encodeURIComponent(slug)}`;

// 不读磁盘或宿主配置，Key 只来自本次受授权的插件设置。
function createClient({ fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  async function request(path, { apiKey = '', signal } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    let reader;
    try {
      if (controller.signal.aborted) throw fail('aborted');
      const key = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (key.length > 256 || /[\s\x00-\x1f\x7f]/.test(key)) throw fail('unauthorized');
      const response = await fetchImpl(BASE + path, { method: 'GET', redirect: 'manual',
        signal: controller.signal, headers: { Accept: 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) } });
      if (response.status >= 300 && response.status < 400) throw fail('redirect_blocked', response.status);
      if (!response.ok) throw fail(({ 400: 'invalid_input', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 429: 'rate_limited' })[response.status] || 'service_error', response.status);
      if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) throw fail('invalid_response');
      if (Number(response.headers.get('content-length')) > MAX_RESPONSE) throw fail('response_too_large');
      reader = response.body?.getReader();
      if (!reader) throw fail('invalid_response');
      const chunks = []; let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_RESPONSE) throw fail('response_too_large');
        chunks.push(Buffer.from(value));
      }
      try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
      catch { throw fail('invalid_response'); }
    } catch (err) {
      if (controller.signal.aborted) throw fail(timedOut ? 'timeout' : 'aborted');
      throw messages[err?.code] ? err : fail('network_error');
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (reader) await reader.cancel().catch(() => {});
      controller.abort();
    }
  }
  function row(item, detail = false) {
    if (!item || !validSlug(item.slug) || typeof item.title !== 'string') throw fail('invalid_response');
    return { slug: item.slug, name: clean(item.title, 100), summary: clean(item.summary, detail ? 220 : 70),
      usage: clean(item.usage_scenario, detail ? 220 : 50), source: source(item.slug),
      ...(detail ? { body: clean(item.body, 650), examples: Array.isArray(item.usage_examples)
        ? item.usage_examples.filter(x => typeof x === 'string').slice(0, 2).map(x => clean(x, 80)) : [] } : {}) };
  }
  return {
    async search({ q, limit = 5 } = {}, options) {
      if (typeof q !== 'string' || !q.trim() || [...q].length > 80 || !Number.isInteger(limit) || limit < 1 || limit > 10) throw fail('invalid_input');
      const data = await request(`/memes/search?${new URLSearchParams({ q: q.trim(), limit: String(limit) })}`, options);
      if (!Array.isArray(data)) throw fail('invalid_response');
      return { status: data.length ? 'ok' : 'empty', publicMode: !options?.apiKey?.trim(), untrusted: true,
        items: data.slice(0, limit).map(x => row(x)) };
    },
    async detail({ slug } = {}, options) {
      if (!validSlug(slug)) throw fail('invalid_input');
      const data = await request(`/memes/${encodeURIComponent(slug)}`, options);
      if (data?.slug !== slug) throw fail('invalid_response');
      return { status: 'ok', publicMode: !options?.apiKey?.trim(), untrusted: true, item: row(data, true) };
    },
  };
}

// 输出保持合法 JSON，而不是截断 JSON 字符串；工具循环单个结果最多 4 KiB。
function toolText(result) {
  while (Buffer.byteLength(JSON.stringify({ text: JSON.stringify(result) })) > 4000) {
    if (result.items?.length > 1) { result.items.pop(); result.truncated = true; }
    else if (result.item?.body) { result.item.body = result.item.body.slice(0, Math.floor(result.item.body.length / 2)); result.truncated = true; }
    else return JSON.stringify({ status: 'error', code: 'response_too_large', message: messages.response_too_large });
  }
  return JSON.stringify(result);
}

function createProviders(client = createClient()) {
  return {
    'agent.tool@1': async (input, { settings = {}, signal } = {}) => {
      if (settings.allowAgentQueries !== true) return { text: toolText(failure(fail('agent_disabled'))) };
      try {
        const options = { apiKey: settings.apiKey, signal };
        const result = input?.tool === 'search_memes' ? await client.search(input.args, options)
          : input?.tool === 'get_meme' ? await client.detail(input.args, options) : failure(fail('invalid_input'));
        return { text: toolText(result) };
      } catch (err) { return { text: toolText(failure(err)) }; }
    },
    'tool.run@1': async (input, { settings = {}, signal } = {}) => {
      const q = typeof input === 'string' ? input : input?.q ?? input?.text;
      try {
        const options = { apiKey: settings.apiKey, signal };
        const result = await client.search({ q }, options);
        if (!result.items.length) return '未找到匹配梗。查询受 Key 范围限制；无 Key 仅提供有限公开词条。';
        let detail;
        try { detail = await client.detail({ slug: result.items[0].slug }, options); }
        catch (err) { detail = failure(err); }
        const first = detail.item;
        return [(result.publicMode ? '无 Key 体验：仅有限公开词条。' : '查询范围由 Key 决定。'),
          ...(first ? [first.name, first.summary, first.body, '用法：' + first.usage, ...first.examples, '来源：' + first.source]
            : [result.items[0].name, result.items[0].summary, detail.message]),
          ...result.items.slice(1).map(x => `候选：${x.name}（${x.slug}）\n${x.summary}\n来源：${x.source}`),
        ].filter(Boolean).join('\n\n');
      } catch (err) { return failure(err).message; }
    },
  };
}

exports.createClient = createClient;
exports.createProviders = createProviders;
exports.providers = createProviders();
