'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { zipStore } = require('../scripts/zip');
const stickerPacks = require('../scripts/sticker-packs');
const { collect } = require('../scripts/build-index');

const ROOT = path.resolve(__dirname, '..');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function packageParts({
  id = 'sample-pack',
  version = '1.2.3',
  author = 'Alice',
  images = [
    ['images/001.png', Buffer.from('png-image')],
    ['images/002.gif', Buffer.from('GIF89a-image')],
  ],
  manifestChanges = {},
  semantics,
  vectors,
  extraEntries = [],
} = {}) {
  const files = images.map(([file, bytes]) => ({ file, sha256: sha256(bytes) }));
  const manifest = {
    format: 'whale-sticker-pack/1',
    id,
    name: '示例表情包',
    author,
    version,
    category: '开心',
    description: '',
    license: 'CC0-1.0',
    imageCount: files.length,
    vectorVersion: 1,
    dictionaryVersion: 1,
    files,
    ...manifestChanges,
  };
  const latestSemantics = semantics || Object.fromEntries(files.map(file => [file.sha256, {
    summary: '开心挥手',
    meaning: '表达高兴',
    visibleText: ['耶'],
    emotion: ['开心'],
    intent: ['庆祝'],
    tone: ['活泼'],
    action: ['挥手'],
    useWhen: ['好消息'],
    avoidWhen: ['道歉'],
    keywords: ['开心'],
    intensity: 3,
    enabled: true,
    source: 'pack',
  }]));
  const latestVectors = vectors || Object.fromEntries(files.map(file => [file.sha256, {
    version: 1,
    values: { 'emotion:开心': 1, 'text:挥手': 0.25 },
  }]));
  const entries = [
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest)) },
    { name: 'semantics.json', data: Buffer.from(JSON.stringify(latestSemantics)) },
    { name: 'vectors.json', data: Buffer.from(JSON.stringify(latestVectors)) },
    ...images.map(([name, data]) => ({ name, data })),
    ...extraEntries,
  ];
  return { manifest, entries, images };
}

function packageBytes(options) {
  return zipStore(packageParts(options).entries);
}

function withTemp(method) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-sticker-test-'));
  try {
    return method(temp);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function writePackage(root, options = {}) {
  const bytes = packageBytes(options);
  const directory = path.join(root, 'sticker-packs');
  fs.mkdirSync(directory, { recursive: true });
  const { manifest } = packageParts(options);
  const name = `${manifest.id}-${manifest.version}.zip`;
  fs.writeFileSync(path.join(directory, name), bytes);
  return { bytes, manifest, name };
}

test('规范三段版本允许 0 或非零开头的 1-9 位数字', () => {
  for (const version of ['0.0.0', '1.2.3', '999999999.0.1', '1.0.999999999']) {
    assert.equal(stickerPacks.VERSION.test(version), true, version);
    assert.doesNotThrow(() => stickerPacks.decodeStickerPack(
      packageBytes({ version }), { where: version },
    ));
  }
  for (const version of ['00.0.0', '01.2.3', '1.02.3', '1.2.03', '1.0', '1.0.0.0',
    '1000000000.0.0', '-1.0.0']) {
    assert.equal(stickerPacks.VERSION.test(version), false, version);
  }
});

test('严格的 ZIP 和 JSON 校验拒绝重复路径、重复键、额外文件与错误哈希', () => {
  const parts = packageParts();
  const duplicatePath = zipStore([...parts.entries, parts.entries[0]]);
  assert.throws(() => stickerPacks.decodeStickerPack(duplicatePath), /重复路径/);

  const extra = zipStore([...parts.entries, { name: 'run.js', data: Buffer.from('bad') }]);
  assert.throws(() => stickerPacks.decodeStickerPack(extra), /只能包含/);

  const duplicateKey = packageParts();
  const manifest = duplicateKey.entries[0].data.toString('utf8');
  duplicateKey.entries[0].data = Buffer.from(`{"format":"bad",${manifest.slice(1)}`);
  assert.throws(() => stickerPacks.decodeStickerPack(zipStore(duplicateKey.entries)), /重复 JSON 键/);

  const badHash = packageParts();
  badHash.entries.find(entry => entry.name === 'images/001.png').data = Buffer.from('changed');
  assert.throws(() => stickerPacks.decodeStickerPack(zipStore(badHash.entries)), /SHA-256/);
});

test('语义必须完整、source=pack，向量必须是正数稀疏对象', () => {
  const base = packageParts();
  const semantics = JSON.parse(base.entries[1].data.toString('utf8'));
  const first = Object.keys(semantics)[0];
  semantics[first] = { summary: '含义', source: 'official' };
  assert.throws(() => stickerPacks.decodeStickerPack(zipStore(packageParts({ semantics }).entries)),
    /source/);

  const empty = { ...semantics, [first]: { source: 'pack' } };
  assert.throws(() => stickerPacks.decodeStickerPack(zipStore(packageParts({ semantics: empty }).entries)),
    /summary 或 meaning/);

  const vectors = JSON.parse(base.entries[2].data.toString('utf8'));
  vectors[first].values.bad = 0;
  assert.throws(() => stickerPacks.decodeStickerPack(zipStore(packageParts({ vectors }).entries)),
    /有限正数/);
});

test('分类首字符只允许字母或数字（含中文），拒绝下划线开头', () => {
  for (const category of ['开心', 'Daily', '日常_2', 'Happy-Day']) {
    assert.doesNotThrow(() => stickerPacks.decodeStickerPack(
      packageBytes({ manifestChanges: { category } }), { where: category },
    ));
  }
  for (const category of ['_开心', '-开心', ' 开心', '开心/日常', '<开心>']) {
    assert.throws(() => stickerPacks.decodeStickerPack(
      packageBytes({ manifestChanges: { category } }), { where: category },
    ), /category/);
  }
});

test('索引为每个 id 选择最高版本，保留旧包并生成 GIF 计数和 PNG 预览', () => withTemp(root => {
  writePackage(root, { version: '1.2.3' });
  writePackage(root, { version: '2.0.0' });
  const catalog = collect(root)['index-stickers.json'];
  assert.equal(catalog.format, 'whale-sticker-catalog/1');
  assert.equal(catalog.items.length, 1);
  const item = catalog.items[0];
  assert.equal(item.version, '2.0.0');
  assert.equal(item.animatedCount, 1);
  assert.equal(item.files, undefined);
  assert.equal(item.package.path, 'sticker-packs/sample-pack-2.0.0.zip');
  assert.match(item.preview, /^data:image\/png;base64,/);
  assert.equal(fs.existsSync(path.join(root, 'sticker-packs', 'sample-pack-1.2.3.zip')), true);
}));

test('同一 id 的版本作者必须一致，错误提交不能覆盖旧版本', () => withTemp(root => {
  writePackage(root, { version: '1.0.0', author: 'Alice' });
  writePackage(root, { version: '2.0.0', author: 'Bob' });
  assert.throws(() => stickerPacks.collectStickerCatalog(root), /author 一致/);
}));

function copySubmissionFixture(temp) {
  const scripts = path.join(temp, 'scripts');
  fs.mkdirSync(scripts, { recursive: true });
  for (const name of ['build-index.js', 'sticker-packs.js', 'plugin-market.js', 'market-categories.json', 'zip.js', 'submit-sticker-pack.js']) {
    fs.copyFileSync(path.join(ROOT, 'scripts', name), path.join(scripts, name));
  }
  fs.copyFileSync(path.join(ROOT, 'validate.py'), path.join(temp, 'validate.py'));
  fs.copyFileSync(path.join(ROOT, 'protocol.json'), path.join(temp, 'protocol.json'));
}

test('作者本地投稿命令先在临时副本完整校验，再只安装固定版本 ZIP', () => withTemp(temp => {
  const market = path.join(temp, 'market');
  fs.mkdirSync(market);
  copySubmissionFixture(market);
  const source = path.join(temp, 'sample-pack-1.2.3.zip');
  fs.writeFileSync(source, packageBytes());
  const result = spawnSync(process.execPath, [path.join(market, 'scripts', 'submit-sticker-pack.js'), source], {
    cwd: market,
    encoding: 'utf8',
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
  assert.deepEqual(
    fs.readFileSync(path.join(market, 'sticker-packs', 'sample-pack-1.2.3.zip')),
    fs.readFileSync(source),
  );
  assert.equal(fs.existsSync(path.join(market, 'index-stickers.json')), false,
    '本地投稿命令不能改动工作区目录');
  const second = spawnSync(process.execPath, [path.join(market, 'scripts', 'submit-sticker-pack.js'), source], {
    cwd: market,
    encoding: 'utf8',
  });
  assert.notEqual(second.status, 0);
  assert.match(second.stderr, /拒绝覆盖/);
}));
