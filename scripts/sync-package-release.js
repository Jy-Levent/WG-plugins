'use strict';

const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { collect, STICKER_INDEX } = require('./build-index');

const repository = 'Muzi0336/WG-plugins';
const tag = 'plugin-packages';

function isNotFound(error) {
  const detail = Buffer.isBuffer(error.stderr) ? error.stderr.toString('utf8') : String(error.stderr || error.message || '');
  return /HTTP 404|Not Found/i.test(detail);
}

function getOrCreateRelease(getRelease, createRelease) {
  try {
    return getRelease();
  } catch (error) {
    if (!isNotFound(error)) throw error;
    createRelease();
    return getRelease();
  }
}

function missingPackageFiles(catalog, assets) {
  const byName = new Map(assets.map(asset => [asset.name, asset]));
  const found = new Set();
  const missing = [];
  for (const plugin of catalog) {
    const id = plugin.manifest ? plugin.manifest.id : plugin.Id;
    const version = plugin.manifest ? plugin.manifest.version : plugin.Version;
    const sha256 = plugin.manifest ? plugin.package?.sha256 : plugin.Sha256;
    if (!/^[a-z][a-z0-9-]{0,47}$/.test(id) || !/^\d+(?:\.\d+){1,3}$/.test(version)
        || !/^[a-f0-9]{64}$/.test(sha256)) {
      throw new Error('目录中有无效的插件包坐标');
    }
    const name = `${id}-${version}.zip`;
    if (found.has(name)) throw new Error(`目录包含重复的安装包：${name}`);
    found.add(name);
    const asset = byName.get(name);
    if (!asset) missing.push(name);
    else if (asset.state !== 'uploaded' || asset.digest !== `sha256:${sha256}`) {
      throw new Error(`已发布资产与市场目录不符：${name}`);
    }
  }
  return missing;
}

function main() {
  const root = path.resolve(__dirname, '..');
  const catalog = Object.entries(collect(root))
    .filter(([name]) => name !== STICKER_INDEX)
    .flatMap(([, entries]) => entries);
  if (catalog.length === 0) {
    console.log('目录没有可发布的安装包；跳过下载统计 Release。');
    return;
  }
  const getRelease = () => JSON.parse(execFileSync('gh', ['api', `repos/${repository}/releases/tags/${tag}`], { encoding: 'utf8' }));
  const release = getOrCreateRelease(getRelease, () => {
    console.log(`初始化下载统计 Release ${tag}`);
    execFileSync('gh', ['release', 'create', tag, '--target', 'main', '--title', '鲸鲸插件安装包',
      '--notes', '由市场自动化同步安装包，供客户端统计下载量。', '--repo', repository], { stdio: 'inherit' });
  });
  if (release.draft || release.tag_name !== tag || !Number.isSafeInteger(release.id)) {
    throw new Error('下载统计 Release 尚未公开');
  }
  const pages = JSON.parse(execFileSync('gh', ['api', '--paginate', '--slurp',
    `repos/${repository}/releases/${release.id}/assets?per_page=100`], { encoding: 'utf8' }));
  const missing = missingPackageFiles(catalog, pages.flat());
  for (const name of missing) {
    console.log(`同步插件包 ${name}`);
    execFileSync('gh', ['release', 'upload', tag, path.join(root, 'packages', name), '--repo', repository], { stdio: 'inherit' });
  }
}

if (require.main === module) main();
module.exports = { getOrCreateRelease, isNotFound, missingPackageFiles };
