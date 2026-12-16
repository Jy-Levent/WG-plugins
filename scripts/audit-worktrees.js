#!/usr/bin/env node
'use strict';

/**
 * Read-only local worktree audit.
 *
 * Only local Git inspection commands are used. Lazy fetching, prompts, optional
 * locks and fsmonitor hooks are disabled so auditing cannot write repository
 * state, contact remotes or execute worktree/configured helper code.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCHEMA = 'worktree-audit/1';
const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const GIT_TIMEOUT_MS = 30000;
const GIT_MAX_BUFFER = 16 * 1024 * 1024;

function gitEnvironment(source) {
  const env = {
    ...source,
    GIT_NO_LAZY_FETCH: '1',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
  };
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_COMMON_DIR',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_PREFIX',
    'GIT_NAMESPACE',
  ]) {
    delete env[name];
  }
  return env;
}

function createGitRunner(environment) {
  const env = gitEnvironment(environment);
  return (directory, args) => {
    const result = spawnSync('git', [
      '--no-pager',
      '--no-optional-locks',
      '-c', 'core.fsmonitor=false',
      '-c', 'protocol.allow=never',
      '-c', 'color.ui=false',
      '-C', directory,
      ...args,
    ], {
      encoding: 'utf8',
      env,
      maxBuffer: GIT_MAX_BUFFER,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
    });
    return {
      ok: !result.error && result.status === 0,
      status: result.status,
      stdout: typeof result.stdout === 'string' ? result.stdout : '',
      stderr: typeof result.stderr === 'string' ? result.stderr : '',
      error: result.error || null,
    };
  };
}

function commandError(result) {
  if (result.error) return result.error.message;
  const stderr = result.stderr.trim();
  if (stderr) return stderr;
  const stdout = result.stdout.trim();
  if (stdout) return stdout;
  return `git exited with status ${result.status}`;
}

function issue(code, message) {
  return { code, message };
}

function pathIdentity(value) {
  let resolved = path.resolve(value);
  try {
    resolved = fs.realpathSync.native(resolved);
  } catch {
    // A missing path still has a stable absolute identity.
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function inspectPath(target) {
  try {
    fs.lstatSync(target);
    return { exists: true, error: null };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return { exists: false, error: null };
    }
    return { exists: false, error };
  }
}

function parseWorktreeList(output) {
  const fields = output.split('\0');
  while (fields.length > 0 && fields[fields.length - 1] === '') fields.pop();

  const worktrees = [];
  let current = null;

  function finish() {
    if (!current) return;
    if (!current.path) throw new Error('git worktree list returned an entry without a path');
    worktrees.push({
      ...current,
      path: path.resolve(current.path),
    });
  }

  for (const field of fields) {
    if (!field) continue;
    if (field.startsWith('worktree ')) {
      finish();
      current = {
        path: field.slice('worktree '.length),
        head: null,
        branchRef: null,
        detached: false,
        locked: false,
        lockReason: null,
        prunable: false,
        pruneReason: null,
        bare: false,
      };
      continue;
    }
    if (!current) throw new Error('git worktree list returned attributes before a path');
    if (field.startsWith('HEAD ')) {
      current.head = field.slice('HEAD '.length);
    } else if (field.startsWith('branch ')) {
      current.branchRef = field.slice('branch '.length);
    } else if (field === 'detached') {
      current.detached = true;
    } else if (field === 'locked' || field.startsWith('locked ')) {
      current.locked = true;
      current.lockReason = field.length > 'locked '.length
        ? field.slice('locked '.length)
        : null;
    } else if (field === 'prunable' || field.startsWith('prunable ')) {
      current.prunable = true;
      current.pruneReason = field.length > 'prunable '.length
        ? field.slice('prunable '.length)
        : null;
    } else if (field === 'bare') {
      current.bare = true;
    }
  }
  finish();
  return worktrees;
}

function parseStatus(output) {
  const tokens = output.split('\0');
  while (tokens.length > 0 && tokens[tokens.length - 1] === '') tokens.pop();
  const entries = [];

  for (const token of tokens) {
    if (token.length < 4 || token[2] !== ' ') {
      throw new Error(`unexpected git status record: ${JSON.stringify(token)}`);
    }
    entries.push({
      code: token.slice(0, 2),
      path: token.slice(3),
    });
  }

  return {
    available: true,
    dirty: entries.length > 0,
    entries,
    untracked: entries.filter(entry => entry.code === '??').map(entry => entry.path),
  };
}

function unavailableStatus() {
  return {
    available: false,
    dirty: null,
    entries: [],
    untracked: [],
  };
}

function parseCherry(output) {
  const unique = [];
  const patchEquivalent = [];

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const match = /^([+-]) ([0-9a-f]{40}|[0-9a-f]{64})$/.exec(line);
    if (!match) throw new Error(`unexpected git cherry record: ${JSON.stringify(line)}`);
    const target = match[1] === '+' ? unique : patchEquivalent;
    target.push(match[2]);
  }
  return { unique, patchEquivalent };
}

function parseCommitList(output, command) {
  const commits = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!OID.test(line)) {
      throw new Error(`unexpected ${command} record: ${JSON.stringify(line)}`);
    }
    commits.push(line);
  }
  return commits;
}

function auditWorktree(worktree, context) {
  const issues = [];
  const pathState = inspectPath(worktree.path);
  if (pathState.error) {
    issues.push(issue('path_stat_failed', pathState.error.message));
  } else if (!pathState.exists) {
    issues.push(issue('missing_path', 'registered worktree path does not exist'));
  }
  if (worktree.prunable) {
    issues.push(issue('prunable', worktree.pruneReason || 'git reports the worktree as prunable'));
  }
  if (worktree.bare) {
    issues.push(issue('bare_worktree', 'bare repository entry has no working tree to inspect'));
  }

  let status = unavailableStatus();
  const inspectStatus = pathState.exists && !worktree.prunable && !worktree.bare;
  if (inspectStatus) {
    const rootResult = context.git(worktree.path, ['rev-parse', '--show-toplevel']);
    if (!rootResult.ok) {
      issues.push(issue('worktree_root_failed', commandError(rootResult)));
    } else if (pathIdentity(rootResult.stdout.trim()) !== pathIdentity(worktree.path)) {
      issues.push(issue(
        'worktree_path_mismatch',
        `path resolves to a different worktree root: ${rootResult.stdout.trim()}`,
      ));
    } else {
      const statusResult = context.git(worktree.path, [
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--no-renames',
      ]);
      if (!statusResult.ok) {
        issues.push(issue('status_failed', commandError(statusResult)));
      } else {
        try {
          status = parseStatus(statusResult.stdout);
          if (status.dirty) {
            issues.push(issue('dirty_worktree', `${status.entries.length} changed or untracked path(s)`));
          }
        } catch (error) {
          issues.push(issue('status_parse_failed', error.message));
        }
      }
    }
  }

  let isAncestorOfBase = null;
  let cherry = null;
  let mergeCommits = null;
  let unaccountedCommits = null;
  if (!worktree.head || !OID.test(worktree.head)) {
    issues.push(issue('invalid_head', 'worktree HEAD is missing or not a full object ID'));
  } else {
    const ancestorResult = context.git(context.repo, [
      'merge-base',
      '--is-ancestor',
      worktree.head,
      context.baseCommit,
    ]);
    if (ancestorResult.status === 0) {
      isAncestorOfBase = true;
      mergeCommits = [];
      unaccountedCommits = [];
    } else if (ancestorResult.status === 1) {
      isAncestorOfBase = false;
    } else {
      issues.push(issue('ancestor_check_failed', commandError(ancestorResult)));
    }

    const cherryResult = context.git(context.repo, [
      'cherry',
      '--no-abbrev',
      context.baseCommit,
      worktree.head,
    ]);
    if (!cherryResult.ok) {
      issues.push(issue('cherry_failed', commandError(cherryResult)));
    } else {
      try {
        cherry = parseCherry(cherryResult.stdout);
        if (cherry.unique.length > 0) {
          issues.push(issue(
            'unique_commits',
            `${cherry.unique.length} commit(s) have no patch-equivalent in base`,
          ));
        }
      } catch (error) {
        issues.push(issue('cherry_parse_failed', error.message));
      }
    }

    if (isAncestorOfBase === false) {
      const range = `${context.baseCommit}..${worktree.head}`;
      const mergeResult = context.git(context.repo, ['rev-list', '--merges', range]);
      if (!mergeResult.ok) {
        issues.push(issue('merge_commits_failed', commandError(mergeResult)));
      } else {
        try {
          mergeCommits = parseCommitList(mergeResult.stdout, 'git rev-list --merges');
          if (mergeCommits.length > 0) {
            issues.push(issue(
              'merge_commits_require_review',
              `${mergeCommits.length} merge commit(s) require manual review; patch equivalence does not prove merge resolution is integrated`,
            ));
          }
        } catch (error) {
          issues.push(issue('merge_commits_parse_failed', error.message));
        }
      }

      if (cherry && mergeCommits) {
        const rangeResult = context.git(context.repo, ['rev-list', range]);
        if (!rangeResult.ok) {
          issues.push(issue('commit_range_failed', commandError(rangeResult)));
        } else {
          try {
            const commits = parseCommitList(rangeResult.stdout, 'git rev-list');
            const accounted = new Set([
              ...cherry.unique,
              ...cherry.patchEquivalent,
            ]);
            unaccountedCommits = commits.filter(commit => !accounted.has(commit));
            if (unaccountedCommits.length > 0) {
              issues.push(issue(
                'unaccounted_commits',
                `${unaccountedCommits.length} commit(s) are not reported by git cherry; inspect empty or otherwise unaccounted commits manually`,
              ));
            }
          } catch (error) {
            issues.push(issue('commit_range_parse_failed', error.message));
          }
        }
      }
    }
  }

  const branchRef = worktree.branchRef;
  return {
    path: worktree.path,
    pathExists: pathState.exists,
    prunable: worktree.prunable,
    pruneReason: worktree.pruneReason,
    locked: worktree.locked,
    lockReason: worktree.lockReason,
    bare: worktree.bare,
    head: worktree.head,
    detached: branchRef === null,
    branch: branchRef === null ? null : branchRef.replace(/^refs\/heads\//, ''),
    branchRef,
    status,
    isAncestorOfBase,
    cherry,
    mergeCommits,
    unaccountedCommits,
    ok: issues.length === 0,
    issues,
  };
}

function auditRepository(repoInput, base, git, cwd) {
  const repo = path.resolve(cwd, repoInput);
  const report = {
    repo,
    ok: false,
    base,
    baseCommit: null,
    errors: [],
    worktrees: [],
  };

  const check = git(repo, ['rev-parse', '--git-dir']);
  if (!check.ok) {
    report.errors.push(issue('not_git_repository', commandError(check)));
    return report;
  }

  const listResult = git(repo, ['worktree', 'list', '--porcelain', '-z']);
  if (!listResult.ok) {
    report.errors.push(issue('worktree_list_failed', commandError(listResult)));
    return report;
  }

  let listed;
  try {
    listed = parseWorktreeList(listResult.stdout);
  } catch (error) {
    report.errors.push(issue('worktree_list_parse_failed', error.message));
    return report;
  }
  if (listed.length === 0) {
    report.errors.push(issue('worktree_list_empty', 'git worktree list returned no worktrees'));
    return report;
  }

  const baseResult = git(repo, [
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${base}^{commit}`,
  ]);
  const baseCommit = baseResult.stdout.trim();
  if (!baseResult.ok || !OID.test(baseCommit)) {
    const detail = baseResult.ok
      ? `base did not resolve to a full commit object ID: ${baseCommit}`
      : commandError(baseResult);
    report.errors.push(issue('invalid_base', detail));
    return report;
  }
  report.baseCommit = baseCommit;

  const context = { git, repo, baseCommit };
  report.worktrees = listed.map(worktree => auditWorktree(worktree, context));
  report.ok = report.worktrees.length > 0 && report.worktrees.every(worktree => worktree.ok);
  return report;
}

function auditWorktrees(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const base = options.base === undefined ? 'main' : options.base;
  const repos = options.repos && options.repos.length > 0 ? options.repos : [cwd];
  const git = createGitRunner(options.env || process.env);
  const report = {
    schema: SCHEMA,
    base,
    ok: false,
    repositories: [],
    errors: [],
  };

  if (typeof base !== 'string' || base.length === 0) {
    report.errors.push(issue('invalid_arguments', 'base must be a non-empty string'));
    return report;
  }

  for (const repo of repos) {
    try {
      report.repositories.push(auditRepository(repo, base, git, cwd));
    } catch (error) {
      report.repositories.push({
        repo: path.resolve(cwd, repo),
        ok: false,
        base,
        baseCommit: null,
        errors: [issue('audit_failed', error.message)],
        worktrees: [],
      });
    }
  }

  report.ok = report.errors.length === 0
    && report.repositories.length > 0
    && report.repositories.every(repository => repository.ok);
  return report;
}

function parseArgs(argv, cwd = process.cwd()) {
  let base = 'main';
  const repos = [];
  let positionalOnly = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!positionalOnly && arg === '--') {
      positionalOnly = true;
    } else if (!positionalOnly && arg === '--base') {
      if (index + 1 >= argv.length) throw new Error('--base requires a value');
      base = argv[index + 1];
      index += 1;
    } else if (!positionalOnly && arg.startsWith('--base=')) {
      base = arg.slice('--base='.length);
    } else if (!positionalOnly && arg.startsWith('-')) {
      throw new Error(`unknown option: ${arg}`);
    } else {
      repos.push(arg);
    }
  }

  if (!base) throw new Error('base must not be empty');
  return {
    base,
    repos: repos.length > 0 ? repos : [cwd],
  };
}

function writeReport(report) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function main(argv = process.argv.slice(2)) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    writeReport({
      schema: SCHEMA,
      base: 'main',
      ok: false,
      repositories: [],
      errors: [issue('invalid_arguments', error.message)],
    });
    return 1;
  }

  const report = auditWorktrees(options);
  writeReport(report);
  return report.ok ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  SCHEMA,
  auditRepository,
  auditWorktrees,
  parseArgs,
  parseCherry,
  parseStatus,
  parseWorktreeList,
};
