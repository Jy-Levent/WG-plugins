'use strict';

/**
 * Static helpers for whale-sticker-pack/1. Package bytes are treated as data:
 * no archive entry is executed or extracted into the workspace.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { readZip } = require('./zip');

const STICKER_INDEX = 'index-stickers.json';
const STICKER_DIR = 'sticker-packs';
const PACK_FORMAT = 'whale-sticker-pack/1';
const CATALOG_FORMAT = 'whale-sticker-catalog/1';
const MAX_PACKAGE_BYTES = 16 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_IMAGES = 200;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_SEMANTICS_BYTES = 2 * 1024 * 1024;
const MAX_VECTORS_BYTES = 4 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 32 * 1024;
const MAX_CATALOG_BYTES = 8 * 1024 * 1024;
const ID = /^[a-z][a-z0-9-]{0,47}$/;
const VERSION = /^(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})\.(?:0|[1-9]\d{0,8})$/;
const IMAGE_NAME = /^images\/[A-Za-z0-9_-]{1,64}\.(?:png|jpg|gif|webp)$/;
const SHA256 = /^[a-f0-9]{64}$/;
const PACKAGE_NAME = new RegExp(
  `^(${ID.source.slice(1, -1)})-((${VERSION.source.slice(1, -1)}))\\.zip$`,
);
const SAFE_CATEGORY = /^[\p{L}\p{N}][\p{L}\p{N}_ -]*$/u;
const UNSAFE_TEXT = /[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

const MANIFEST_KEYS = new Set([
  'format', 'id', 'name', 'author', 'version', 'category', 'description', 'license',
  'imageCount', 'vectorVersion', 'dictionaryVersion', 'files',
]);
const FILE_KEYS = new Set(['file', 'sha256']);
const SEMANTICS_KEYS = new Set([
  'summary', 'meaning', 'visibleText', 'emotion', 'intent', 'tone', 'action',
  'useWhen', 'avoidWhen', 'keywords', 'intensity', 'enabled', 'source',
]);
const TERM_FIELDS = [
  'visibleText', 'emotion', 'intent', 'tone', 'action', 'useWhen', 'avoidWhen', 'keywords',
];
const CORE_FILES = new Set(['manifest.json', 'semantics.json', 'vectors.json']);

function fail(message) {
  throw new Error(message);
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, required, optional = []) {
  if (!isObject(value)) return false;
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return required.every(key => Object.hasOwn(value, key))
    && keys.every(key => allowed.has(key));
}

function decodeUtf8(buffer, where) {
  const text = buffer.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(buffer)) fail(`${where}: 必须是有效 UTF-8`);
  if (text.charCodeAt(0) === 0xfeff) fail(`${where}: 不允许 UTF-8 BOM`);
  return text;
}

/**
 * Parse JSON while rejecting duplicate object keys. JSON.parse alone silently
 * keeps the last value, which is unsafe for a package hash/metadata contract.
 */
function parseJsonStrict(buffer, where) {
  const text = decodeUtf8(buffer, where);
  let cursor = 0;

  function whitespace() {
    while (cursor < text.length && /[\t\n\r ]/.test(text[cursor])) cursor += 1;
  }

  function stringValue() {
    if (text[cursor] !== '"') fail(`${where}: 不是合法 JSON`);
    const start = cursor;
    cursor += 1;
    while (cursor < text.length) {
      const char = text[cursor];
      if (char === '"') {
        cursor += 1;
        try {
          return JSON.parse(text.slice(start, cursor));
        } catch {
          fail(`${where}: 不是合法 JSON`);
        }
      }
      if (char === '\\') {
        cursor += 1;
        if (cursor >= text.length) fail(`${where}: 不是合法 JSON`);
        if (text[cursor] === 'u') cursor += 5;
        else cursor += 1;
        if (cursor > text.length) fail(`${where}: 不是合法 JSON`);
        continue;
      }
      if (char.charCodeAt(0) < 0x20) fail(`${where}: 不是合法 JSON`);
      cursor += 1;
    }
    fail(`${where}: 不是合法 JSON`);
  }

  function value() {
    whitespace();
    const char = text[cursor];
    if (char === '"') return stringValue();
    if (char === '{') return objectValue();
    if (char === '[') return arrayValue();
    if (char === 't' && text.slice(cursor, cursor + 4) === 'true') {
      cursor += 4;
      return true;
    }
    if (char === 'f' && text.slice(cursor, cursor + 5) === 'false') {
      cursor += 5;
      return false;
    }
    if (char === 'n' && text.slice(cursor, cursor + 4) === 'null') {
      cursor += 4;
      return null;
    }
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(cursor));
    if (!match) fail(`${where}: 不是合法 JSON`);
    cursor += match[0].length;
    return Number(match[0]);
  }

  function arrayValue() {
    const out = [];
    cursor += 1;
    whitespace();
    if (text[cursor] === ']') {
      cursor += 1;
      return out;
    }
    while (cursor < text.length) {
      out.push(value());
      whitespace();
      if (text[cursor] === ']') {
        cursor += 1;
        return out;
      }
      if (text[cursor] !== ',') fail(`${where}: 不是合法 JSON`);
      cursor += 1;
    }
    fail(`${where}: 不是合法 JSON`);
  }

  function objectValue() {
    const out = {};
    const keys = new Set();
    cursor += 1;
    whitespace();
    if (text[cursor] === '}') {
      cursor += 1;
      return out;
    }
    while (cursor < text.length) {
      whitespace();
      const key = stringValue();
      if (keys.has(key)) fail(`${where}: 不允许重复 JSON 键 ${key}`);
      keys.add(key);
      whitespace();
      if (text[cursor] !== ':') fail(`${where}: 不是合法 JSON`);
      cursor += 1;
      Object.defineProperty(out, key, {
        value: value(),
        enumerable: true,
        configurable: true,
        writable: true,
      });
      whitespace();
      if (text[cursor] === '}') {
        cursor += 1;
        return out;
      }
      if (text[cursor] !== ',') fail(`${where}: 不是合法 JSON`);
      cursor += 1;
    }
    fail(`${where}: 不是合法 JSON`);
  }

  const parsed = value();
  whitespace();
  if (cursor !== text.length) fail(`${where}: 不是合法 JSON`);
  return parsed;
}

function safeText(value, max, where, { required = false } = {}) {
  if (typeof value !== 'string') fail(`${where}: 必须是字符串`);
  if (value.length > max) fail(`${where}: 超过 ${max} 字符`);
  if (UNSAFE_TEXT.test(value)) fail(`${where}: 不允许控制字符或双向控制符`);
  if (required && !value.trim()) fail(`${where}: 不能为空`);
  return value;
}

function validateManifest(manifest, where = 'manifest.json') {
  if (!exactKeys(manifest, [
    'format', 'id', 'name', 'author', 'version', 'category', 'description', 'license',
    'imageCount', 'vectorVersion', 'dictionaryVersion', 'files',
  ])) {
    fail(`${where}: 字段缺失或包含未知字段`);
  }
  if (manifest.format !== PACK_FORMAT) fail(`${where}.format: 必须是 ${PACK_FORMAT}`);
  if (typeof manifest.id !== 'string' || !ID.test(manifest.id)) fail(`${where}.id: 无效`);
  safeText(manifest.name, 64, `${where}.name`, { required: true });
  safeText(manifest.author, 64, `${where}.author`, { required: true });
  if (typeof manifest.version !== 'string' || !VERSION.test(manifest.version)) {
    fail(`${where}.version: 必须是三段式数字版本`);
  }
  safeText(manifest.category, 20, `${where}.category`, { required: true });
  if (manifest.category !== manifest.category.trim() || !SAFE_CATEGORY.test(manifest.category)) {
    fail(`${where}.category: 必须是不含路径或标记的安全分类`);
  }
  safeText(manifest.description, 500, `${where}.description`);
  safeText(manifest.license, 200, `${where}.license`, { required: true });
  if (typeInt(manifest.imageCount) < 1 || manifest.imageCount > MAX_IMAGES) {
    fail(`${where}.imageCount: 必须在 1–${MAX_IMAGES} 之间`);
  }
  if (manifest.vectorVersion !== 1) fail(`${where}.vectorVersion: 必须为 1`);
  if (manifest.dictionaryVersion !== 1) fail(`${where}.dictionaryVersion: 必须为 1`);
  if (!Array.isArray(manifest.files) || manifest.files.length !== manifest.imageCount) {
    fail(`${where}.files: 数量必须等于 imageCount`);
  }
  const files = new Set();
  const hashes = new Set();
  for (const [index, entry] of manifest.files.entries()) {
    const label = `${where}.files[${index}]`;
    if (!exactKeys(entry, ['file', 'sha256'])) fail(`${label}: 字段无效`);
    if (typeof entry.file !== 'string' || !IMAGE_NAME.test(entry.file)) {
      fail(`${label}.file: 图片路径或扩展名无效`);
    }
    if (typeof entry.sha256 !== 'string' || !SHA256.test(entry.sha256)) {
      fail(`${label}.sha256: 必须是 64 位小写 SHA-256`);
    }
    if (files.has(entry.file)) fail(`${label}.file: 路径重复`);
    if (hashes.has(entry.sha256)) fail(`${label}.sha256: 图片 SHA-256 必须唯一`);
    files.add(entry.file);
    hashes.add(entry.sha256);
  }
  return manifest;
}

function typeInt(value) {
  return Number.isInteger(value) ? value : 0;
}

function validateSemantics(semantics, hashes, where = 'semantics.json') {
  if (!isObject(semantics)) fail(`${where}: 必须是对象`);
  const keys = Object.keys(semantics);
  if (keys.length !== hashes.size || keys.some(key => !hashes.has(key))) {
    fail(`${where}: 必须完整且只对应 manifest 中的图片`);
  }
  for (const hash of hashes) {
    const label = `${where}[${hash}]`;
    const metadata = semantics[hash];
    if (!isObject(metadata) || Object.keys(metadata).some(key => !SEMANTICS_KEYS.has(key))) {
      fail(`${label}: 字段无效或包含未知字段`);
    }
    if (metadata.source !== 'pack') fail(`${label}.source: 必须为 "pack"`);
    if (Object.hasOwn(metadata, 'summary')) safeText(metadata.summary, 240, `${label}.summary`);
    if (Object.hasOwn(metadata, 'meaning')) safeText(metadata.meaning, 480, `${label}.meaning`);
    const summary = typeof metadata.summary === 'string' ? metadata.summary.trim() : '';
    const meaning = typeof metadata.meaning === 'string' ? metadata.meaning.trim() : '';
    if (!summary && !meaning) fail(`${label}: summary 或 meaning 至少填写一个`);
    for (const field of TERM_FIELDS) {
      if (!Object.hasOwn(metadata, field)) continue;
      const values = metadata[field];
      if (!Array.isArray(values) || values.length > 16) fail(`${label}.${field}: 必须是最多 16 项的数组`);
      for (const [index, value] of values.entries()) {
        safeText(value, 56, `${label}.${field}[${index}]`, { required: true });
      }
    }
    if (Object.hasOwn(metadata, 'intensity')
      && (!Number.isInteger(metadata.intensity) || metadata.intensity < 1 || metadata.intensity > 5)) {
      fail(`${label}.intensity: 必须是 1–5 的整数`);
    }
    if (Object.hasOwn(metadata, 'enabled') && typeof metadata.enabled !== 'boolean') {
      fail(`${label}.enabled: 必须是布尔值`);
    }
  }
}

function validateVectors(vectors, hashes, where = 'vectors.json') {
  if (!isObject(vectors)) fail(`${where}: 必须是对象`);
  const keys = Object.keys(vectors);
  if (keys.length !== hashes.size || keys.some(key => !hashes.has(key))) {
    fail(`${where}: 市场投稿必须为每张图片提供向量`);
  }
  for (const hash of hashes) {
    const label = `${where}[${hash}]`;
    const vector = vectors[hash];
    if (!exactKeys(vector, ['version', 'values'])) fail(`${label}: 必须包含 version 和 values`);
    if (vector.version !== 1) fail(`${label}.version: 必须为 1`);
    if (!isObject(vector.values)) fail(`${label}.values: 必须是稀疏对象`);
    for (const [key, value] of Object.entries(vector.values)) {
      if (!key) fail(`${label}.values: 向量键不能为空`);
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        fail(`${label}.values.${key}: 必须是有限正数`);
      }
    }
  }
}

function decodeStickerPack(buffer, options = {}) {
  const where = options.where || 'sticker-pack.zip';
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) fail(`${where}: 文件为空`);
  if (buffer.length > MAX_PACKAGE_BYTES) fail(`${where}: 安装包超过 16 MiB`);
  const entries = readZip(buffer, {
    maxEntries: MAX_IMAGES + 3,
    maxBytes: MAX_PACKAGE_BYTES,
    maxTotalBytes: MAX_UNCOMPRESSED_BYTES,
  });
  const byName = new Map(entries.map(entry => [entry.name, entry.data]));
  if (byName.size !== entries.length) fail(`${where}: ZIP 不允许重复路径`);
  for (const required of CORE_FILES) {
    if (!byName.has(required)) fail(`${where}: 缺少 ${required}`);
  }
  const jsonEntry = (name, maxBytes) => {
    const data = byName.get(name);
    if (data.length > maxBytes) fail(`${where}/${name}: 超过 ${maxBytes} 字节`);
    return parseJsonStrict(data, `${where}/${name}`);
  };
  const manifest = validateManifest(
    jsonEntry('manifest.json', MAX_MANIFEST_BYTES),
    `${where}/manifest.json`,
  );
  const hashes = new Set(manifest.files.map(file => file.sha256));
  const semantics = jsonEntry('semantics.json', MAX_SEMANTICS_BYTES);
  validateSemantics(semantics, hashes, `${where}/semantics.json`);
  const vectors = jsonEntry('vectors.json', MAX_VECTORS_BYTES);
  validateVectors(vectors, hashes, `${where}/vectors.json`);

  const expected = new Set([...CORE_FILES, ...manifest.files.map(file => file.file)]);
  if (byName.size !== expected.size || [...byName.keys()].some(name => !expected.has(name))) {
    fail(`${where}: ZIP 只能包含 manifest.json、semantics.json、vectors.json 和清单声明的图片`);
  }
  const images = new Map();
  for (const entry of manifest.files) {
    const data = byName.get(entry.file);
    if (data.length < 1 || data.length > MAX_IMAGE_BYTES) {
      fail(`${where}/${entry.file}: 图片必须为 1 字节至 4 MiB`);
    }
    if (sha256(data) !== entry.sha256) fail(`${where}/${entry.file}: SHA-256 与清单不符`);
    images.set(entry.file, data);
  }
  return { manifest, semantics, vectors, images };
}

function versionTuple(version) {
  return version.split('.').map(Number);
}

function compareVersions(left, right) {
  const a = versionTuple(left);
  const b = versionTuple(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

function packagePreview(pack) {
  for (const entry of pack.manifest.files) {
    if (!entry.file.endsWith('.png')) continue;
    const bytes = pack.images.get(entry.file);
    if (bytes.length <= MAX_PREVIEW_BYTES) {
      return `data:image/png;base64,${bytes.toString('base64')}`;
    }
  }
  return null;
}

function catalogItem(pack, packageInfo) {
  const { files, ...info } = pack.manifest;
  const item = {
    ...info,
    animatedCount: files.filter(file => file.file.endsWith('.gif')).length,
  };
  const preview = packagePreview(pack);
  if (preview) item.preview = preview;
  item.package = packageInfo;
  return item;
}

function collectStickerCatalog(root) {
  const directory = path.join(root, STICKER_DIR);
  if (!fs.existsSync(directory)) return { format: CATALOG_FORMAT, items: [] };
  const stat = fs.lstatSync(directory);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(`${STICKER_DIR}/: 必须是普通目录，不能是链接`);
  }
  const latest = new Map();
  for (const name of fs.readdirSync(directory).sort()) {
    const file = path.join(directory, name);
    const fileStat = fs.lstatSync(file);
    if (fileStat.isSymbolicLink() || !fileStat.isFile()) {
      fail(`${STICKER_DIR}/${name}: 只能是固定版本 ZIP 普通文件`);
    }
    if (fileStat.size < 1 || fileStat.size > MAX_PACKAGE_BYTES) {
      fail(`${STICKER_DIR}/${name}: 安装包必须为 1 字节至 16 MiB`);
    }
    const match = PACKAGE_NAME.exec(name);
    if (!match) fail(`${STICKER_DIR}/${name}: 文件名必须是 <id>-<version>.zip`);
    const bytes = fs.readFileSync(file);
    const pack = decodeStickerPack(bytes, { where: `${STICKER_DIR}/${name}` });
    if (pack.manifest.id !== match[1] || pack.manifest.version !== match[2]) {
      fail(`${STICKER_DIR}/${name}: 文件名必须与 manifest 的 id/version 一致`);
    }
    const current = latest.get(pack.manifest.id);
    if (current && current.author !== pack.manifest.author) {
      fail(`${STICKER_DIR}/${name}: 同一 id 的版本必须保持 author 一致`);
    }
    if (!current || compareVersions(pack.manifest.version, current.version) > 0) {
      latest.set(pack.manifest.id, {
        version: pack.manifest.version,
        author: pack.manifest.author,
        item: catalogItem(pack, {
          path: `${STICKER_DIR}/${name}`,
          bytes: bytes.length,
          sha256: sha256(bytes),
        }),
      });
    }
  }
  return {
    format: CATALOG_FORMAT,
    items: [...latest.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, value]) => value.item),
  };
}

module.exports = {
  STICKER_INDEX,
  STICKER_DIR,
  PACK_FORMAT,
  CATALOG_FORMAT,
  MAX_PACKAGE_BYTES,
  MAX_UNCOMPRESSED_BYTES,
  MAX_IMAGES,
  MAX_IMAGE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_SEMANTICS_BYTES,
  MAX_VECTORS_BYTES,
  MAX_PREVIEW_BYTES,
  MAX_CATALOG_BYTES,
  ID,
  VERSION,
  IMAGE_NAME,
  PACKAGE_NAME,
  parseJsonStrict,
  validateManifest,
  validateSemantics,
  validateVectors,
  decodeStickerPack,
  compareVersions,
  catalogItem,
  collectStickerCatalog,
};
