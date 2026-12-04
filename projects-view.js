/* 项目分模块切换交互（由 auth-gate.js 解密挂载后调用） */
(function () {
  window.__initProjectsView = function (rootEl) {
    var hub = rootEl.querySelector('#project-hub');
    var details = rootEl.querySelectorAll('.project-detail');
    if (!hub || !details.length) return;

    function openProject(projectId) {
      var target = rootEl.querySelector('#project-' + projectId);
      if (!target) return;
      hub.hidden = true;
      details.forEach(function (d) { d.hidden = d !== target; });
      try { history.replaceState(null, '', '?project=' + encodeURIComponent(projectId)); } catch (e) {}
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function backToHub() {
      details.forEach(function (d) { d.hidden = true; });
      hub.hidden = false;
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    rootEl.querySelectorAll('[data-open-project]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openProject(btn.getAttribute('data-open-project'));
      });
    });

    rootEl.querySelectorAll('[data-back-project-hub]').forEach(function (btn) {
      btn.addEventListener('click', backToHub);
    });

    try {
      var params = new URLSearchParams(location.search);
      var initial = params.get('project');
      if (initial) openProject(initial);
    } catch (e) {}
  };
})();
