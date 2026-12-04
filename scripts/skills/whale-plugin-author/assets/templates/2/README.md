# 2 级作者项目
修改作者、名称、描述和功能；同 ID 更新提高 version、author 不变。声明见 plugin.json。
构建：node build.js（Node 源码生成标准 Wasm，无额外编译器）；C 备选：node build-c.js，需要 clang + wasm-ld。
行为测试：node test.js。另用 skill 的 author.js 执行 test、market-check、pack。
无设置；新增设置必须真正消费并测试。
模板不是已完成插件。交付时补写目标、最低版本、声明用途、设置、测试证据、限制和未完成客户端试装。
