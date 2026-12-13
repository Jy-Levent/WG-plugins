# 创意小相册（市场标准版）

这是鲸鲸插件的**市场标准版**，面向 `whale-plugin/1` level 4 官方插件协议，只使用官方公开能力：

- `tool.run@1`：仅在插件卡片的「手动运行」入口由用户显式调用；
- `settingsSchema`：用户在插件设置页填写的模型与额度参数；
- 插件数据目录（官方 Worker 的 cwd）：素材库与用量状态。

## 能做什么

| 操作 | 说明 |
|---|---|
| `status` | 查看素材库、云端开关、生图额度和未完成的身份候选 |
| `import` | 从插件数据目录 `inbox/` 导入一张自有素材（需显式 `confirm: true`）；`inbox/` 不能是链接/junction，内部也不允许链接跳转 |
| `list` / `get` | 列出或查看素材元数据 |
| `retrieve` | 校验哈希后返回元数据与本地路径；小图可用 `includeData: true` 内联，大图只给本地路径，避免超过宿主 512 KiB 工具输出上限 |
| `verify` | 只读完整性校验，不自动修复 |
| `generate` | 在云端开关打开、额度未用完、用户显式确认后手动生成一张图；可把**本插件生成过**的作品作为本地修复参考。额度在请求发出前按“尝试次数”持久化，超时/失败也计一次，成功落盘另记 `completed` |
| `identity.status` / `identity.propose` | 查看身份槽位、把完整素材登记为「待批准」候选 |
| `identity.approve` | 官方协议不提供宿主验证的操作者身份，市场版**不会**假装能批准 |

## 官方契约里做不到的（市场版明确不支持）

- 聊天消息触发（没有 onMessage，也没有 album 调用名）；
- 生成图自动发到聊天（没有发送/授权送达 provider）；
- 宿主验证的身份批准（`trustedParentActor` 不存在于官方 `tool.run@1` context）；
- 自动创建素材、从任意宿主媒体库导入、云端视觉分析；
- 把用户导入的照片当作云端生图参考：Vault 要求宿主签发的家长授权，官方 `tool.run@1` 没有签发接口，市场版不会伪造授权。

增强版（私人部署）继续使用宿主私有 album/identity/发送能力，与本包无关。

## 设置

默认关闭云端。填 API Key（也可放 `ark-key.txt` / `gemini-key.txt` 到插件数据目录）后，仍需
在设置中打开「允许云端生成」才会发起请求；所有生成都要在工具参数里再次 `confirm: true`。

## 安装

把 `orange-album-market-<version>.zip` 交给鲸鲸的插件安装入口即可。插件只读写自己的数据目录。
## 一次性虚构角色参考（MR-B2.1 候选）

仅适用于自有或获许可上传的纯虚构角色插画。禁止真人、亲友、含真人原型的设定。管理员须在本机核对原图及授权范围，插件无法验证版权或自动鉴别人脸。请勿把密钥交给聊天、代理或第三方页面。

1. 将图放入插件数据 inbox，调用 {"action":"import","path":"sheet.png","confirm":true,"category":"art_style","visualForm":"anime","virtualSheet":true,"activate":true}。可选 illustration。记录返回的 assetId、sha256，与本地 Get-FileHash SHA256 小写值核对。重复导入不会重写旧记录。
2. 在可信本机终端运行下方命令。第一行输出是一次密钥，第二行是摘要。
```
node -e "const c=require('crypto'),k=c.randomBytes(32).toString('hex');console.log(k);console.log(c.createHash('sha256').update(k).digest('hex'))"
```
3. 在启动器设置 virtualIdentityConsent 填入 virtual-v1|素材ID|图片SHA256|服务商ID|一次密钥摘要 。替换字段，不留空格。服务商仅 seedream 或 nano-banana，使用默认官方地址。另需开启 cloudEnabled、配置相应 API Key 和非零尝试额度。清空授权并保存可阻止后续调用，无法追回在途请求。
4. 仅在本机手动工具调用 {"action":"generate","confirm":true,"useVirtualIdentity":true,"referenceAssetId":"素材ID","virtualKey":"一次密钥","prompt":"林间散步"}。本次选择不修改永久母版。密钥在预留额度之前消耗，失败也请换新，不自动重试。用完清空授权。此设置不控制原有无参考文生图或生成作品修复。

## 随包的 6 张示例（0.11.2，需手动导入）

在市场版工具中执行 {"action":"starter.install","confirm":true}，把已授权的六张示例一次性导入本地图库：Q 版三视图、3D 多视角、Q 版正面立绘、女仆服、头饰配件和毛绒玩偶。可用 status 查询单张 id，再按 id 导入。已有的三视图按原图哈希识别，不重复入库。

只有 Q 版三视图可按上一节提交一次性虚构角色参考授权；另外五张是补充参考，不会自动上传。全部不替换主母版，不开启云端、聊天或主动创作。详细来源与 SHA-256 见同目录 [ASSET-CREDITS.md](ASSET-CREDITS.md)；素材权利与插件代码许可证分开。

## 本机设置示例与试装范围

默认本地模式：{"cloudEnabled":false,"monthlyImageLimit":"0","imageProvider":"seedream","virtualIdentityConsent":""}。
cloudEnabled 是布尔开关；monthlyImageLimit 是非负整数字符串，0 禁止生图；服务商可选 seedream 或 nano-banana。其他设置的取值和长度见 plugin.json 的 settingsSchema。不要将 API Key 或一次密钥发给聊天或提交到仓库。

WhaleGirl 4.3.0 实际启动器：从本地安装同一 ZIP → 启用 → 手动运行 {"action":"starter.install","confirm":true} → 六张示例入库。重启复导后图片 SHA-256、六个资产 ID 和十二个身份槽均不变。未测试真实服务商绘画或微信发送。