'use strict';

// Maintenance self-test for the isolation adapter's pure, container-independent
// pieces. It never starts a container, never loads a candidate plugin and never
// requires the host runtime. The real end-to-end adapter run is recorded as a
// host-side synthetic fixture in the task report, not by this CI test.

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const harness = require('./run.cjs');

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const PROVIDERS = [
  'agent.tool@1',
  'app.start@1', 'app.stop@1', 'chat.before_send@1', 'chat.dispatched@1',
  'chat.generate@1', 'chat.handle@1', 'chat.pre_reply@1', 'chat.prompt@1',
  'chat.received@1', 'chat.reply@1', 'chat.search@1', 'task.tick@1', 'tool.run@1',
];
const STATES = ['chat.pre_reply@1', 'chat.prompt@1', 'chat.before_send@1', 'chat.reply@1'];

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-harness-test-'));
  const files = {};
  for (const name of harness.REQUIRED_RUNTIME_FILES) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'fixture:' + name);
    files[name] = sha('fixture:' + name);
  }
  return { root, files };
}

function pinFor(files) {
  return {
    commit: 'a'.repeat(40),
    image: 'node:24-bookworm-slim@sha256:' + 'b'.repeat(64),
    files,
    harness: { state: 'verified' },
    contract: {
      protocol: 'whale-plugin/1',
      requiredProviders: PROVIDERS,
      stateProviders: STATES,
      providerSetSha256: sha(JSON.stringify(PROVIDERS.slice().sort())),
      registrySha256: files['src/services/pluginProtocolRegistry.json'],
    },
  };
}

function expectCode(action, code) {
  let raised = null;
  try {
    action();
  } catch (error) {
    raised = error;
  }
  assert.ok(raised, 'expected the adapter to fail closed');
  assert.equal(raised.code, code);
}

const { root, files } = fixture();
try {
  assert.ok(harness.REQUIRED_RUNTIME_FILES.includes('src/services/isolatedRunner.js'));
  assert.ok(harness.REQUIRED_RUNTIME_FILES.includes('src/services/pluginTaskAuthorization.js'));
  const digest = harness.verifyPinnedRuntime(pinFor({ ...files }), root);
  assert.match(digest, /^[a-f0-9]{64}$/, 'runtime digest is a SHA-256');

  const contractRegistry = {
    format: 'whale-plugin/1',
    providers: Object.fromEntries(PROVIDERS.map(name => [name, STATES.includes(name)
      ? { inputSchema: 'state.input@1', outputSchema: 'state.output@1' } : {}])),
    calls: {},
    levels: {},
    agentTools: {
      capability: 'agent.tool@1',
      levels: [2, 4],
      nodeConsentSetting: 'allowAgentQueries',
    },
    schemas: {
      'state.input@1': { type: 'object', properties: { state: { type: 'object' } } },
      'state.output@1': { type: 'object', properties: { state: { type: 'object' } } },
    },
  };
  const summary = harness.verifyProtocolContract(pinFor({ ...files }), contractRegistry);
  assert.equal(summary.providerCount, PROVIDERS.length);
  assert.equal(summary.requiredProviders, PROVIDERS.length);
  assert.deepEqual(summary.stateProviders, ['chat.before_send@1', 'chat.pre_reply@1', 'chat.prompt@1', 'chat.reply@1']);
  const futureRegistry = JSON.parse(JSON.stringify(contractRegistry));
  futureRegistry.calls['future.call@1'] = {};
  futureRegistry.levels.future = {};
  assert.doesNotThrow(() => harness.verifyProtocolContract(pinFor({ ...files }), futureRegistry),
    'future calls/levels must not be rejected by a hardcoded count');
  const missingState = JSON.parse(JSON.stringify(contractRegistry));
  delete missingState.providers['chat.reply@1'];
  expectCode(() => harness.verifyProtocolContract(pinFor({ ...files }), missingState), 'runtime_pin_abi_mismatch');
  const missingSchema = JSON.parse(JSON.stringify(contractRegistry));
  delete missingSchema.schemas['state.output@1'];
  expectCode(() => harness.verifyProtocolContract(pinFor({ ...files }), missingSchema), 'runtime_pin_abi_mismatch');
  const missingAgentPolicy = JSON.parse(JSON.stringify(contractRegistry));
  delete missingAgentPolicy.agentTools;
  expectCode(() => harness.verifyProtocolContract(pinFor({ ...files }), missingAgentPolicy), 'runtime_pin_abi_mismatch');

  const registry = {
    schemas: {
      'empty-object': { type: 'object', properties: {}, required: [], additionalProperties: false },
      'chat.pre_reply.output@1': {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['pass', 'skip', 'wake'] },
          reason: { type: 'string', maxLength: 80 },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  };
  assert.deepEqual(harness.synthSchema(registry, 'empty-object', 0), {});
  const decision = harness.synthSchema(registry, 'chat.pre_reply.output@1', 0);
  assert.equal(decision.action, 'pass');
  assert.equal(typeof decision.reason, 'string');
  assert.equal(harness.synthSchema(registry, 'json', 0) === null, false);

  assert.equal(harness.synthSchema(registry, { type: 'number', minimum: 5, maximum: 720 }), 5);
  assert.equal(harness.synthSchema(registry, { type: 'number', minimum: -10, maximum: -5 }), -5);

  const agentManifest = {
    level: 4,
    provides: { 'agent.tool@1': { mode: 'tool', scope: 'agent' } },
    settingsSchema: {
      type: 'object',
      properties: { allowAgentQueries: { type: 'boolean' } },
      additionalProperties: false,
    },
    agentTools: {
      search_memes: {
        parameters: {
          type: 'object',
          properties: { q: { type: 'string', minLength: 1, maxLength: 80 } },
          required: ['q'],
          additionalProperties: false,
        },
      },
    },
  };
  assert.deepEqual(harness.agentToolInputs(registry, agentManifest), [{ tool: 'search_memes', args: { q: 'isolated-fixture' } }]);
  const agentSettings = { allowAgentQueries: false };
  assert.equal(harness.applyAgentToolConsent(agentManifest, agentSettings), agentSettings);
  assert.equal(agentSettings.allowAgentQueries, true);
  expectCode(() => harness.applyAgentToolConsent(
    { ...agentManifest, settingsSchema: { type: 'object', properties: {}, additionalProperties: false } },
    {},
  ), 'agent_tool_consent_schema_missing');

  const body = {
    status: 'passed', code: '', subject: { id: 'sample', version: '1.0.0', level: 4,
      manifestSha256: 'c'.repeat(64), entrySha256: 'd'.repeat(64) },
    runtime_digest: 'e'.repeat(64),
    providers: [{ name: 'tool.run@1', ok: true }],
    checks: { schema: true, timeout: true, cancellation: true, revocation: true, state: true, authorization: true },
  };
  const base = harness.macText(body);
  assert.equal(base, harness.macText(JSON.parse(JSON.stringify(body))), 'MAC input is deterministic');
  assert.notEqual(base, harness.macText({ ...body, status: 'blocked' }));
  assert.notEqual(base, harness.macText({ ...body, providers: [{ name: 'tool.run@1', ok: false }] }));
  assert.notEqual(base, harness.macText({ ...body, checks: { ...body.checks, revocation: false } }));
  assert.notEqual(base, harness.macText({ ...body, checks: { ...body.checks, state: false } }));
  assert.notEqual(base, harness.macText({ ...body, checks: { ...body.checks, authorization: false } }));
  assert.notEqual(base, harness.macText({ ...body, runtime_digest: 'f'.repeat(64) }));

  expectCode(() => harness.verifyPinnedRuntime({ ...pinFor({ ...files }), harness: { state: 'pending' } }, root),
    'runtime_pin_pending');
  const incomplete = { ...files };
  delete incomplete['src/services/isolatedRunner.js'];
  expectCode(() => harness.verifyPinnedRuntime(pinFor(incomplete), root), 'runtime_pin_incomplete');
  const tampered = { ...files };
  tampered['src/services/unifiedPluginRuntime.js'] = 'f'.repeat(64);
  expectCode(() => harness.verifyPinnedRuntime(pinFor(tampered), root), 'runtime_pin_mismatch');
  expectCode(() => harness.verifyPinnedRuntime(pinFor({ ...files, '../escape.js': files['src/services/unifiedWasm.js'] }), root),
    'runtime_pin_invalid');
  console.log('harness self-test passed: pin verification, 4.3 agent contract, fixture synthesis, MAC determinism');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
