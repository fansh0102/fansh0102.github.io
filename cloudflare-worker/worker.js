// Cloudflare Worker：Google Authenticator (TOTP) 鉴权接口（零外部依赖）
// 需在 Cloudflare Worker 后台配置以下环境变量（Secrets）：
// 1. TOTP_SECRET   —— Google Authenticator 的 Base32 密钥
// 2. DATA_KEY      —— 用于客户端解密全站页面与课件的数据密钥
// 3. ALLOWED_ORIGIN（可选）—— 允许的来源域名，多个用英文逗号分隔，默认 https://fansh0102.github.io

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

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
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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

// Google Authenticator 固定按 30 秒生成一次动态码；
// 将历史容错窗口扩展至过去 6 个步长（-6 ~ +1，即最近 3 分钟内生成过的口令均有效），无需重新绑定手机 App
const TOTP_STEP_SECONDS = 30;
const TOTP_PAST_WINDOW = 6;
const TOTP_FUTURE_WINDOW = 1;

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
