/* 培训中心通用 PPT 课件播放器（无明文数据与密钥，由 auth-gate.js 解密挂载后调用） */
(function () {
  var COURSES = {
    'idc-ops': {
      title: 'IDC 运维培训',
      sub: '布线 · 标签 · 排障实战',
      pages: 25,
      encUrl: 'assets/idc-ops-slides.enc'
    },
    'company-overview': {
      title: '正阳恒卓企业介绍',
      sub: '智算中心与全栈能力全景',
      pages: 36,
      encUrl: 'assets/company-overview-slides.enc'
    },
    'gpu-cluster-opt': {
      type: 'html',
      title: 'GPU 服务器集群优化',
      sub: '网络设计 · 性能调优 · 运维实战',
      pages: 92,
      encUrl: 'assets/gpu-cluster-opt.enc'
    }
  };

  var slidesCache = {};
  var htmlCache = {};
  var activeCourseId = '';
  var currentSlide = 0;

  window.__cleanupTraining = function () {
    Object.keys(slidesCache).forEach(function (cid) {
      (slidesCache[cid] || []).forEach(function (u) { URL.revokeObjectURL(u); });
    });
    Object.keys(htmlCache).forEach(function (cid) {
      if (htmlCache[cid]) URL.revokeObjectURL(htmlCache[cid]);
    });
    slidesCache = {};
    htmlCache = {};
    activeCourseId = '';
    currentSlide = 0;
  };

  async function decompressGzip(buf) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('NO_DECOMPRESSION_STREAM');
    }
    var stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
  }

  window.__initTrainingPlayer = function (rootEl) {
    var hub = rootEl.querySelector('#course-hub');
    var player = rootEl.querySelector('#course-player');
    var htmlPlayer = rootEl.querySelector('#course-html-player');
    if (!hub || !player) return;

    var titleEl = rootEl.querySelector('#ppt-course-title');
    var subEl = rootEl.querySelector('#ppt-course-sub');
    var noteEl = rootEl.querySelector('#ppt-course-note');
    var htmlTitleEl = rootEl.querySelector('#html-course-title');
    var htmlSubEl = rootEl.querySelector('#html-course-sub');
    var htmlNoteEl = rootEl.querySelector('#html-course-note');
    var htmlBadgeEl = rootEl.querySelector('#html-course-badge');
    var htmlStageEl = rootEl.querySelector('#html-course-stage');
    var htmlLoadingEl = rootEl.querySelector('#html-course-loading');
    var htmlFrameEl = rootEl.querySelector('#html-course-frame');
    var htmlFsBtn = rootEl.querySelector('#html-course-fs');
    var htmlExitFsBtn = rootEl.querySelector('#html-course-exit-fs');

    function renderSlideAt(idx) {
      var urls = slidesCache[activeCourseId] || [];
      if (!urls.length) return;
      currentSlide = Math.max(0, Math.min(urls.length - 1, idx));
      var imgEl = rootEl.querySelector('#ppt-img');
      var counterEl = rootEl.querySelector('#ppt-counter');
      var fsBadgeEl = rootEl.querySelector('#ppt-fs-badge');
      var prevBtn = rootEl.querySelector('#ppt-prev');
      var nextBtn = rootEl.querySelector('#ppt-next');
      var prevBtn2 = rootEl.querySelector('#ppt-prev2');
      var nextBtn2 = rootEl.querySelector('#ppt-next2');
      var thumbs = rootEl.querySelectorAll('#ppt-thumbs .ppt-thumb');

      if (imgEl) imgEl.src = urls[currentSlide];
      var label = (currentSlide + 1) + ' / ' + urls.length;
      if (counterEl) counterEl.textContent = label;
      if (fsBadgeEl) fsBadgeEl.textContent = label;
      if (prevBtn) prevBtn.disabled = currentSlide === 0;
      if (prevBtn2) prevBtn2.disabled = currentSlide === 0;
      if (nextBtn) nextBtn.disabled = currentSlide === urls.length - 1;
      if (nextBtn2) nextBtn2.disabled = currentSlide === urls.length - 1;

      thumbs.forEach(function (t, i) {
        var on = i === currentSlide;
        t.classList.toggle('on', on);
        if (on && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      });
    }

    function mountCourseViewer(courseId) {
      var urls = slidesCache[courseId] || [];
      var statusEl = rootEl.querySelector('#ppt-status');
      var viewerEl = rootEl.querySelector('#ppt-viewer');
      var singleEl = rootEl.querySelector('#ppt-single');
      var allEl = rootEl.querySelector('#ppt-all');
      var modeBtn = rootEl.querySelector('#ppt-mode');
      var allLabel = rootEl.querySelector('#ppt-all-label');
      var thumbsEl = rootEl.querySelector('#ppt-thumbs');
      var gridEl = rootEl.querySelector('#ppt-grid');

      if (modeBtn) modeBtn.textContent = '平铺全部 ' + urls.length + ' 页';
      if (allLabel) allLabel.textContent = '共 ' + urls.length + ' 页原版幻灯片';
      if (singleEl) singleEl.hidden = false;
      if (allEl) allEl.hidden = true;

      if (thumbsEl) {
        thumbsEl.innerHTML = '';
        urls.forEach(function (url, idx) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'ppt-thumb';
          b.innerHTML = '<img src="' + url + '" alt="第 ' + (idx + 1) + ' 页"><span>' + (idx + 1) + '</span>';
          b.addEventListener('click', function () { renderSlideAt(idx); });
          thumbsEl.appendChild(b);
        });
      }
      if (gridEl) {
        gridEl.innerHTML = '';
        urls.forEach(function (url, idx) {
          var div = document.createElement('div');
          div.className = 'ppt-grid-item';
          div.innerHTML = '<span class="ppt-grid-badge">' + (idx + 1) + ' / ' + urls.length + '</span><img src="' + url + '" alt="第 ' + (idx + 1) + ' 页" loading="lazy">';
          gridEl.appendChild(div);
        });
      }

      if (statusEl) statusEl.hidden = true;
      if (viewerEl) viewerEl.hidden = false;
      renderSlideAt(0);
    }

    async function loadCourseSlides(courseId) {
      var meta = COURSES[courseId];
      var statusEl = rootEl.querySelector('#ppt-status');
      var viewerEl = rootEl.querySelector('#ppt-viewer');
      if (!meta || !viewerEl) return;

      if (slidesCache[courseId] && slidesCache[courseId].length) {
        mountCourseViewer(courseId);
        return;
      }

      viewerEl.hidden = true;
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = '正在加载并解密原版 PPT 课件（共 ' + meta.pages + ' 页）…';
      }

      try {
        var plainBuf = await window.__decryptAsset(meta.encUrl);
        var view = new DataView(plainBuf);
        var count = view.getUint32(0, false);
        var offset = 4;
        var urls = [];
        for (var i = 0; i < count; i++) {
          var len = view.getUint32(offset, false);
          offset += 4;
          var slice = new Uint8Array(plainBuf, offset, len);
          offset += len;
          urls.push(URL.createObjectURL(new Blob([slice], { type: 'image/webp' })));
        }
        slidesCache[courseId] = urls;
        if (activeCourseId === courseId) mountCourseViewer(courseId);
      } catch (err) {
        if (activeCourseId === courseId && statusEl) {
          statusEl.textContent = '课件解密或加载失败，请刷新重试。';
        }
      }
    }

    async function loadHtmlCourse(courseId) {
      var meta = COURSES[courseId];
      if (!meta || !htmlFrameEl) return;

      if (htmlCache[courseId]) {
        if (htmlLoadingEl) htmlLoadingEl.hidden = true;
        htmlFrameEl.src = htmlCache[courseId];
        return;
      }

      htmlFrameEl.removeAttribute('src');
      if (htmlLoadingEl) {
        htmlLoadingEl.hidden = false;
        htmlLoadingEl.textContent = '正在加载并解密原版交互式课件（共 ' + meta.pages + ' 页）…';
      }

      try {
        var encBuf = await window.__decryptAsset(meta.encUrl);
        var htmlBuf = await decompressGzip(encBuf);
        var blobUrl = URL.createObjectURL(new Blob([htmlBuf], { type: 'text/html;charset=utf-8' }));
        htmlCache[courseId] = blobUrl;
        if (activeCourseId !== courseId) return;
        htmlFrameEl.onload = function () {
          if (htmlLoadingEl) htmlLoadingEl.hidden = true;
        };
        htmlFrameEl.src = blobUrl;
      } catch (err) {
        if (activeCourseId === courseId && htmlLoadingEl) {
          htmlLoadingEl.hidden = false;
          htmlLoadingEl.textContent = '课件解密或加载失败，请刷新重试。';
        }
      }
    }

    function openCourse(courseId) {
      var meta = COURSES[courseId];
      if (!meta) return;
      if (window.__isShareAllowed && !window.__isShareAllowed('training.html?course=' + encodeURIComponent(courseId))) return;
      activeCourseId = courseId;
      currentSlide = 0;
      hub.hidden = true;
      try { history.replaceState(null, '', '?course=' + encodeURIComponent(courseId)); } catch (e) {}
      window.scrollTo({ top: 0, behavior: 'smooth' });

      if (meta.type === 'html' && htmlPlayer) {
        player.hidden = true;
        htmlPlayer.hidden = false;
        if (htmlTitleEl) htmlTitleEl.textContent = meta.title;
        if (htmlSubEl) htmlSubEl.textContent = meta.sub;
        if (htmlBadgeEl) htmlBadgeEl.textContent = meta.title;
        if (htmlNoteEl) htmlNoteEl.textContent = '原版 ' + meta.pages + ' 页交互式 HTML 课件（支持 ← → 翻页、O 总览、N 讲者备注、F 全屏；经 gzip + AES-256-GCM 加密存储）';
        loadHtmlCourse(courseId);
        return;
      }

      if (htmlPlayer) htmlPlayer.hidden = true;
      if (titleEl) titleEl.textContent = meta.title;
      if (subEl) subEl.textContent = meta.sub;
      if (noteEl) noteEl.textContent = '原版 ' + meta.pages + ' 页 PPT 课件（经 AES-256-GCM 加密存储，已随身份验证自动解密）';
      player.hidden = false;
      loadCourseSlides(courseId);
    }

    function backToHub() {
      if (window.__isShareAllowed && !window.__isShareAllowed('training.html')) return;
      exitFullscreen();
      exitHtmlFullscreen();
      activeCourseId = '';
      player.hidden = true;
      if (htmlPlayer) htmlPlayer.hidden = true;
      if (htmlFrameEl) htmlFrameEl.removeAttribute('src');
      hub.hidden = false;
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    rootEl.querySelectorAll('[data-open-course]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        openCourse(btn.getAttribute('data-open-course'));
      });
    });

    rootEl.querySelectorAll('[data-back-hub]').forEach(function (btn) {
      btn.addEventListener('click', backToHub);
    });

    var prevBtn = rootEl.querySelector('#ppt-prev');
    var nextBtn = rootEl.querySelector('#ppt-next');
    var prevBtn2 = rootEl.querySelector('#ppt-prev2');
    var nextBtn2 = rootEl.querySelector('#ppt-next2');
    if (prevBtn) prevBtn.addEventListener('click', function () { renderSlideAt(currentSlide - 1); });
    if (prevBtn2) prevBtn2.addEventListener('click', function () { renderSlideAt(currentSlide - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { renderSlideAt(currentSlide + 1); });
    if (nextBtn2) nextBtn2.addEventListener('click', function () { renderSlideAt(currentSlide + 1); });

    var singleEl = rootEl.querySelector('#ppt-single');
    var allEl = rootEl.querySelector('#ppt-all');
    var modeBtn = rootEl.querySelector('#ppt-mode');
    var modeBtn2 = rootEl.querySelector('#ppt-mode2');
    if (modeBtn && singleEl && allEl) {
      modeBtn.addEventListener('click', function () { singleEl.hidden = true; allEl.hidden = false; });
    }
    if (modeBtn2 && singleEl && allEl) {
      modeBtn2.addEventListener('click', function () { allEl.hidden = true; singleEl.hidden = false; });
    }

    var stageEl = rootEl.querySelector('#ppt-stage');
    var fsBtnTop = rootEl.querySelector('#ppt-fs-top');
    var fsBtnCtrl = rootEl.querySelector('#ppt-fs');
    var slideImg = rootEl.querySelector('#ppt-img');

    function isFullscreenNow() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement || (stageEl && stageEl.classList.contains('is-fullscreen')));
    }

    function syncFullscreenUi() {
      var active = isFullscreenNow();
      document.documentElement.classList.toggle('ppt-fs-open', !!(stageEl && stageEl.classList.contains('is-fullscreen')));
      if (fsBtnTop) {
        var span = fsBtnTop.querySelector('span');
        if (span) span.textContent = active ? '退出全屏' : '全屏';
      }
      if (fsBtnCtrl) fsBtnCtrl.textContent = active ? '退出全屏' : '全屏播放 ⛶';
    }

    function enterFullscreen() {
      if (!stageEl) return;
      stageEl.classList.add('is-fullscreen');
      syncFullscreenUi();
      try {
        if (document.fullscreenEnabled && stageEl.requestFullscreen) {
          Promise.resolve(stageEl.requestFullscreen()).catch(function () {});
        } else if (document.webkitFullscreenEnabled && stageEl.webkitRequestFullscreen) {
          stageEl.webkitRequestFullscreen();
        }
      } catch (err) {}
    }

    function exitFullscreen() {
      if (stageEl) stageEl.classList.remove('is-fullscreen');
      syncFullscreenUi();
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          Promise.resolve(document.exitFullscreen()).catch(function () {});
        } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      } catch (err) {}
    }

    function toggleFullscreen() {
      if (isFullscreenNow()) exitFullscreen();
      else enterFullscreen();
    }

    if (fsBtnTop) fsBtnTop.addEventListener('click', toggleFullscreen);
    if (fsBtnCtrl) fsBtnCtrl.addEventListener('click', toggleFullscreen);
    if (slideImg) slideImg.addEventListener('dblclick', toggleFullscreen);

    function exitHtmlFullscreen() {
      if (htmlStageEl) htmlStageEl.classList.remove('is-fs');
      if (htmlExitFsBtn) htmlExitFsBtn.hidden = true;
      document.documentElement.classList.remove('ppt-fs-open');
      try {
        if (document.fullscreenElement === htmlStageEl && document.exitFullscreen) {
          Promise.resolve(document.exitFullscreen()).catch(function () {});
        } else if (document.webkitFullscreenElement === htmlStageEl && document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      } catch (err) {}
    }

    if (htmlFsBtn && htmlStageEl) {
      htmlFsBtn.addEventListener('click', function () {
        var enterWebFs = function () {
          htmlStageEl.classList.add('is-fs');
          if (htmlExitFsBtn) htmlExitFsBtn.hidden = false;
          document.documentElement.classList.add('ppt-fs-open');
        };
        if (htmlStageEl.requestFullscreen) {
          htmlStageEl.requestFullscreen().catch(enterWebFs);
        } else if (htmlStageEl.webkitRequestFullscreen) {
          try { htmlStageEl.webkitRequestFullscreen(); } catch (e) { enterWebFs(); }
        } else {
          enterWebFs();
        }
      });
    }
    if (htmlExitFsBtn) {
      htmlExitFsBtn.addEventListener('click', exitHtmlFullscreen);
    }

    if (!window._pptGlobalBound) {
      window._pptGlobalBound = true;
      document.addEventListener('fullscreenchange', function () {
        var st = rootEl.querySelector('#ppt-stage');
        if (!document.fullscreenElement && st) st.classList.remove('is-fullscreen');
        var hst = rootEl.querySelector('#html-course-stage');
        var hext = rootEl.querySelector('#html-course-exit-fs');
        if (!document.fullscreenElement && hst) {
          hst.classList.remove('is-fs');
          if (hext) hext.hidden = true;
        }
        syncFullscreenUi();
      });
      document.addEventListener('webkitfullscreenchange', function () {
        var st = rootEl.querySelector('#ppt-stage');
        if (!document.webkitFullscreenElement && st) st.classList.remove('is-fullscreen');
        var hst = rootEl.querySelector('#html-course-stage');
        var hext = rootEl.querySelector('#html-course-exit-fs');
        if (!document.webkitFullscreenElement && hst) {
          hst.classList.remove('is-fs');
          if (hext) hext.hidden = true;
        }
        syncFullscreenUi();
      });
      window.addEventListener('keydown', function (e) {
        var urls = slidesCache[activeCourseId] || [];
        if (player.hidden || !singleEl || singleEl.hidden || !urls.length) return;
        if (e.key === 'ArrowLeft') renderSlideAt(currentSlide - 1);
        else if (e.key === 'ArrowRight') renderSlideAt(currentSlide + 1);
        else if ((e.key === 'f' || e.key === 'F')) toggleFullscreen();
        else if (e.key === 'Escape') exitFullscreen();
      });
    }

    if (window.__isShareMode && window.__isShareMode() && window.__isShareAllowed && !window.__isShareAllowed('training.html')) {
      rootEl.querySelectorAll('[data-back-hub]').forEach(function (b) { b.hidden = true; });
    }

    try {
      var params = new URLSearchParams(location.search);
      var initialCourse = params.get('course');
      if (initialCourse && COURSES[initialCourse]) openCourse(initialCourse);
    } catch (e) {}
  };
})();
