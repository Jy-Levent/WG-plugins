# 示例薄荷主题

这是不带数字等级的 `kind: "theme"` 主题。启用时不会申请插件能力；`theme.json` 可覆盖全局色彩、布局 token，通过 `ui.chrome` 定制导航标签/图标/分组、顶栏品牌与操作、16 种排版角色和按钮/输入框/复选框/下拉框/滑块/chip/开关/进度外观，并通过 `pages: ["*"]` 自定义启动器全部页面。HTML 页面与壁纸使用本地 HTML/CSS/JavaScript 和声明的本地资源，宿主会限制网络访问。

- 入口固定为 `theme.json`；主题 ID 必须与 `plugin.json` 一致。
- 页面可用 `engine: "html"` 或受限的 widget 描述，具体 schema 见宿主 `launcher_flutter/docs/theme-packages.md`。
- `ui.chrome` 的导航、顶栏、排版与控件字段受市场静态校验；危险操作确认仍由宿主保留。
- 主题包不声明 `level`、`settingsSchema`、`dataAccess`、`provides` 或宿主 `calls`。

复制 `theme-minimal/` 到 `plugins/<id>/`，并添加 `ui/page.html` 后再按投稿流程打包。
