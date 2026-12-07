/**
 * 友邦友享(微信小程序) 每日打卡脚本 for QuantumultX / BoxJS
 *
 * 功能：自动完成「了不起的好习惯」活动每日打卡(签到)，领取友星奖励。
 * 特点：不调用微信 code 换取登录态，直接使用抓包获得的 stoken/ltoken 长效凭据，
 *       有效期长（实测 stoken 签发 7 天后仍有效；ltoken 为长效令牌）。
 *       签到请求与小程序完全一致：AES-256-CBC 加密 body + RSA 签名头，纯 JS 实现，无需额外模块。
 *
 * 配置（BoxJS 添加订阅后填写，或直接在 QX 中写入同名偏好键）：
 *   @ybxq.stoken   必填  抓包请求头里的 stoken
 *   @ybxq.ltoken   必填  抓包请求头里的 ltoken
 *   @ybxq.oneId    必填  抓包请求头里的 oneId
 *   @ybxq.deviceId 必填  抓包请求头里的 deviceId
 *   @ybxq.code     选填  抓包 dayPunch 请求体里 code 字段原值（服务端不校验时效，留空一般也可）
 *   @ybxq.activityCode          选填  活动 code，默认 HD_flag
 *   @ybxq.activityRecordId      选填  活动 recordId，默认 3422debe3b4d45f7bf35c7e08f7f93be
 *   @ybxq.activityTaskRecordId  选填  个人任务 id，留空脚本会自动从接口发现
 *   @ybxq.accounts 选填  多账号 JSON 数组 [{stoken,ltoken,oneId,deviceId,code}, ...]
 *   @ybxq.lastResult              脚本自动写入最近一次签到结果
 *
 * QX 配置示例（[task_local] 每日 9 点自动签到）：
 *   [task_local]
 *   0 9 * * * ybxq_sign_task
 *   并在本地脚本映射中把 ybxq_sign_task 指向本文件。
 *
 * 一键手动签到（可选）：添加 rewrite，浏览器打开 http://ybxq.sign.local/sign 即触发：
 *   [rewrite_local]
 *   ^https?:\/\/ybxq\.sign\.local url script-request-header ybxq_sign.js
 *   [mitm]
 *   hostname= ybxq.sign.local
 *
 * 响应均为明文 JSON（服务端仅加密上行），脚本直接解析。
 */

'use strict';

/* ============================ 0. RSA 公钥（来自小程序前端 JS，硬编码） ============================ */
var YBXQ_RSA_PUBLIC_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjh+L6dj4leOWq+AxbLwAhkcb6b6mnyjMnbgkUWewkSpx9FtKF5kSo7Mk3Xv/12eSDisRV60aw1pT1eDxR2R/MFYdIgMr67WV3mg4u3fTKLpgTe+4CtiYtfzons7eQQmiDCDf1jPW8WjC8UNgbVcEEBxXWrI6c9TysKtyeKFQ3uAQJJZyzyW1SUaV4slE1BmYiEUJZIhDNsbFMhr3dYZdN6QvD1KuVhrkjTZy9UWG/CxpWUqhX4J6Z19U30Gkt80g4EK3yw36igHqlHbxliEtk35/wV7AKg0XVo7zEeMCY2SCK0+lSlMloMJkMVsif/3OLyvcwQLBr/wkfIcQpaMCuwIDAQAB';

var YBXQ_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49(0x18004f31) NetType/WIFI Language/zh_CN';
var YBXQ_REFERER = 'https://servicewechat.com/wx1e18bcbb7f9c93b6/213/page-frame.html';
var YBXQ_APPCODE = 'APPCODE 7716d26db4db411ebcb45a4266723e43';
var YBXQ_HOST = 'https://oeapi.aia.com.cn';

/* ============================ 1. 基础工具：UTF-8 / Base64 / 随机 ============================ */

function utf8Bytes(str) {
  var out = [];
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
      var c2 = str.charCodeAt(++i);
      var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      out.push(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)
      );
    } else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}

var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64encode(bytes) {
  var out = '';
  var i;
  for (i = 0; i + 2 < bytes.length; i += 3) {
    var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63] + B64_CHARS[(n >> 6) & 63] + B64_CHARS[n & 63];
  }
  var rest = bytes.length - i;
  if (rest === 1) {
    var n1 = bytes[i] << 16;
    out += B64_CHARS[(n1 >> 18) & 63] + B64_CHARS[(n1 >> 12) & 63] + '==';
  } else if (rest === 2) {
    var n2 = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64_CHARS[(n2 >> 18) & 63] + B64_CHARS[(n2 >> 12) & 63] + B64_CHARS[(n2 >> 6) & 63] + '=';
  }
  return out;
}

function b64decode(str) {
  var clean = String(str).replace(/[^A-Za-z0-9+/]/g, '');
  var len = clean.length;
  var bytes = [];
  var i;
  for (i = 0; i + 3 < len; i += 4) {
    var n =
      (B64_CHARS.indexOf(clean[i]) << 18) |
      (B64_CHARS.indexOf(clean[i + 1]) << 12) |
      (B64_CHARS.indexOf(clean[i + 2]) << 6) |
      B64_CHARS.indexOf(clean[i + 3]);
    bytes.push((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  var rest = len - i;
  if (rest === 2) {
    var n2 = (B64_CHARS.indexOf(clean[i]) << 18) | (B64_CHARS.indexOf(clean[i + 1]) << 12);
    bytes.push((n2 >> 16) & 255);
  } else if (rest === 3) {
    var n3 =
      (B64_CHARS.indexOf(clean[i]) << 18) |
      (B64_CHARS.indexOf(clean[i + 1]) << 12) |
      (B64_CHARS.indexOf(clean[i + 2]) << 6);
    bytes.push((n3 >> 16) & 255, (n3 >> 8) & 255);
  }
  return bytes;
}

function randomAlnum(n, charset) {
  var cs = charset || '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  var s = '';
  for (var i = 0; i < n; i++) s += cs[Math.floor(Math.random() * cs.length)];
  return s;
}

/** X-Ca-Nonce：与小程序 guid() 一致 —— "u" + 31 位随机 */
function genNonce() {
  return 'u' + randomAlnum(31);
}

/** requestNo：与小程序 Ki() 一致 —— 36 位 uuid4（纯 hex、无连字符） */
function genRequestNo() {
  var hex = '0123456789abcdef';
  var t = [];
  for (var i = 0; i < 36; i++) t.push(hex[Math.floor(Math.random() * 16)]);
  t[14] = '4';
  t[19] = hex[(3 & hex.indexOf(t[19])) | 8];
  return t.join('');
}

/* ============================ 2. MD5（纯 JS 实现） ============================ */

function md5cycle(x, k) {
  var a = x[0], b = x[1], c = x[2], d = x[3];

  a = ff(a, b, c, d, k[0], 7, -680876936);
  d = ff(d, a, b, c, k[1], 12, -389564586);
  c = ff(c, d, a, b, k[2], 17, 606105819);
  b = ff(b, c, d, a, k[3], 22, -1044525330);
  a = ff(a, b, c, d, k[4], 7, -176418897);
  d = ff(d, a, b, c, k[5], 12, 1200080426);
  c = ff(c, d, a, b, k[6], 17, -1473231341);
  b = ff(b, c, d, a, k[7], 22, -45705983);
  a = ff(a, b, c, d, k[8], 7, 1770035416);
  d = ff(d, a, b, c, k[9], 12, -1958414417);
  c = ff(c, d, a, b, k[10], 17, -42063);
  b = ff(b, c, d, a, k[11], 22, -1990404162);
  a = ff(a, b, c, d, k[12], 7, 1804603682);
  d = ff(d, a, b, c, k[13], 12, -40341101);
  c = ff(c, d, a, b, k[14], 17, -1502002290);
  b = ff(b, c, d, a, k[15], 22, 1236535329);

  a = gg(a, b, c, d, k[1], 5, -165796510);
  d = gg(d, a, b, c, k[6], 9, -1069501632);
  c = gg(c, d, a, b, k[11], 14, 643717713);
  b = gg(b, c, d, a, k[0], 20, -373897302);
  a = gg(a, b, c, d, k[5], 5, -701558691);
  d = gg(d, a, b, c, k[10], 9, 38016083);
  c = gg(c, d, a, b, k[15], 14, -660478335);
  b = gg(b, c, d, a, k[4], 20, -405537848);
  a = gg(a, b, c, d, k[9], 5, 568446438);
  d = gg(d, a, b, c, k[14], 9, -1019803690);
  c = gg(c, d, a, b, k[3], 14, -187363961);
  b = gg(b, c, d, a, k[8], 20, 1163531501);
  a = gg(a, b, c, d, k[13], 5, -1444681467);
  d = gg(d, a, b, c, k[2], 9, -51403784);
  c = gg(c, d, a, b, k[7], 14, 1735328473);
  b = gg(b, c, d, a, k[12], 20, -1926607734);

  a = hh(a, b, c, d, k[5], 4, -378558);
  d = hh(d, a, b, c, k[8], 11, -2022574463);
  c = hh(c, d, a, b, k[11], 16, 1839030562);
  b = hh(b, c, d, a, k[14], 23, -35309556);
  a = hh(a, b, c, d, k[1], 4, -1530992060);
  d = hh(d, a, b, c, k[4], 11, 1272893353);
  c = hh(c, d, a, b, k[7], 16, -155497632);
  b = hh(b, c, d, a, k[10], 23, -1094730640);
  a = hh(a, b, c, d, k[13], 4, 681279174);
  d = hh(d, a, b, c, k[0], 11, -358537222);
  c = hh(c, d, a, b, k[3], 16, -722521979);
  b = hh(b, c, d, a, k[6], 23, 76029189);
  a = hh(a, b, c, d, k[9], 4, -640364487);
  d = hh(d, a, b, c, k[12], 11, -421815835);
  c = hh(c, d, a, b, k[15], 16, 530742520);
  b = hh(b, c, d, a, k[2], 23, -995338651);

  a = ii(a, b, c, d, k[0], 6, -198630844);
  d = ii(d, a, b, c, k[7], 10, 1126891415);
  c = ii(c, d, a, b, k[14], 15, -1416354905);
  b = ii(b, c, d, a, k[5], 21, -57434055);
  a = ii(a, b, c, d, k[12], 6, 1700485571);
  d = ii(d, a, b, c, k[3], 10, -1894986606);
  c = ii(c, d, a, b, k[10], 15, -1051523);
  b = ii(b, c, d, a, k[1], 21, -2054922799);
  a = ii(a, b, c, d, k[8], 6, 1873313359);
  d = ii(d, a, b, c, k[15], 10, -30611744);
  c = ii(c, d, a, b, k[6], 15, -1560198380);
  b = ii(b, c, d, a, k[13], 21, 1309151649);
  a = ii(a, b, c, d, k[4], 6, -145523070);
  d = ii(d, a, b, c, k[11], 10, -1120210379);
  c = ii(c, d, a, b, k[2], 15, 718787259);
  b = ii(b, c, d, a, k[9], 21, -343485551);

  x[0] = (x[0] + a) | 0;
  x[1] = (x[1] + b) | 0;
  x[2] = (x[2] + c) | 0;
  x[3] = (x[3] + d) | 0;
}

function cmn(q, a, b, x, s, t) {
  a = (((a + q) | 0) + ((x + t) | 0)) | 0;
  return (((a << s) | (a >>> (32 - s))) + b) | 0;
}
function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }

function md5blk(bytes) {
  var blks = [];
  for (var i = 0; i < 16; i++) {
    var j = i * 4;
    blks[i] =
      bytes[j] + (bytes[j + 1] << 8) + (bytes[j + 2] << 16) + (bytes[j + 3] << 24);
  }
  return blks;
}

function md5hex(input) {
  var bytes = typeof input === 'string' ? utf8Bytes(input) : input;
  var state = [1732584193, -271733879, -1732584194, 271733878];
  var i;
  for (i = 64; i <= bytes.length; i += 64) {
    md5cycle(state, md5blk(bytes.slice(i - 64, i)));
  }
  // 剩余尾部：打包为 16 个小端 32 位字（与经典实现一致）
  var tail = bytes.slice(i - 64);
  var words = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (i = 0; i < tail.length; i++) {
    words[i >> 2] |= tail[i] << ((i % 4) << 3);
  }
  words[i >> 2] |= 0x80 << ((i % 4) << 3);
  if (i > 55) {
    md5cycle(state, words);
    for (i = 0; i < 16; i++) words[i] = 0;
    i = 0;
  }
  words[14] = (bytes.length * 8) & 0xffffffff;
  words[15] = Math.floor((bytes.length * 8) / 0x100000000);
  md5cycle(state, words);

  var hexc = '0123456789abcdef';
  var out = '';
  for (i = 0; i < 4; i++) {
    var n = state[i];
    for (var j = 0; j < 4; j++) {
      var b = (n >> (j * 8)) & 255;
      out += hexc[(b >> 4) & 15] + hexc[b & 15];
    }
  }
  return out;
}

/* ============================ 3. AES-256-CBC + PKCS7（纯 JS 实现） ============================ */

var AES_SBOX = new Uint8Array(256);
var AES_ISBOX = new Uint8Array(256);
var AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

(function aesBuildTables() {
  function xtime(a) {
    return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
  }
  var exp = new Array(255);
  var log = new Array(256);
  var x = 1;
  for (var i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x = (x ^ xtime(x)) & 0xff; // 乘以生成元 3
  }
  function ginv(a) {
    return a === 0 ? 0 : exp[(255 - log[a]) % 255];
  }
  for (var j = 0; j < 256; j++) {
    var b = ginv(j);
    var s = b;
    for (var r = 0; r < 4; r++) {
      b = ((b << 1) | (b >>> 7)) & 0xff;
      s ^= b;
    }
    s ^= 0x63;
    AES_SBOX[j] = s & 0xff;
    AES_ISBOX[s & 0xff] = j;
  }
})();

function aesKeyExpansion256(keyBytes) {
  var W = new Uint8Array(240); // 14 轮 × 16 + 16
  W.set(keyBytes.slice(0, 32));
  for (var i = 32; i < 240; i += 4) {
    var t0 = W[i - 4], t1 = W[i - 3], t2 = W[i - 2], t3 = W[i - 1];
    if (i % 32 === 0) {
      var tmp = t0;
      t0 = AES_SBOX[t1];
      t1 = AES_SBOX[t2];
      t2 = AES_SBOX[t3];
      t3 = AES_SBOX[tmp];
      t0 ^= AES_RCON[i / 32 - 1];
    } else if (i % 32 === 16) {
      t0 = AES_SBOX[t0];
      t1 = AES_SBOX[t1];
      t2 = AES_SBOX[t2];
      t3 = AES_SBOX[t3];
    }
    W[i] = W[i - 32] ^ t0;
    W[i + 1] = W[i - 31] ^ t1;
    W[i + 2] = W[i - 30] ^ t2;
    W[i + 3] = W[i - 29] ^ t3;
  }
  return W;
}

function aesEncryptBlock(W, input, out) {
  var s = new Uint8Array(16);
  var k, r, i;
  for (i = 0; i < 16; i++) s[i] = input[i] ^ W[i]; // addRoundKey(0)

  function x1(v) {
    return ((v << 1) ^ (v & 0x80 ? 0x1b : 0)) & 0xff;
  }

  for (r = 1; r <= 13; r++) {
    // SubBytes
    for (i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
    // ShiftRows
    k = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = k;
    k = s[2]; s[2] = s[10]; s[10] = k;
    k = s[6]; s[6] = s[14]; s[14] = k;
    k = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = k;
    // MixColumns
    for (var c = 0; c < 4; c++) {
      var o = c * 4;
      var a0 = s[o], a1 = s[o + 1], a2 = s[o + 2], a3 = s[o + 3];
      s[o] = x1(a0) ^ x1(a1) ^ a1 ^ a2 ^ a3;
      s[o + 1] = a0 ^ x1(a1) ^ x1(a2) ^ a2 ^ a3;
      s[o + 2] = a0 ^ a1 ^ x1(a2) ^ x1(a3) ^ a3;
      s[o + 3] = x1(a0) ^ a0 ^ a1 ^ a2 ^ x1(a3);
    }
    // AddRoundKey
    var base = r * 16;
    for (i = 0; i < 16; i++) s[i] ^= W[base + i];
  }

  for (i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
  k = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = k;
  k = s[2]; s[2] = s[10]; s[10] = k;
  k = s[6]; s[6] = s[14]; s[14] = k;
  k = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = k;
  var last = 14 * 16;
  for (i = 0; i < 16; i++) out[i] = s[i] ^ W[last + i];
}

/** AES-256-CBC 加密，输出密文字节数组（内部已做 PKCS7 填充） */
function aesCbcEncryptPkcs7(keyBytes, ivBytes, plainBytes) {
  var padLen = 16 - (plainBytes.length % 16);
  var padded = new Uint8Array(plainBytes.length + padLen);
  padded.set(plainBytes);
  for (var i = 0; i < padLen; i++) padded[plainBytes.length + i] = padLen;

  var W = aesKeyExpansion256(keyBytes);
  var nBlocks = padded.length / 16;
  var out = new Uint8Array(padded.length);
  var prev = new Uint8Array(ivBytes.slice(0, 16));
  var input = new Uint8Array(16);
  for (var b = 0; b < nBlocks; b++) {
    for (var j = 0; j < 16; j++) input[j] = padded[b * 16 + j] ^ prev[j];
    var block = new Uint8Array(16);
    aesEncryptBlock(W, input, block);
    out.set(block, b * 16);
    prev = block;
  }
  return out;
}

/* ============================ 4. RSA PKCS#1 v1.5（BigInt 实现） ============================ */

/** 解析 SPKI base64 公钥 → {n: BigInt, e: BigInt} */
function parseSpkiPublicKey(pubB64) {
  var der = b64decode(pubB64);
  var pos = 0;
  function readByte() { return der[pos++]; }
  function readLen() {
    var b = readByte();
    if (b < 0x80) return b;
    var nb = b & 0x7f;
    var len = 0;
    for (var i = 0; i < nb; i++) len = len * 256 + readByte();
    return len;
  }
  function expect(tag) {
    var t = readByte();
    if (t !== tag) throw new Error('DER 解析异常: 期望 0x' + tag.toString(16) + ' 实际 0x' + t.toString(16));
    return readLen();
  }
  expect(0x30); // 外层 SEQUENCE
  var algLen = expect(0x30); // AlgorithmIdentifier（OID + NULL 参数）
  pos += algLen; // 整体跳过（注意：不能写 pos += expect(...)，复合赋值会先取 pos 旧值）
  expect(0x03); // BIT STRING（tag 和 length 已在 expect 内消耗）
  pos += 1; // 跳过 unused bits 的 0x00
  expect(0x30); // RSAPublicKey SEQUENCE
  var nLen = expect(0x02); // INTEGER modulus（expect 已消耗长度并返回，勿重复 readLen）
  var nBytes = der.slice(pos, pos + nLen);
  pos += nLen;
  var eLen = expect(0x02); // INTEGER exponent
  var eBytes = der.slice(pos, pos + eLen);
  pos += eLen;

  function bytesToBigInt(bs) {
    var v = 0n;
    for (var i = 0; i < bs.length; i++) v = (v << 8n) | BigInt(bs[i]);
    return v;
  }
  var n = bytesToBigInt(nBytes);
  var e = bytesToBigInt(eBytes);
  if (n <= 0n || e <= 0n) throw new Error('RSA 公钥解析失败');
  return { n: n, e: e };
}

function bigIntToBytes(value, outLen) {
  var bytes = [];
  var v = value;
  while (v > 0n) {
    bytes.unshift(Number(v & 0xffn));
    v >>= 8n;
  }
  while (bytes.length < outLen) bytes.unshift(0);
  return bytes.slice(-outLen);
}

function modPow(base, exp, mod) {
  var result = 1n;
  var b = base % mod;
  var e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

/** RSAES-PKCS1-v1_5 加密（与 JSEncrypt.encrypt 行为一致） */
function rsaEncryptPkcs1v15(pubB64, messageBytes) {
  if (typeof BigInt !== 'function') {
    throw new Error('当前 JS 环境不支持 BigInt，无法进行 RSA 加密（请升级 iOS / QuantumultX）');
  }
  var key = parseSpkiPublicKey(pubB64);
  var k = (key.n.toString(2).length + 7) >> 3; // 模数字节数
  var mLen = messageBytes.length;
  if (mLen > k - 11) throw new Error('RSA 明文过长');
  var psLen = k - mLen - 3;
  var em = [0x00, 0x02];
  for (var i = 0; i < psLen; i++) {
    var r = 0;
    while (r === 0) r = 1 + Math.floor(Math.random() * 255);
    em.push(r);
  }
  em.push(0x00);
  for (var j = 0; j < mLen; j++) em.push(messageBytes[j]);

  var m = 0n;
  for (var q = 0; q < em.length; q++) m = (m << 8n) | BigInt(em[q]);
  var c = modPow(m, key.e, key.n);
  return bigIntToBytes(c, k);
}

/* ============================ 5. 请求构造（与小程序 setData/qi 一致） ============================ */

/**
 * 将业务对象加密为小程序同款请求：
 *  - IV   = MD5("com.aia.china"+uuid) 前 16 位
 *  - IKEY = MD5(随机串) 前 32 位（服务端经 signatureKey(RSA) 获得该 key，不重算）
 *  - content = base64(AES-256-CBC-PKCS7(JSON.stringify(payload)))
 *  - signatureKey = base64(RSA-PKCS1v1.5(JSON {IV,IKEY}))
 */
function ybxqSetData(payloadObj) {
  var iv = md5hex('com.aia.china' + genRequestNo()).substring(0, 16);
  var ikey = md5hex(String(Date.now()) + randomAlnum(6, '0123456789')).substring(0, 32);
  var plainBytes = utf8Bytes(JSON.stringify(payloadObj));
  var cipher = aesCbcEncryptPkcs7(utf8Bytes(ikey), utf8Bytes(iv), plainBytes);
  var sigPlain = JSON.stringify({ IV: iv, IKEY: ikey });
  var signatureKey = b64encode(rsaEncryptPkcs1v15(YBXQ_RSA_PUBLIC_KEY, utf8Bytes(sigPlain)));
  return { enstr: b64encode(cipher), signatureKey: signatureKey };
}

function buildHeaders(cfg, signatureKey) {
  return {
    'Content-Type': 'application/json',
    timestamp: String(Date.now()),
    stoken: cfg.stoken || '',
    oneId: cfg.oneId || '',
    ltoken: cfg.ltoken || '',
    system: 'wechat',
    source: 'mini_apps',
    Authorization: YBXQ_APPCODE,
    'X-Ca-Nonce': genNonce(),
    requestNo: genRequestNo(),
    trackingOffStatus: 'Y',
    appVersion: '1.1.172',
    mini_apps_version: '1.1.172',
    deviceId: cfg.deviceId || '',
    signatureKey: signatureKey,
    Referer: YBXQ_REFERER,
    'User-Agent': YBXQ_UA,
  };
}

/* ============================ 6. HTTP 适配层 ============================ */

function httpPost(url, headers, bodyStr, timeoutMs) {
  timeoutMs = timeoutMs || 20000;
  if (typeof $task !== 'undefined' && typeof $task.fetch === 'function') {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) {
          done = true;
          reject(new Error('请求超时'));
        }
      }, timeoutMs);
      $task
        .fetch({ url: url, method: 'POST', headers: headers, body: bodyStr })
        .then(function (resp) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(resp);
        })
        .catch(function (err) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(err && err.error ? new Error(err.error) : new Error(String(err)));
        });
    });
  }
  if (typeof fetch === 'function') {
    return fetch(url, { method: 'POST', headers: headers, body: bodyStr }).then(function (resp) {
      return resp.text().then(function (text) {
        return { statusCode: resp.status, body: text };
      });
    });
  }
  return Promise.reject(new Error('无可用 HTTP 通道'));
}

function apiPost(cfg, path, payload) {
  var enc = ybxqSetData(payload);
  var headers = buildHeaders(cfg, enc.signatureKey);
  return httpPost(YBXQ_HOST + path, headers, JSON.stringify({ content: enc.enstr })).then(function (resp) {
    var body = resp && resp.body;
    if (!body) return { __httpError: 'HTTP ' + (resp && resp.statusCode) + ' 空响应' };
    try {
      var data = JSON.parse(body);
      if (data && typeof data === 'object') return data;
      return { __httpError: '响应非 JSON: ' + String(body).slice(0, 120) };
    } catch (e) {
      return { __httpError: '响应解析失败: ' + String(body).slice(0, 120) };
    }
  });
}

/* ============================ 7. 业务流程 ============================ */

function okCode(r) {
  return r && (r.code === 'S000001' || r.code === 'E000000');
}

function authFail(r) {
  if (!r || r.__httpError) return false;
  var s = String(r.msg || '') + String(r.code || '');
  return /失效|登录|token|认证过期|请重新登录/i.test(s);
}

/** 北京时间(UTC+8) 的 YYYYMMDD */
function beijingDateStr() {
  var d = new Date(Date.now() + 8 * 3600 * 1000);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return '' + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate());
}

function beijingDateTimeStr() {
  var d = new Date(Date.now() + 8 * 3600 * 1000);
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return (
    d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) +
    ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes())
  );
}

var YBXQ_DEFAULT_ACTIVITY_CODE = 'HD_flag';
var YBXQ_DEFAULT_ACTIVITY_RECORD = '3422debe3b4d45f7bf35c7e08f7f93be';

/** 查询友星余额 */
function queryStarCount(cfg) {
  return apiPost(cfg, '/oap/oap-wellness-present/star/queryStarCount', {}).then(function (r) {
    if (okCode(r) && r.data) {
      return { starCount: r.data.starCount, expireMsg: r.data.soonToExpiredMsg || '' };
    }
    return { starCount: null, expireMsg: '' };
  });
}

/** 单账号签到主流程 */
function checkinOne(cfg, index) {
  var tag = index > 0 ? '账号' + (index + 1) : '';
  var activityCode = cfg.activityCode || YBXQ_DEFAULT_ACTIVITY_CODE;
  var recId = cfg.activityRecordId || YBXQ_DEFAULT_ACTIVITY_RECORD;
  var today = beijingDateStr();

  return apiPost(cfg, '/oap/oap-wellness-activity/taskInfo/getAlreadyOpenActivityTaskInfoPage', {
    sourceType: '1',
    activityRecordId: recId,
    activityCode: activityCode,
  }).then(function (r) {
    if (authFail(r)) {
      return { ok: false, msg: tag + ' 凭据失效，请重新抓包更新 stoken/ltoken（' + (r.msg || r.code) + '）' };
    }
    if (r.__httpError) {
      return { ok: false, msg: tag + ' 任务状态查询失败：' + r.__httpError };
    }

    var taskId = cfg.activityTaskRecordId || '';
    var already = false;
    if (r.data) {
      if (r.data.activityRecordId) recId = r.data.activityRecordId;
      if (r.data.activityTaskRecordId) taskId = r.data.activityTaskRecordId;
      var punchData = (r.data.punchClockData && r.data.punchClockData.punchData) || [];
      for (var i = 0; i < punchData.length; i++) {
        if (punchData[i].punchDate === today && punchData[i].isPuched === '1') already = true;
      }
    }

    if (already) {
      return { ok: true, already: true, msg: tag + ' 今日已打卡，无需重复' };
    }
    if (!taskId) {
      return {
        ok: false,
        msg: tag + ' 未找到进行中的打卡任务，请先在友邦友享小程序创建好习惯任务，或在 BoxJS 手动填写 activityTaskRecordId',
      };
    }

    return apiPost(cfg, '/oap/oap-wellness-activity/punched/dayPunch', {
      activityRecordId: recId,
      activityTaskRecordId: taskId,
      operateType: '1',
      operateDate: today,
      activityCode: activityCode,
      shareId: '',
      channelType: 'StarTask_OaMini',
      code: cfg.code || '',
    }).then(function (pr) {
      if (authFail(pr)) {
        return { ok: false, msg: tag + ' 凭据失效，请重新抓包更新 stoken/ltoken（' + (pr.msg || pr.code) + '）' };
      }
      if (pr.__httpError) {
        return { ok: false, msg: tag + ' 打卡请求失败：' + pr.__httpError };
      }
      var starGain = 0;
      if (okCode(pr) && pr.data && pr.data.rewardInfoList) {
        for (var i = 0; i < pr.data.rewardInfoList.length; i++) {
          var reward = pr.data.rewardInfoList[i];
          if (reward && reward.starNum) starGain += Number(reward.starNum) || 0;
        }
        return { ok: true, starGain: starGain, msg: tag + ' 打卡成功 +' + starGain + ' 友星' };
      }
      var msg = pr.msg || pr.code || '未知响应';
      if (/已打卡|重复|已经打过/i.test(msg)) {
        return { ok: true, already: true, msg: tag + ' ' + msg };
      }
      if (pr.code === 'E110003' && !cfg.code) {
        return {
          ok: false,
          msg: tag + ' 打卡失败：入参异常。dayPunch 要求 code 字段非空，请在 BoxJS 填入抓包时 dayPunch 请求体里的 code 原值（旧 code 可长期复用，服务端不校验时效）',
        };
      }
      return { ok: false, msg: tag + ' 打卡失败：[' + (pr.code || '-') + '] ' + msg };
    });
  });
}

/* ============================ 8. 配置读取（BoxJS / QX 偏好） ============================ */

function prefGet(key) {
  if (typeof $prefs !== 'undefined' && $prefs.valueForKey) {
    return $prefs.valueForKey(key) || '';
  }
  if (typeof $persistentStore !== 'undefined' && $persistentStore.read) {
    return $persistentStore.read(key) || '';
  }
  return '';
}

var YBXQ_KEYS = ['stoken', 'ltoken', 'oneId', 'deviceId', 'code', 'activityCode', 'activityRecordId', 'activityTaskRecordId'];

function readAccount() {
  var cfg = {};
  for (var i = 0; i < YBXQ_KEYS.length; i++) {
    var name = YBXQ_KEYS[i];
    var v = prefGet('@ybxq.' + name);
    if (!v) v = prefGet('ybxq_' + name);
    cfg[name] = v || '';
  }
  return cfg;
}

function loadAllAccounts() {
  var accountsRaw = prefGet('@ybxq.accounts') || prefGet('ybxq_accounts') || '';
  if (accountsRaw && accountsRaw.trim && accountsRaw.trim().charAt(0) === '[') {
    try {
      var arr = JSON.parse(accountsRaw);
      if (Array.isArray(arr) && arr.length) return arr;
    } catch (e) {
      /* 多账号 JSON 解析失败，回退单账号 */
    }
  }
  var single = readAccount();
  if (!single.stoken && !single.ltoken) return [];
  return [single];
}

/* ============================ 9. 主入口 ============================ */

function notifyAll(lines) {
  var text = Array.isArray(lines) ? lines.join('\n') : String(lines);
  if (typeof $notify === 'function') {
    $notify('友邦友享打卡', beijingDateTimeStr(), text);
  }
  if (typeof console !== 'undefined') console.log('[友邦友享打卡]\n' + text);
}

function main() {
  if (typeof BigInt !== 'function') {
    notifyAll(['环境缺少 BigInt（RSA 加密必需），请升级 iOS 系统或 QuantumultX 后重试']);
    if (typeof $done === 'function') $done({});
    return;
  }
  var accounts = loadAllAccounts();
  if (!accounts.length) {
    notifyAll(
      '尚未配置凭据！请先抓包获取以下请求头，填入 BoxJS「友邦友享」面板（或 QX 偏好）：\n' +
        'stoken / ltoken / oneId / deviceId\n' +
        '抓包域名：oeapi.aia.com.cn'
    );
    if (typeof $done === 'function') $done({});
    return;
  }

  var chain = Promise.resolve();
  var results = [];
  accounts.forEach(function (cfg, idx) {
    chain = chain
      .then(function () { return checkinOne(cfg, idx); })
      .then(function (res) {
        return queryStarCount(cfg).then(function (stars) {
          res.stars = stars;
          results.push(res);
          return res;
        });
      })
      .catch(function (err) {
        results.push({
          ok: false,
          msg: (idx > 0 ? '账号' + (idx + 1) : '') + ' 异常：' + (err && err.message ? err.message : String(err)),
        });
      });
  });

  chain.then(function () {
    var lines = [];
    var allOk = true;
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      if (!r.ok) allOk = false;
      lines.push(r.msg || '');
      if (r.ok && r.stars && r.stars.starCount) {
        lines.push('友星余额：' + r.stars.starCount + (r.stars.expireMsg ? '\n' + r.stars.expireMsg : ''));
      }
    }
    var summary = (allOk ? '✅ 打卡完成' : '⚠️ 打卡未全部成功') + '\n' + lines.join('\n');
    notifyAll(summary);
    try {
      if (typeof $prefs !== 'undefined' && $prefs.setValueForKey) {
        $prefs.setValueForKey('[' + beijingDateTimeStr() + '] ' + summary.replace(/\n/g, ' | '), '@ybxq.lastResult');
      }
    } catch (e) { /* 忽略持久化失败 */ }
    if (typeof $done === 'function') $done({});
  });
}

/* ============================ 10. 环境入口分发 ============================ */

if (typeof module !== 'undefined' && module.exports && typeof $task === 'undefined') {
  // Node 测试环境：导出内部实现供本地验证
  module.exports = {
    utf8Bytes: utf8Bytes,
    b64encode: b64encode,
    b64decode: b64decode,
    md5hex: md5hex,
    aesCbcEncryptPkcs7: aesCbcEncryptPkcs7,
    rsaEncryptPkcs1v15: rsaEncryptPkcs1v15,
    parseSpkiPublicKey: parseSpkiPublicKey,
    ybxqSetData: ybxqSetData,
    buildHeaders: buildHeaders,
    genNonce: genNonce,
    genRequestNo: genRequestNo,
    beijingDateStr: beijingDateStr,
    beijingDateTimeStr: beijingDateTimeStr,
    okCode: okCode,
    apiPost: apiPost,
    checkinOne: checkinOne,
    queryStarCount: queryStarCount,
    YBXQ_RSA_PUBLIC_KEY: YBXQ_RSA_PUBLIC_KEY,
    YBXQ_DEFAULT_ACTIVITY_RECORD: YBXQ_DEFAULT_ACTIVITY_RECORD,
    httpPost: httpPost,
  };
} else {
  main();
}
