/* 开屏极光背景渲染：高性能低负载 WebGL 片元着色器（自动降采样 + 30fps 节流，含 Canvas 2D 兜底） */
(function () {
  var splash = document.getElementById('splash');
  var canvas = document.getElementById('splash-canvas');
  if (!splash || !canvas) return;

  var startTime = performance.now();
  var finished = false;
  var rafId = 0;
  var onResize = function () {};

  window.__leaveSplash = function () {
    if (finished) return;
    finished = true;
    splash.classList.add('is-leaving');
    document.documentElement.classList.remove('splashing');
    setTimeout(function () {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      splash.classList.add('is-hidden');
    }, 980);
  };

  if (!document.documentElement.classList.contains('splashing')) {
    splash.classList.add('is-hidden');
    return;
  }

  var pointerX = 0, pointerY = 0, smoothPX = 0, smoothPY = 0;
  window.addEventListener('pointermove', function (e) {
    pointerX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    pointerY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  }, { passive: true });

  var gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' })
        || canvas.getContext('experimental-webgl');

  var vertSrc = [
    'attribute vec2 a_pos;',
    'void main() {',
    '  gl_Position = vec4(a_pos, 0.0, 1.0);',
    '}'
  ].join('\n');

  // 精简为 3 层 FBM + 2 层主极光，保留 highp float 精度避免噪点阶梯，大幅降低 GPU 负载
  var fragSrc = [
    'precision highp float;',
    'uniform vec2 u_res;',
    'uniform float u_time;',
    'uniform vec2 u_mouse;',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(234.34, 435.345));',
    '  p += dot(p, p + 34.23);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash21(i);',
    '  float b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0));',
    '  float d = hash21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    '',
    'float fbm(vec2 p) {',
    '  float v = 0.0;',
    '  float a = 0.52;',
    '  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);',
    '  for (int i = 0; i < 3; i++) {',
    '    v += a * noise(p);',
    '    p = rot * p * 2.04;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'float stars(vec2 uv, float scale, float t) {',
    '  vec2 gv = fract(uv * scale) - 0.5;',
    '  vec2 id = floor(uv * scale);',
    '  float h = hash21(id);',
    '  if (h < 0.84) return 0.0;',
    '  vec2 offset = vec2(hash21(id + 11.3), hash21(id + 27.9)) - 0.5;',
    '  float d = length(gv - offset * 0.72);',
    '  float size = mix(0.03, 0.085, fract(h * 19.7));',
    '  float star = smoothstep(size, 0.0, d);',
    '  float twinkle = 0.65 + 0.35 * sin(t * (1.2 + fract(h * 7.3) * 2.6) + h * 40.0);',
    '  return star * twinkle * smoothstep(0.84, 1.0, h);',
    '}',
    '',
    'vec3 auroraLayer(vec2 uv, float t, float xShift, float yBase, float slope, float amp, float freq, float curtainScale, float purpleBias) {',
    '  float x = uv.x + xShift;',
    '  float wave = sin(x * freq + t * 0.42) * amp',
    '             + cos(x * freq * 1.85 - t * 0.31) * (amp * 0.52)',
    '             + (noise(vec2(x * 2.4 + t * 0.08, t * 0.06)) - 0.5) * 0.12;',
    '  float ribbonY = yBase + slope * uv.x + wave;',
    '  float dy = uv.y - ribbonY;',
    '  float verticalMask = dy >= 0.0 ? exp(-dy * curtainScale) : exp(dy * 28.0);',
    '  verticalMask *= smoothstep(0.92, 0.55, dy) * smoothstep(-0.22, -0.05, dy);',
    '  float rayNoise = fbm(vec2(x * 10.0 - dy * 1.3 + t * 0.16, dy * 1.1 - t * 0.09));',
    '  float fineRays = 0.6 + 0.4 * sin(x * 42.0 + rayNoise * 6.5 + t * 0.85);',
    '  float shimmer = smoothstep(0.18, 0.9, rayNoise) * fineRays;',
    '  float edgeGlow = exp(-abs(dy) * 24.0) * (0.55 + 0.7 * rayNoise);',
    '  float intensity = verticalMask * (0.45 + 0.92 * shimmer) + edgeGlow * 0.68;',
    '  vec3 cGreen  = vec3(0.05, 0.98, 0.48);',
    '  vec3 cCyan   = vec3(0.04, 0.84, 0.96);',
    '  vec3 cBlue   = vec3(0.14, 0.52, 0.98);',
    '  vec3 cPurple = vec3(0.62, 0.30, 0.92);',
    '  vec3 cPink   = vec3(0.86, 0.36, 0.78);',
    '  float hNorm = clamp(dy * 2.35, 0.0, 1.0);',
    '  vec3 col = mix(cGreen, cCyan, smoothstep(0.0, 0.26, hNorm));',
    '  col = mix(col, mix(cBlue, cPurple, purpleBias), smoothstep(0.22, 0.62, hNorm));',
    '  col = mix(col, mix(cPurple, cPink, 0.45), smoothstep(0.55, 1.0, hNorm));',
    '  float sideFade = smoothstep(-0.08, 0.22, uv.x) * smoothstep(1.12, 0.78, uv.x);',
    '  return col * intensity * (0.55 + 0.45 * sideFade);',
    '}',
    '',
    'float mountainProfile(float x) {',
    '  float leftSlope = 0.34 * smoothstep(0.68, 0.0, x);',
    '  float rightHill = 0.19 * smoothstep(0.45, 1.08, x);',
    '  float valley = -0.05 * exp(-pow((x - 0.56) * 4.5, 2.0));',
    '  float detail = (fbm(vec2(x * 5.5 + 1.3, 2.4)) - 0.5) * 0.13;',
    '  return 0.09 + leftSlope + rightHill + valley + detail;',
    '}',
    '',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / u_res.xy;',
    '  vec2 aspectUV = vec2((uv.x - 0.5) * (u_res.x / max(1.0, u_res.y)) + 0.5, uv.y);',
    '  vec2 mShift = u_mouse * vec2(0.022, 0.012);',
    '  float t = u_time;',
    '  vec3 skyBottom = mix(vec3(0.02, 0.12, 0.25), vec3(0.08, 0.15, 0.32), uv.x);',
    '  vec3 skyTop    = mix(vec3(0.012, 0.055, 0.15), vec3(0.11, 0.085, 0.26), uv.x);',
    '  vec3 sky = mix(skyBottom, skyTop, smoothstep(0.05, 0.95, uv.y));',
    '  float horizonPink = exp(-pow((uv.x - 0.82) * 3.8, 2.0)) * exp(-pow((uv.y - 0.20) * 6.5, 2.0));',
    '  sky += vec3(0.46, 0.16, 0.35) * horizonPink * 0.65;',
    '  if (uv.y > 0.18) {',
    '    float st = stars(aspectUV + mShift * 0.25, 32.0, t) * 0.9;',
    '    sky += vec3(0.82, 0.91, 1.0) * st * smoothstep(0.18, 0.48, uv.y);',
    '  }',
    '  vec2 auv = uv + mShift;',
    '  vec3 aurora = vec3(0.0);',
    '  if (uv.y > 0.12) {',
    '    aurora += auroraLayer(auv, t, 0.0, 0.31, 0.22, 0.085, 4.2, 4.4, 0.35) * 0.95;',
    '    aurora += auroraLayer(auv, t * 0.88, 1.7, 0.44, 0.34, 0.105, 3.4, 3.6, 0.72) * 0.88;',
    '  }',
    '  vec3 col = sky + aurora * 0.8;',
    '  col = col / (1.0 + col * 0.26);',
    '  if (uv.y < 0.46) {',
    '    float mH = mountainProfile(uv.x + mShift.x * 0.45);',
    '    float mMask = smoothstep(mH + 0.005, mH - 0.005, uv.y);',
    '    if (mMask > 0.001) {',
    '      float snowNoise = noise(vec2(uv.x * 20.0, uv.y * 26.0));',
    '      float ridgeGlow = smoothstep(mH - 0.075, mH, uv.y);',
    '      vec3 rockDark = vec3(0.015, 0.028, 0.055);',
    '      vec3 snowTint = vec3(0.06, 0.24, 0.36) * (0.45 + 0.55 * snowNoise) + aurora * 0.12;',
    '      vec3 mountainCol = mix(rockDark, snowTint, ridgeGlow * snowNoise * 1.15);',
    '      float warmGlow = exp(-pow((uv.x - 0.44) * 16.0, 2.0)) * exp(-pow((uv.y - 0.11) * 22.0, 2.0));',
    '      mountainCol += vec3(0.75, 0.28, 0.10) * warmGlow * 0.65;',
    '      col = mix(col, mountainCol, mMask);',
    '    }',
    '  }',
    '  float vig = 1.0 - dot(uv - 0.5, uv - 0.5) * 0.36;',
    '  col *= vig;',
    '  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.94)), 1.0);',
    '}'
  ].join('\n');

  function compileShader(type, source) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  var program = null;
  if (gl) {
    var vs = compileShader(gl.VERTEX_SHADER, vertSrc);
    var fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
    if (vs && fs) {
      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        program = null;
      }
    }
  }

  // 限制渲染间隔约 33ms（30fps），极光缓慢漂移完全顺滑且大幅减轻主线程和 GPU 压力
  var lastFrame = 0;

  if (gl && program) {
    gl.useProgram(program);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    var uRes = gl.getUniformLocation(program, 'u_res');
    var uTime = gl.getUniformLocation(program, 'u_time');
    var uMouse = gl.getUniformLocation(program, 'u_mouse');

    // 将 WebGL 内部画布分辨率控制在最大 960px 宽，兼顾边缘平滑度与超低 GPU 负载
    onResize = function () {
      var scale = Math.min(0.75, 960 / Math.max(1, window.innerWidth));
      canvas.width = Math.max(360, Math.round(window.innerWidth * scale));
      canvas.height = Math.max(220, Math.round(window.innerHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    onResize();
    window.addEventListener('resize', onResize);

    var renderGL = function (now) {
      if (finished) return;
      rafId = requestAnimationFrame(renderGL);
      if (now - lastFrame < 32) return;
      lastFrame = now;
      smoothPX += (pointerX - smoothPX) * 0.08;
      smoothPY += (pointerY - smoothPY) * 0.08;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, (now - startTime) / 1000);
      gl.uniform2f(uMouse, smoothPX, smoothPY);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    rafId = requestAnimationFrame(renderGL);
  } else {
    var ctx = canvas.getContext('2d');
    var w = 0, h = 0;
    var stars2D = [];
    for (var i = 0; i < 90; i++) {
      stars2D.push({ x: Math.random(), y: Math.random() * 0.72, r: 0.5 + Math.random() * 1.0, p: Math.random() * 6.28 });
    }
    onResize = function () {
      w = Math.min(960, window.innerWidth);
      h = Math.round(w * (window.innerHeight / Math.max(1, window.innerWidth)));
      canvas.width = Math.max(320, w);
      canvas.height = Math.max(200, h);
    };
    onResize();
    window.addEventListener('resize', onResize);

    var render2D = function (now) {
      if (finished) return;
      rafId = requestAnimationFrame(render2D);
      if (now - lastFrame < 32) return;
      lastFrame = now;
      var t = (now - startTime) / 1000;
      var sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, '#04152d');
      sky.addColorStop(0.55, '#091b3a');
      sky.addColorStop(1, '#1b1636');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      for (var s = 0; s < stars2D.length; s++) {
        var st = stars2D[s];
        ctx.fillStyle = 'rgba(226, 240, 255, ' + (0.35 + 0.45 * Math.sin(t * 1.8 + st.p)).toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var band = 0; band < 2; band++) {
        var yOff = h * (0.52 - band * 0.09);
        var grad = ctx.createLinearGradient(0, yOff + 40, 0, yOff - h * 0.42);
        grad.addColorStop(0, 'rgba(16, 245, 130, 0.55)');
        grad.addColorStop(0.35, 'rgba(34, 211, 238, 0.36)');
        grad.addColorStop(0.75, 'rgba(168, 85, 247, 0.22)');
        grad.addColorStop(1, 'rgba(168, 85, 247, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, yOff + 60);
        for (var x = 0; x <= w; x += 32) {
          var nx = x / w;
          var wave = Math.sin(nx * 4.5 + t * (0.5 + band * 0.15) + band) * h * 0.07;
          ctx.lineTo(x, yOff - nx * h * 0.22 + wave);
        }
        ctx.lineTo(w, 0);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = '#040914';
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, h * 0.66);
      ctx.lineTo(w * 0.28, h * 0.74);
      ctx.lineTo(w * 0.54, h * 0.87);
      ctx.lineTo(w * 0.82, h * 0.78);
      ctx.lineTo(w, h * 0.72);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    };
    rafId = requestAnimationFrame(render2D);
  }
})();
