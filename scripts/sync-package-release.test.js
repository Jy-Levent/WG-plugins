'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { missingPackageFiles } = require('./sync-package-release');

const hash = 'a'.repeat(64);
const legacy = { Id: 'sample', Version: '1.0.0', Sha256: hash };
const v5 = { manifest: { id: 'sample', version: '2.0.0' },
  package: { path: 'packages/sample-2.0.0.zip', sha256: hash } };
const asset = name => ({ name, state: 'uploaded', digest: `sha256:${hash}` });

test('混合新旧目录只同步尚未发布的包', () => {
  assert.deepEqual(missingPackageFiles([legacy, v5], [asset('sample-1.0.0.zip')]), ['sample-2.0.0.zip']);
  assert.deepEqual(missingPackageFiles([legacy, v5], [asset('sample-1.0.0.zip'), asset('sample-2.0.0.zip')]), []);
});

test('v5 已发布资产哈希或上传状态异常时拒绝覆盖', () => {
  for (const change of [{ digest: `sha256:${'b'.repeat(64)}` }, { state: 'new' }]) {
    assert.throws(() => missingPackageFiles([v5], [{ ...asset('sample-2.0.0.zip'), ...change }]), /已发布资产与市场目录不符/);
  }
});

test('新旧格式指向同一安装包时拒绝重复发布', () => {
  assert.throws(() => missingPackageFiles([legacy, { ...v5, manifest: { id: 'sample', version: '1.0.0' } }], []), /重复/);
});

test('v5 包坐标和摘要仍须通过校验', () => {
  for (const value of [
    { ...v5, manifest: { ...v5.manifest, id: '../sample' } },
    { ...v5, manifest: { ...v5.manifest, version: 'latest' } },
    { ...v5, package: { ...v5.package, sha256: 'invalid' } },
  ]) assert.throws(() => missingPackageFiles([value], []), /无效/);
});
