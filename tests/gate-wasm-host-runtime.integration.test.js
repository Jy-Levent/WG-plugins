'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const MARKET_ROOT = path.resolve(__dirname, '..');
const HOST_ROOT_CONFIGURED = Boolean(process.env.WHALE_HOST_ROOT);
const HOST_ROOT = path.resolve(process.env.WHALE_HOST_ROOT || path.join(MARKET_ROOT, '..', 'whale_gril'));
const RUNTIME_PATH = path.join(HOST_ROOT, 'src', 'services', 'unifiedPluginRuntime.js');

const HOST_RUNTIME_AVAILABLE = fs.existsSync(RUNTIME_PATH);
const HOST_RUNTIME_SKIP = !HOST_RUNTIME_AVAILABLE && !HOST_ROOT_CONFIGURED
  ? `需要鲸鲸主仓库，当前未找到 ${RUNTIME_PATH}`
  : false;
const sha256 = value => createHash('sha256').update(value).digest('hex');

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
    msgId: 'message-1',
    chatTitle: '测试群',
    ...overrides,
  };
}

function input(overrides = {}) {
  return { message: message(overrides), localWechat: false };
}

function install(t, id, settings) {
  const { UnifiedPluginRuntime } = require(RUNTIME_PATH);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `whale-host-runtime-${id}-`));
  const pluginRoot = path.join(dataDir, 'plugins');
  const installDir = path.join(pluginRoot, id);
  fs.mkdirSync(path.join(installDir, 'data'), { recursive: true });

  const sourceDir = path.join(MARKET_ROOT, 'plugins', id);
  const manifest = fs.readFileSync(path.join(sourceDir, 'plugin.json'));
  const wasm = fs.readFileSync(path.join(sourceDir, 'plugin.wasm'));
  fs.writeFileSync(path.join(installDir, 'plugin.json'), manifest);
  fs.writeFileSync(path.join(installDir, 'plugin.wasm'), wasm);

  const parsed = JSON.parse(manifest.toString('utf8'));
  fs.writeFileSync(path.join(installDir, 'grant.json'), JSON.stringify({
    epoch: randomUUID(),
    packageHash: sha256(Buffer.concat([manifest, wasm])),
    manifestHash: sha256(manifest),
    entryHash: sha256(wasm),
    enabled: true,
    level: parsed.level,
    fullAccess: false,
    nodeFullConfirmed: false,
    chatConfirmed: true,
    approvedCalls: [],
    approvedProviders: Object.keys(parsed.provides),
    approvedDataAccess: parsed.dataAccess || [],
    settings,
  }));

  const runtime = new UnifiedPluginRuntime({ dataDir, logger: null });
  t.after(async () => {
    await runtime.stop();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 60 });
  });
  return { runtime, dataDir };
}

test('quiet-group 通过真实 UnifiedPluginRuntime 启动 unifiedWasmWorker 并返回 skip/pass', {
  skip: HOST_RUNTIME_SKIP,
}, async t => {
  const id = 'quiet-group';
  const { runtime } = install(t, id, { groups: 'quiet-group' });
  const flow = runtime.read(id);
  assert.ok(flow, 'runtime.read must load the real plugin.json/plugin.wasm/grant.json');
  assert.deepEqual(flow.hooks, ['chat.pre_reply@1']);

  const pendingSkip = runtime.invoke(flow, 'chat.pre_reply@1',
    input({ chatId: 'quiet-group', text: '普通消息' }), { chatId: 'quiet-group' });
  assert.ok(runtime.active >= 1, 'runtime.invoke must launch the restricted Wasm worker');
  assert.deepEqual(await pendingSkip, { action: 'skip' });

  assert.deepEqual(await runtime.invoke(flow, 'chat.pre_reply@1',
    input({ chatId: 'quiet-group', text: '叫我了', atMe: true }), { chatId: 'quiet-group' }),
  { action: 'pass' });
});

test('group-invite-reply 通过真实 UnifiedPluginRuntime 启动 unifiedWasmWorker 并返回 wake/pass', {
  skip: HOST_RUNTIME_SKIP,
}, async t => {
  const id = 'group-invite-reply';
  const { runtime } = install(t, id, {
    enabled: true,
    groups: 'invite-group',
    phrases: '来聊,一起说',
  });
  const flow = runtime.read(id);
  assert.ok(flow, 'runtime.read must load the real plugin.json/plugin.wasm/grant.json');
  assert.deepEqual(flow.hooks, ['chat.pre_reply@1']);

  const pendingWake = runtime.invoke(flow, 'chat.pre_reply@1',
    input({ chatId: 'invite-group', text: '来聊？' }), { chatId: 'invite-group' });
  assert.ok(runtime.active >= 1, 'runtime.invoke must launch the restricted Wasm worker');
  assert.deepEqual(await pendingWake, { action: 'wake' });

  assert.deepEqual(await runtime.invoke(flow, 'chat.pre_reply@1',
    input({ chatId: 'invite-group', text: '不来聊' }), { chatId: 'invite-group' }),
  { action: 'pass' });
});
