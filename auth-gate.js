/* 全站极光 Google Authenticator 门禁与客户端 AES-256-GCM 解密核心逻辑 */
(function () {
  var SESSION_KEY = 'felix_data_key';
  var payloadEl = document.getElementById('encrypted-page');
  var appShell = document.getElementById('app-shell');
  var form = document.getElementById('totp-form');
  var codeInput = document.getElementById('totp-code');
  var errEl = document.getElementById('totp-err');
  var submitBtn = document.getElementById('totp-submit');
  if (!payloadEl || !appShell) return;

  var payload = JSON.parse(payloadEl.textContent);
  var activeDataKeyHex = '';

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function hexToBytes(hex) {
    var clean = String(hex || '').trim();
    var out = new Uint8Array(clean.length / 2);
    for (var i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.substr(i * 2, 2), 16);
    }
    return out;
  }

  async function decryptRaw(hexKey, ivBytes, dataBytes) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('NO_SUBTLE');
    }
    var keyBytes = hexToBytes(hexKey);
    var aesKey = await crypto.subtle.importKey(
      'raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']
    );
    return crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes },
      aesKey,
      dataBytes
    );
  }

  // 供培训播放器解密二进制幻灯片包使用
  window.__decryptAsset = async function (url) {
    var resp = await fetch(url);
    if (!resp.ok) throw new Error('HTTP_' + resp.status);
    var raw = new Uint8Array(await resp.arrayBuffer());
    return decryptRaw(activeDataKeyHex, raw.slice(0, 12), raw.slice(12));
  };

  function bindGlobalSiteActions() {
    var yEl = appShell.querySelector('#y');
    if (yEl) yEl.textContent = new Date().getFullYear();

    appShell.querySelectorAll('[data-site-lock]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
        if (window.__cleanupTraining) window.__cleanupTraining();
        if (window.__cleanupProjects) window.__cleanupProjects();
        location.reload();
      });
    });

    if (window.__initTrainingPlayer) {
      window.__initTrainingPlayer(appShell);
    }
    if (window.__initProjectsView) {
      window.__initProjectsView(appShell);
    }
  }

  async function mountDecryptedPage(hexKey) {
    var plainBuf = await decryptRaw(hexKey, b64ToBytes(payload.iv), b64ToBytes(payload.data));
    activeDataKeyHex = hexKey;
    appShell.innerHTML = new TextDecoder().decode(plainBuf);
    appShell.hidden = false;
    bindGlobalSiteActions();
  }

  function showError(msg) {
    if (errEl) errEl.textContent = msg;
    if (codeInput) {
      codeInput.classList.remove('is-error');
      void codeInput.offsetWidth;
      codeInput.classList.add('is-error');
      codeInput.select();
    }
  }

  async function verifyCode(code) {
    var endpoint = (window.__AUTH_ENDPOINT || '').trim();
    if (!endpoint) {
      showError('尚未配置 Cloudflare Worker 验证地址，请先部署并填入 AUTH_ENDPOINT。');
      return;
    }

    if (errEl) errEl.textContent = '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '正在校验…';
    }

    try {
      var resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code })
      });
      var data = await resp.json().catch(function () { return {}; });
      if (!resp.ok || !data.ok || !data.dataKey) {
        showError(data.error || '动态验证码错误或已过期');
        return;
      }

      await mountDecryptedPage(data.dataKey);
      try { sessionStorage.setItem(SESSION_KEY, data.dataKey); } catch (e) {}
      if (window.__leaveSplash) window.__leaveSplash();
    } catch (err) {
      showError(err && err.message === 'NO_SUBTLE'
        ? '当前环境不支持浏览器加密接口，请通过 HTTPS 或本地 HTTP 服务访问。'
        : '验证接口请求失败，请检查网络或 Worker 配置。');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = '验证并进入 →';
      }
    }
  }

  if (codeInput) {
    codeInput.addEventListener('input', function () {
      var clean = codeInput.value.replace(/\D/g, '').slice(0, 6);
      if (codeInput.value !== clean) codeInput.value = clean;
      codeInput.classList.remove('is-error');
      if (clean.length === 6 && !submitBtn.disabled) {
        verifyCode(clean);
      }
    });
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var code = (codeInput ? codeInput.value : '').replace(/\D/g, '');
      if (code.length !== 6) {
        showError('请输入完整的 6 位动态数字');
        return;
      }
      verifyCode(code);
    });
  }

  // 页面加载时若会话中已缓存 dataKey，则直接毫秒级解密并跳过开屏
  (async function boot() {
    var cached = '';
    try { cached = sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) {}
    if (!cached) return;
    try {
      await mountDecryptedPage(cached);
      if (window.__leaveSplash) window.__leaveSplash();
    } catch (e) {
      try { sessionStorage.removeItem(SESSION_KEY); } catch (err) {}
      document.documentElement.classList.add('splashing');
    }
  })();
})();
