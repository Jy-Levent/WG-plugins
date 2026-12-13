# 独立主题作者项目

主题不是数字等级插件。清单使用 `kind: "theme"`、`entry: "theme.json"`、`runtime: "theme-runtime"`，不得声明 `level`。

修改主题 token、全局壁纸、`ui.surfaces` 和 `ui.chrome`。`pages: ["*"]` 表示覆盖所有现有页面；`ui.chrome` 可设置导航布局/样式、顶栏、五种排版角色及按钮/输入框 token。HTML/JS 主题资源会执行，必须遵守无网络、无宿主桥接和仅主题目录文件资源的边界。市场可信门禁只静态检查，不执行候选内容。

验证：`node test.js`，并使用作者 skill 的 `market-check`、`pack`。客户端应用/渲染仍需在真实 Flutter 客户端验证。
