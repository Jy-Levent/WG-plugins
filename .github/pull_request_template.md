## 本次改动

<!-- 插件按 whale-plugin/1 填写；纯市场维护请说明范围和验证，插件项可填不适用。 -->

- 插件 ID、version、author、最低客户端版本：
- 等级（0–4）、entry 与 runtime：
- provides（mode / scope；定时任务含 intervalSeconds）：
- calls、dataAccess、完整系统权限和外部依赖：
- 源码位置、构建命令、安装包路径：
- 设置字段和可复制 JSON：
- 行为测试、宿主测试及实际客户端试装结果：
- 尚未实现或尚未验证的能力：

## 投稿自查

- [ ] 目标为 `Muzi0336/WG-plugins:main`。
- [ ] 插件投稿只修改 `plugins/<id>/` 和 `packages/<id>-<version>.zip`，与维护改动分开。
- [ ] 使用 `whale-plugin/1`，声明和实现符合当前 `protocol.json`。
- [ ] ZIP 根目录仅 `plugin.json` 和等级入口，包内与源码一致，不覆盖已有版本。
- [ ] 更新提高 `version`、保持 `author`，设置和状态迁移已说明。
- [ ] 配置与操作集中在插件卡片「设置」，默认值和错误处理已验证。
- [ ] `node scripts/submit.js plugins/<id>` 完成，Python 校验未跳过。
- [ ] 不手改 `index*.json`，不为当前插件新增 provenance 或作者签名文件。
- [ ] 授权拒绝、停用、取消和外部依赖失败已有测试；未试装的部分如实注明。

创作、适配与投稿细节见 [投稿指南](../docs/submission.md)。人设包独立格式见根 README。
