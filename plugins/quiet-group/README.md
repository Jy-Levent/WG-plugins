# 群聊安静模式（quiet-group）

- 等级：**3 级 · 受限 Wasm**
- 入口：`plugin.wasm`（导入模块 `whale_plugin`）
- 扩展点：`chat.pre_reply@1`（`gate`，`scope: all`）
- 调用：无（`calls: []`）；不联网、不读写文件、不监听端口、不调用 `/api/*`
- 最低客户端：鲸鲸 4.3.0
- 版本：1.2.0（当前受限 Wasm 实现）

## 行为

在宿主前置闸（禁言/白名单/去重/静音等）之后、决定是否回复与生成之前运行：

1. 非微信群消息：`pass`。
2. 群会话 ID 不在 `settings.groups` 名单：`pass`。
3. 名单内的普通群消息：`skip`。
4. 名单内明确 `atMe: true` 或 `replyToBot: true`（引用回复机器人）：`pass`。

`groups` 是逗号/中文逗号/空白分隔的会话 ID，默认空字符串；留空时所有群都沿用宿主规则。

## 与旧版逐条差异

1. **等级降级**：1.1.1 的 4 级 Node.js 入口降为 3 级 `wasm-restricted`；manifest 的 `level`、`entry`、`runtime` 同步改为 3 / `plugin.wasm` / `wasm-restricted`，`calls` 仍为 `[]`。
2. **行为基线不变**：仍以 `origin/main` 的 `chat.pre_reply` 逻辑为准：只看 `platform/chatType/chatId/atMe/replyToBot` 与 `settings.groups`，命中名单内普通群消息返回 `skip`，明确 @ 或引用回复机器人返回 `pass`。
3. **WasM 输入信封**：未声明 `compat`，因此使用新信封 `{capability,input,settings,state}`，导入模块名固定为 `whale_plugin`；不使用旧 `whale` 别名。
4. **源码可审查**：`src/reference.js` 保留同逻辑 JS 参考实现，`src/wasm.js` 用 Node 手写 Wasm 字节，`build.js` 生成 `plugin.wasm`；没有使用 WAT 工具链或字符串 fixture。
5. **设置迁移**：`settingsSchema.properties.groups` 仍是可选字符串，无 `default`、无 `required`；空名单表示全部沿用宿主规则。
6. **gate 语义**：多个 gate 提供者按 id 顺序询问，`pass` 继续，首个 `skip` 生效；本插件不返回 `wake`。Wasm 异常由宿主按 gate fail-open 处理。
7. **打包内容**：ZIP 只含 `plugin.json` 与 `plugin.wasm`；`legacy/` 下的实现仅留档，不进入 ZIP。

## 设置示例

```json
{
  "groups": "wxid_group_a,wxid_group_b"
}
```

## 打包与校验

```powershell
node build.js
node scripts/package.js plugins/quiet-group
python validate.py --root . --json
```

包内 `plugin.json` 与源码逐字节一致；不覆盖旧版本 ZIP。

## 适配难点：只有读代码才能解决的（已修，留作历史）

1. **`chat.pre_reply@1` 输入曾没有 `replyToBot`** —— **已修**。
   - 当时：`replyToBot` 不在 message schema 里，引用回复只能按普通消息 `skip`。
   - 现在：宿主把桥接的 `reply_to_bot`/`quote_from_bot` 映射进 message，`chat.pre_reply.input@1` 已包含 `replyToBot`（`src/adapters/gateway.js`、`src/pipeline/bot.js` 的 `providerMessage()`），本插件按 `replyToBot === true` 放行；桥接没给该标记时按普通消息处理。
2. **gate 的流水线调用点曾未实现** —— **已修**。
   - 当时：协议登记了 `chat.pre_reply@1`，但 `bot.js` 没有调用点，插件装上也吃不到消息。
   - 现在：`bot.js` 在宿主基础闸之后、触发判定之后、`wake` 早退之前调用 gate；`skip` 压制本轮，`wake` 可让原本不回复的消息开口，`pass` 保持原判定，提供者异常按 `pass`（fail-open）。本插件只返回 `pass`/`skip`。
