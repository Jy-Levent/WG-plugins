'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const AUDIT = path.join(ROOT, 'scripts', 'audit-worktrees.js');

function gitRaw(cwd, args, options = {}) {
  return spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
    timeout: 60000,
    windowsHide: true,
  });
}

function git(cwd, args, options = {}) {
  const result = gitRaw(cwd, args, options);
  assert.equal(
    result.status,
    0,
    `git ${args.join(' ')} failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  return result.stdout.trim();
}

function write(repo, name, contents) {
  const file = path.join(repo, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function commit(repo, message, options = {}) {
  git(repo, ['add', '--all']);
  git(repo, ['commit', '--quiet', '-m', message], options);
}

function createFixture(t, objectFormat = 'sha1') {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `worktree-audit-${objectFormat}-`));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));

  const repo = path.join(temp, 'repo');
  const init = gitRaw(temp, [
    'init',
    '--quiet',
    '--initial-branch=main',
    `--object-format=${objectFormat}`,
    repo,
  ]);
  if (init.status !== 0) {
    if (objectFormat !== 'sha1') {
      t.skip(`${objectFormat} repositories are not supported by this Git build`);
      return null;
    }
    assert.fail(`git init failed\nstdout:\n${init.stdout}\nstderr:\n${init.stderr}`);
  }

  git(repo, ['config', 'user.name', 'Audit Fixture']);
  git(repo, ['config', 'user.email', 'audit-fixture@example.invalid']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  git(repo, ['config', 'core.fsmonitor', 'false']);

  write(repo, 'base.txt', 'base\n');
  commit(repo, 'base');
  const base = git(repo, ['rev-parse', 'HEAD']);
  const worktrees = path.join(temp, 'worktrees');
  fs.mkdirSync(worktrees);

  return { temp, repo, worktrees, base };
}

function runAudit(args, cwd, expectedStatus) {
  const result = spawnSync(process.execPath, [AUDIT, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  assert.equal(
    result.status,
    expectedStatus,
    `audit exited ${result.status}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  const report = JSON.parse(result.stdout);
  assert.equal(report.schema, 'worktree-audit/1');
  return { report, stdout: result.stdout };
}

function worktreeAt(report, target) {
  const found = report.repositories[0].worktrees.find(
    worktree => path.resolve(worktree.path) === path.resolve(target),
  );
  assert.ok(found, `missing worktree entry for ${target}`);
  return found;
}

function hasIssue(entity, code) {
  return entity.issues.some(item => item.code === code);
}

for (const objectFormat of ['sha1', 'sha256']) {
  test(`${objectFormat}: clean worktree already merged into main is green`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const merged = path.join(fixture.worktrees, 'merged');
    git(fixture.repo, ['worktree', 'add', '-q', '-b', 'merged-feature', merged, 'main']);
    write(merged, 'feature.txt', 'already merged\n');
    commit(merged, 'merged feature');
    const featureHead = git(merged, ['rev-parse', 'HEAD']);
    git(fixture.repo, ['merge', '--quiet', '--no-ff', '--no-edit', featureHead]);

    const { report } = runAudit(['--base', 'main', fixture.repo], fixture.temp, 0);
    assert.equal(report.ok, true);
    assert.equal(report.repositories[0].ok, true);
    assert.equal(report.repositories[0].baseCommit, git(fixture.repo, ['rev-parse', 'main']));

    const main = worktreeAt(report, fixture.repo);
    assert.equal(main.detached, false);
    assert.equal(main.branch, 'main');
    assert.equal(main.isAncestorOfBase, true);
    assert.deepEqual(main.cherry, { unique: [], patchEquivalent: [] });
    assert.deepEqual(main.mergeCommits, []);
    assert.deepEqual(main.unaccountedCommits, []);
    assert.equal(main.status.dirty, false);

    const mergedWorktree = worktreeAt(report, merged);
    assert.equal(mergedWorktree.head, featureHead);
    assert.equal(mergedWorktree.branch, 'merged-feature');
    assert.equal(mergedWorktree.isAncestorOfBase, true);
    assert.deepEqual(mergedWorktree.cherry, { unique: [], patchEquivalent: [] });
    assert.deepEqual(mergedWorktree.mergeCommits, []);
    assert.deepEqual(mergedWorktree.unaccountedCommits, []);
    assert.equal(mergedWorktree.ok, true);
  });

  test(`${objectFormat}: detached worktree with a unique commit fails`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const detached = path.join(fixture.worktrees, 'detached');
    git(fixture.repo, ['worktree', 'add', '-q', '--detach', detached, fixture.base]);
    write(detached, 'detached.txt', 'unique work\n');
    commit(detached, 'detached unique commit');
    const head = git(detached, ['rev-parse', 'HEAD']);

    const { report } = runAudit([fixture.repo], fixture.temp, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, detached);
    assert.equal(entry.head, head);
    assert.equal(entry.detached, true);
    assert.equal(entry.branch, null);
    assert.equal(entry.isAncestorOfBase, false);
    assert.deepEqual(entry.cherry, { unique: [head], patchEquivalent: [] });
    assert.equal(entry.ok, false);
    assert.equal(hasIssue(entry, 'unique_commits'), true);
  });

  test(`${objectFormat}: same patch with a different SHA is patchEquivalent, not missing`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const equivalent = path.join(fixture.worktrees, 'equivalent');
    git(fixture.repo, ['worktree', 'add', '-q', '-b', 'patch-feature', equivalent, 'main']);
    write(equivalent, 'equivalent.txt', 'the same change\n');
    commit(equivalent, 'feature wording', {
      env: {
        GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z',
        GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z',
      },
    });
    const featureHead = git(equivalent, ['rev-parse', 'HEAD']);

    git(fixture.repo, ['cherry-pick', '--no-commit', featureHead]);
    git(fixture.repo, ['commit', '--quiet', '-m', 'main wording'], {
      env: {
        GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z',
        GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z',
      },
    });
    const mainHead = git(fixture.repo, ['rev-parse', 'HEAD']);
    assert.notEqual(featureHead, mainHead);

    const { report } = runAudit(['--base=main', fixture.repo], fixture.temp, 0);
    assert.equal(report.ok, true);
    const entry = worktreeAt(report, equivalent);
    assert.equal(entry.isAncestorOfBase, false);
    assert.deepEqual(entry.cherry, {
      unique: [],
      patchEquivalent: [featureHead],
    });
    assert.deepEqual(entry.mergeCommits, []);
    assert.deepEqual(entry.unaccountedCommits, []);
    assert.equal(entry.ok, true);
  });

  test(`${objectFormat}: merge-only resolution requires manual review and fails`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const left = path.join(fixture.worktrees, 'left');
    const right = path.join(fixture.worktrees, 'right');
    const detached = path.join(fixture.worktrees, 'detached-merge');

    git(fixture.repo, ['worktree', 'add', '-q', '-b', 'left', left, 'main']);
    write(left, 'conflict.txt', 'left\n');
    commit(left, 'left side');
    const leftHead = git(left, ['rev-parse', 'HEAD']);

    git(fixture.repo, ['worktree', 'add', '-q', '-b', 'right', right, 'main']);
    write(right, 'conflict.txt', 'right\n');
    commit(right, 'right side');
    const rightHead = git(right, ['rev-parse', 'HEAD']);

    git(fixture.repo, ['reset', '--quiet', '--hard', leftHead]);
    const baseMerge = gitRaw(fixture.repo, ['merge', '--no-ff', '--no-commit', rightHead]);
    assert.notEqual(baseMerge.status, 0);
    write(fixture.repo, 'conflict.txt', 'base resolution\n');
    commit(fixture.repo, 'base resolution');

    git(fixture.repo, ['worktree', 'add', '-q', '--detach', detached, leftHead]);
    const detachedMerge = gitRaw(detached, ['merge', '--no-ff', '--no-commit', rightHead]);
    assert.notEqual(detachedMerge.status, 0);
    write(detached, 'conflict.txt', 'detached resolution\n');
    commit(detached, 'detached resolution');
    const detachedHead = git(detached, ['rev-parse', 'HEAD']);

    const { report } = runAudit(['--base', 'main', fixture.repo], fixture.temp, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, detached);
    assert.equal(entry.head, detachedHead);
    assert.equal(entry.isAncestorOfBase, false);
    assert.deepEqual(entry.cherry, { unique: [], patchEquivalent: [] });
    assert.deepEqual(entry.mergeCommits, [detachedHead]);
    assert.deepEqual(entry.unaccountedCommits, [detachedHead]);
    assert.equal(hasIssue(entry, 'merge_commits_require_review'), true);
    assert.equal(hasIssue(entry, 'unaccounted_commits'), true);
    assert.equal(entry.ok, false);
  });

  test(`${objectFormat}: empty non-ancestor commit cannot pass`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const detached = path.join(fixture.worktrees, 'empty');
    git(fixture.repo, ['worktree', 'add', '-q', '--detach', detached, fixture.base]);
    git(detached, ['commit', '--quiet', '--allow-empty', '-m', 'empty commit']);
    const head = git(detached, ['rev-parse', 'HEAD']);

    const { report } = runAudit([fixture.repo], fixture.temp, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, detached);
    assert.equal(entry.isAncestorOfBase, false);
    assert.deepEqual(entry.mergeCommits, []);
    assert.equal(
      entry.cherry.unique.includes(head) || entry.unaccountedCommits.includes(head),
      true,
    );
    assert.equal(entry.ok, false);
  });

  test(`${objectFormat}: dirty worktree reports modified and untracked paths without contents`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const indexFile = path.join(fixture.repo, '.git', 'index');
    write(fixture.repo, 'base.txt', 'modified secret 7f83a9\n');
    write(fixture.repo, 'untracked-secret.txt', 'untracked content 1d4e9b\n');
    const now = new Date();
    fs.utimesSync(path.join(fixture.repo, 'base.txt'), now, now);
    const indexBefore = fs.readFileSync(indexFile);
    const indexTimeBefore = fs.statSync(indexFile, { bigint: true }).mtimeNs;

    const { report, stdout } = runAudit([], fixture.repo, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, fixture.repo);
    assert.equal(entry.status.available, true);
    assert.equal(entry.status.dirty, true);
    assert.deepEqual(entry.status.untracked, ['untracked-secret.txt']);
    assert.deepEqual(
      entry.status.entries.map(item => item.path).sort(),
      ['base.txt', 'untracked-secret.txt'],
    );
    assert.equal(hasIssue(entry, 'dirty_worktree'), true);
    assert.doesNotMatch(stdout, /modified secret|untracked content/);

    assert.deepEqual(fs.readFileSync(indexFile), indexBefore);
    assert.equal(fs.statSync(indexFile, { bigint: true }).mtimeNs, indexTimeBefore);
    assert.equal(fs.readFileSync(path.join(fixture.repo, 'base.txt'), 'utf8'), 'modified secret 7f83a9\n');
    assert.equal(
      fs.readFileSync(path.join(fixture.repo, 'untracked-secret.txt'), 'utf8'),
      'untracked content 1d4e9b\n',
    );
  });

  test(`${objectFormat}: invalid base is a nonzero error with no checked worktrees`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const { report } = runAudit(
      ['--base', 'missing-base', fixture.repo],
      fixture.temp,
      1,
    );
    assert.equal(report.ok, false);
    const repository = report.repositories[0];
    assert.equal(repository.ok, false);
    assert.equal(repository.baseCommit, null);
    assert.deepEqual(repository.worktrees, []);
    assert.equal(repository.errors.some(item => item.code === 'invalid_base'), true);
  });

  test(`${objectFormat}: prunable and missing worktree paths remain visible and fail`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    const missing = path.join(fixture.worktrees, 'removed');
    git(fixture.repo, ['worktree', 'add', '-q', '--detach', missing, fixture.base]);
    fs.rmSync(missing, { recursive: true, force: true });

    const { report } = runAudit([fixture.repo], fixture.temp, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, missing);
    assert.equal(entry.pathExists, false);
    assert.equal(entry.prunable, true);
    assert.equal(entry.status.available, false);
    assert.equal(entry.status.dirty, null);
    assert.equal(entry.ok, false);
    assert.equal(hasIssue(entry, 'missing_path'), true);
    assert.equal(hasIssue(entry, 'prunable'), true);
  });

  test(`${objectFormat}: git status failure is reported instead of passing`, t => {
    const fixture = createFixture(t, objectFormat);
    if (!fixture) return;

    fs.writeFileSync(path.join(fixture.repo, '.git', 'index'), 'not a valid index');
    const { report } = runAudit([fixture.repo], fixture.temp, 1);
    assert.equal(report.ok, false);
    const entry = worktreeAt(report, fixture.repo);
    assert.equal(entry.status.available, false);
    assert.equal(entry.status.dirty, null);
    assert.equal(entry.ok, false);
    assert.equal(hasIssue(entry, 'status_failed'), true);
  });
}

test('a non-git directory fails with structured JSON', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'worktree-audit-nongit-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));

  const { report } = runAudit([temp], temp, 1);
  assert.equal(report.ok, false);
  assert.equal(report.repositories[0].ok, false);
  assert.equal(report.repositories[0].errors[0].code, 'not_git_repository');
});
