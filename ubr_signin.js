/*
 * 北京环球度假区互动福利站｜Quantumult X + BoxJS 一键签到
 * 版本：1.0.0（Token 版）
 *
 * 功能：
 * 1. BoxJS「一键签到」或 QX 任务手动/定时执行。
 * 2. 重写自动保存 ArrowAuthorization + userId；登录响应也会自动更新 Token。
 * 3. 内置 SHA-256 / HMAC-SHA1 / Base64，无 CryptoJS、无远程依赖。
 * 4. 不调用 wx.login code，不依赖 wx_server，不自动抽奖。
 *
 * QX 配置见随附 ubr_signin.conf；BoxJS 配置见 ubr_boxjs.json。
 */

const UBR_NAME = '北京环球签到';
const UBR_BASE = 'https://bmp.app.universalbeijingresort.com';
const UBR_MINI_APP_ID = 'wx21f6790118783b83';
const UBR_HMAC_USERNAME = 'ubr-bmp';
const UBR_HMAC_SECRET = 'aK@AtX5#Ck5x';
const UBR_KEYS = {
  token: 'ubr_token',
  userId: 'ubr_user_id',
  activityCode: 'ubr_activity_code',
  pathPrefix: 'ubr_path_prefix',
  poolChoice: 'ubr_pool_choice',
  notify: 'ubr_notify',
  debug: 'ubr_debug',
  updatedAt: 'ubr_updated_at'
};
const UBR_DEFAULT_ACTIVITY = '2026_UBR_YUNYINGQIU';
const UBR_DEFAULT_PREFIX = '/2026_ubr_yunyingqiu';
const UBR_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.79(0x18004f36) NetType/WIFI Language/zh_CN';

function ubrLog(message) {
  console.log(`[${UBR_NAME}] ${message}`);
}

function ubrGet(key, fallback = '') {
  try {
    if (typeof $prefs !== 'undefined') {
      const value = $prefs.valueForKey(key);
      return value === null || typeof value === 'undefined' || value === '' ? fallback : value;
    }
  } catch (e) {
    ubrLog(`读取 ${key} 失败：${e}`);
  }
  return fallback;
}

function ubrSet(key, value) {
  try {
    if (typeof $prefs !== 'undefined') return $prefs.setValueForKey(String(value), key);
  } catch (e) {
    ubrLog(`写入 ${key} 失败：${e}`);
  }
  return false;
}

function ubrBool(key, fallback = true) {
  const value = String(ubrGet(key, String(fallback))).toLowerCase();
  return !['false', '0', 'off', 'no'].includes(value);
}

function ubrNotify(subtitle, body = '') {
  const text = body ? `${subtitle}\n${body}` : subtitle;
  ubrLog(text);
  if (ubrBool(UBR_KEYS.notify, true) && typeof $notify !== 'undefined') {
    $notify(UBR_NAME, subtitle, body);
  }
}

function ubrDebug(message) {
  if (ubrBool(UBR_KEYS.debug, false)) ubrLog(`[DEBUG] ${message}`);
}

function ubrMaskId(value) {
  const text = String(value || '');
  return text.length > 8 ? `${text.slice(0, 4)}****${text.slice(-4)}` : text;
}

function ubrNormalizeToken(token) {
  let value = String(token || '').trim().replace(/^['"]|['"]$/g, '');
  if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) value = `Bearer ${value}`;
  return value;
}

function ubrHeader(headers, name) {
  if (!headers) return '';
  const target = Object.keys(headers).find((key) => key.toLowerCase() === name.toLowerCase());
  return target ? headers[target] : '';
}

function ubrSaveCredential(token, userId, source) {
  const cleanToken = ubrNormalizeToken(token);
  const cleanUserId = String(userId || '').trim();
  if (!/^Bearer\s+\S+/.test(cleanToken) || !/^\d+$/.test(cleanUserId) || cleanUserId === '-1') return false;

  const oldToken = ubrNormalizeToken(ubrGet(UBR_KEYS.token));
  const oldUserId = String(ubrGet(UBR_KEYS.userId));
  const changed = oldToken !== cleanToken || oldUserId !== cleanUserId;
  ubrSet(UBR_KEYS.token, cleanToken);
  ubrSet(UBR_KEYS.userId, cleanUserId);
  ubrSet(UBR_KEYS.updatedAt, new Date().toISOString());

  if (changed) {
    ubrNotify('🔐 登录凭证已更新', `来源：${source}\n账号：${ubrMaskId(cleanUserId)}`);
  } else {
    ubrDebug(`凭证无变化（${source}）`);
  }
  return true;
}

function ubrCaptureRequest() {
  const token = ubrHeader($request.headers, 'ArrowAuthorization');
  const userId = ubrHeader($request.headers, 'userId');
  ubrSaveCredential(token, userId, '小程序请求');
  $done({});
}

function ubrCaptureResponse() {
  try {
    const raw = $response && $response.body ? $response.body : '{}';
    const json = JSON.parse(raw);
    const entity = json && json.data && json.data.entity ? json.data.entity : {};
    if (entity.token && entity.id) ubrSaveCredential(entity.token, entity.id, '小程序登录响应');
  } catch (e) {
    ubrLog(`登录响应解析失败（不影响原请求）：${e}`);
  }
  $done({ body: $response.body });
}

function ubrUtf8Bytes(text) {
  const str = String(text);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return out;
}

function ubrBase64(bytes) {
  const table = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const hasB = i + 1 < bytes.length;
    const hasC = i + 2 < bytes.length;
    const b = hasB ? bytes[i + 1] : 0;
    const c = hasC ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += table[(triple >> 18) & 63];
    output += table[(triple >> 12) & 63];
    output += hasB ? table[(triple >> 6) & 63] : '=';
    output += hasC ? table[triple & 63] : '=';
  }
  return output;
}

function ubrRotl(value, bits) {
  return (value << bits) | (value >>> (32 - bits));
}

function ubrRotr(value, bits) {
  return (value >>> bits) | (value << (32 - bits));
}

function ubrPad64(input) {
  const bytes = input.slice();
  const bitLength = bytes.length * 8;
  const high = Math.floor(bitLength / 4294967296);
  const low = bitLength >>> 0;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((high >>> shift) & 0xff);
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((low >>> shift) & 0xff);
  return bytes;
}

function ubrWordsToBytes(words) {
  const out = [];
  for (const word of words) {
    out.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
  }
  return out;
}

function ubrSha1(input) {
  const bytes = ubrPad64(input);
  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const w = new Array(80);
    for (let i = 0; i < 16; i++) {
      const p = offset + i * 4;
      w[i] = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
    }
    for (let i = 16; i < 80; i++) w[i] = ubrRotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);

    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    for (let i = 0; i < 80; i++) {
      let f;
      let k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (ubrRotl(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = ubrRotl(b, 30);
      b = a;
      a = temp;
    }
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
    state[4] = (state[4] + e) | 0;
  }
  return ubrWordsToBytes(state);
}

function ubrSha256(input) {
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bytes = ubrPad64(input);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const w = new Array(64);
    for (let i = 0; i < 16; i++) {
      const p = offset + i * 4;
      w[i] = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = ubrRotr(x, 7) ^ ubrRotr(x, 18) ^ (x >>> 3);
      const s1 = ubrRotr(y, 17) ^ ubrRotr(y, 19) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }

    let a = state[0];
    let b = state[1];
    let c = state[2];
    let d = state[3];
    let e = state[4];
    let f = state[5];
    let g = state[6];
    let h = state[7];
    for (let i = 0; i < 64; i++) {
      const s1 = ubrRotr(e, 6) ^ ubrRotr(e, 11) ^ ubrRotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + k[i] + w[i]) | 0;
      const s0 = ubrRotr(a, 2) ^ ubrRotr(a, 13) ^ ubrRotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    state[0] = (state[0] + a) | 0;
    state[1] = (state[1] + b) | 0;
    state[2] = (state[2] + c) | 0;
    state[3] = (state[3] + d) | 0;
    state[4] = (state[4] + e) | 0;
    state[5] = (state[5] + f) | 0;
    state[6] = (state[6] + g) | 0;
    state[7] = (state[7] + h) | 0;
  }
  return ubrWordsToBytes(state);
}

function ubrHmacSha1(keyText, messageText) {
  let key = ubrUtf8Bytes(keyText);
  if (key.length > 64) key = ubrSha1(key);
  while (key.length < 64) key.push(0);
  const outer = [];
  const inner = [];
  for (let i = 0; i < 64; i++) {
    outer.push(key[i] ^ 0x5c);
    inner.push(key[i] ^ 0x36);
  }
  const message = ubrUtf8Bytes(messageText);
  return ubrSha1(outer.concat(ubrSha1(inner.concat(message))));
}

function ubrSignHeaders(body, token, userId) {
  const xDate = new Date().toUTCString();
  const digest = `SHA-256=${ubrBase64(ubrSha256(ubrUtf8Bytes(body)))}`;
  const signingString = `x-date: ${xDate}\ndigest: ${digest}`;
  const signature = ubrBase64(ubrHmacSha1(UBR_HMAC_SECRET, signingString));
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-date': xDate,
    Digest: digest,
    Authorization: `hmac username="${UBR_HMAC_USERNAME}", algorithm="hmac-sha1", headers="x-date digest", signature="${signature}"`,
    ArrowAuthorization: token,
    userId: String(userId),
    'User-Agent': UBR_UA,
    Referer: `https://servicewechat.com/${UBR_MINI_APP_ID}/114/page-frame.html`
  };
}

async function ubrPost(path, bodyObject, token, userId) {
  const body = JSON.stringify(bodyObject);
  const request = {
    url: `${UBR_BASE}${path}`,
    method: 'POST',
    headers: ubrSignHeaders(body, token, userId),
    body
  };
  ubrDebug(`POST ${path}\n${body}`);
  const response = await $task.fetch(request);
  const raw = response.body || '';
  let json = {};
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch (e) {
    json = { code: -1, message: `响应不是 JSON：${raw.slice(0, 160)}` };
  }
  return {
    status: Number(response.statusCode || response.status || 0),
    code: Number(json.code ?? json.status ?? -1),
    message: String(json.message || json.msg || ''),
    json,
    raw
  };
}

function ubrEntity(response) {
  const json = response.json || {};
  if (json.data && json.data.entity) return json.data.entity;
  return json.entity || {};
}

function ubrAssertOk(response, action) {
  if ([401, 403].includes(response.status) || [401, 403].includes(response.code)) {
    const error = new Error('TOKEN_EXPIRED');
    error.isAuth = true;
    throw error;
  }
  if (response.code !== 200) {
    throw new Error(`${action}失败：${response.message || `HTTP ${response.status} / code ${response.code}`}`);
  }
}

function ubrBeijingDate() {
  const shifted = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const day = shifted.toISOString().slice(0, 10);
  return { day, month: day.slice(0, 7) };
}

function ubrPoolLabel(choice) {
  return {
    ticket1: '指定日门票5折优惠券',
    ticket2: '门票+环球优速通套餐5折优惠券',
    hotel: '度假区酒店5折优惠券'
  }[choice] || choice;
}

async function ubrRunSignIn() {
  const token = ubrNormalizeToken(ubrGet(UBR_KEYS.token));
  const userId = String(ubrGet(UBR_KEYS.userId)).trim();
  if (!token || !/^\d+$/.test(userId) || userId === '-1') {
    ubrNotify('⚠️ 尚未获取登录凭证', '开启重写和 MITM 后，打开「北京环球度假区互动福利站」小程序并进入签到页，再回来点击一键签到。');
    return $done();
  }

  const activityCode = String(ubrGet(UBR_KEYS.activityCode, UBR_DEFAULT_ACTIVITY)).trim();
  const pathPrefix = String(ubrGet(UBR_KEYS.pathPrefix, UBR_DEFAULT_PREFIX)).trim().replace(/\/$/, '');
  ubrLog(`开始签到，账号：${ubrMaskId(userId)}；不调用微信 code。`);

  const detailPath = `${pathPrefix}/business/activityRecord/detail`;
  const recordPath = `${pathPrefix}/business/yunyingqiu/signInRecord`;
  const completePath = `${pathPrefix}/business/activityRecord/completeQuest`;

  const detailResponse = await ubrPost(
    detailPath,
    { userId, activityCode, prePrizeIds: [] },
    token,
    userId
  );
  ubrAssertOk(detailResponse, '获取任务详情');
  const detail = ubrEntity(detailResponse);
  const quests = Array.isArray(detail.questList) ? detail.questList : [];
  const signQuest = quests.find((item) => item.templateCode === 'SIGN_IN' || item.questCode === 'SIGN_IN');
  if (!signQuest || !signQuest.templateId) {
    ubrNotify('⚠️ 未找到每日签到任务', '活动可能已结束或已更换，请检查 BoxJS 中的活动代码和接口前缀。');
    return $done();
  }

  const { day, month } = ubrBeijingDate();
  if (signQuest.isFinished === true || Number(signQuest.completedCount || 0) >= Number(signQuest.targetCount || 1)) {
    ubrNotify('✅ 今日已签到', `${day} 已完成，无需重复签到。`);
    return $done();
  }

  const recordResponse = await ubrPost(
    recordPath,
    { userId, activityCode, month },
    token,
    userId
  );
  ubrAssertOk(recordResponse, '查询签到记录');
  const record = ubrEntity(recordResponse);
  const signInInfos = Array.isArray(record.signInInfos) ? record.signInInfos : [];
  const today = signInInfos.find((item) => item.day === day);
  if (today && today.signIn === true) {
    ubrNotify('✅ 今日已签到', `${day} 已完成，无需重复签到。`);
    return $done();
  }

  let result = await ubrPost(
    completePath,
    { userId, activityCode, questTemplateId: String(signQuest.templateId) },
    token,
    userId
  );
  if ([401, 403].includes(result.status) || [401, 403].includes(result.code)) ubrAssertOk(result, '签到');

  // 可选：仅在服务端明确要求选奖池，且用户在 BoxJS 主动选择后执行一次。
  const poolChoice = String(ubrGet(UBR_KEYS.poolChoice, 'off')).trim().toLowerCase();
  if (result.code !== 200 && result.message.includes('奖池')) {
    if (['ticket1', 'ticket2', 'hotel'].includes(poolChoice)) {
      const selected = await ubrPost(
        `${pathPrefix}/business/surpriseFivePhase/selectedPrize`,
        { selectedPrize: [poolChoice], userId },
        token,
        userId
      );
      ubrAssertOk(selected, '选择奖池');
      ubrLog(`已按 BoxJS 配置选择：${ubrPoolLabel(poolChoice)}`);
      result = await ubrPost(
        completePath,
        { userId, activityCode, questTemplateId: String(signQuest.templateId) },
        token,
        userId
      );
    } else {
      ubrNotify('⚠️ 需要选择活动奖池', '请先在小程序里手动选池；或在 BoxJS 将「奖池选择」设为 ticket1 / ticket2 / hotel 后重试。');
      return $done();
    }
  }

  if (result.code !== 200) {
    if (/已签到|重复签到|已完成|请勿重复/.test(result.message)) {
      ubrNotify('✅ 今日已签到', result.message);
      return $done();
    }
    ubrAssertOk(result, '签到');
  }

  const entity = ubrEntity(result);
  const total = entity.signInTotal;
  const chances = Array.isArray(entity.chanceList) ? entity.chanceList.length : 0;
  const lines = [];
  if (typeof total !== 'undefined') lines.push(`累计签到：${total} 天`);
  if (chances > 0) lines.push(`获得抽奖机会：${chances} 次（请在小程序手动抽奖）`);
  if (entity.openBadge === true) lines.push('本月徽章已点亮');
  ubrNotify('🎉 签到成功', lines.join('\n') || '每日签到任务已完成。');
  return $done();
}

(async () => {
  try {
    if (typeof $request !== 'undefined' && $request) {
      if (typeof $response !== 'undefined' && $response) ubrCaptureResponse();
      else ubrCaptureRequest();
    } else {
      await ubrRunSignIn();
    }
  } catch (error) {
    if (error && error.isAuth) {
      ubrNotify('🔒 登录凭证已失效', '请打开「北京环球度假区互动福利站」小程序并重新进入签到页，插件会自动抓取新 Token，然后再执行签到。');
    } else {
      ubrNotify('❌ 执行失败', String(error && error.message ? error.message : error));
    }
    return $done();
  }
})();
