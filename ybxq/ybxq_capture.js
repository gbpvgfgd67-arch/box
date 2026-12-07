/**
 * 友邦友享 凭证自动抓取（Quantumult X rewrite）
 *
 * 用途：进入小程序时，自动把请求头里的 stoken / ltoken / oneId / deviceId
 *       写入 QX 偏好（@ybxq.*），省去手工翻抓包记录。
 *
 * QX 配置：
 *   [rewrite_local]
 *   ^https?:\/\/oeapi\.aia\.com\.cn\/ url script-request-header https://raw.githubusercontent.com/gbpvgfgd67-arch/box/main/ybxq/ybxq_capture.js
 *
 *   [mitm]
 *   hostname = oeapi.aia.com.cn
 *
 * 说明：
 * - 只读请求头，不修改、不阻断任何请求。
 * - 请求体是 AES 加密的，拿不到 code；code 仍需手工填一次（服务端不校验时效）。
 * - 值没有变化时不会重复通知，避免每次请求都弹窗。
 */

'use strict';

var YBXQ_CAPTURE_NAME = '友邦友享';
var YBXQ_PREF_PREFIX = '@ybxq.';
var YBXQ_FIELDS = [
  { header: 'stoken', label: 'stoken' },
  { header: 'ltoken', label: 'ltoken' },
  { header: 'oneId', label: 'oneId' },
  { header: 'deviceId', label: 'deviceId' }
];

function prefGet(key) {
  try {
    if (typeof $prefs !== 'undefined' && $prefs.valueForKey) return $prefs.valueForKey(key) || '';
  } catch (e) {}
  return '';
}

function prefSet(key, value) {
  try {
    if (typeof $prefs !== 'undefined' && $prefs.setValueForKey) return $prefs.setValueForKey(value, key);
  } catch (e) {}
  return false;
}

function headerOf(headers, name) {
  if (!headers) return '';
  var keys = Object.keys(headers);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === name.toLowerCase()) {
      var value = headers[keys[i]];
      return value === null || typeof value === 'undefined' ? '' : String(value).trim();
    }
  }
  return '';
}

function mask(value) {
  var text = String(value || '');
  if (text.length <= 8) return text;
  return text.slice(0, 4) + '****' + text.slice(-4);
}

function notify(title, body) {
  try {
    if (typeof $notify !== 'undefined') $notify(YBXQ_CAPTURE_NAME, title, body || '');
  } catch (e) {}
  console.log('[友邦友享抓取] ' + title + (body ? ' | ' + body : ''));
}

(function () {
  if (typeof $request === 'undefined' || !$request) {
    $done({});
    return;
  }

  var headers = $request.headers || {};
  var changed = [];
  var snapshot = {};

  for (var i = 0; i < YBXQ_FIELDS.length; i++) {
    var field = YBXQ_FIELDS[i];
    var value = headerOf(headers, field.header);
    if (!value) continue;
    snapshot[field.header] = value;
    var key = YBXQ_PREF_PREFIX + field.header;
    if (prefGet(key) !== value) {
      if (prefSet(key, value)) changed.push(field.label);
    }
  }

  // 四项都没出现，说明不是业务请求，静默放行
  if (!snapshot.stoken && !snapshot.ltoken && !snapshot.deviceId && !snapshot.oneId) {
    $done({});
    return;
  }

  if (changed.length) {
    prefSet(YBXQ_PREF_PREFIX + 'capturedAt', new Date().toISOString());
    notify(
      '凭证已更新：' + changed.join(' / '),
      (snapshot.oneId ? '账号：' + mask(snapshot.oneId) : '') +
        (changed.indexOf('stoken') >= 0 ? '\n已可运行打卡' : '')
    );
  }

  $done({});
})();
