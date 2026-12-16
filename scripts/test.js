#!/usr/bin/env node
'use strict';

/** Run the repository's Node.js and Python test suites from the repository root. */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function findTests(directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...findTests(file));
    else if (entry.isFile() && entry.name.endsWith('.test.js')) found.push(file);
  }
  return found.sort();
}

function run(label, command, args) {
  console.log(`\n=== ${label} ===`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.error) {
    console.error(`${label} could not start: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

const nodeTests = findTests(path.join(ROOT, 'tests'))
  .concat(findTests(path.join(ROOT, 'scripts')));
const results = [
  run('Node.js tests', process.execPath, ['--test', ...nodeTests]),
  run('Market validator tests', process.env.PYTHON || 'python', [
    '-m', 'unittest', 'test_validate',
  ]),
  run('Python security tests', process.env.PYTHON || 'python', [
    '-m', 'unittest', 'discover', '-s', 'security', '-p', 'test_*.py',
  ]),
  run('Python skill tests', process.env.PYTHON || 'python', [
    '-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py',
  ]),
];

process.exit(results.some(code => code !== 0) ? 1 : 0);
