# 表情资源包投稿与验收

市场接收 `whale-sticker-pack/1` 纯数据 ZIP。制作和标注请使用 [whale-plugin-author](../scripts/skills/whale-plugin-author/SKILL.md)。

## 提交范围

稿件只有一份固定版本 ZIP：

```text
sticker-packs/<id>-<version>.zip
```

不要手改 `index-stickers.json`。PR 只新增这个 ZIP，目标分支固定为 `Muzi0336/WG-plugins:main`。目录由可信 CI 从 ZIP 派生，`main` 合并后自动提交。

## 验收规则

ZIP 只允许 `manifest.json`、`semantics.json`、`vectors.json` 和清单中声明的图片。禁止脚本、插件入口和其他文件。标准 store 或 deflate 压缩均可。加密条目、符号链接、重复路径、条目间额外数据和 ZIP 注释都会被拒绝。一张图片不能重复使用同一 SHA-256。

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

- 图片路径限定在 `images/` 下，文件名由 1–64 个 ASCII 字母、数字、下划线或短横线组成，扩展名为 `.png`、`.jpg`、`.gif` 或 `.webp`。
- 清单编号、版本必须与 ZIP 文件名一致。版本为三段数字，每段是 0 或不带前导零的 1–9 位数字，例如 `0.0.0`、`999999999.0.1`。名称、作者、分类和来源授权必填。
- 图片计数和 SHA-256 必须与文件一致，语义与向量必须覆盖相同的全部图片摘要。标注要求 `"source": "pack"`，且画面或含义至少有一项非空。未知字段会被拒绝。
- 市场要求版本匹配的完整向量，权重必须是有限正数。不能依赖客户端导入时重建向量。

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

`whale-sticker-catalog/1` 目录由 `scripts/build-index.js` 生成。脚本扫描 `sticker-packs/` 中的全部 ZIP。同一 `id` 下：

- 所有历史 ZIP 都必须合法且 `author` 一致。
- 索引条目选择三段版本数值最高的一个。
- 旧 ZIP 保留，供不可变性与下载追溯使用。

生成条目时，`manifest.files` 不进入 `index-stickers.json`。`animatedCount` 统计 `.gif` 数量。若清单中有不超过 32 KiB 的 PNG，会按清单顺序选第一张写成 `preview` 的 `data:image/png;base64,...`，没有合适 PNG 时省略该字段。

维护者可在完整临时副本中核对生成结果，避免改变工作区目录。将 `market_copy` 设为该副本的绝对路径。

```bash
node scripts/build-index.js --root "$market_copy"
python validate.py --root "$market_copy"
```

## 更新、作者与不可变性

同一 `id` 的新版本必须保持 `author` 不变，并使用高于已发布最高版本的三段版本号。已发布 ZIP 不能改写或删除。修复内容时发布更高版本，历史 ZIP 继续保留。

可信门禁从 base 快照读取全部已发布 ZIP，逐字节核对不可变性，并比较作者与版本。`index-stickers.json` 每次都由可信生成器重建，候选手改的目录不会生效。纯数据表情包只走静态校验与不可变检查，不进入可执行插件的隔离运行或 artifact attestation 流程。
