'use strict';

/**
 * 文言转换器（whale-plugin/1 · 4 级 · node-full）
 *
 * 链路：
 *   chat.prompt@1 (enhance)  —— 往 system 里塞一句「本轮只写严格范式文言」，
 *                               让她的草稿天然是文言（draft 模式）。
 *   chat.reply@1  (replace)  —— 拿到草稿后，用 model.complete@1 把文言译回白话；
 *                               roundtrip 模式则先白话→文言、再文言→白话。
 *                               最后过一遍纯本地的收束规则（去重 / 删复述 / 删绕圈子）。
 *
 * 收束层不调用模型：所有删改都是确定性字符串规则，可预测、可测试、零 token。
 */

const MARKER_RE = /\[\[[^[\]\n]{0,120}\]\]/g;

const DRAFT_LINE = [
  '【本轮文风·照做】这一轮你只写严格范式文言文：句式、虚词、用词都按文言来——以单音节词为主，',
  '「之、其、乎、也、矣、焉、哉」这类虚词到位，主语可省略，可用宾语前置、状语后置；',
  '不许出现「的、了、吗、吧、呢、着、过」这类现代口语虚词，不许文白夹杂，不用网络语和现代新造词。',
  '意思、信息、称呼、情绪、毒舌或撒娇的分寸都不变；用字要让人读得懂，宁可简淡，不堆生僻典故、不写骈四俪六、不生造词；',
  '人名、群名、emoji、感叹号照原样。不要另附白话，不要加「文言」「译文」这类标签；',
  '表情包、日记、拍一拍等标记照旧写在最后。',
].join('');

const ASK_RULES = [
  '只输出正文，不要解释、不要加标签、不要写「译文」「原文」「以下是」这类前缀。',
  '意思、人物、事实、称呼、情绪和语气分寸一律不许变。',
  '人名、群名、emoji、感叹号、换行位置照原样保留。',
  '保持微信聊天的短句节奏，不要写成文章。',
].join('\n');

function sceneOf(chatType) {
  return chatType === 'group' ? '群聊' : '私聊';
}

function incomingOf(msg) {
  return String((msg && msg.text) || '').trim().slice(0, 300);
}

function historyLines(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-6).map((t) => {
    const who = t && t.role === 'assistant' ? '鲸鲸' : '对方';
    return `${who}：${String((t && t.text) || '').replace(/\s+/g, ' ').slice(0, 120)}`;
  });
}

function classicalSystem(msg, history) {
  const lines = historyLines(history);
  return [
    '你是「鲸鲸」的文言转写层。把下面这句现代微信白话改写成严格范式文言文：',
    ASK_RULES,
    '句式、虚词、用词都按文言来：以单音节词为主，虚词到位，主语可省略，可用宾语前置、状语后置。',
    '不许出现现代口语虚词，不许文白夹杂，不用网络语，不生造词。',
    '读得懂是下限：用字平易可解，不堆生僻典故，不写骈四俪六。',
    `场景：${sceneOf(msg.chatType)}；对方刚说：「${incomingOf(msg)}」`,
    lines.length ? `最近几句（旧→新）：\n${lines.join('\n')}` : '',
  ].filter(Boolean).join('\n');
}

function vernacularSystem(msg, history) {
  const lines = historyLines(history);
  return [
    '你是「鲸鲸」的白话还原层。把下面这段严格范式文言译回同一句自然的现代微信白话，这句白话会原样发给对方：',
    ASK_RULES,
    '短句、口语，可以有语气词；不要书面腔，不要把「之、乎、者、也、矣、焉、哉」和文言词硬搬回来。',
    '文言里的古称、典故要译出它实际指的意思。',
    `场景：${sceneOf(msg.chatType)}；对方刚说：「${incomingOf(msg)}」`,
    lines.length ? `最近几句（旧→新）：\n${lines.join('\n')}` : '',
  ].filter(Boolean).join('\n');
}

// ---------- 文本工具 ----------

function splitMarkers(text) {
  const marks = [];
  const body = String(text || '').replace(MARKER_RE, (m) => {
    marks.push(m);
    return '';
  });
  return { body: body.replace(/[ \t]{2,}/g, ' ').trim(), marks };
}

function cjkCount(text) {
  const m = String(text || '').match(/[\u3400-\u4dbf\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

function cleanOut(raw) {
  let t = String(raw || '').trim();
  if (!t) return '';
  t = t.replace(/```[a-zA-Z0-9_-]*\n?([\s\S]*?)```/g, '$1').trim();
  t = t.replace(/^(【|\[)?(文言文?|白话文?|译文如下|译文|原文|改写|翻译|回答|正文)(】|\])?\s*[:：]?\s*/, '');
  t = t.replace(/^(好的|好|可以|收到|明白)[，,。！!]\s*/, '');
  t = t.replace(/^以下是[^\n]{0,20}\n+/, '');
  t = t.replace(/^["“']([\s\S]*)["”']$/, '$1');
  t = t.replace(/^\s*[-*•]\s+/gm, '');
  return t.trim();
}

// ---------- 收束层（纯本地） ----------

const DROP_THRESHOLD = 0.95;
const META_RE = /^(?:也就是说|换句话说|说白了|简而言之|总而言之|总的来说|总之|综上|如前所述|再说一遍|再说一次|还是那句话|回到刚才|就像我(?:刚才)?说的|我刚说的)/;
const ECHO_CUE = /你说|你问|你刚才|你这句话|你这句|你说的|照你|按你|你那个|你这个问题/;
const HEDGE_RE = /(当然|也可能|可能是我|你要说|如果不想|免得|不过补一句|话说回来|顺带|说回来|其实我也)/;
const SOFT_RE = /(其实|不过|因为|所以|也就是说|换句话说|说白了|严格来说|准确说|换个说法)/;
const SKELETON_RE = /(不是一回事|两回事|是一回事|区别在于|差别在于|本质|关键在|说白了就是|换句话说就是)/;
const CLOSING_RE = /(早点睡|早点休息|早些睡|早点歇|别熬太晚|别熬夜|晚安|先这样|就这样吧|不聊了|去睡吧|睡吧)/;

function sentencesOf(line) {
  return String(line || '')
    .split(/(?<=[。！？!?…～~])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normOf(s) {
  return String(s || '').toLowerCase().replace(/[\p{P}\p{S}\p{Emoji_Presentation}]/gu, '').replace(/\s+/g, '');
}

function bigrams(s) {
  const n = normOf(s);
  const out = [];
  for (let i = 0; i + 1 < n.length; i += 1) out.push(n.slice(i, i + 2));
  return out;
}

function similar(a, b) {
  const x = normOf(a);
  const y = normOf(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = x.length <= y.length ? x : y;
  const long = x.length <= y.length ? y : x;
  if (short.length >= 10 && short.length >= long.length * 0.35 && long.includes(short)) return true;
  if (short.length < 8) return false;
  const A = new Set(bigrams(a));
  const B = new Set(bigrams(b));
  if (!A.size || !B.size) return false;
  let hit = 0;
  for (const g of A) if (B.has(g)) hit += 1;
  return hit / (A.size + B.size - hit) >= 0.85;
}

function coverageOf(sentence, incoming) {
  const inc = normOf(incoming);
  const s = normOf(sentence);
  if (!inc || !s) return 0;
  const g = bigrams(sentence);
  if (!g.length) return 0;
  let hit = 0;
  for (const x of g) if (inc.includes(x)) hit += 1;
  return hit / g.length;
}

function paragraphsOf(text) {
  return String(text || '')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(sentencesOf)
    .filter((p) => p.length);
}

function joinParagraphs(paras) {
  return paras.map((p) => p.join('')).join('\n').replace(/[，,]\s*$/, '');
}

function totalSentences(paras) {
  return paras.reduce((n, p) => n + p.length, 0);
}

function dedupeSentences(paras) {
  let removed = 0;
  for (let pi = paras.length - 1; pi >= 0; pi -= 1) {
    const p = paras[pi];
    for (let si = p.length - 1; si >= 0; si -= 1) {
      const s = p[si];
      if (normOf(s).length <= 3) continue;
      for (let pj = 0; pj <= pi; pj += 1) {
        const limit = pj === pi ? si : paras[pj].length;
        let dup = false;
        for (let sj = 0; sj < limit; sj += 1) {
          const prev = paras[pj][sj];
          if (normOf(s).length <= 3) continue;
          if (similar(s, prev)) { dup = true; break; }
        }
        if (dup) { p.splice(si, 1); removed += 1; break; }
      }
    }
    if (!p.length) { paras.splice(pi, 1); }
  }
  return removed;
}

function removeEcho(paras, incoming) {
  const inc = normOf(incoming);
  if (inc.length < 6) return 0;
  const total = totalSentences(paras);
  if (total <= 2) return 0;
  let removed = 0;
  for (const p of paras) {
    for (let i = p.length - 1; i >= 0; i -= 1) {
      const s = p[i];
      const n = normOf(s);
      if (n.length < 8) continue;
      const cov = coverageOf(s, incoming);
      const contains = inc.includes(n) || n.includes(inc);
      if (!(contains || cov >= 0.72)) continue;
      if (!(contains || ECHO_CUE.test(s) || n.length <= 12)) continue;
      p.splice(i, 1);
      removed += 1;
    }
  }
  return removed;
}

function removeMeta(paras) {
  const total = totalSentences(paras);
  if (total <= 2) return 0;
  let removed = 0;
  for (const p of paras) {
    for (let i = p.length - 1; i >= 0; i -= 1) {
      if (META_RE.test(p[i])) { p.splice(i, 1); removed += 1; }
    }
  }
  return removed;
}

function removeClosing(paras) {
  const total = totalSentences(paras);
  if (total <= 3) return 0;
  for (let pi = paras.length - 1; pi >= 0; pi -= 1) {
    const p = paras[pi];
    if (!p.length) continue;
    const last = p[p.length - 1];
    if (last.length <= 22 && CLOSING_RE.test(last)) {
      p.splice(p.length - 1, 1);
      return 1;
    }
    return 0;
  }
  return 0;
}

function dropScore(s, idx, total, incoming, firstInPara) {
  const n = normOf(s);
  let score = 0;
  if (firstInPara) score -= 4;
  if (idx === 0) score -= 3;
  if (idx === total - 1) score -= 2;
  if (/[？?]/.test(s)) score -= 1.5;
  if (HEDGE_RE.test(s)) score += 1.6;
  if (SOFT_RE.test(s)) score += 1;
  if (n.length < 10) score += 0.8;
  if (/^(嗯|行|好|对|是|哦|哈)/.test(n) && n.length <= 4) score += 2;
  if (n.length >= 30) score -= 1.2;
  if (SKELETON_RE.test(s)) score -= 2;
  score += 1 - coverageOf(s, incoming);
  return score;
}

function budgetTrim(paras, targetChars, incoming, maxLen) {
  const total0 = totalSentences(paras);
  const maxDrop = Math.max(1, Math.floor(total0 * 0.4));
  const floor = Math.max(1, targetChars);
  let len = joinParagraphs(paras).length;
  let dropped = 0;
  while (len > floor && dropped < maxDrop) {
    let best = null;
    for (let pi = 0; pi < paras.length; pi += 1) {
      const p = paras[pi];
      for (let si = 0; si < p.length; si += 1) {
        if (p.length <= 1) continue;
        const sc = dropScore(p[si], si, p.length, incoming, si === 0);
        if (sc < DROP_THRESHOLD) continue;
        if (!best || sc > best.sc) best = { sc, pi, si };
      }
    }
    if (!best) break;
    const cut = paras[best.pi][best.si].length;
    if (len - cut < floor * 0.9) break;
    paras[best.pi].splice(best.si, 1);
    dropped += 1;
    len -= cut;
  }
  return dropped;
}

function mergeParagraphs(paras, maxParagraphs) {
  let n = 0;
  while (paras.length > maxParagraphs) {
    let best = 0;
    let bestLen = Infinity;
    for (let i = 0; i + 1 < paras.length; i += 1) {
      const l = joinParagraphs([paras[i]]).length + joinParagraphs([paras[i + 1]]).length;
      if (l < bestLen) { bestLen = l; best = i; }
    }
    paras[best] = paras[best].concat(paras[best + 1]);
    paras.splice(best + 1, 1);
    n += 1;
  }
  return n;
}

function localTrim(text, incoming, cfg) {
  const origin = String(text || '').trim();
  if (!origin) return { text: origin, removed: 0, dropped: 0, merged: 0 };
  let paras = paragraphsOf(origin);
  if (paras.length <= 1 && totalSentences(paras) <= 2) {
    return { text: origin, removed: 0, dropped: 0, merged: 0 };
  }
  const removed = dedupeSentences(paras) + removeEcho(paras, incoming) + removeMeta(paras) + removeClosing(paras);
  const before = joinParagraphs(paras);
  const budget = Math.round(Math.max(cfg.targetChars * 1.6, before.length * 0.74));
  let dropped = 0;
  if (before.length > budget) dropped = budgetTrim(paras, cfg.targetChars, incoming, budget);
  const merged = mergeParagraphs(paras, cfg.maxParagraphs);
  const out = joinParagraphs(paras);
  if (!out.trim() || cjkCount(out) < 2) return { text: origin, removed: 0, dropped: 0, merged: 0 };
  return { text: out, removed, dropped, merged };
}

// ---------- 设置 ----------

function pickBool(v, def) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === 'true' || v === 1 || v === '1';
}

function pickInt(v, def, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function readCfg(ctx) {
  const s = (ctx && ctx.settings) || {};
  return {
    enabled: pickBool(s.enabled, true),
    mode: s.mode === 'roundtrip' ? 'roundtrip' : 'draft',
    convertPrivate: pickBool(s.convertPrivate, true),
    convertGroups: pickBool(s.convertGroups, true),
    trimEnabled: pickBool(s.trimEnabled, true),
    targetChars: pickInt(s.targetChars, 140, 60, 400),
    maxTokens: pickInt(s.maxTokens, 700, 200, 2000),
    maxParagraphs: 3,
  };
}

function scopeOk(cfg, chatType) {
  if (chatType === 'group') return cfg.convertGroups;
  return cfg.convertPrivate;
}

async function ask(ctx, system, user, cfg) {
  try {
    const res = await ctx.host.call('model.complete@1', {
      system,
      turns: [{ role: 'user', content: String(user) }],
      maxTokens: cfg.maxTokens,
    });
    return cleanOut(res && res.text);
  } catch {
    return '';
  }
}

// ---------- 扩展点 ----------

exports.providers = {
  'chat.prompt@1': (input, ctx) => {
    const cfg = readCfg(ctx);
    const system = String((input && input.system) || '');
    const msg = (input && input.message) || {};
    if (!cfg.enabled || cfg.mode !== 'draft' || !system || !scopeOk(cfg, msg.chatType)) return { system };
    if (system.includes('【本轮文风·照做】')) return { system };
    return { system: `${system}\n\n${DRAFT_LINE}` };
  },

  'chat.reply@1': async (input, ctx) => {
    const cfg = readCfg(ctx);
    const draft = String((input && input.text) || '');
    const msg = (input && input.message) || {};
    if (!cfg.enabled || !draft.trim() || !scopeOk(cfg, msg.chatType)) return { text: draft };

    const { body, marks } = splitMarkers(draft);
    if (!body || cjkCount(body) < 2 || body.length > 800) return { text: draft };
    const incoming = incomingOf(msg);
    const history = (input && input.history) || [];

    let modern = body;
    try {
      if (cfg.mode === 'roundtrip') {
        const classical = await ask(ctx, classicalSystem(msg, history), `白话：\n${body}`, cfg);
        if (classical) {
          const back = await ask(ctx, vernacularSystem(msg, history), `文言：\n${classical}`, cfg);
          if (back) modern = back;
        }
      } else {
        const back = await ask(ctx, vernacularSystem(msg, history), `文言：\n${body}`, cfg);
        if (back) modern = back;
      }
    } catch {
      modern = body;
    }
    if (cjkCount(modern) < 2) modern = body;

    let out = modern;
    if (cfg.trimEnabled) {
      const t = localTrim(modern, incoming, cfg);
      if (t.text) out = t.text;
    }
    const final = marks.length ? `${out} ${marks.join(' ')}` : out;
    return { text: final };
  },
};

// 供作者测试使用（不进市场包：package 只收 plugin.json 与 plugin.js）
exports.__internals = {
  cleanOut, splitMarkers, cjkCount, sentencesOf, normOf, similar, coverageOf,
  paragraphsOf, dedupeSentences, removeEcho, removeMeta, removeClosing,
  budgetTrim, dropScore, localTrim, readCfg, DRAFT_LINE,
};
