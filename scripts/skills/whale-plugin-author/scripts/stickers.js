'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { encodePack, decodePack, MAX_PACKAGE_BYTES } = require('./lib/adapters/stickerPackArchive');

function read(file, limit) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || !stat.size || stat.size > limit) {
    throw new Error('请选择大小合规的普通文件 ' + path.basename(file));
  }
  return fs.readFileSync(file);
}

function build(project) {
  const input = JSON.parse(read(project, 3 * 1024 * 1024).toString('utf8').replace(/^\uFEFF/, ''));
  const { images, ...info } = input;
  const fields = new Set(['id', 'name', 'author', 'version', 'category', 'description', 'license']);
  for (const key of Object.keys(info)) {
    if (!fields.has(key)) throw new Error('项目包含不支持的字段 ' + key);
  }
  if (!Array.isArray(images) || images.length < 1 || images.length > 200) {
    throw new Error('images 必须包含 1 到 200 张图片');
  }
  const root = path.dirname(project);
  let size = 0;
  const rows = images.map(({ file, ...metadata }) => {
    if (typeof file !== 'string' || /[\\/:]/.test(file) || !/\.(png|jpe?g|gif|webp)$/i.test(file)) {
      throw new Error('file 只允许项目同目录下的图片文件名');
    }
    const bytes = read(path.join(root, file), 4 * 1024 * 1024);
    size += bytes.length;
    if (size > 32 * 1024 * 1024) throw new Error('图片总量超过 32 MiB');
    return { bytes, metadata };
  });
  return { data: encodePack(info, rows), selected: rows.length };
}

module.exports = function stickers(command, file) {
  const create = command === 'sticker-pack';
  const { data, selected } = create ? build(file) : { data: read(file, MAX_PACKAGE_BYTES) };
  const { manifest, rows, rebuilt } = decodePack(data);
  const name = manifest.id + '-' + manifest.version + '.zip';
  if (!create && path.basename(file) !== name) throw new Error('文件名应为 ' + name);
  if (rebuilt) throw new Error('包内有缺失、过期或不匹配的向量，请重新生成后再投稿');
  const output = path.join(path.dirname(file), name);
  if (create) fs.writeFileSync(output, data, { flag: 'wx' });
  return {
    ok: true, format: manifest.format, id: manifest.id, version: manifest.version,
    imageCount: rows.length, duplicates: create ? selected - rows.length : 0,
    file: output, bytes: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex'),
    officialReview: false,
  };
};
