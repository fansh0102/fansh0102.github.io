/* 项目分模块与子模块交互（含加密 HTML 三维视图按需解密加载） */
(function () {
  var activeBlobUrls = [];

  window.__cleanupProjects = function () {
    activeBlobUrls.forEach(function (u) {
      try { URL.revokeObjectURL(u); } catch (e) {}
    });
    activeBlobUrls = [];
  };

  async function decompressGzip(buf) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('NO_DECOMPRESSION_STREAM');
    }
    var stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }

  async function ensureEncryptedIframe(submodEl) {
    var iframe = submodEl.querySelector('iframe[data-enc-html]');
    if (!iframe || iframe.dataset.loaded === '1' || iframe.dataset.loading === '1') return;

    var url = iframe.getAttribute('data-enc-html');
    var loadingEl = submodEl.querySelector('.rack-3d-loading');
    iframe.dataset.loading = '1';

    try {
      if (!window.__decryptAsset) throw new Error('NO_DECRYPTOR');
      var encBuf = await window.__decryptAsset(url);
      var htmlBuf = await decompressGzip(encBuf);
      var blobUrl = URL.createObjectURL(new Blob([htmlBuf], { type: 'text/html;charset=utf-8' }));
      activeBlobUrls.push(blobUrl);

      iframe.onload = function () {
        if (loadingEl) loadingEl.hidden = true;
      };
      iframe.src = blobUrl;
      iframe.dataset.loaded = '1';
    } catch (err) {
      if (loadingEl) {
        loadingEl.hidden = false;
        loadingEl.textContent = '三维视图加载失败，请刷新重试（' + (err && err.message ? err.message : 'ERROR') + '）';
      }
    } finally {
      delete iframe.dataset.loading;
    }
  }

  window.__initProjectsView = function (rootEl) {
    var hub = rootEl.querySelector('#project-hub');
    var details = rootEl.querySelectorAll('.project-detail');
    if (!hub || !details.length) return;

    function syncUrl(projectId, moduleId) {
      try {
        if (!projectId) {
          history.replaceState(null, '', location.pathname);
        } else if (moduleId) {
          history.replaceState(null, '', '?project=' + encodeURIComponent(projectId) + '&module=' + encodeURIComponent(moduleId));
        } else {
          history.replaceState(null, '', '?project=' + encodeURIComponent(projectId));
        }
      } catch (e) {}
    }

    function resetSubViews(projectEl) {
      var subhub = projectEl.querySelector('.project-subhub');
      var submods = projectEl.querySelectorAll('.project-submod');
      if (subhub) subhub.hidden = false;
      submods.forEach(function (m) { m.hidden = true; });
    }

    function applyShareScopeGuards() {
      if (!window.__isShareMode || !window.__isShareMode()) return;
      if (!window.__isShareAllowed('projects.html')) {
        rootEl.querySelectorAll('[data-back-project-hub]').forEach(function (b) { b.hidden = true; });
      }
      rootEl.querySelectorAll('[data-back-project-sub]').forEach(function (b) {
        var pid = b.getAttribute('data-back-project-sub');
        if (!window.__isShareAllowed('projects.html?project=' + encodeURIComponent(pid))) {
          b.hidden = true;
        }
      });
    }

    function openProject(projectId, moduleId) {
      var target = rootEl.querySelector('#project-' + projectId);
      if (!target) return;
      var dest = moduleId
        ? ('projects.html?project=' + encodeURIComponent(projectId) + '&module=' + encodeURIComponent(moduleId))
        : ('projects.html?project=' + encodeURIComponent(projectId));
      if (window.__isShareAllowed && !window.__isShareAllowed(dest)) return;
      hub.hidden = true;
      details.forEach(function (d) { d.hidden = d !== target; });

      if (moduleId) {
        var modEl = target.querySelector('#' + projectId + '-mod-' + moduleId);
        if (modEl) {
          var subhub = target.querySelector('.project-subhub');
          if (subhub) subhub.hidden = true;
          target.querySelectorAll('.project-submod').forEach(function (m) {
            m.hidden = m !== modEl;
          });
          syncUrl(projectId, moduleId);
          ensureEncryptedIframe(modEl);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
      }

      resetSubViews(target);
      syncUrl(projectId, '');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function backToHub() {
      if (window.__isShareAllowed && !window.__isShareAllowed('projects.html')) return;
      details.forEach(function (d) {
        d.hidden = true;
        resetSubViews(d);
      });
      hub.hidden = false;
      syncUrl('', '');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    rootEl.querySelectorAll('[data-open-project]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openProject(btn.getAttribute('data-open-project'));
      });
    });

    rootEl.querySelectorAll('[data-open-module]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var spec = btn.getAttribute('data-open-module') || '';
        var parts = spec.split(':');
        if (parts.length === 2) {
          openProject(parts[0], parts[1]);
        }
      });
    });

    rootEl.querySelectorAll('[data-back-project-hub]').forEach(function (btn) {
      btn.addEventListener('click', backToHub);
    });

    rootEl.querySelectorAll('[data-back-project-sub]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openProject(btn.getAttribute('data-back-project-sub'));
      });
    });

    rootEl.querySelectorAll('[data-fs-target]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var stage = rootEl.querySelector('#' + btn.getAttribute('data-fs-target'));
        if (!stage) return;
        var exitBtn = stage.querySelector('.rack-3d-exit-fs');
        var enterWebFs = function () {
          stage.classList.add('is-fs');
          if (exitBtn) exitBtn.hidden = false;
          document.documentElement.classList.add('ppt-fs-open');
        };
        if (stage.requestFullscreen) {
          stage.requestFullscreen().catch(enterWebFs);
        } else if (stage.webkitRequestFullscreen) {
          try { stage.webkitRequestFullscreen(); } catch (e) { enterWebFs(); }
        } else {
          enterWebFs();
        }
      });
    });

    rootEl.querySelectorAll('[data-exit-fs]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var stage = rootEl.querySelector('#' + btn.getAttribute('data-exit-fs'));
        if (!stage) return;
        stage.classList.remove('is-fs');
        btn.hidden = true;
        document.documentElement.classList.remove('ppt-fs-open');
      });
    });

    applyShareScopeGuards();

    try {
      var params = new URLSearchParams(location.search);
      var initProject = params.get('project');
      var initModule = params.get('module');
      if (initProject) openProject(initProject, initModule);
    } catch (e) {}
  };
})();
