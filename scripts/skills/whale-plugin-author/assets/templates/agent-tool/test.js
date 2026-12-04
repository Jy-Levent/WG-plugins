'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function run(metric) {
  const bytes = fs.readFileSync(path.join(__dirname, 'plugin.wasm'));
  const payload = Buffer.from(JSON.stringify({ capability: 'agent.tool@1',
    input: { tool: 'units', args: { metric } }, settings: {}, state: {} }));
  const output = [];
  const { instance } = await WebAssembly.instantiate(bytes, { whale_plugin: {
    input_size: () => payload.length,
    input_byte: index => payload[index] ?? -1,
    output_byte: value => output.push(value),
  } });
  assert.equal(instance.exports.run(), 0);
  return JSON.parse(Buffer.from(output).toString('utf8'));
}

(async () => {
  assert.deepEqual(await run(true), { text: '100 cm = 1 m' });
  assert.deepEqual(await run(false), { text: '12 in = 1 ft' });
  console.log('read-only Agent tool sample passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
