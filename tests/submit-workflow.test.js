'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

const { collect } = require('../scripts/build-index');
const skill = 'scripts/skills/whale-plugin-author';
const cli = skill + '/scripts/author.js';
const { readZip } = require('../' + skill + '/scripts/lib/host-cli');

function run(cwd, args, expected = 0) {
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, expected, result.stdout + '\n' + result.stderr);
  return result;
}

function market(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-submit-test-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'scripts'), path.join(temp, 'scripts'), { recursive: true });
  for (const name of ['validate.py', 'protocol.json']) {
    fs.copyFileSync(path.join(root, name), path.join(temp, name));
  }
  return temp;
}

for (const kind of ['1', '2', '3', '4', 'theme']) {
  test(`Skill 生成的 ${kind === 'theme' ? '独立主题' : kind + ' 级插件'}通过市场投稿且两份 ZIP 内容一致`, t => {
    const temp = market(t);
    const id = 'skill-' + kind;
    const project = 'plugins/' + id;
    const source = path.join(temp, project);
    run(temp, [cli, 'init', project, kind]);
    if (['1', '2', '3'].includes(kind)) run(source, ['build.js']);
    const manifestFile = path.join(source, 'plugin.json');
    const before = fs.readFileSync(manifestFile);
    const manifest = JSON.parse(before);
    assert.equal(manifest.id, id);
    if (kind === 'theme') {
      assert.equal(manifest.kind, 'theme');
      assert.ok(!Object.hasOwn(manifest, 'level'));
      assert.equal(JSON.parse(fs.readFileSync(path.join(source, 'theme.json'))).id, id);
    } else {
      assert.equal(manifest.level, Number(kind));
    }

    // 展示资料是可选项。用一个无说明文件的项目覆盖从投稿到目录生成的路径。
    const readme = path.join(source, 'README.md');
    if (kind === '4') {
      fs.rmSync(readme, { force: true });
      fs.rmSync(path.join(source, 'market.json'), { force: true });
    }
    const git = args => execFileSync('git', args, { cwd: temp, stdio: 'pipe' });
    git(['init', '--quiet']);
    git(['add', project]);
    git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture']);

    run(temp, [cli, 'pack', project, '--out', 'local.zip']);
    const result = run(temp, ['scripts/submit.js', project]);
    assert.match(result.stdout, /Validated 1 market entries/);
    const zip = path.join(temp, 'packages', `${id}-${manifest.version}.zip`);
    const [item] = collect(temp)['index-v5.json'];
    assert.deepEqual(item.manifest, manifest);
    assert.equal(item.package.path, `packages/${id}-${manifest.version}.zip`);
    if (fs.existsSync(readme)) assert.equal(item.display.readme.path, project + '/README.md');
    else assert.ok(!Object.hasOwn(item.display, 'readme'));
    const entries = readZip(fs.readFileSync(zip));
    assert.deepEqual(entries, readZip(fs.readFileSync(path.join(temp, 'local.zip'))));
    const files = ['plugin.json', manifest.entry];
    if (kind === 'theme') files.push('ui/page.html');
    assert.deepEqual(Object.keys(entries).sort(), files.sort());
    for (const file of files) assert.deepEqual(entries[file], fs.readFileSync(path.join(source, file)));
    assert.deepEqual(fs.readFileSync(manifestFile), before);
    assert.deepEqual(fs.readdirSync(temp).filter(name => /^index.*\.json$/.test(name)), []);
  });
}

test('市场拒绝把 Node 项目改标为受限 Wasm，拒绝给主题加等级', t => {
  const temp = market(t);
  for (const kind of ['4', 'theme']) {
    const project = 'plugins/mismatch-' + kind;
    run(temp, [cli, 'init', project, kind]);
    const file = path.join(temp, project, 'plugin.json');
    const manifest = JSON.parse(fs.readFileSync(file));
    manifest.level = 2;
    fs.writeFileSync(file, JSON.stringify(manifest));
    const result = run(temp, ['scripts/submit.js', project], 1);
    assert.match(result.stderr, kind === 'theme' ? /主题清单不得包含 level/ : /wasm-restricted.*plugin\.wasm/);
    assert.ok(!fs.existsSync(path.join(temp, 'packages', manifest.id + '-' + manifest.version + '.zip')));
  }
});
