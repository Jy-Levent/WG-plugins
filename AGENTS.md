# 鲸鲸插件市场协作规范

## 1. 制作入口与职责

所有功能插件、主题及表情资源包的制作、适配、模板和开发文档统一维护在 [whale-plugin-author](scripts/skills/whale-plugin-author/SKILL.md)。收到制作需求时先读取该 Skill。市场 README、docs、示例目录及投稿模板不得另写制作教程。已上架作品的用户说明、投稿规则、审核与历史验收记录可以保留。

市场负责目录、安装包、校验和检测。功能插件与主题按 `whale-plugin/1` 验收，等级、能力、权限、大小限制和 schema 以 `protocol.json` 为准。该文件是宿主注册表的副本，升级时同步更新 `_source` 来源、提交与摘要。表情资源包按独立的 `whale-sticker-pack/1` 验收。

## 2. 目录与生成规则

| 文件 | 内容 | 由谁生成 |
| --- | --- | --- |
| `index-personas.json` | 人设包 | `scripts/build-index.js` |
| `index-v5.json` | whale-plugin/1 插件与独立主题 | `scripts/build-index.js` |
| `index-stickers.json` | whale-sticker-pack/1 纯数据表情包 | `scripts/build-index.js` |

`index-v5.json` 的条目形状是 `{ manifest, manifestSha256, package: { path, download, sha256, bytes }, display }`，下载地址固定在 `main/packages/<id>-<version>.zip`。

旧可执行目录与包冻结保留，不再生成或校验；功能插件及主题的新投稿仅接受 `whale-plugin/1`。独立纯数据人设包仍按人设格式校验。`DiscussionIssue` 是目录根部的可选评论编号，不属于包内清单。

当前源码放在 `plugins/<id>/`，归档实现不作为创作模板。兼容记录仅见根 README；不要改动已发布包和追溯文件。

纯数据表情包只有固定版本 ZIP，放在 `sticker-packs/<id>-<version>.zip`。目录按每个 ID 的最高三段版本生成，旧 ZIP 保留用于不可变检查。

**不要手改任何 `index*.json`。** 合并后由 `.github/workflows/index.yml` 在可信 base 上运行 `scripts/build-index.js` 生成目录；`validate-market` 用 `validate.py` 校验目录与包；`market-security` 按 `security/` 的规则检测。

## 3. 投稿流程

1. 源码放 `plugins/<id>/`：`plugin.json` + 对应入口（主题为 `theme.json` 与声明资源）；可加 `README.md`（≤64 KiB）、`GUIDE.md`、`market.json`、PNG/JPG/GIF 图片（≤8 张，单张 ≤2 MiB）。
2. 自检：

   ```bash
   node scripts/submit.js plugins/<id>        # 打包 + 生成目录副本 + 跑 validate.py
   python validate.py                       # 校验工作区已有目录；新包以 submit 临时副本校验为准
   ```

submit 已包含打包，不要先执行 package 再重复生成同版本包；缺 Python 而跳过校验时不能声称自检通过。

3. PR 只提交 `plugins/<id>/` 与 `packages/<id>-<version>.zip`，目标固定 `Muzi0336/WG-plugins:main`；目录条目、下载地址和 SHA-256 由 CI 生成。
4. 同一 ID 更新提高 `version`、作者不变；已发布的同版本 ZIP 不可覆盖，撤回只移除目录条目。
5. 没有可用客户端做安装自测时，在 PR 里写清自测范围（例如只跑了 `package.js`、`validate.py`），不要写成已验证客户端行为。

当前插件投稿不新增 provenance 或作者签名文件；可信门禁报告绑定源码提交与包 SHA-256，签署只覆盖实际通过检查的包。

## 4. 人设包

人设包是[独立的纯数据类型](README.md#人设包)，不使用插件等级。

## 5. 展示与验收

- 插件设置只在插件卡片提供，验收需覆盖保存和读取、默认值、旧配置和无效值。
- `plugins/<id>/README.md` 写清每个字段的用途、默认值、类型与范围，以及可直接复制的设置 JSON；`GUIDE.md` 仅用于该作品的使用说明。
- `plugins/<id>/market.json` 接受 `readme`、`images`、`donation` 和功能插件的可选 `category`。取值见 [市场分类](README.md#市场分类)。`readme` 默认 `README.md`，`images` 最多 8 张，`donation` 只接受爱发电个人主页链接。更新时间由生成器从 Git 提交时间推导。
- 插件不得在主工作台、状态栏、系统设置或托盘自行加入口；配置、权限确认、预览、运行和结果统一在「插件市场 → 已安装 → 设置」。

## 6. 检测、不可变性与发布证据

- `security.yml` 使用 `pull_request_target`，只 checkout 可信 base 的检查器；候选分支只作为数据读取，候选源码、构建脚本和自带测试都不执行。
- 静态检查覆盖清单、实际包内容、ZIP 白名单、大小、符号链接、重复 JSON 键与 SHA-256；声明与包内容不符即失败。
- 1–4 级在固定镜像、固定宿主版本、无网络、无凭据、只读挂载和资源限制下检测；4 级启用时仍需确认完整系统权限。检测通过不代表代码无害。
- `security-selftest.yml` 验证检测流程本身；正式门禁与 attestation 以 `security.yml` 在默认分支的运行结果为准。
- 已发布的包不可变：不覆盖、不删除、不改目录里已绑定的哈希；需要修复时发新版本，撤回只移除目录条目。
- 检测器与工作流变更须维护者审核；不得在可信流程里执行候选源码或构建脚本。

## 7. 投稿边界

- 先看[投稿指南](docs/submission.md)。仅制作时交付源码、安装包和验证范围，未经用户要求不投稿。没有 GitHub 登录时交付可代交的文件。
- 投稿目标固定为 `Muzi0336/WG-plugins:main`。不得以插件投稿为由修改、推送宿主或向宿主发起 PR。
- 缺少宿主能力时保留可交付的源码与草稿，说明接口缺口、输入输出和受影响版本。只有用户明确要求时才另开宿主任务。

## 8. 表情资源包

按[表情包投稿规则](docs/sticker-packs.md)自检。PR 只新增 `sticker-packs/<id>-<version>.zip`，不得混入插件源码和目录文件。可信门禁检查数据格式、版本、作者和旧包不可变性，表情资源包不参加可执行插件的隔离运行与签署。

## 9. 缺陷排查与跨组件验收

- 先固定复现对象：仓库、提交、维护中的实现、客户端版本、数据根和包 SHA-256。区分源码、实际 ZIP、已安装文件、当前进程及缓存；某层存在不代表另一层已安装、在线或就绪。
- 先用失败输入跑通调用链，再决定是否改架构。记录预期、实际、首次偏离的层和至少一个能推翻当前假设的对照；插件未执行时沿模型原始响应、解析、授权、调度、入口查证，不能仅凭最终聊天正文归因模型，也不能自动扩大为宿主修改。
- 跨组件行为改动要验证连接处：设置写入后读回及重启，旧数据迁移，离线到在线及并发请求，实际 Wasm/ZIP 在固定宿主的表现；按受影响路径选择，不能用纯 mock 或文本匹配替代行为证据。
- 必需工具缺失、检查未运行、被跳过或受环境阻塞时，不得输出自检通过。分别报告静态检查、行为回归、构建、安装、实机及云端门禁的结果，并注明对应提交与环境；历史签署不证明新包或当前目录通过。
- 并行任务修改相同文件或公共契约前，先核对其他任务和 Git 状态，必要时使用隔离 worktree；共享目录中的分支切换也会影响其他任务。“全部合并/清理工作树”前运行 `node scripts/audit-worktrees.js --base main <仓库目录...>`，盘点 detached HEAD、独有/等价补丁、未提交修改和失效记录。工具只发现遗漏，不自动决定合并范围；合并后在最终树验证受影响组合。
- 规则、协议及制作知识只更新其维护入口；历史来源摘要不冒充当前同步状态。维护改动需跑 `node scripts/skills/whale-plugin-author/scripts/verify-sources.js .` 与受影响回归；新增维护检查接入无写权限、无 secrets 的 `security-selftest`，不得移入可信投稿门禁执行候选代码。

上述规则的事故依据、现有防护和未解决项见[2026-12-08 至 12-16 复盘](docs/retrospectives/2026-12-08-to-16.md)。跨项目的复盘与排错流程由独立 `root-cause-review` Skill 维护，`whale-plugin-author` 保持插件市场职责。

## 10. 仓库开发与验证

维护生成器、校验器、工作流或安全门禁时，先看[仓库开发与验证](docs/development.md)了解代码入口和本地测试命令。常规 Node.js 与 Python 测试统一运行 `node scripts/test.js`。宿主运行时集成测试需要鲸鲸主仓库，缺少时会明确跳过。
