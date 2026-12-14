# 创意小相册：使用指南

用它收集绘画参考图、记下创作草稿、手动画图。你也可以让它从鲸鲸的日记里找灵感，或者在固定微信私聊里直接点画并收图。

## 插件信息与声明

- 版本：`0.11.4`；最低鲸鲸 `4.3.0`。
- 等级：4 级，`runtime: node-full`，运行时拥有完整 Node 系统权限。只安装可信来源的包。
- 提供扩展点（`provides`）：`tool.run@1`（手动运行）、`task.tick@1`（每 15 秒处理固定私聊自动点画和日记灵感检查）、`chat.received@1`（只观察本地微信消息并保存固定私聊的新「画图：」待办）。
- 宿主能力（`calls`）：`diary.read@1`、`model.complete@1`、`message.sendImage@1`、`message.status@1`。
- 数据访问（`dataAccess`）：无；不读取聊天历史、宿主私人记忆或母版。
- 外部网络：仅在开启云端绘画或日记灵感后，按设置调用 Seedream 或 Google Nano Banana；API Key 只保存在插件设置或插件数据目录的 `ark-key.txt` / `gemini-key.txt`。
- 本地数据：素材、草稿、月额度计数和私聊点画待办都保存在宿主分配给本插件的插件数据目录。

## 全部设置

所有配置都在「插件市场 → 已安装 → 创意小相册 → 设置」中修改。缺项按默认值运行；额度或配置非法时会明确拒绝，不会超额调用或自动重试。

| 字段 | 类型 / 范围 | 默认值 | 用途 |
| --- | --- | --- | --- |
| `diaryAutoDrawEnabled` | boolean | `false` | 日记有灵感时自动生图并保存；还需开启日记灵感、云端绘画和非零自主额度，不自动发送。 |
| `automaticMonthlyImageLimit` | string，0–999999999 | `"0"` | 日记自主生图每月尝试上限；手动和微信自动点画不占此额度。 |
| `chatPictureEnabled` | boolean | `false` | 接收固定微信私聊的「画图：」请求；普通模式只建待办。 |
| `chatPictureAutoEnabled` | boolean | `false` | 自动处理固定私聊的新点画指令；还需开启云端绘画、填写目标 ID 并设置非零微信额度。 |
| `chatPictureMonthlyLimit` | string，0–200 | `"0"` | 微信自动点画每月尝试上限；`0` 禁用，独立于其它额度。 |
| `chatPictureTargetId` | string，≤105 字符 | `""` | 唯一微信私聊稳定 ID（`wxid_…`，不是昵称）；群聊和其他会话不处理。 |
| `diaryAutoInspirationEnabled` | boolean | `false` | 允许把最新日记的有限正文交给宿主文字模型（可能走云端），每天最多检查一次并保存本地草稿。 |
| `cloudEnabled` | boolean | `false` | 允许调用云端绘画；关闭时所有生图请求都会被本地拒绝。 |
| `imageProvider` | enum：`seedream`、`nano-banana` | `"seedream"` | 选择绘画服务商。 |
| `seedreamModel` | string，≤80 字符 | `"doubao-seedream-5-0-flash-260915"` | Seedream 模型；留空时使用同一默认模型。 |
| `seedreamApiKey` | string（secret），≤512 字符 | `""` | Seedream API Key；留空时读取插件数据目录的 `ark-key.txt`。 |
| `seedreamApiBaseUrl` | string，≤200 字符 | `""` | Seedream 接口地址；留空使用火山方舟官方地址，可填 `http(s)` 地址。 |
| `nanoBananaModel` | string，≤80 字符 | `"gemini-3.1-flash-image"` | Nano Banana 模型；留空时使用同一默认模型。 |
| `nanoBananaApiKey` | string（secret），≤512 字符 | `""` | Nano Banana API Key；留空时读取插件数据目录的 `gemini-key.txt`。 |
| `nanoBananaBaseUrl` | string，≤200 字符 | `"https://generativelanguage.googleapis.com/v1beta"` | Google Generative Language API 根地址。 |
| `imageResolution` | enum：`1K`、`2K`、`4K` | `"2K"` | 生成分辨率；Seedream 支持三档，Nano Banana 按服务商规则使用。 |
| `imageAspectRatio` | enum：`1:1`、`4:3`、`3:4`、`16:9`、`9:16` | `"1:1"` | 生成图片宽高比。 |
| `virtualIdentityConsent` | string，≤320 字符 | `""` | 纯虚构角色云端参考的一次授权，格式为 `virtual-v1\|素材ID\|图片SHA256\|服务商ID\|一次密钥SHA256`；清空即撤销，仅支持默认官方地址。 |
| `subjectName` | string，≤40 字符 | `"主角"` | 作品标题中的主角称呼，不用于聊天触发。 |
| `primarySlot` | string，≤80 字符 | `"subject.primary.identity"` | 身份候选使用的 Vault 槽位标识。 |
| `vaultScopeId` | string，≤80 字符 | `"default-vault"` | 作品和素材所属的 Vault 作用域。 |
| `monthlyImageLimit` | string，0–999999999 | `"0"` | 手动绘画每月尝试上限；`0` 禁用，失败或超时也占一次尝试。 |

可直接复制的完整设置 JSON（保守默认值，API Key 留空）：

```json
{
  "diaryAutoDrawEnabled": false,
  "automaticMonthlyImageLimit": "0",
  "chatPictureEnabled": false,
  "chatPictureAutoEnabled": false,
  "chatPictureMonthlyLimit": "0",
  "chatPictureTargetId": "",
  "diaryAutoInspirationEnabled": false,
  "cloudEnabled": false,
  "imageProvider": "seedream",
  "seedreamModel": "doubao-seedream-5-0-flash-260915",
  "seedreamApiKey": "",
  "seedreamApiBaseUrl": "",
  "nanoBananaModel": "gemini-3.1-flash-image",
  "nanoBananaApiKey": "",
  "nanoBananaBaseUrl": "https://generativelanguage.googleapis.com/v1beta",
  "imageResolution": "2K",
  "imageAspectRatio": "1:1",
  "virtualIdentityConsent": "",
  "subjectName": "主角",
  "primarySlot": "subject.primary.identity",
  "vaultScopeId": "default-vault",
  "monthlyImageLimit": "0"
}
```

## 1. 安装并打开插件

1. 使用 **鲸鲸 4.3.0 或兼容版本**，先启动内核。
2. 打开 **插件市场**，找到「创意小相册（市场标准版）」并安装。拿到 ZIP 的话，也可以点「从本地安装」，直接选 ZIP，不需要解压。
3. 打开 **已安装 → 创意小相册**，阅读并确认插件权限，再启用。插件为 4 级，运行时拥有完整 Node 权限。只安装可信来源的包；云端绘画、日记灵感和聊天点画默认关闭。
4. 下面的 JSON 都填在**插件卡片的「手动运行」**里，点「运行一次」。不要发给微信里的机器人。

## 2. 先试一遍：导入 6 张示例图

不需要配置 Key 或连接微信。先手动运行：

```json
{"action":"starter.install","confirm":true}
```

返回 `ok: true`、`count: 6` 就导入成功。重复导入不会新增同一张图，不会替换角色母版，也不会上传。示例包括 Q 版三视图、正面立绘、服装、配件等；[素材署名与来源](ASSET-CREDITS.md)另列。

要查看素材列表，运行：

```json
{"action":"list"}
```

结果里有素材名称和 `assetId`。要找某张图在本机的位置，把下面的 ID 换成列表中的真实 ID。返回的 `localPath` 是校验过的本地图片路径，可以用资源管理器打开。

```json
{"action":"retrieve","assetId":"换成实际素材 ID"}
```

### 导入自己的衣服或场景图

把图放到**这个插件的数据目录**下的 `inbox` 文件夹，再用文件名导入。只填文件名或 `inbox` 内的相对路径，不填任意绝对路径。例：

```json
{"action":"import","path":"蓝色雨衣.png","category":"outfit","confirm":true,"activate":true}
```

场景图把 `category` 改成 `scene`。导入不等于允许把图片上传给绘画服务商，普通导入图默认只在本地使用。

## 3. 画第一张图

1. 进入插件**设置**，选 Seedream 或 Nano Banana，填该服务商的 API Key，不要把 Key 粘到聊天或手动运行框。
2. 打开「允许云端绘画」，把「每月生图上限」设为 **1** 先试一张。这是尝试次数，服务商失败或超时也可能计费，插件不会自动重试。
3. 保存设置，在「手动运行」里执行：

```json
{"action":"generate","prompt":"一只戴蓝色围巾的小狗站在雨后的街角，水彩插画，不要文字","confirm":true}
```

返回 `ok: true` 和作品的 `assetId` 表示已保存。要看大图，用上面的 `retrieve` 查路径。手动画图不会自动发到微信。

**想先想分镜、不急着画？** 可以先存草稿，再决定是否手动生图。以下操作不调用模型、不收费：

```json
{"action":"draft.create","kind":"drawing_request","title":"雨天回家","brief":"Orange 独自冒雨回家","scenes":["街角等红灯","到家门口收伞"],"confirm":true}
```

用 `{"action":"draft.list"}` 找草稿。需要改或删时，先用 `draft.get` 和草稿的 `id` 查看当前 `revision`；`draft.update` 带齐新内容、`id`、`revision` 和 `confirm:true`，`draft.delete` 带后三项。

## 4. 可选：让 Orange 从日记找灵感

1. 确认鲸鲸已经生成过一篇可供创作的日记。**你不用自己写日记，也不用加标记。** 开启后，日记的有限正文会交给当前宿主文字模型，可能走云端；不想让模型读取日记，就保持关闭。
2. 在插件设置里打开「允许从最新日记自动寻找灵感」，并授权日记读取和文字模型。只开这一项，有灵感时只保存草稿。
3. 想让它自行生图，再打开「日记有灵感时自动生图并保存」，按第 3 节配置绘画服务，并把「自主创作每月尝试上限」设为 **1** 先试。它与手动画图的额度分开。
4. 想现在试，不用等晚上。在「手动运行」执行：

```json
{"action":"inspiration.check","confirm":true}
```

- `artwork_saved`：已画好并存本地，结果含 `assetId`，不会主动发微信。
- `drafted_only`：草稿已存；查看返回的 `generationCode`（例如缺 Key 或自主额度为 0）。
- `no_inspiration`：模型觉得这篇日记没有值得画的画面；不生图。
- `already_checked`：当天已检查，不代表已经生图。先查看 `draft.list` 或素材列表，不要重复点。

## 5. 首次设置后，在微信里直接点画

1. 开启鲸鲸的 **微信桥接**和**表情包功能**，并完成第 3 节的绘画服务商设置。
2. 在插件设置里打开「接收固定微信私聊的点画请求」，填写唯一联系人的稳定 ID（`wxid_…`，不是昵称），再打开「自动处理这个私聊的点画指令」。把「微信自动点画每月尝试上限」设为 **1** 先试。要批准图片发送与任务查询权限；这个额度和人工、日记自主额度独立。
3. 从该联系人私聊发送 **画图：一把橙色雨伞**。不用再回启动器确认。原版桥接发送时仍要求目标微信会话在电脑端前台并通过校验；插件不会替你切换到别的窗口。
4. 没收到图时才回启动器查 `{"action":"chat.picture.list"}`，再用 `chat.picture.status` 加待办 ID 查状态。`queued` 是已排队，`done` 且 `confirmed: true` 才是宿主确认送达。不确定时先看微信，插件不会自动补发。超过 4 MiB 的图保留在图库，不自动重画。

**这个开关默认关闭。** 自动模式只接收固定私聊的新「画图：」指令，群聊、其他会话、旧待办及过期消息不自动执行。它只依据原版事件所带的会话标识，不是强身份核验；消息不能更改收件人。不会给这条自动链带入日记、私人记忆或母版。用不用自动模式是你的选择：不开自动时，同一个待办列表仍可由你用 `chat.picture.approve`、待办 ID、固定 `targetId` 和 `confirm:true` 逐单确认。

## 6. 记下喜欢的画法

一张画完成后，如果你喜欢它的光线或构图，可以给作品留一条反馈。先用 `get` 查看作品的 `assetId`、`currentVersionId` 和 `sha256`，再把实际值填进去：

```json
{"action":"feedback.add","assetId":"实际作品 ID","versionId":"实际版本","sha256":"实际图片 SHA-256","trait":"柔光","vote":"keep","confirm":true}
```

`vote` 可用 `keep`（保留）或 `avoid`（下次避免）。`{"action":"feedback.profile"}` 查看本地统计；同向反馈至少来自三件不同作品，才记为反复出现的偏好信号。它不会自动修改后续画图提示词。

### 关于定制版

定制版已实现自动拆分镜、计划版本与按镜生成、多图创作 QA，以及聊天灵感和授权分享等能力。它们依赖定制宿主的可信会话、媒体或记忆等接口，未随这个市场 ZIP 一起发布。市场版按上面的步骤即可使用，不必为基础功能另外装定制宿主。

## 故障处理与限制

- 未配置 Key、`cloudEnabled` 未开启或对应月额度为 `0` 时，生成会返回明确的 `code`，不会自动重试或继续调用服务商。
- `inspiration.check` 每天最多成功检查一次；`already_checked` 不代表已经生图，`drafted_only` 表示只保存了草稿。日记正文不适合交给模型时请关闭 `diaryAutoInspirationEnabled`。
- 自动点画只处理固定私聊、固定发件人且 5 分钟内到达的新待办；群聊、其他会话、旧待办和过期消息不会自动执行，回执未知或失败时不会自动补发。
- 原版表情包队列最多发送 4 MiB 的图片；更大的作品保留在本地图库，不自动压缩或重画。
- 宿主未提供日记、文字模型、微信桥接或表情包功能时，对应动作会返回错误或跳过；本地素材、草稿和手动绘画仍可使用。
