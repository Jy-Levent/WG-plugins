'use strict';

/**
 * 行为测试（作者本地用，不进市场包）。
 * 用假 host.call 跑真实 provider 逻辑，不需要鲸鲸客户端、不联网。
 *
 *   node tests/test.js
 */

const assert = require('node:assert');
const plugin = require('../plugin.js');

let passed = 0;
let failed = 0;

function ok(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
}

async function okAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`  FAIL ${name}\n       ${e.message}`);
  }
}

const LONG = [
  '你这个问法本鲸得先说一句，其实你问的这个问题挺关键的。你觉得本鲸该怎么回？',
  '也就是说，本鲸认这个说法，本鲸认，不狡辩。',
  '本鲸认这个说法，不狡辩。',
  '当然也可能是本鲸想多了，不过话说回来，这种事本来就没有标准答案。',
  '总之，就看你怎么想。早点睡吧。',
].join('\n');

function fakeCtx(settings = {}, replies = ['白话结果']) {
  const calls = [];
  let i = 0;
  return {
    calls,
    settings,
    host: {
      call: async (name, input) => {
        calls.push({ name, input });
        const next = replies[Math.min(i, replies.length - 1)];
        i += 1;
        if (next instanceof Error) throw next;
        return { text: next };
      },
    },
  };
}

const MSG = { platform: 'wechat', chatType: 'private', chatId: 'wxid_a', senderId: 'wxid_a', text: '你觉得呢' };

(async () => {
  const { __internals: I } = plugin;

  ok('cleanOut 去标签与引号', () => {
    assert.equal(I.cleanOut('白话：\n“你好。”'), '你好。');
    assert.equal(I.cleanOut('好的，行吧。'), '行吧。');
  });

  ok('splitMarkers 摘出标记', () => {
    const r = I.splitMarkers('今日无事。 [[sticker:cat]]');
    assert.equal(r.body, '今日无事。');
    assert.deepEqual(r.marks, ['[[sticker:cat]]']);
  });

  ok('dedupeSentences 去掉完全重复句', () => {
    const paras = I.paragraphsOf('本鲸认这个说法。\n本鲸认这个说法。\n好。');
    const removed = I.dedupeSentences(paras);
    assert.ok(removed >= 1);
  });

  ok('localTrim 变短且保留末句标记外内容', () => {
    const r = I.localTrim(LONG, '你觉得呢', { targetChars: 140, maxParagraphs: 3 });
    assert.ok(r.text.length < LONG.length, `${r.text.length} !< ${LONG.length}`);
    assert.ok(I.cjkCount(r.text) >= 2);
  });

  ok('prompt：draft 模式注入文风指令', () => {
    const ctx = fakeCtx({ mode: 'draft' });
    const out = plugin.providers['chat.prompt@1']({ system: 'SYS', message: MSG }, ctx);
    assert.ok(out.system.includes('【本轮文风·照做】'));
    assert.ok(out.system.startsWith('SYS'));
  });

  ok('prompt：roundtrip 模式不注入', () => {
    const ctx = fakeCtx({ mode: 'roundtrip' });
    const out = plugin.providers['chat.prompt@1']({ system: 'SYS', message: MSG }, ctx);
    assert.equal(out.system, 'SYS');
  });

  ok('prompt：关闭时不动', () => {
    const ctx = fakeCtx({ enabled: false });
    assert.equal(plugin.providers['chat.prompt@1']({ system: 'SYS', message: MSG }, ctx).system, 'SYS');
  });

  await okAsync('reply：关闭时原样返回', async () => {
    const ctx = fakeCtx({ enabled: false });
    const out = await plugin.providers['chat.reply@1']({ text: '文言草稿。', message: MSG }, ctx);
    assert.equal(out.text, '文言草稿。');
    assert.equal(ctx.calls.length, 0);
  });

  await okAsync('reply：draft 调一次模型并替换', async () => {
    const ctx = fakeCtx({}, ['这叫要的没给到型。']);
    const out = await plugin.providers['chat.reply@1']({ text: '此谓之所求非所得型。', message: MSG }, ctx);
    assert.equal(ctx.calls.length, 1);
    assert.equal(ctx.calls[0].name, 'model.complete@1');
    assert.equal(out.text, '这叫要的没给到型。');
  });

  await okAsync('reply：roundtrip 调两次模型', async () => {
    const ctx = fakeCtx({ mode: 'roundtrip' }, ['善。', '行，就这样。']);
    const out = await plugin.providers['chat.reply@1']({ text: '行吧，你开心就好。', message: MSG }, ctx);
    assert.equal(ctx.calls.length, 2);
    assert.equal(out.text, '行，就这样。');
  });

  await okAsync('reply：模型报错时退回草稿', async () => {
    const ctx = fakeCtx({}, [new Error('boom')]);
    const out = await plugin.providers['chat.reply@1']({ text: '此谓之所求非所得型。', message: MSG }, ctx);
    assert.equal(out.text, '此谓之所求非所得型。');
  });

  await okAsync('reply：标记保留在最后', async () => {
    const ctx = fakeCtx({}, ['今日无事。']);
    const out = await plugin.providers['chat.reply@1']({ text: '今日无事。 [[diary:今天]]', message: MSG }, ctx);
    assert.ok(out.text.startsWith('今日无事。'));
    assert.ok(out.text.includes('[[diary:今天]]'));
  });

  await okAsync('reply：群聊关闭时不动', async () => {
    const ctx = fakeCtx({ convertGroups: false });
    const out = await plugin.providers['chat.reply@1'](
      { text: '此谓之所求非所得型。', message: { ...MSG, chatType: 'group' } }, ctx,
    );
    assert.equal(out.text, '此谓之所求非所得型。');
    assert.equal(ctx.calls.length, 0);
  });

  await okAsync('reply：纯英文不动', async () => {
    const ctx = fakeCtx();
    const out = await plugin.providers['chat.reply@1']({ text: 'ok sure', message: MSG }, ctx);
    assert.equal(out.text, 'ok sure');
    assert.equal(ctx.calls.length, 0);
  });

  await okAsync('reply：超长草稿不动', async () => {
    const ctx = fakeCtx();
    const out = await plugin.providers['chat.reply@1']({ text: '字'.repeat(900), message: MSG }, ctx);
    assert.equal(out.text.length, 900);
    assert.equal(ctx.calls.length, 0);
  });

  console.log(`\n通过 ${passed} 项，失败 ${failed} 项`);
  process.exit(failed ? 1 : 0);
})();
