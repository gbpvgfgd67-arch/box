# 友邦友享每日打卡插件（QuantumultX + BoxJS）

自动完成友邦友享微信小程序「了不起的好习惯」活动的**每日打卡**（每天 +20 友星）。

## 能否长期有效？（核心问题回答）

**可以，不依赖微信 code 的时效。** 抓包分析结论：

| 凭据 | 说明 | 时效 |
|------|------|------|
| stoken | 请求头里的 JWT 登录态 | 实测签发 7 天后仍在用且服务端接受（抓包里 11-30 签发、12-07 打卡成功），JWT 本身无过期字段，属于长效会话 |
| ltoken | 请求头里的长效令牌 | 名字即 Long Token，比 stoken 更长效，失效前 stoken 一直可用 |
| code | dayPunch 请求体里的字段 | **服务端只校验非空，不校验时效**。抓包里同一个 code 先被登录接口消费过一次，随后打卡仍成功——旧 code 可长期复用（已实测验证） |

唯一要做的事：**抓包一次，把 5 个值填进 BoxJS**。之后每天定时自动打卡，不需要再碰微信。

token 万一哪天被服务端吊销（如改密码、长时间不用），脚本会推送"凭据失效"，重新抓一次包更新即可。

## 抓包方法（一次性）

1. QuantumultX 开启 MITM（或用你习惯的抓包工具），过滤域名 `oeapi.aia.com.cn`
2. 打开微信 → 友邦友享小程序 → 进入「了不起的好习惯」活动页并点一次"今日打卡"
3. 在抓包记录里找 `POST https://oeapi.aia.com.cn/oap/oap-wellness-activity/punched/dayPunch` 这条请求，从中取：
   - 请求头：`stoken`（eyJ 开头整串）、`ltoken`、`oneId`、`deviceId`（oae 开头）
   - 请求体：`{"content":"..."}` 里看不到，但小程序会把原始参数打到自己的埋点日志；如果你能抓到日志域名（aia-oap.cn-shanghai-finance-1.log.aliyuncs.com）的请求，搜 `dayPunch` 附近的 `originData`，里面有 `"code":"xxxx"` 的原值

   > 也可以用本目录附带的思路：code 就是小程序 wx.login 的值，抓包时任意一条 getWxUserInfoByCode 请求体里的 code 与 dayPunch 用的是同一个值，直接复制它。

## 安装

### 1. 放置脚本
把 `ybxq_sign.js` 放到 QuantumultX 能访问的位置：
- 本地：QX「脚本」→ 添加本地脚本文件；或
- 远程：把文件放到你能访问的网链（GitHub raw / gist 等），记下 URL

### 2. 配置 BoxJS
- BoxJS → 订阅 → 添加 → 粘贴 `ybxq.boxjs.json` 的内容（或托管后填 URL）
- 打开「友邦友享」面板，填入 5 个必填值
- 脚本会自动把每次结果写进「最近一次签到结果」，BoxJS 里可直接看

没有 BoxJS 也可以直接在 QX「其它设置 → 偏好」里写入同名键：`@ybxq.stoken` 等。

### 3. QuantumultX 定时任务
QX 编辑配置，加入：

```
[tasks_local]
0 9 * * * ybxq_sign_task

[task_local]
# 具体写法按你的 QX 版本：cron + 脚本地址（远程 URL 或本地映射），tag 随意
0 9 * * * https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_sign.js, tag=友邦友享打卡, enabled=true
```

每天 9 点自动打卡并推送结果通知。

### 3.5 自动抓取凭证（推荐）

不想手工翻抓包记录，就加这条 rewrite，进小程序时自动把 `stoken / ltoken / oneId / deviceId` 写进偏好：

```
[rewrite_local]
^https?:\/\/oeapi\.aia\.com\.cn\/ url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_capture.js

[mitm]
hostname = oeapi.aia.com.cn
```

- 只读请求头，不修改、不拦截任何请求
- 四项值有变化时才弹通知，不会每次请求都刷屏
- 请求体是 AES 加密的，`code` 抓不到，仍需手工填一次（服务端不校验时效）
- 抓完去 BoxJS 的「友邦友享」面板看一眼，四项已自动填好即可运行

### 4. 一键手动签到（可选）
加一条 rewrite，之后在 Safari 打开 `http://ybxq.sign.local/sign` 即触发：

```
[rewrite_local]
^https?:\/\/ybxq\.sign\.local url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_sign.js

[mitm]
hostname= ybxq.sign.local
```

> 注意：http 域名需要 MITM 生效；也可在 BoxJS 面板点开数据查看上次结果，无需手动触发。

## 工作原理（供参考）

1. **读取配置**：从 BoxJS/偏好读取 stoken/ltoken/oneId/deviceId/code
2. **查询任务**：`POST /oap/oap-wellness-activity/taskInfo/getAlreadyOpenActivityTaskInfoPage`，自动拿到 activityRecordId / activityTaskRecordId / 今日是否已打卡
3. **打卡**：`POST /oap/oap-wellness-activity/punched/dayPunch`，返回 +20 友星；若已打卡会返回 `E110099 请勿重复打卡`（脚本视为成功跳过）
4. **查余额**：`POST /oap/oap-wellness-present/star/queryStarCount`，推送友星余额和过期提醒

所有请求与小程序逐字节一致：
- 请求体 AES-256-CBC-PKCS7 加密（key=32位 IKEY、iv=16位 IV，均为每次随机生成）
- `signatureKey` 头 = RSA-2048 PKCS#1 v1.5 加密的 `{"IV":...,"IKEY":...}`（公钥取自小程序前端 JS）
- 其余头（timestamp / X-Ca-Nonce / requestNo / APPCODE 等）完全复刻小程序格式
- 以上加密均为纯 JS 实现（MD5/AES/RSA-BigInt），QX 无需任何额外模块，需 iOS 12+（BigInt）

已做验证：
- 加密管线经独立 Python 实现（RSA 私钥解密 + AES 解密）确认与服务端可解密等价
- 用真实凭据实测：任务查询/余额查询成功；dayPunch 在"今日已打卡"状态下正确返回业务错误（证明加密、签名、鉴权、参数全部被服务端接受），未产生重复打卡副作用

## 多账号

BoxJS「多账号」填 JSON 数组即可，脚本会逐个打卡：

```json
[
  {"stoken":"eyJ...","ltoken":"fac...","oneId":"2022...","deviceId":"oae...","code":"0a1..."},
  {"stoken":"eyJ...","ltoken":"fac...","oneId":"2022...","deviceId":"oae...","code":"0a1..."}
]
```

每个账号的 code 用各自抓包里的值（code 与账号绑定）。

## 常见问题

| 现象 | 处理 |
|------|------|
| 推送"凭据失效" | stoken/ltoken 被服务端吊销，重新抓包更新这四项+code |
| `E110003 入参异常` | code 没填或为空，填入抓包的 code 原值 |
| `E110099 请勿重复打卡` | 今天已经打过（手动或脚本重复触发），无需处理 |
| "未找到进行中的打卡任务" | 先去小程序创建一个好习惯任务；若已创建仍提示，把抓包里的 activityTaskRecordId 手动填入 BoxJS |
| 环境缺 BigInt | iOS 系统太旧，升级到 iOS 12 以上 |
