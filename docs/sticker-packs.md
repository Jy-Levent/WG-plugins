# 纯数据表情包投稿指南

市场接收 `whale-sticker-pack/1` 表情包。它是纯数据 ZIP，不含可执行入口、脚本或插件清单，也不使用 `whale-plugin/1` 的等级体系。市场只把包内文件作为数据读取。

## 从图片到资源包

- **使用鲸鲸启动器**　在「表情包」页补齐图片含义，进入分类或多选图片，再点「制作分享」。普通的「含义导出」只包含标注。
- **使用作者 Skill**　1.3.0 起可在独立目录放置原图和逐图标注，按[制包示例](../scripts/skills/whale-plugin-author/references/sticker-packs.md)运行 `sticker-pack` 和 `sticker-check`。工具自动计算图片指纹和本地向量。
- **已有 ZIP**　可直接进行下方的市场自检。分享前检查原图元数据、个人标注、署名和素材授权。导出及预检均不会自动上传。

安装时需要支持此协议的鲸鲸版本。启动内核并开启表情包，选择「表情包 → 导入本地ZIP」或「插件市场 → 表情包」。安装后可通过「本地匹配测试」检查适用和避用语境。

## 提交范围

稿件只有一份固定版本 ZIP：

```text
sticker-packs/<id>-<version>.zip
```

不要手改 `index-stickers.json`。PR 只新增这个 ZIP，目标分支固定为 `Muzi0336/WG-plugins:main`。目录由可信 CI 从 ZIP 派生，`main` 合并后自动提交。

## ZIP 内容

ZIP 根目录必须恰好包含三个 JSON 和清单声明的全部图片，不能包含目录条目、README、脚本或其他文件：

```text
manifest.json
semantics.json
vectors.json
images/001.png
```

标准 store 或 deflate 压缩均可。加密条目、符号链接、重复路径、条目间额外数据和 ZIP 注释都会被拒绝。一张图片不能重复使用同一 SHA-256。

大小限制：

| 项目 | 限制 |
| --- | --- |
| 整份 ZIP | ≤ 16 MiB |
| 解压总大小 | ≤ 32 MiB |
| 图片数量 | 1–200 张 |
| 单张图片 | 1 字节–4 MiB |
| `manifest.json` | ≤ 128 KiB |
| `semantics.json` | ≤ 2 MiB |
| `vectors.json` | ≤ 4 MiB |

所有 JSON 必须是严格 UTF-8、无 BOM，并禁止重复键、`NaN` 和 `Infinity`。

图片路径只能是 `images/` 加 1–64 个 ASCII 字母、数字、下划线或短横线，再加 `.png`、`.jpg`、`.gif` 或 `.webp`：

```regex
^images/[a-zA-Z0-9_-]{1,64}\.(png|jpg|gif|webp)$
```

## manifest.json

字段固定如下：

```json
{
  "format": "whale-sticker-pack/1",
  "id": "happy-whale",
  "name": "开心鲸鲸",
  "author": "Author",
  "version": "1.0.0",
  "category": "开心",
  "description": "",
  "license": "CC0-1.0，作者原创授权公开分享",
  "imageCount": 1,
  "vectorVersion": 1,
  "dictionaryVersion": 1,
  "files": [
    {
      "file": "images/001.png",
      "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    }
  ]
}
```

字段规则：

- `format` 固定为 `whale-sticker-pack/1`。
- `id` 以 ASCII 小写字母开头，只含小写字母、数字和短横线，最长 48 字符。
- `name` 与 `author` 必填，均不超过 64 字符。
- `version` 必须为三段数字。每一段是 `0`，或非零开头的 1–9 位数字。例如 `0.0.0`、`1.2.3`、`999999999.0.1` 合法，`01.0.0`、`1.0` 和 `1.0.0.0` 非法。
- `category` 必填，1–20 字符。首字符只能是 Unicode 字母或数字（含中文），后续可含字母、数字、下划线、空格和短横线。分类不得以下划线、短横线或空白开头，也不得包含路径和标记字符。
- `description` 可为空字符串，最长 500 字符。
- `license` 必填，写明素材来源和授权，最长 200 字符。
- `imageCount` 等于 `files` 数量，范围 1–200。
- `vectorVersion` 与 `dictionaryVersion` 当前都必须为 `1`。
- `files` 顺序稳定，每项只含 `file` 与 64 位小写十六进制 `sha256`，文件名与摘要都不得重复。

清单及其他文本字段不得包含控制字符或双向文本控制符。

## semantics.json

顶层是以图片内容 SHA-256 为键的对象，键集合必须与 `manifest.json` 的图片摘要完全一致。每个值使用宿主同款标注字段，允许省略未使用的字段，但不得出现未知字段：

```json
{
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef": {
    "summary": "开心挥手",
    "meaning": "用来表达高兴、庆祝和鼓励",
    "visibleText": ["耶！"],
    "emotion": ["开心"],
    "intent": ["庆祝", "鼓励"],
    "tone": ["活泼"],
    "action": ["挥手"],
    "useWhen": ["收到好消息", "完成一件事"],
    "avoidWhen": ["严肃道歉", "对方很难过"],
    "keywords": ["开心", "挥手", "好消息"],
    "intensity": 3,
    "enabled": true,
    "source": "pack"
  }
}
```

每个标注必须写 `"source": "pack"`，并且 `summary` 或 `meaning` 至少一个非空。字段约束与宿主标注归一化一致：

| 字段 | 约束 |
| --- | --- |
| `summary` | 字符串，≤ 240 字符 |
| `meaning` | 字符串，≤ 480 字符 |
| `visibleText`、`emotion`、`intent`、`tone`、`action`、`useWhen`、`avoidWhen`、`keywords` | 数组，≤ 16 项，每项 1–56 字符 |
| `intensity` | 1–5 的整数 |
| `enabled` | 布尔值 |
| `source` | 固定为 `pack` |

## vectors.json

顶层同样以图片 SHA-256 为键，市场投稿必须为每张图片提供合法向量：

```json
{
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef": {
    "version": 1,
    "values": {
      "emotion:开心": 1,
      "intent:庆祝": 0.35,
      "text:挥手": 0.25
    }
  }
}
```

上面的权重仅展示结构。请用启动器或作者工具按标注生成向量，勿手填示例权重。`version` 必须为整数 `1`。`values` 是稀疏对象，键为非空字符串，值必须是有限正数。省略的键表示权重为零。宿主本地导入允许旧包缺向量或向量过期并重建，市场投稿仍要求向量完整合法。

## 本地投稿检查

在工作区根目录执行：

```bash
node scripts/submit-sticker-pack.js /path/to/happy-whale-1.0.0.zip
```

命令会：

1. 静态检查 ZIP、清单、语义、向量和图片摘要。
2. 检查文件名与清单中的 `id`、`version` 一致。
3. 在独立临时副本中运行 `scripts/build-index.js` 和 `validate.py`。
4. 全部通过后，才把 ZIP 写入 `sticker-packs/<id>-<version>.zip`。

命令要求本机有 Python。校验失败时不会写入工作区，也不会改动任何 `index*.json`。同版本 ZIP 已存在时拒绝覆盖。命令不联网、不提交、不推送。

若作者已把 ZIP 放在 `sticker-packs/` 中，也可以直接传入该路径进行只读集成验证。

## 目录生成与本地验证

`scripts/build-index.js` 会扫描 `sticker-packs/` 中的全部 ZIP。同一 `id` 下：

- 所有历史 ZIP 都必须合法且 `author` 一致。
- 索引条目选择三段版本数值最高的一个。
- 旧 ZIP 保留，供不可变性与下载追溯使用。

生成条目时，`manifest.files` 不进入 `index-stickers.json`。`animatedCount` 统计 `.gif` 数量。若清单中有不超过 32 KiB 的 PNG，会按清单顺序选第一张写成 `preview` 的 `data:image/png;base64,...`，没有合适 PNG 时省略该字段。

本地验证目录生成时，建议在完整临时副本中运行，工作区不会留下生成差异：

```bash
tmp="$(mktemp -d)"
cp -a . "$tmp/market"
node scripts/build-index.js --root "$tmp/market"
python validate.py --root "$tmp/market"
rm -rf "$tmp"
```

维护者在干净的仓库检出中也可以直接运行：

```bash
node scripts/build-index.js
python validate.py
node scripts/build-index.js --check
```

这会生成本地 `index-stickers.json`，仅用于验证，不应作为作者 PR 的内容提交。生成后的结构为：

```json
{
  "format": "whale-sticker-catalog/1",
  "items": [
    {
      "format": "whale-sticker-pack/1",
      "id": "happy-whale",
      "name": "开心鲸鲸",
      "author": "Author",
      "version": "1.0.0",
      "category": "开心",
      "description": "",
      "license": "CC0-1.0，作者原创授权公开分享",
      "imageCount": 1,
      "vectorVersion": 1,
      "dictionaryVersion": 1,
      "animatedCount": 0,
      "preview": "data:image/png;base64,...",
      "package": {
        "path": "sticker-packs/happy-whale-1.0.0.zip",
        "bytes": 12345,
        "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
      }
    }
  ]
}
```

## 更新、作者与不可变性

同一 `id` 的新版本必须保持 `author` 不变，并使用高于已发布最高版本的三段版本号。已发布 ZIP 不能改写或删除。修复内容时发布更高版本，历史 ZIP 继续保留。

可信门禁从 base 快照读取全部已发布 ZIP，逐字节核对不可变性，并比较作者与版本。`index-stickers.json` 每次都由可信生成器重建，候选手改的目录不会生效。纯数据表情包只走静态校验与不可变检查，不进入可执行插件的隔离运行或 artifact attestation 流程。
