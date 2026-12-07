// Cloudflare Worker：Google Authenticator (TOTP) 鉴权与有时效免密分享接口（零外部依赖）
// 需在 Cloudflare Worker 后台配置以下环境变量（Secrets）：
// 1. TOTP_SECRET   —— Google Authenticator 的 Base32 密钥
// 2. DATA_KEY      —— 用于客户端解密全站页面与课件的数据密钥
// 3. ALLOWED_ORIGIN（可选）—— 允许的来源域名，多个用英文逗号分隔，默认 https://fansh0102.github.io

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_PAST_WINDOW = 6;
const TOTP_FUTURE_WINDOW = 1;
const MAX_SHARE_TTL_SECONDS = 90 * 24 * 3600;

function decodeBase32(input) {
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function timingSafeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  const padLen = (4 - (str.length % 4)) % 4;
  const b64 = String(str || '').replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function generateTotpAt(secretBytes, counter) {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  const hi = Math.floor(counter / 0x100000000);
  const lo = counter >>> 0;
  view.setUint32(0, hi, false);
  view.setUint32(4, lo, false);

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const hmac = new Uint8Array(await crypto.subtle.sign('HMAC', key, buf));
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1000000).padStart(6, '0');
}

async function verifyTotp(secret, code) {
  if (!/^\d{6}$/.test(code)) return false;
  const secretBytes = decodeBase32(secret);
  if (!secretBytes.length) return false;
  const currentCounter = Math.floor(Date.now() / 1000 / TOTP_STEP_SECONDS);
  for (let delta = -TOTP_PAST_WINDOW; delta <= TOTP_FUTURE_WINDOW; delta++) {
    const expected = await generateTotpAt(secretBytes, currentCounter + delta);
    if (timingSafeEqual(expected, code)) return true;
  }
  return false;
}

async function getShareHmacKey(env) {
  const seed = new TextEncoder().encode(`${env.TOTP_SECRET}:share-v1:${env.DATA_KEY}`);
  const digest = await crypto.subtle.digest('SHA-256', seed);
  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

async function signSharePayload(env, payloadObj) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const payloadB64 = bytesToBase64Url(payloadBytes);
  const hmacKey = await getShareHmacKey(env);
  const sigBuf = await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(payloadB64));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

function isScopeAllowed(scope, target) {
  if (scope === 'all') return true;
  if (!target) return false;
  if (scope === target) return true;
  // 若分享为某个项目总览（如 projects.html?project=p1），允许浏览该项目下各个子模块
  if (scope.startsWith('projects.html?project=') && !scope.includes('&module=')) {
    return target.startsWith(`${scope}&module=`);
  }
  return false;
}

async function verifyShareToken(env, token, target) {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, status: 401, error: '分享链接无效，请输入动态口令解锁' };
  }
  const [payloadB64, sigB64] = parts;
  const hmacKey = await getShareHmacKey(env);
  const expectedSigBuf = await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(payloadB64));
  const expectedSigB64 = bytesToBase64Url(new Uint8Array(expectedSigBuf));
  if (!timingSafeEqual(sigB64, expectedSigB64)) {
    return { ok: false, status: 401, error: '分享链接签名无效，请输入动态口令解锁' };
  }

  let payload;
  try {
    const jsonStr = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    payload = JSON.parse(jsonStr);
  } catch (e) {
    return { ok: false, status: 401, error: '分享链接格式无效，请输入动态口令解锁' };
  }

  if (!payload || typeof payload.exp !== 'number' || Date.now() > payload.exp) {
    return { ok: false, status: 401, error: '该分享链接已过期，请输入动态口令解锁' };
  }

  const scope = String(payload.scope || '').trim();
  if (!isScopeAllowed(scope, String(target || '').trim())) {
    return { ok: false, status: 403, error: '该分享链接仅限查看指定内容，访问其它页面请使用动态口令' };
  }

  return { ok: true, scope, expiresAt: payload.exp };
}

function buildCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedList = String(env.ALLOWED_ORIGIN || 'https://fansh0102.github.io')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin = allowedList.includes(origin) ? origin : allowedList[0];
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}

function jsonResponse(body, status, corsHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders
    }
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    if (request.method === 'POST' && url.pathname === '/share') {
      if (!env.TOTP_SECRET || !env.DATA_KEY) {
        return jsonResponse({ ok: false, error: '服务端未配置密钥环境变量' }, 500, corsHeaders);
      }
      let payload;
      try {
        payload = await request.json();
      } catch (e) {
        return jsonResponse({ ok: false, error: '请求格式错误' }, 400, corsHeaders);
      }

      const dataKey = String(payload?.dataKey || '').trim().toLowerCase();
      const expectedKey = String(env.DATA_KEY || '').trim().toLowerCase();
      if (!dataKey || !timingSafeEqual(dataKey, expectedKey)) {
        return jsonResponse({ ok: false, error: '无权生成分享链接，请先完成动态口令验证' }, 401, corsHeaders);
      }

      const rawTtl = Number(payload?.ttlSeconds || 7 * 24 * 3600);
      const ttlSeconds = Math.max(60, Math.min(MAX_SHARE_TTL_SECONDS, Math.floor(Number.isFinite(rawTtl) ? rawTtl : 7 * 24 * 3600)));
      const rawScope = String(payload?.scope || 'all').trim();
      const scope = rawScope && rawScope.length <= 256 ? rawScope : 'all';
      const expiresAt = Date.now() + ttlSeconds * 1000;

      const shareToken = await signSharePayload(env, { v: 1, exp: expiresAt, scope });
      return jsonResponse({ ok: true, shareToken, expiresAt, scope }, 200, corsHeaders);
    }

    if (request.method === 'POST' && (url.pathname === '/verify' || url.pathname === '/')) {
      if (!env.TOTP_SECRET || !env.DATA_KEY) {
        return jsonResponse({ ok: false, error: '服务端未配置密钥环境变量' }, 500, corsHeaders);
      }
      let payload;
      try {
        payload = await request.json();
      } catch (e) {
        return jsonResponse({ ok: false, error: '请求格式错误' }, 400, corsHeaders);
      }

      if (payload && payload.shareToken) {
        const res = await verifyShareToken(env, payload.shareToken, payload.target);
        if (!res.ok) {
          return jsonResponse({ ok: false, error: res.error }, res.status, corsHeaders);
        }
        return jsonResponse({
          ok: true,
          dataKey: env.DATA_KEY,
          shareMode: true,
          scope: res.scope,
          expiresAt: res.expiresAt
        }, 200, corsHeaders);
      }

      const code = String(payload?.code || '').trim();
      const valid = await verifyTotp(env.TOTP_SECRET, code);
      if (!valid) {
        return jsonResponse({ ok: false, error: '动态验证码错误或已过期' }, 401, corsHeaders);
      }

      return jsonResponse({ ok: true, dataKey: env.DATA_KEY }, 200, corsHeaders);
    }

    return jsonResponse({ ok: false, error: 'Not Found' }, 404, corsHeaders);
  }
};
