# BoxJS / Quantumult X 插件合集

**统一订阅地址（两个插件都已包含，只需添加一次）**

```text
https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/boxjs.json
```

添加后 BoxJS 会同时出现两个面板：**北京环球一键签到**、**友邦友享**。

| 插件 | 说明 | 凭证方式 |
| --- | --- | --- |
| 北京环球一键签到 | 环球度假区互动福利站每日签到 | 自动抓取 Token，不调用 wx code |
| 友邦友享每日打卡 | 「了不起的好习惯」每日打卡领友星 | 手填 stoken / ltoken 等长效凭据 |

目录：

- `boxjs.json`：统一订阅（推荐，含两个插件）
- `ubr_signin.js` / `ubr_boxjs.json` / `ubr_signin.conf`：北京环球签到
- `ybxq/`：友邦友享打卡（脚本、单插件订阅、配置说明）
- `ubr_boxjs.json`、`ybxq/ybxq.boxjs.json` 为各自的单插件订阅，保留仅作兼容，日常用统一订阅即可

---

## 一、北京环球一键签到（Quantumult X + BoxJS）

基于小程序抓包适配的 **Token 版**签到插件：不调用 `wx.login code`，不依赖 `wx_server`，不依赖 CryptoJS。

### BoxJS 面板

统一订阅已包含，打开「北京环球一键签到」即可，含 **⚡ 一键签到** 按钮。

### Quantumult X 配置

```text
[rewrite_local]
^https:\/\/bmp\.app\.universalbeijingresort\.com\/2026_ubr_yunyingqiu\/ubr\/user\/(?:login|wechatLogin) url script-response-body https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_signin.js
^https:\/\/bmp\.app\.universalbeijingresort\.com\/2026_ubr_yunyingqiu\/business\/ url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_signin.js

[task_local]
0 9 * * * https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_signin.js, tag=北京环球每日签到, enabled=true

[mitm]
hostname = bmp.app.universalbeijingresort.com
```

如已有 `hostname`，只追加 `bmp.app.universalbeijingresort.com`，不要覆盖原有域名。

### 使用步骤

1. 开启 QX 的重写、脚本、MITM，并安装信任证书。
2. 打开微信小程序「北京环球度假区互动福利站」，进入签到页，插件自动保存 Token 与 userId。
3. 到 BoxJS 点击「⚡ 一键签到」，或等每日 09:00 定时任务。

Token 失效后重新进入小程序签到页即可自动更新。

说明：仅完成每日签到，不自动抽奖；奖池默认 `off`，仅在服务端要求时按 BoxJS 配置生效（`ticket1` / `ticket2` / `hotel`）。只持久化 Token、userId 和必要设置。

---

## 二、友邦友享每日打卡

自动完成友邦友享微信小程序「了不起的好习惯」每日打卡（每天 +20 友星）。

特点：不调用微信 code 换登录态，直接使用抓包得到的 `stoken` / `ltoken` 长效凭据；请求体 AES-256-CBC 加密 + RSA 签名头，纯 JS 实现，QX 无需额外模块（需 iOS 12+）。

### BoxJS 面板

统一订阅已包含，打开「友邦友享」面板填写凭证即可。

### Quantumult X 配置

```text
[task_local]
0 9 * * * https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_sign.js, tag=友邦友享打卡, enabled=true
```

### 自动抓取凭证（推荐）

```text
[rewrite_local]
^https?:\/\/oeapi\.aia\.com\.cn\/ url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_capture.js

[mitm]
hostname = oeapi.aia.com.cn
```

进小程序后自动写入 `stoken / ltoken / oneId / deviceId`，四项有变化才会弹通知。请求体 AES 加密，`code` 抓不到，需手工填一次。

### 需要填写

BoxJS 打开「友邦友享」面板，填 5 项：`stoken`、`ltoken`、`oneId`、`deviceId`、`code`（均可从 `oeapi.aia.com.cn` 抓包获得）。多账号填 JSON 数组即可。

详细抓包与排错说明见 [`ybxq/README-配置说明.md`](ybxq/README-配置说明.md)。

### 一键手动触发（可选）

```text
[rewrite_local]
^https?:\/\/ybxq\.sign\.local url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_sign.js

[mitm]
hostname = ybxq.sign.local
```

在浏览器打开 `http://ybxq.sign.local/sign` 即触发一次打卡。
