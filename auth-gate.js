/* 全站极光 Google Authenticator 门禁、客户端 AES-256-GCM 解密及有时效免密分享逻辑 */
(function () {
  var SESSION_KEY = 'felix_data_key';
  var SHARE_SESSION_KEY = 'felix_share_session';
  var GITHUB_SITE_BASE = 'https://fansh0102.github.io/';
  var payloadEl = document.getElementById('encrypted-page');
  var appShell = document.getElementById('app-shell');
  var form = document.getElementById('totp-form');
  var codeInput = document.getElementById('totp-code');
  var errEl = document.getElementById('totp-err');
  var submitBtn = document.getElementById('totp-submit');
  if (!payloadEl || !appShell) return;

  var payload = JSON.parse(payloadEl.textContent);
  var activeDataKeyHex = '';
  var shareMode = false;
  var shareScope = '';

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

  window.__decryptAsset = async function (url) {
    var resp = await fetch(url);
    if (!resp.ok) throw new Error('HTTP_' + resp.status);
    var raw = new Uint8Array(await resp.arrayBuffer());
    return decryptRaw(activeDataKeyHex, raw.slice(0, 12), raw.slice(12));
  };

  function getCurrentTarget() {
    var seg = (location.pathname || '/').split('/').pop() || 'index.html';
    if (!seg) seg = 'index.html';
    return seg + (location.search || '');
  }

  function isScopeAllowed(scope, target) {
    if (!scope || scope === 'all') return true;
    if (!target) return false;
    if (scope === target) return true;
    if (scope.indexOf('projects.html?project=') === 0 && scope.indexOf('&module=') === -1) {
      return target.indexOf(scope + '&module=') === 0;
    }
    return false;
  }

  window.__isShareMode = function () { return shareMode; };
  window.__isShareAllowed = function (target) {
    if (!shareMode) return true;
    return isScopeAllowed(shareScope, target || getCurrentTarget());
  };

  function extractShareTokenFromHash() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) return '';
    var parts = h.split('&');
    var token = '';
    var kept = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].indexOf('s=') === 0 && !token) {
        token = decodeURIComponent(parts[i].slice(2));
      } else if (parts[i]) {
        kept.push(parts[i]);
      }
    }
    if (token) {
      try {
        var nextHash = kept.length ? '#' + kept.join('&') : '';
        history.replaceState(null, '', location.pathname + (location.search || '') + nextHash);
      } catch (e) {}
    }
    return token;
  }

  function getShareEndpoint() {
    var ep = (window.__AUTH_ENDPOINT || '').trim();
    if (!ep) return '';
    if (/\/verify\/?$/i.test(ep)) return ep.replace(/\/verify\/?$/i, '/share');
    return ep.replace(/\/+$/, '') + '/share';
  }

  function describeTarget(target) {
    var map = {
      'index.html': '首页 · Felix Fan',
      'projects.html': '项目经历 · 全部列表',
      'projects.html?project=p1': '项目 · 悉尼128B300集群（全模块）',
      'projects.html?project=p1&module=rack-3d': '悉尼128B300集群 · 机柜 3D 图',
      'projects.html?project=p1&module=topology': '悉尼128B300集群 · 网络拓扑',
      'projects.html?project=p1&module=cabling': '悉尼128B300集群 · 网络连线表',
      'projects.html?project=p1&module=lessons': '悉尼128B300集群 · 经验总结',
      'training.html': '培训中心 · 全部课件',
      'training.html?course=idc-ops': '培训课件 · 运维培训',
      'training.html?course=company-overview': '培训课件 · 企业全栈介绍',
      'training.html?course=gpu-cluster-opt': '培训课件 · GPU 服务器集群优化'
    };
    return map[target] || target;
  }

  function formatDateTime(ts) {
    var d = new Date(ts);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('COPY_FAILED'));
      } catch (e) {
        reject(e);
      }
    });
  }

  var shareModalEl = null;

  function ensureShareModal() {
    if (shareModalEl) return shareModalEl;
    var wrap = document.createElement('div');
    wrap.className = 'share-backdrop';
    wrap.id = 'share-modal';
    wrap.hidden = true;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', '生成免密分享链接');
    wrap.innerHTML = [
      '<div class="share-dialog">',
      '  <div class="share-head">',
      '    <div>',
      '      <h3>生成免验证码分享链接</h3>',
      '      <p class="share-desc" id="share-target-label"></p>',
      '    </div>',
      '    <button type="button" class="share-close" id="share-close" aria-label="关闭">×</button>',
      '  </div>',
      '  <div class="share-field">',
      '    <div class="share-label">访问范围</div>',
      '    <div class="share-opts" id="share-scope-opts">',
      '      <button type="button" class="pill on" data-scope-val="current">仅当前页 / 当前模块（隐藏左侧导航）</button>',
      '      <button type="button" class="pill" data-scope-val="all">全站可访问（保留左侧导航）</button>',
      '    </div>',
      '  </div>',
      '  <div class="share-field">',
      '    <div class="share-label">链接有效期</div>',
      '    <div class="share-opts" id="share-ttl-opts">',
      '      <button type="button" class="pill" data-ttl-val="86400">24 小时</button>',
      '      <button type="button" class="pill on" data-ttl-val="604800">7 天</button>',
      '      <button type="button" class="pill" data-ttl-val="2592000">30 天</button>',
      '    </div>',
      '  </div>',
      '  <button type="button" class="share-submit" id="share-gen-btn">生成并复制 GitHub 链接</button>',
      '  <div class="share-result" id="share-result" hidden>',
      '    <div class="share-url-row">',
      '      <input type="text" class="share-url-input" id="share-url-input" readonly>',
      '      <button type="button" class="pill on" id="share-copy-btn">复制</button>',
      '    </div>',
      '    <div class="share-meta" id="share-meta"></div>',
      '  </div>',
      '  <div class="share-err" id="share-err" role="alert"></div>',
      '</div>'
    ].join('\n');
    document.body.appendChild(wrap);

    var closeBtn = wrap.querySelector('#share-close');
    var genBtn = wrap.querySelector('#share-gen-btn');
    var copyBtn = wrap.querySelector('#share-copy-btn');
    var urlInput = wrap.querySelector('#share-url-input');
    var resBox = wrap.querySelector('#share-result');
    var metaEl = wrap.querySelector('#share-meta');
    var errBox = wrap.querySelector('#share-err');

    function bindRadioGroup(groupId, attrName) {
      var group = wrap.querySelector('#' + groupId);
      group.querySelectorAll('[' + attrName + ']').forEach(function (btn) {
        btn.addEventListener('click', function () {
          group.querySelectorAll('[' + attrName + ']').forEach(function (b) { b.classList.remove('on'); });
          btn.classList.add('on');
          resBox.hidden = true;
          errBox.textContent = '';
        });
      });
    }
    bindRadioGroup('share-scope-opts', 'data-scope-val');
    bindRadioGroup('share-ttl-opts', 'data-ttl-val');

    function hideModal() { wrap.hidden = true; }
    closeBtn.addEventListener('click', hideModal);
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) hideModal();
    });
    window.addEventListener('keydown', function (e) {
      if (!wrap.hidden && e.key === 'Escape') hideModal();
    });

    genBtn.addEventListener('click', async function () {
      var endpoint = getShareEndpoint();
      if (!endpoint || !activeDataKeyHex) {
        errBox.textContent = '请先完成动态口令登录再生成分享链接。';
        return;
      }
      var target = getCurrentTarget();
      var scopeChoice = wrap.querySelector('#share-scope-opts .on').getAttribute('data-scope-val');
      var ttlSeconds = Number(wrap.querySelector('#share-ttl-opts .on').getAttribute('data-ttl-val') || 604800);
      var scope = scopeChoice === 'all' ? 'all' : target;

      errBox.textContent = '';
      genBtn.disabled = true;
      genBtn.textContent = '正在生成签名链接…';

      try {
        var resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataKey: activeDataKeyHex, ttlSeconds: ttlSeconds, scope: scope })
        });
        var data = await resp.json().catch(function () { return {}; });
        if (!resp.ok || !data.ok || !data.shareToken) {
          errBox.textContent = data.error || '生成分享链接失败，请确认鉴权服务已更新。';
          return;
        }
        var ghPath = target === 'index.html' ? '' : target;
        var shareUrl = GITHUB_SITE_BASE + ghPath + '#s=' + encodeURIComponent(data.shareToken);
        urlInput.value = shareUrl;
        resBox.hidden = false;
        var copiedText = '';
        try {
          await copyText(shareUrl);
          copiedText = '已复制到剪贴板 · ';
        } catch (ce) {
          copiedText = '请手动复制上方链接 · ';
        }
        metaEl.textContent = copiedText + '有效期至 ' + formatDateTime(data.expiresAt) + (scope === 'all' ? '（全站可访问）' : '（仅限当前内容，已隐藏左侧其它模块）');
      } catch (err) {
        errBox.textContent = '请求鉴权服务失败，请检查网络连接或 Worker 配置。';
      } finally {
        genBtn.disabled = false;
        genBtn.textContent = '生成并复制 GitHub 链接';
      }
    });

    copyBtn.addEventListener('click', function () {
      if (!urlInput.value) return;
      copyText(urlInput.value).then(function () {
        copyBtn.textContent = '已复制 ✓';
        setTimeout(function () { copyBtn.textContent = '复制'; }, 1600);
      }).catch(function () {
        urlInput.select();
      });
    });

    shareModalEl = wrap;
    return wrap;
  }

  function openShareModal() {
    if (shareMode) return;
    var modal = ensureShareModal();
    var target = getCurrentTarget();
    modal.querySelector('#share-target-label').textContent = '当前目标：' + describeTarget(target);
    modal.querySelector('#share-result').hidden = true;
    modal.querySelector('#share-err').textContent = '';
    modal.hidden = false;
  }

  function bindGlobalSiteActions() {
    var yEl = appShell.querySelector('#y');
    if (yEl) yEl.textContent = new Date().getFullYear();

    appShell.querySelectorAll('[data-site-lock]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
        try { sessionStorage.removeItem(SHARE_SESSION_KEY); } catch (e) {}
        if (window.__cleanupTraining) window.__cleanupTraining();
        if (window.__cleanupProjects) window.__cleanupProjects();
        location.reload();
      });
    });

    if (shareMode && shareScope && shareScope !== 'all') {
      document.documentElement.classList.add('share-isolated');
      appShell.querySelectorAll('.side').forEach(function (nav) {
        nav.remove();
      });
    } else {
      document.documentElement.classList.remove('share-isolated');
      if (shareMode) {
        appShell.querySelectorAll('.side a[target="_blank"], .side [data-site-lock], .side a.me').forEach(function (el) {
          el.hidden = true;
          el.style.display = 'none';
        });
      }
    }

    appShell.querySelectorAll('[data-site-share]').forEach(function (btn) {
      if (shareMode) {
        btn.hidden = true;
        btn.style.display = 'none';
      } else {
        btn.addEventListener('click', openShareModal);
      }
    });

    appShell.querySelectorAll('[data-cert-zoom]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var img = btn.querySelector('img');
        if (!img || !img.src) return;
        var lb = document.getElementById('cert-lb');
        if (!lb) {
          lb = document.createElement('div');
          lb.id = 'cert-lb';
          lb.className = 'cert-lb';
          lb.hidden = true;
          lb.setAttribute('role', 'dialog');
          lb.setAttribute('aria-modal', 'true');
          lb.setAttribute('aria-label', '认证证书大图预览');
          lb.innerHTML = '<button type="button" class="cert-lb-close" aria-label="关闭">×</button><img alt="认证证书大图">';
          document.body.appendChild(lb);
          var closeLb = function () { lb.hidden = true; };
          lb.querySelector('.cert-lb-close').addEventListener('click', closeLb);
          lb.addEventListener('click', function (e) {
            if (e.target === lb) closeLb();
          });
          window.addEventListener('keydown', function (e) {
            if (!lb.hidden && e.key === 'Escape') closeLb();
          });
        }
        var lbImg = lb.querySelector('img');
        lbImg.src = img.src;
        lbImg.alt = img.alt || '认证证书';
        lb.hidden = false;
      });
    });

    if (window.__initTrainingPlayer) {
      window.__initTrainingPlayer(appShell);
    }
    if (window.__initProjectsView) {
      window.__initProjectsView(appShell);
    }

    if (shareMode) {
      appShell.querySelectorAll('.course-bar').forEach(function (bar) {
        var hasVisible = Array.prototype.some.call(bar.children, function (ch) {
          if (ch.hidden || ch.style.display === 'none') return false;
          if (ch.classList.contains('course-actions')) {
            return Array.prototype.some.call(ch.children, function (sub) {
              return !sub.hidden && sub.style.display !== 'none';
            });
          }
          return true;
        });
        if (!hasVisible) bar.hidden = true;
      });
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
    document.documentElement.classList.remove('share-checking');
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

      shareMode = false;
      shareScope = '';
      try { sessionStorage.removeItem(SHARE_SESSION_KEY); } catch (e) {}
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

  async function verifyShareToken(token) {
    var endpoint = (window.__AUTH_ENDPOINT || '').trim();
    if (!endpoint) return { ok: false, error: '未配置验证地址' };
    var resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareToken: token, target: getCurrentTarget() })
    });
    var data = await resp.json().catch(function () { return {}; });
    if (!resp.ok || !data.ok || !data.dataKey) {
      return { ok: false, error: data.error || '分享链接已过期或无访问权限，请输入动态口令' };
    }
    return {
      ok: true,
      dataKey: data.dataKey,
      scope: data.scope || 'all',
      expiresAt: data.expiresAt || 0
    };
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

  (async function boot() {
    var hashShareToken = extractShareTokenFromHash();

    // 1. 优先检查站主本人的常规口令缓存
    var cached = '';
    try { cached = sessionStorage.getItem(SESSION_KEY) || ''; } catch (e) {}
    if (cached && !hashShareToken) {
      try {
        shareMode = false;
        await mountDecryptedPage(cached);
        if (window.__leaveSplash) window.__leaveSplash();
        return;
      } catch (e) {
        try { sessionStorage.removeItem(SESSION_KEY); } catch (err) {}
      }
    }

    // 2. 若带分享链接 token 或处于分享会话，向服务端实时核验署名、过期时间及 scope
    var activeShareToken = hashShareToken;
    if (!activeShareToken) {
      try {
        var saved = JSON.parse(sessionStorage.getItem(SHARE_SESSION_KEY) || 'null');
        if (saved && saved.token) activeShareToken = saved.token;
      } catch (e) {}
    }

    if (activeShareToken) {
      try {
        var res = await verifyShareToken(activeShareToken);
        if (res.ok) {
          shareMode = true;
          shareScope = res.scope;
          try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
          try {
            sessionStorage.setItem(SHARE_SESSION_KEY, JSON.stringify({
              token: activeShareToken,
              scope: res.scope,
              expiresAt: res.expiresAt
            }));
          } catch (e) {}
          await mountDecryptedPage(res.dataKey);
          document.documentElement.classList.remove('share-checking');
          if (window.__leaveSplash) window.__leaveSplash();
          return;
        }
        if (hashShareToken || activeShareToken) {
          try { sessionStorage.removeItem(SHARE_SESSION_KEY); } catch (e) {}
          document.documentElement.classList.add('splashing');
          showError(res.error);
          return;
        }
      } catch (e) {
        try { sessionStorage.removeItem(SHARE_SESSION_KEY); } catch (err) {}
        document.documentElement.classList.add('splashing');
        showError('分享验证请求失败，请使用动态口令解锁。');
        return;
      }
    }

    document.documentElement.classList.remove('share-checking');
    document.documentElement.classList.add('splashing');
  })();
})();
