# 北京环球一键签到（Quantumult X + BoxJS）

基于小程序抓包适配的 **Token 版**签到插件：不调用 `wx.login code`，不依赖 `wx_server`，不依赖 CryptoJS。

## 文件

| 文件 | 用途 |
| --- | --- |
| `ubr_signin.js` | 插件源码（内置 SHA-256 / HMAC-SHA1 / Base64） |
| `ubr_signin.conf` | QX 重写、定时任务、MITM 配置片段 |
| `ubr_boxjs.json` | BoxJS 应用订阅 |

## BoxJS 订阅地址

```text
https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ubr_boxjs.json
```

添加后出现「北京环球一键签到」，含 **⚡ 一键签到** 按钮。

## Quantumult X 配置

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

## 使用步骤

1. 开启 QX 的重写、脚本、MITM，并安装信任证书。
2. 打开微信小程序「北京环球度假区互动福利站」，进入签到页，插件自动保存 Token 与 userId。
3. 到 BoxJS 点击「⚡ 一键签到」，或等每日 09:00 定时任务。

Token 失效后重新进入小程序签到页即可自动更新。

## 说明

- 仅完成每日签到，不自动抽奖。
- 奖池默认 `off`，仅在服务端要求时按 BoxJS 配置生效（`ticket1` / `ticket2` / `hotel`）。
- 只持久化 Token、userId 和必要设置，不保存姓名、手机号、身份证等字段。
