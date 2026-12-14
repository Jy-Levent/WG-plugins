# 插件市场投稿指南

本页适用于已经完成制作的作品。功能插件与主题按 `whale-plugin/1` 和市场 `protocol.json` 验收。制作与适配统一使用 [whale-plugin-author](../scripts/skills/whale-plugin-author/SKILL.md)。表情资源包请直接查看[独立投稿规则](sticker-packs.md)。

## 功能插件与主题

PR 只提交 `plugins/<id>/` 下的源码和展示资料，以及 `packages/<id>-<version>.zip`。README 应说明用途、权限、设置、测试结果和使用限制。

`id` 为小写字母开头，最多 48 个字符，只含小写字母、数字和短横线。清单使用小写 `id` / `version` / `author`，版本为三段或四段数字。更新同 ID 必须保持作者一致并提高 `version`。

展示元数据接受 `readme`、`images`、`donation`。功能插件也可填写 `category`，可选取值见 [市场分类](../README.md#市场分类)。README 不超过 64 KiB，图片最多 8 张 PNG/JPG/GIF、单张不超过 2 MiB。本地图片引用须在 `images` 声明。爱发电链接格式为 `https://afdian.com/a/<名称>`。更新时间、下载地址和哈希由目录生成器填写。

## 投稿自检

在市场仓库根目录执行：

```bash
node scripts/submit.js plugins/<id>
```

该命令先打包为 `packages/<id>-<version>.zip`，再在临时副本生成目录并调用 `validate.py`，不会联网、提交或推送。Python 缺失时会提示跳过校验，此时不能把结果当成完整通过。已存在的同版本包会拒绝覆盖；不要先运行 package 再重复运行 submit。

`python validate.py` 校验的是当前工作区已经存在的目录，不能代替对未入目录的新包检查。`build-index.js --check` 仅检查已提交目录是否同步，新投稿目录尚未由 CI 生成时可能报告漂移，不是让作者提交目录补丁。

功能插件 ZIP 仅含清单和入口，独立主题还可包含声明的本地资源。无需新增 provenance 或作者签名文件。来源与包哈希由可信门禁报告绑定。

## 纯数据表情包

按[表情包投稿规则](sticker-packs.md)校验 `whale-sticker-pack/1`。PR 只新增 `sticker-packs/<id>-<version>.zip`。

## 提交 PR

目标为 `Muzi0336/WG-plugins:main`。按作品类型提交上述文件，不手改 `index*.json`。检查器、工作流和市场文档的维护请与投稿分开。

按 [PR 模板](../.github/pull_request_template.md)填写适用项，说明实际测试和未验证部分。没有账号时可把投稿文件交给协作者代交。

## CI 和上架

可信 `pull_request_target` 使用 base 的检查器，将候选文件作为数据读取。目录由可信生成器派生；静态检查通过后，1–4 级在固定镜像和固定宿主运行时中隔离测试。不可用或失败时门禁拒绝通过；独立主题只做静态检查，候选 HTML/JS 永不在可信门禁中执行。

CI 通过后仍须维护者审核合并。main 合并后自动生成目录和评论入口、同步下载资产，并对通过检查的包哈希签署。流程和校验的详细边界见 [检测说明](../security/README.md)。

已发布同版本包不可覆盖或删除。修复必须升版本；撤回不等于重写历史包。设置、状态迁移和客户端重新授权要在版本说明中写明。
