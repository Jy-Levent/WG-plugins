'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

for (const [example, id] of [['tool-node', 'docs-tool'], ['theme-minimal', 'docs-theme']]) {
  test(`文档中的 submit 在有 Git 历史的仓库通过临时副本检查：${example}`, () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-submit-test-'));
    try {
      fs.cpSync(path.join(root, 'scripts'), path.join(temp, 'scripts'), { recursive: true });
      for (const name of ['validate.py', 'protocol.json']) fs.copyFileSync(path.join(root, name), path.join(temp, name));
      const source = path.join(temp, 'plugins', id);
      fs.cpSync(path.join(root, 'examples/whale-plugin-v5', example), source, { recursive: true });
      const manifestFile = path.join(source, 'plugin.json');
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
      manifest.id = id;
      if (manifest.kind !== 'theme') {
        const marketFile = path.join(source, 'market.json');
        const metadata = JSON.parse(fs.readFileSync(marketFile, 'utf8'));
        fs.writeFileSync(marketFile, JSON.stringify({ ...metadata, category: 'memory' }));
      }
      fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
      if (manifest.kind === 'theme') {
        const themeFile = path.join(source, 'theme.json');
        const theme = JSON.parse(fs.readFileSync(themeFile, 'utf8'));
        theme.id = id;
        fs.writeFileSync(themeFile, JSON.stringify(theme, null, 2) + '\n');
      }
      const git = args => execFileSync('git', args, { cwd: temp, stdio: 'pipe' });
      git(['init', '--quiet']);
      git(['add', `plugins/${id}`]);
      git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
      const before = fs.readFileSync(manifestFile);
      const result = spawnSync(process.execPath, ['scripts/submit.js', `plugins/${id}`], {
        cwd: temp, encoding: 'utf8', timeout: 60000,
        env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
      });
      assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
      assert.match(result.stdout, /Validated 1 market entries/);
      assert.ok(fs.existsSync(path.join(temp, 'packages', `${id}-1.0.0.zip`)));
      assert.ok(!fs.existsSync(path.join(temp, 'index-v5.json')), '自检不能改工作区目录');
      assert.deepEqual(fs.readFileSync(manifestFile), before);
    } finally {
      // 路径由 mkdtemp 在系统临时目录直接创建，清理只作用于本测试的完整 fixture。
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
}
