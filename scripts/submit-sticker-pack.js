#!/usr/bin/env node
'use strict';

/**
 * 本地检查并安装一个固定版本的纯数据表情包：
 *
 *   node scripts/submit-sticker-pack.js <id>-<version>.zip
 *
 * 先在临时副本里生成目录并运行 validate.py；全部通过后才把 ZIP 放进
 * sticker-packs/。脚本不联网、不提交、不推送，也不会改动 index-stickers.json。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const {
  STICKER_DIR,
  PACKAGE_NAME,
  decodeStickerPack,
} = require('./sticker-packs');

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules']);

function copyDir(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.submit-sticker-')) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
    else throw new Error(`不支持提交数据中的链接或特殊文件：${from}`);
  }
}

function hasPython() {
  try {
    execFileSync('python', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function lstatOrNull(file) {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function main(argv) {
  if (argv.length !== 1) {
    console.error('用法：node scripts/submit-sticker-pack.js <id>-<version>.zip');
    return 1;
  }
  let source;
  let bytes;
  let pack;
  try {
    source = path.resolve(process.cwd(), argv[0]);
    const stat = lstatOrNull(source);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error('投稿文件必须是普通 ZIP 文件，不能是链接');
    }
    if (stat.size < 1 || stat.size > 16 * 1024 * 1024) {
      throw new Error('投稿 ZIP 必须为 1 字节至 16 MiB');
    }
    const name = path.basename(source);
    if (!PACKAGE_NAME.test(name)) throw new Error('文件名必须是 <id>-<version>.zip');
    bytes = fs.readFileSync(source);
    pack = decodeStickerPack(bytes, { where: name });
    const expected = `${pack.manifest.id}-${pack.manifest.version}.zip`;
    if (name !== expected) throw new Error(`文件名必须与清单一致：${expected}`);
  } catch (error) {
    console.error(`表情包校验失败：${error.message}`);
    return 1;
  }

  if (!hasPython()) {
    console.error('缺少 Python；无法完成市场集成校验，未安装 ZIP。');
    return 1;
  }

  const name = path.basename(source);
  const target = path.join(ROOT, STICKER_DIR, name);
  const alreadyInstalled = path.resolve(source) === path.resolve(target);
  if (!alreadyInstalled && lstatOrNull(target)) {
    console.error(`拒绝覆盖已存在的同版本包：${STICKER_DIR}/${name}`);
    return 1;
  }

  let temp;
  try {
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-sticker-submit-'));
    copyDir(ROOT, temp);
    if (!alreadyInstalled) {
      const tempDirectory = path.join(temp, STICKER_DIR);
      const tempStat = lstatOrNull(tempDirectory);
      if (tempStat && (tempStat.isSymbolicLink() || !tempStat.isDirectory())) {
        throw new Error(`${STICKER_DIR}/ 必须是普通目录`);
      }
      fs.mkdirSync(tempDirectory, { recursive: true });
      fs.writeFileSync(path.join(tempDirectory, name), bytes, { flag: 'wx' });
    }

    console.log('[1/2] 在临时副本里生成目录');
    execFileSync(process.execPath, [
      path.join(temp, 'scripts', 'build-index.js'),
      '--root',
      temp,
    ], { cwd: temp, stdio: 'inherit' });

    console.log('[2/2] 运行市场校验');
    execFileSync('python', ['validate.py'], { cwd: temp, stdio: 'inherit' });
  } catch (error) {
    console.error('表情包未通过市场集成校验，未安装 ZIP。');
    return 1;
  } finally {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }

  if (!alreadyInstalled) {
    const directory = path.join(ROOT, STICKER_DIR);
    const stat = lstatOrNull(directory);
    if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) {
      console.error(`${STICKER_DIR}/ 必须是普通目录`);
      return 1;
    }
    fs.mkdirSync(directory, { recursive: true });
    try {
      fs.writeFileSync(target, bytes, { flag: 'wx' });
    } catch (error) {
      console.error(`保存表情包失败：${error.message}`);
      return 1;
    }
  }

  console.log(`
本地自检通过。下一步只提交表情包 ZIP，不要手改 index-stickers.json：

  git checkout -b sticker-pack/${pack.manifest.id}
  git add ${STICKER_DIR}/${name}
  git commit -m "sticker-pack: ${pack.manifest.name} ${pack.manifest.version}"
`);
  return 0;
}

process.exit(main(process.argv.slice(2)));
