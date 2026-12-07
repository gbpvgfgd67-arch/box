# BoxJS / Quantumult X 插件合集

| 插件 | 说明 | BoxJS 订阅 |
| --- | --- | --- |
| 北京环球一键签到 | 环球度假区互动福利站每日签到（Token 版，不走 code） | `https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_boxjs.json` |
| 友邦友享每日打卡 | 「了不起的好习惯」每日打卡领友星（长效凭据版） | `https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq.boxjs.json` |

目录：

- `ubr_signin.js` / `ubr_boxjs.json` / `ubr_signin.conf`：北京环球签到
- `ybxq/`：友邦友享打卡（脚本、订阅、配置说明）

---

## 一、北京环球一键签到（Quantumult X + BoxJS）

基于小程序抓包适配的 **Token 版**签到插件：不调用 `wx.login code`，不依赖 `wx_server`，不依赖 CryptoJS。

### BoxJS 订阅地址

```text
https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_boxjs.json
```

添加后出现「北京环球一键签到」，含 **⚡ 一键签到** 按钮。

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

### BoxJS 订阅地址

```text
https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq.boxjs.json
```

### Quantumult X 配置

```text
[task_local]
0 9 * * * https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_sign.js, tag=友邦友享打卡, enabled=true
```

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
