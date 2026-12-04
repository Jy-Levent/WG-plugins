#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const BUILD = path.join(SRC, '.build');
const RAW_WASM = path.join(BUILD, 'plugin.raw.wasm');
const RAW_WAT = path.join(BUILD, 'plugin.raw.wat');
const FIXED_WAT = path.join(BUILD, 'plugin.fixed.wat');
const OUT = path.join(ROOT, 'plugin.wasm');

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: 'pipe',
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    throw new Error(`${command} exited with ${result.status}`);
  }
}

fs.mkdirSync(BUILD, { recursive: true });
try {
  run('npx', [
    '--yes', '-p', 'assemblyscript@0.28.21', 'asc', path.join(SRC, 'plugin.ts'),
    '-o', RAW_WASM,
    '--runtime', 'stub',
    '--noAssert',
    '--optimize',
    '--uncheckedBehavior', 'always',
  ]);
  run('npx', ['--yes', '-p', 'wabt@1.0.39', 'wasm2wat', RAW_WASM, '-o', RAW_WAT]);

  const wat = fs.readFileSync(RAW_WAT, 'utf8');
  const importLine = '  (import "env" "abort" (func (;3;) (type 8)))\n';
  const localAbort = '  (func (;3;) (type 8) (param i32 i32 i32 i32)\n    unreachable)\n';
  if (!wat.includes(importLine)) throw new Error('unexpected AssemblyScript abort import shape');
  fs.writeFileSync(FIXED_WAT, wat.replace(importLine, localAbort), 'utf8');
  run('npx', ['--yes', '-p', 'wabt@1.0.39', 'wat2wasm', FIXED_WAT, '-o', OUT]);

  const module = new WebAssembly.Module(fs.readFileSync(OUT));
  const imports = WebAssembly.Module.imports(module).map(item => `${item.module}.${item.name}`).sort();
  const expected = ['whale_plugin.input_byte', 'whale_plugin.input_size', 'whale_plugin.output_byte'];
  if (JSON.stringify(imports) !== JSON.stringify(expected)) {
    throw new Error(`unexpected imports: ${JSON.stringify(imports)}`);
  }
  if (!WebAssembly.Module.exports(module).some(item => item.name === 'run' && item.kind === 'function')) {
    throw new Error('plugin.wasm does not export run');
  }
  console.log(`built ${path.relative(ROOT, OUT)} (${fs.statSync(OUT).size} bytes)`);
} finally {
  fs.rmSync(BUILD, { recursive: true, force: true });
}
