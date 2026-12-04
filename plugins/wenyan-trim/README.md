# 文言转换器（wenyan-trim）

让她先在肚子里用**严格范式文言**写，再把文言译回白话发出去；发之前顺手做一次**纯本地**收束，删掉重复、复述和绕圈子的废话。

同一个插件里其实是两层：

```
收到消息
  └─ 她生成回复
       ├─ chat.prompt@1（draft 模式）：往 system 末尾追加一句「本轮只写严格范式文言」
       ├─ chat.reply@1（replace）：
       │    ├─ 文言 → 白话（1 次 model.complete）
       │    └─ 或 roundtrip：白话 → 文言 → 白话（2 次）
       └─ 收束层：本地规则去重 / 删复述 / 删元话语 / 删收尾套话 / 有选择地裁句
            └─ 发出
```

- **最低版本**：鲸鲸 4.3.0（`whale-plugin/1`，4 级 Node 插件，`node-full`）
- **为什么必须是 4 级**：3 级 Wasm 只能拿到草稿、`calls` 必须为空，没法调用模型做翻译；文言层必须 `model.complete@1`。
- **收束层不调模型**：零 token、零额外延迟，规则错了能改、能测。

## 声明

| 项目 | 值 |
|---|---|
| provides | `chat.prompt@1`（enhance / all）、`chat.reply@1`（replace / all） |
| calls | `model.complete@1` |
| dataAccess | `model.prompt`、`chat.history` |
| 等级 | 4（完整系统权限，启用前客户端会确认） |

`model.complete@1` 是**计费的网络调用**，且按宿主规则需要授权；不授权、超时或报错时插件会**原样退回她的草稿**，不会把回复弄丢。

## 设置

全部在「插件市场 → 已安装 → 文言转换器 → 设置」里改，保存即生效（下一轮对话起）。

| 键 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关 |
| `mode` | `draft` / `roundtrip` | `draft` | draft 1 次调用；roundtrip 2 次、保留原声更多 |
| `convertPrivate` | boolean | `true` | 私聊生效 |
| `convertGroups` | boolean | `true` | 群聊生效 |
| `trimEnabled` | boolean | `true` | 白话化后再过本地收束 |
| `targetChars` | integer 60–400 | `140` | 收束目标字数 |
| `maxTokens` | integer 200–2000 | `700` | 单次转换输出上限 |

可复制 JSON：

```json
{
  "enabled": true,
  "mode": "draft",
  "convertPrivate": true,
  "convertGroups": true,
  "trimEnabled": true,
  "targetChars": 140,
  "maxTokens": 700
}
```

缺项、非法值都按上表默认处理；`mode` 只认 `draft` / `roundtrip`。

## 行为细节

**跳过（原样返回草稿）**：总开关关闭、当前会话类型被关掉、草稿为空、草稿没有中文、草稿超过 800 字。

**保留标记**：`[[diary:...]]`、`[[sticker:...]]` 这类双中括号标记会先摘出来，译文之后原样接在末尾，不会被翻译或吞掉。

**收束规则**（纯本地）：
1. 去重复句（完全重复 + 包含式重复 + 高相似度）；
2. 删复述对方原话的句子；
3. 删「也就是说 / 换句话说 / 总之」这类元话语；
4. 删「早点睡 / 晚安 / 先这样」这类收尾套话；
5. 段落过多时合并最短的相邻两段；
6. 仍然超长时按打分裁句，有段首保护、问句保护、骨架句保护和「不过冲」地板。

## 测试

```bash
node tests/test.js     # 15 项行为测试，假 host.call，不联网
```

覆盖：关闭透传、群聊关闭、纯英文、超长草稿、draft 一次调用、roundtrip 两次调用、模型报错退回草稿、标记保留、提示词注入与否。

## 限制

- **只影响普通聊天回复**。管理命令、表情包请求、主动关心/传话那类走宿主队列的发送不经过 `chat.reply@1`。
- 群聊里每个被回复的对象都会走一遍，token 消耗随聊天量线性增长；群多的话建议只开私聊。
- roundtrip 模式每条回复 2 次模型调用，慢一些，但保留她原本的白话语感更多。
- 收束层是规则，不懂语义：极少数情况下会删掉本该保留的解释句（可以关 `trimEnabled` 或调大 `targetChars`）。
- 中文之外的回复（纯英文、纯 emoji）不动。

## 故障处理

| 现象 | 处理 |
|---|---|
| 回复没变 | 看设置里 `enabled` 与该会话类型的开关；再看是否管理命令/贴纸回复（本就不经过） |
| 回复变成文言发出去 | 转换调用失败退回了草稿；检查模型授权/额度，或临时关掉插件 |
| 回复被删得太狠 | 关 `trimEnabled`，或把 `targetChars` 调大 |
| 每条都慢 | 切回 `draft` 模式（1 次调用） |
