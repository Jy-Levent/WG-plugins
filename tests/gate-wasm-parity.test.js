'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const quietDir = path.join(ROOT, 'plugins', 'quiet-group');
const inviteDir = path.join(ROOT, 'plugins', 'group-invite-reply');
const quietWasm = require(path.join(quietDir, 'src', 'wasm.js'));
const quietReference = require(path.join(quietDir, 'src', 'reference.js')).decide;
const inviteWasm = require(path.join(inviteDir, 'src', 'wasm.js'));
const inviteReference = require(path.join(inviteDir, 'src', 'reference.js')).decide;
const quietModule = new WebAssembly.Module(fs.readFileSync(path.join(quietDir, 'plugin.wasm')));
const inviteModule = new WebAssembly.Module(fs.readFileSync(path.join(inviteDir, 'plugin.wasm')));

function envelope(input, settings = {}) {
  return {
    capability: 'chat.pre_reply@1',
    input,
    settings,
    state: {},
  };
}

function runPlugin(module, input, settings) {
  const payload = Buffer.from(JSON.stringify(envelope(input, settings)), 'utf8');
  const output = [];
  const instance = new WebAssembly.Instance(module, {
    whale_plugin: {
      input_size: () => payload.length,
      input_byte: index => index >= 0 && index < payload.length ? payload[index] : -1,
      output_byte: value => output.push(value & 0xff),
    },
  });
  if (instance.exports.run() !== 0) throw new Error('plugin.wasm run returned non-zero');
  return JSON.parse(Buffer.from(output).toString('utf8'));
}

function assertQuietParity(message, settings) {
  const input = { message };
  const expected = quietReference(input, settings);
  const actual = runPlugin(quietModule, input, settings);
  assert.deepEqual(actual, expected, JSON.stringify({ message, settings }));
}

function assertInviteParity(message, settings) {
  const input = { message };
  const expected = inviteReference(input, settings);
  const actual = runPlugin(inviteModule, input, settings);
  assert.deepEqual(actual, expected, JSON.stringify({ message, settings }));
}

function message(overrides = {}) {
  return {
    platform: 'wechat',
    chatType: 'group',
    chatId: 'group-1',
    senderId: 'user-1',
    senderName: '测试用户',
    text: '普通消息',
    atMe: false,
    replyToBot: false,
    ...overrides,
  };
}

function fixedRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function pick(random, values) {
  return values[Math.floor(random() * values.length)];
}

function chance(random, probability) {
  return random() < probability;
}

function joinSetting(random, values) {
  const separators = [',', '，', ' ', '\t', '\n', '\r\n', '\u3000', '\u00a0', '\u2003', '\f'];
  let text = chance(random, 0.2) ? pick(random, separators) : '';
  for (let index = 0; index < values.length; index++) {
    text += values[index];
    if (index + 1 < values.length || chance(random, 0.2)) text += pick(random, separators);
  }
  return text;
}

function joinInviteSetting(random, values) {
  return values.join(pick(random, [',', '，', '\n', '\r\n']));
}

function quietCase(random) {
  const chatId = pick(random, ['group-0', 'group-1', 'group-2', 'wx"id\\1', '群\u2003组']);
  const groups = chance(random, 0.25)
    ? undefined
    : joinSetting(random, Array.from({ length: Math.floor(random() * 4) }, () => (
      chance(random, 0.45) ? chatId : pick(random, ['other-0', 'other-1', 'other"group'])
    )));
  const settings = groups === undefined ? {} : { groups };
  return {
    input: {
      message: message({
        platform: pick(random, ['wechat', 'wechat', 'wechat', 'telegram']),
        chatType: pick(random, ['group', 'group', 'group', 'private']),
        chatId,
        text: pick(random, ['普通消息', '在吗', '转义 " 和 \\', '多行\n文本']),
        atMe: chance(random, 0.2),
        replyToBot: chance(random, 0.2),
      }),
    },
    settings,
  };
}

function inviteCase(random) {
  const chatId = pick(random, ['group-0', 'group-1', 'group-2', 'wx"id\\1', '群\u2003组']);
  const phrase = pick(random, ['来聊', '一起说', '聊天吧', '早上好']);
  const groups = joinInviteSetting(random, Array.from(
    { length: Math.floor(random() * 4) },
    () => chance(random, 0.45) ? chatId : pick(random, ['other-0', 'other-1', 'other"group']),
  ));
  const phrases = joinInviteSetting(random, Array.from(
    { length: Math.floor(random() * 4) },
    () => chance(random, 0.45) ? phrase : pick(random, ['别的', '早上好']),
  ));
  const suffix = pick(random, ['', '', '。', '！', '？', '!', '?', '?!。']);
  const padding = suffix ? '' : pick(random, ['', ' ', '  ', '\u3000', '\u00a0', '\u2003']);
  const settings = {
    ...(chance(random, 0.15) ? { enabled: false } : {}),
    groups,
    phrases,
  };
  return {
    input: {
      message: message({
        platform: pick(random, ['wechat', 'wechat', 'wechat', 'telegram']),
        chatType: pick(random, ['group', 'group', 'group', 'private']),
        chatId,
        text: chance(random, 0.65) ? `${padding}${phrase}${suffix}${padding}` : pick(random, ['不来聊', '来聊一下', '普通消息', '']),
        atMe: chance(random, 0.15),
        replyToBot: chance(random, 0.15),
        ...(chance(random, 0.2) ? { mentionedNames: chance(random, 0.5) ? [] : ['阿明'] } : {}),
      }),
    },
    settings,
  };
}

test('生成的 plugin.wasm 与源码生成器逐字节一致', () => {
  assert.deepEqual(fs.readFileSync(path.join(quietDir, 'plugin.wasm')), quietWasm.build());
  assert.deepEqual(fs.readFileSync(path.join(inviteDir, 'plugin.wasm')), inviteWasm.build());
});

test('两个 Wasm 只导入 whale_plugin 的三个字节接口', () => {
  for (const file of [
    path.join(quietDir, 'plugin.wasm'),
    path.join(inviteDir, 'plugin.wasm'),
  ]) {
    const imports = WebAssembly.Module.imports(new WebAssembly.Module(fs.readFileSync(file)));
    assert.deepEqual(imports, [
      { module: 'whale_plugin', name: 'input_size', kind: 'function' },
      { module: 'whale_plugin', name: 'input_byte', kind: 'function' },
      { module: 'whale_plugin', name: 'output_byte', kind: 'function' },
    ]);
  }
});

test('quiet-group 与 origin/main 行为差分：平台、会话类型和名单', () => {
  assertQuietParity(message({ platform: 'telegram' }), { groups: 'group-1' });
  assertQuietParity(message({ chatType: 'private' }), { groups: 'group-1' });
  assertQuietParity(message(), { groups: 'other-group' });
  assertQuietParity(message(), { groups: '' });
  assertQuietParity(message(), {});
  assertQuietParity(message(), { groups: 'group-0,group-1' });
  assertQuietParity(message(), { groups: 'group-0，group-1' });
  assertQuietParity(message(), { groups: 'group-0\n group-1' });
  assertQuietParity(message(), { groups: 'group-0\tgroup-1' });
  assertQuietParity(message(), { groups: 'group-0\u3000group-1' });
  assertQuietParity(message(), { groups: 'group-0\u00a0group-1' });
  assertQuietParity(message(), { groups: 'group-0\u2003group-1' });
});

test('quiet-group 与 origin/main 行为差分：atMe、replyToBot 与设置边界', () => {
  assertQuietParity(message({ atMe: true }), { groups: 'group-1' });
  assertQuietParity(message({ replyToBot: true }), { groups: 'group-1' });
  assertQuietParity(message({ atMe: false, replyToBot: false }), { groups: 'group-1' });
  assertQuietParity(message({ chatId: 'wx"id\\1' }), { groups: 'other,wx"id\\1' });
  assertQuietParity(message(), { groups: `${'x'.repeat(1990)},group-1` });
});

test('group-invite-reply 与 origin/main 行为差分：启停、平台、会话和排除条件', () => {
  assertInviteParity(message({ text: '来聊' }), { enabled: false, groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ platform: 'telegram', text: '来聊' }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ chatType: 'private', text: '来聊' }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊' }), { groups: 'other', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊', atMe: true }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊', replyToBot: true }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊', mentionedNames: ['阿明'] }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊', mentionedNames: [] }), { groups: 'group-1', phrases: '来聊' });
});

test('group-invite-reply 与 origin/main 行为差分：整句、标点、空白与名单边界', () => {
  for (const text of ['来聊', '  来聊  ', '\u2003来聊\u2029', '来聊。', '来聊！', '来聊？', '来聊!', '来聊?', '来聊?!。']) {
    assertInviteParity(message({ text }), { groups: 'group-1', phrases: '来聊' });
  }
  assertInviteParity(message({ text: '来聊.' }), { groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊.' }), { groups: 'group-1', phrases: '来聊.' });
  assertInviteParity(message({ text: '来"聊' }), { groups: 'group-1', phrases: '别的,来"聊' });
  assertInviteParity(message({ text: '来聊' }), { groups: 'group-0\r\ngroup-1', phrases: '别的\r\n来聊' });
  assertInviteParity(message({ text: '来聊' }), { groups: 'group-0，group-1', phrases: '别的，来聊' });
  assertInviteParity(message({ text: '来聊' }), { groups: 'group-0 group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊' }), { enabled: true, groups: 'group-1', phrases: '来聊' });
  assertInviteParity(message({ text: '来聊' }), { groups: `${'x'.repeat(1990)},group-1`, phrases: `${'x'.repeat(1990)},来聊` });
});

test('group-invite-reply 与 origin/main 行为差分：JSON 转义空白与转义引号短句', () => {
  assertInviteParity(message({ text: '\t来"聊。\t' }), { groups: 'group-1', phrases: '来"聊' });
  for (const escaped of ['\n', '\r', '\f']) {
    assertInviteParity(message({ text: `${escaped}来"聊。${escaped}` }), {
      groups: 'group-1',
      phrases: '来"聊',
    });
  }
});

test('固定种子 2000 组 quiet-group：真实 Wasm 与 reference.js 差分', () => {
  const random = fixedRandom(0x51a1e7);
  for (let index = 0; index < 2000; index++) {
    const { input, settings } = quietCase(random);
    assertQuietParity(input.message, settings);
  }
});

test('固定种子 2000 组 group-invite-reply：真实 Wasm 与 reference.js 差分', () => {
  const random = fixedRandom(0x61a7e7);
  for (let index = 0; index < 2000; index++) {
    const { input, settings } = inviteCase(random);
    assertInviteParity(input.message, settings);
  }
});
