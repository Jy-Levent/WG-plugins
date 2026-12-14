# 鲸鲸表情资源包

适用于 `whale-sticker-pack/1`。确认目标启动器有「表情包资源」入口。旧客户端仅有分类选图时无法直接安装。插件协议的宿主版本和表情资源包的算法来源分别记录在 `source.json` 的 `host` 和 `stickerHost`。

## 准备图片

已有启动器导出的 ZIP 时直接校验。已有图库时也可在「表情包」中给图片补齐含义，进入分类或多选图片，点击「制作分享」。含义导出的 JSON 不含图片，无法单独安装。

只有图片和标注时，在项目目录放原图与 `project.json`。下面的例子使用用户给出的挥拳图意，实际制作时核对画面、配字和授权。不要猜测看不清的文字或授权。不要向外部模型上传图片，除非用户明确同意。逐图缺少含义和画面时先补充标注。

```json
{
  "id": "dafeiyu",
  "name": "大肥鱼",
  "author": "匿名",
  "version": "1.0.0",
  "category": "大肥鱼",
  "description": "鼓励与加油",
  "license": "仅供本地测试，公开前请填写实际来源和授权",
  "images": [
    {
      "file": "1795588577213.png",
      "summary": "挥拳冲破极限",
      "meaning": "鼓励对方振作、突破困难",
      "visibleText": ["BREAK THROUGH IMPACT", "PUSH PAST THE LIMITS"],
      "tone": ["热血", "鼓励", "强势"],
      "useWhen": ["鼓励完成困难任务"],
      "avoidWhen": ["对方正在悲伤", "严肃道歉"]
    }
  ]
}
```

每个 `file` 只写同目录普通图片的文件名。支持 PNG、JPEG、GIF 和 WebP。逐图至少有 `summary` 或 `meaning`。还可写字符串数组 `emotion`、`intent`、`action`、`keywords`，强度 `intensity` 为 1 到 5 的整数。每包 1 到 200 张，单图最多 4 MiB，解压总量最多 32 MiB，ZIP 最多 16 MiB。

## 离线制作与预检

在 Skill 目录运行，Node.js 18 及以上即可。将示例路径换成作者的项目路径。

```bash
node scripts/author.js sticker-pack "/path/to/project.json"
node scripts/author.js sticker-check "/path/to/dafeiyu-1.0.0.zip"
```

制包工具复用鲸鲸本体的编码器和稀疏向量算法，以图片 SHA-256 关联标注与向量。相同内容保留首条并返回重复数。ZIP 写到项目文件旁，不覆盖已有文件。包内仅有 `manifest.json`、`semantics.json`、`vectors.json` 和 `images/` 下的图片。原始图片及标注都会分享，请核对隐私和版权。交付 ZIP、图片数、摘要和验证范围。

预检要求包名与编号和版本匹配，向量可直接复用。若旧包需要重建，在支持的启动器导入后重新制作分享包。可用「本地匹配测试」分别试适用和避用语境。不要把静态校验当作安装或送达验证。

## 市场投稿

只在用户授权投稿后，切换到包含表情包投稿工具的 **WG-plugins 仓库根目录**，运行以下自检。需要 Python 和 Node.js。

```bash
node scripts/submit-sticker-pack.js "/path/to/dafeiyu-1.0.0.zip"
```

自检通过后检查变更。PR 目标为 `Muzi0336/WG-plugins:main`，只新增 `sticker-packs/dafeiyu-1.0.0.zip`。不提交项目 JSON、散图、插件目录或 `index-stickers.json`。同一 ID 必须沿用作者并提高三段版本，不覆盖或删除旧 ZIP。合并后由市场生成目录。详见[市场协议和投稿指南](https://github.com/Muzi0336/WG-plugins/blob/main/docs/sticker-packs.md)。
