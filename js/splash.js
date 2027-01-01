/* STARLINK — 开场动画 v8：星座点亮
 * 01 链路点亮 → 02 星座展开 → 03 星座就绪 → 光圈收束揭开主体
 * 场景由 Canvas 2D 实时绘制：地球、48 个轨道面与 1248 颗编队卫星。
 * 保留 window.Splash.play / setCount 与 splash:done 事件，主站逻辑无需改动。 */
(function () {
  'use strict';

  var el = document.getElementById('splash');
  if (!el) return;

  var KEY = 'starlink.splash.v1';
  var DURATION = 5600;
  var SHORT = 1800;
  var PHASES = [
    { at: 0, label: '01 / 链路点亮', hud: 'LINK ESTABLISHING' },
    { at: 900, label: '02 / 星座展开', hud: 'DEPLOYING CONSTELLATION' },
    { at: 3000, label: '03 / 星座就绪', hud: 'CONSTELLATION ONLINE' }
  ];
  var DEPLOY_START = 850, DEPLOY_SPREAD = 2350;
  var COUNT_START = 850, COUNT_END = 3050;

  var enterBtn = document.getElementById('sp-enter');
  var skipBtn = document.getElementById('sp-skip');
  var countEl = document.getElementById('sp-count');
  var beatLabel = document.getElementById('op-beat-label');
  var hudSub = document.getElementById('op-hud-sub');
  var hudClock = document.getElementById('op-hud-clock');
  var bars = Array.prototype.slice.call(el.querySelectorAll('.op-beat-bars i'));
  var canvas = document.getElementById('op-canvas');
  var ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;

  var target = 11153;
  var visible = false, finished = false, staticFrame = false;
  var timers = [], hideTimer = 0, clockTimer = 0, rafScene = 0, startTime = 0;
  var countShown = -1;
  var px = 0, py = 0, parX = 0, parY = 0, finePointer = false;
  var returnFocus = null;

  /* ============================ 场景模型（一次性构建） ============================ */
  var TAU = Math.PI * 2;
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var rnd = mulberry32(20261220);
  var stars = [];
  for (var si = 0; si < 230; si++) {
    stars.push({
      x: rnd(), y: rnd(),
      s: rnd() < 0.12 ? 1.6 : (rnd() < 0.5 ? 1.1 : 0.8),
      a: 0.2 + rnd() * 0.5, ph: rnd() * TAU
    });
  }
  var dust = [];
  for (var lat = -72; lat <= 72; lat += 12) {
    var la = lat * Math.PI / 180, cl = Math.cos(la), sl = Math.sin(la);
    for (var lon = -180; lon < 180; lon += 12) {
      var lo = lon * Math.PI / 180;
      dust.push({ x: cl * Math.cos(lo), y: sl, z: cl * Math.sin(lo) });
    }
  }

  var SHELLS = [
    { inc: 53.16, r: 1.15, planes: 24, per: 34, w: 0.150, off: 0.00 },
    { inc: 70.0, r: 1.23, planes: 12, per: 24, w: 0.125, off: 0.21 },
    { inc: 97.6, r: 1.32, planes: 8, per: 18, w: 0.100, off: 0.07 }
  ];
  var totalPlanes = 0;
  SHELLS.forEach(function (d) { totalPlanes += d.planes; });
  var planes = [], sats = [];
  var planeIdx = 0;
  SHELLS.forEach(function (d, shellI) {
    var inc = d.inc * Math.PI / 180, ci = Math.cos(inc), si = Math.sin(inc);
    for (var k = 0; k < d.planes; k++) {
      var raan = d.off + k * (Math.PI / d.planes) + (rnd() - 0.5) * 0.02;
      var cO = Math.cos(raan), sO = Math.sin(raan);
      var p = {
        idx: planeIdx, shell: shellI, r: d.r,
        A: { x: d.r * cO, y: 0, z: d.r * sO },
        B: { x: -d.r * sO * ci, y: d.r * si, z: d.r * cO * ci },
        tAppear: DEPLOY_START + (planeIdx / Math.max(1, totalPlanes - 1)) * DEPLOY_SPREAD * 0.86 + (rnd() - 0.5) * 60,
        path: []
      };
      for (var m = 0; m < 72; m++) {
        var u = m / 72 * TAU, cu = Math.cos(u), su = Math.sin(u);
        p.path.push({
          x: p.A.x * cu + p.B.x * su,
          y: p.A.y * cu + p.B.y * su,
          z: p.A.z * cu + p.B.z * su
        });
      }
      planes.push(p);
      for (var j = 0; j < d.per; j++) {
        var u0 = (j / d.per) * TAU + k * 0.35 + shellI * 0.5;
        var order = (planeIdx + 0.85 * (j / d.per)) / (totalPlanes + 0.85);
        sats.push({
          p: p, c0: Math.cos(u0), s0: Math.sin(u0),
          tAppear: DEPLOY_START + order * DEPLOY_SPREAD,
          cyan: rnd() < 0.24, ring: rnd() < 0.3
        });
      }
      planeIdx++;
    }
  });

  /* ============================ 画布尺寸与构图 ============================ */
  var view = { w: 0, h: 0, dpr: 1, cx: 0, cy: 0, R: 100 };
  function fitCanvas() {
    var w = el.clientWidth || window.innerWidth;
    var h = el.clientHeight || window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.w = w; view.h = h; view.dpr = dpr;
    if (canvas) {
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    }
    var wide = w >= 720 && w / Math.max(1, h) > 1.15;
    if (wide) {
      view.cx = w * 0.69; view.cy = h * 0.47;
      view.R = Math.min(w * 0.155, h * 0.255, 240);
    } else if (h < 560) {
      view.cx = w * 0.5; view.cy = h * 0.255;
      view.R = Math.min(w * 0.20, h * 0.145, 150);
    } else if (w >= 760) {
      view.cx = w * 0.5; view.cy = h * 0.32;
      view.R = Math.min(w * 0.28, h * 0.20, 230);
    } else {
      var compact = h < 640;
      view.cx = w * 0.5;
      view.cy = h * (compact ? 0.30 : 0.325);
      view.R = Math.min(w * (compact ? 0.27 : 0.29), view.cy * (compact ? 0.64 : 0.68), 200);
    }
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    el.style.setProperty('--ox', (view.cx / view.w * 100).toFixed(2) + '%');
    el.style.setProperty('--oy', (view.cy / view.h * 100).toFixed(2) + '%');
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, t) { var x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  function easeOut(x) { return 1 - Math.pow(1 - x, 3); }

  /* ============================ 逐帧绘制 ============================ */
  function render(t) {
    if (!ctx) return;
    var w = view.w, h = view.h, cx = view.cx, cy = view.cy, R = view.R;
    var isStatic = staticFrame;
    ctx.clearRect(0, 0, w, h);

    var yaw = 0.55 + (isStatic ? 0.09 : t * 0.000016) + parX * 0.14;
    var tilt = 0.40 + parY * 0.08;
    var cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    var cosT = Math.cos(tilt), sinT = Math.sin(tilt);

    /* 背景辉光 */
    var glow = isStatic ? 1 : smooth(100, 1500, t);
    if (glow > 0) {
      var bg = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 3.0);
      bg.addColorStop(0, 'rgba(46,104,196,' + (0.20 * glow).toFixed(3) + ')');
      bg.addColorStop(0.45, 'rgba(34,74,150,' + (0.08 * glow).toFixed(3) + ')');
      bg.addColorStop(1, 'rgba(20,40,90,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
    }

    /* 星空 */
    var starA = isStatic ? 1 : smooth(0, 700, t);
    if (starA > 0) {
      for (var i = 0; i < stars.length; i++) {
        var st = stars[i];
        var tw = isStatic ? 1 : (0.62 + 0.38 * Math.sin(t * 0.0016 + st.ph));
        ctx.fillStyle = 'rgba(186,214,255,' + (st.a * tw * starA).toFixed(3) + ')';
        ctx.fillRect(st.x * w, st.y * h, st.s, st.s);
      }
    }

    /* 地球参数 */
    var earthIn = isStatic ? 1 : smooth(320, 1500, t);
    var eR = R * (0.90 + 0.10 * easeOut(earthIn));
    var spin = isStatic ? 0.62 : 0.62 + t * 0.000028;

    /* 初始信标：链路点亮 */
    if (!isStatic && earthIn < 1 && t < 1700) {
      var bIn = smooth(80, 320, t);
      var bOut = 1 - smooth(1150, 1650, t);
      if (bIn > 0 && bOut > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (var rI = 0; rI < 3; rI++) {
          var ph = (t - 200 - rI * 260) / 1100;
          if (ph > 0 && ph < 1) {
            ctx.strokeStyle = 'rgba(140,225,255,' + ((1 - ph) * 0.55 * bOut).toFixed(3) + ')';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(cx, cy, R * (0.06 + ph * 0.95), 0, TAU);
            ctx.stroke();
          }
        }
        var bg2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.26);
        bg2.addColorStop(0, 'rgba(255,255,255,' + (0.95 * bIn * bOut).toFixed(3) + ')');
        bg2.addColorStop(0.25, 'rgba(140,225,255,' + (0.55 * bIn * bOut).toFixed(3) + ')');
        bg2.addColorStop(1, 'rgba(80,170,255,0)');
        ctx.fillStyle = bg2;
        ctx.beginPath(); ctx.arc(cx, cy, R * 0.26, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    /* 轨道面（前 / 后半程分两次画，夹住地球实现遮挡） */
    function drawPlanes(front) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.lineWidth = 1;
      for (var pi = 0; pi < planes.length; pi++) {
        var p = planes[pi];
        var pa = isStatic ? 1 : clamp((t - p.tAppear) / 420, 0, 1);
        if (pa <= 0) continue;
        var baseA = (front ? 0.125 : 0.048) * pa;
        if (baseA < 0.008) continue;
        ctx.strokeStyle = 'rgba(118,190,255,' + baseA.toFixed(3) + ')';
        var path = p.path, open = false;
        ctx.beginPath();
        for (var m = 0; m <= path.length; m++) {
          var q = path[m % path.length];
          var x1 = q.x * cosY + q.z * sinY;
          var z1 = -q.x * sinY + q.z * cosY;
          var y2 = q.y * cosT - z1 * sinT;
          var z2 = q.y * sinT + z1 * cosT;
          var sx = cx + x1 * R, sy = cy - y2 * R;
          if ((z2 > 0) === front) {
            if (open) ctx.lineTo(sx, sy);
            else { ctx.moveTo(sx, sy); open = true; }
          } else open = false;
        }
        ctx.stroke();
      }
    }

    /* 卫星（前 / 后两遍） */
    var satScale = clamp(R / 220, 0.72, 1.15);
    var satSize = 1.6 * satScale;
    var cws = [], sws = [];
    for (var sh = 0; sh < SHELLS.length; sh++) {
      var ang = isStatic ? 2.6 : SHELLS[sh].w * t * 0.001;
      cws.push(Math.cos(ang)); sws.push(Math.sin(ang));
    }
    function drawSats(front) {
      ctx.globalCompositeOperation = 'lighter';
      for (var i = 0; i < sats.length; i++) {
        var s = sats[i];
        var age = isStatic ? 9999 : t - s.tAppear;
        if (age < 0) continue;
        var shl = s.p.shell;
        var cw = cws[shl], sw = sws[shl];
        var cu = s.c0 * cw - s.s0 * sw;
        var su = s.s0 * cw + s.c0 * sw;
        var A = s.p.A, B = s.p.B;
        var wx = A.x * cu + B.x * su, wy = A.y * cu + B.y * su, wz = A.z * cu + B.z * su;
        var x1 = wx * cosY + wz * sinY;
        var z1 = -wx * sinY + wz * cosY;
        var y2 = wy * cosT - z1 * sinT;
        var z2 = wy * sinT + z1 * cosT;
        var sx = cx + x1 * R, sy = cy - y2 * R;
        if ((z2 > 0) !== front) continue;
        var depth = clamp(z2 / s.p.r, -1, 1);
        if (!front) {
          var ddx = sx - cx, ddy = sy - cy;
          if (ddx * ddx + ddy * ddy < eR * eR * 0.985) continue;
        }
        var flash = age < 420 ? (1 - age / 420) : 0;
        var fadeIn = clamp(age / 180, 0, 1);
        if (front) {
          var sz = satSize * (0.78 + 0.42 * depth) * fadeIn;
          var al = (0.48 + 0.52 * depth) * (0.55 + 0.45 * fadeIn);
          if (flash > 0) {
            if (s.ring) {
              ctx.strokeStyle = 'rgba(150,232,255,' + (flash * 0.6).toFixed(3) + ')';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(sx, sy, 2 + (1 - flash) * 8, 0, TAU);
              ctx.stroke();
            }
            ctx.fillStyle = 'rgba(255,255,255,' + (0.45 + 0.55 * flash).toFixed(3) + ')';
            ctx.fillRect(sx - sz * 0.6, sy - sz * 0.6, sz * 1.2, sz * 1.2);
          }
          ctx.fillStyle = s.cyan
            ? 'rgba(103,232,249,' + al.toFixed(3) + ')'
            : 'rgba(228,244,255,' + al.toFixed(3) + ')';
          ctx.fillRect(sx - sz * 0.5, sy - sz * 0.5, sz, sz);
        } else {
          var bsz = satSize * 0.82;
          ctx.fillStyle = 'rgba(150,200,255,' + (0.34 * fadeIn).toFixed(3) + ')';
          ctx.fillRect(sx - bsz * 0.5, sy - bsz * 0.5, bsz, bsz);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    /* 地球 */
    function drawEarth() {
      var a = isStatic ? 1 : earthIn;
      if (a <= 0) return;
      ctx.globalCompositeOperation = 'source-over';
      var g = ctx.createRadialGradient(cx, cy, eR * 0.88, cx, cy, eR * 1.42);
      g.addColorStop(0, 'rgba(86,170,255,' + (0.30 * a).toFixed(3) + ')');
      g.addColorStop(0.45, 'rgba(60,130,235,' + (0.10 * a).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(40,90,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, eR * 1.42, 0, TAU); ctx.fill();

      var b = ctx.createRadialGradient(cx - eR * 0.38, cy - eR * 0.40, eR * 0.05, cx - eR * 0.05, cy - eR * 0.02, eR * 1.12);
      b.addColorStop(0, 'rgba(62,118,188,' + a + ')');
      b.addColorStop(0.34, 'rgba(22,50,92,' + a + ')');
      b.addColorStop(0.68, 'rgba(8,20,42,' + a + ')');
      b.addColorStop(1, 'rgba(3,8,18,' + a + ')');
      ctx.fillStyle = b;
      ctx.beginPath(); ctx.arc(cx, cy, eR, 0, TAU); ctx.fill();

      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, eR * 0.995, 0, TAU); ctx.clip();
      var yawE = yaw + spin;
      var cE = Math.cos(yawE), sE = Math.sin(yawE);
      ctx.fillStyle = 'rgba(130,205,255,' + (0.30 * a).toFixed(3) + ')';
      var dotS = Math.max(1, eR * 0.008);
      for (var d = 0; d < dust.length; d++) {
        var q = dust[d];
        var x1 = q.x * cE + q.z * sE;
        var z1 = -q.x * sE + q.z * cE;
        var y2 = q.y * cosT - z1 * sinT;
        var z2 = q.y * sinT + z1 * cosT;
        if (z2 <= 0.06) continue;
        ctx.fillRect(cx + x1 * eR - dotS * 0.5, cy - y2 * eR - dotS * 0.5, dotS, dotS);
      }
      var shd = ctx.createLinearGradient(cx - eR * 0.6, cy - eR * 0.55, cx + eR * 0.85, cy + eR * 0.85);
      shd.addColorStop(0, 'rgba(0,0,0,0)');
      shd.addColorStop(0.55, 'rgba(0,0,0,0)');
      shd.addColorStop(1, 'rgba(0,0,0,' + (0.55 * a).toFixed(3) + ')');
      ctx.fillStyle = shd;
      ctx.beginPath(); ctx.arc(cx, cy, eR, 0, TAU); ctx.fill();
      ctx.restore();

      ctx.lineWidth = Math.max(1, eR * 0.012);
      ctx.strokeStyle = 'rgba(150,224,255,' + (0.55 * a).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx, cy, eR * 0.998, 0, TAU); ctx.stroke();
      ctx.lineWidth = Math.max(1, eR * 0.02);
      ctx.strokeStyle = 'rgba(210,240,255,' + (0.35 * a).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(cx, cy, eR * 0.985, Math.PI * 1.06, Math.PI * 1.52); ctx.stroke();
    }

    drawPlanes(false);
    drawSats(false);
    drawEarth();
    drawPlanes(true);
    drawSats(true);
  }

  /* ============================ 计数 ============================ */
  function updateCount(t, isStatic) {
    if (!countEl) return;
    var v;
    if (isStatic) v = target;
    else {
      var x = clamp((t - COUNT_START) / (COUNT_END - COUNT_START), 0, 1);
      v = target - Math.round(target * Math.pow(1 - x, 3));
    }
    if (v !== countShown) { countShown = v; countEl.textContent = fmt(v); }
  }

  function frame(now) {
    if (!visible) return;
    var t = now - startTime;
    parX += (px - parX) * 0.06;
    parY += (py - parY) * 0.06;
    render(t);
    updateCount(t, false);
    if (visible) rafScene = requestAnimationFrame(frame);
  }

  /* ============================ 基础工具 ============================ */
  function setBackgroundInert(on) {
    var kids = document.body.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k === el || k.tagName === 'SCRIPT' || k.tagName === 'STYLE') continue;
      if (on) k.setAttribute('inert', '');
      else k.removeAttribute('inert');
    }
  }

  function splashFocusables() {
    return [enterBtn, skipBtn].filter(function (b) { return b && !b.hidden; });
  }

  function sfx(name) { try { if (window.Sfx && window.Sfx[name]) window.Sfx[name](); } catch (e) { } }
  function reduced() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function utc() { return new Date().toISOString().slice(11, 19) + ' UTC'; }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }

  function setCount(n) {
    n = Number(n);
    if (!(n > 0)) return;
    target = n;
    if (!visible) { if (countEl) countEl.textContent = fmt(target); }
    else if (staticFrame) { countShown = target; if (countEl) countEl.textContent = fmt(target); }
  }

  function setPhase(i) {
    el.dataset.phase = String(i + 1);
    if (beatLabel) beatLabel.textContent = PHASES[i].label;
    if (hudSub) hudSub.textContent = PHASES[i].hud;
    for (var j = 0; j < bars.length; j++) bars[j].classList.toggle('on', j <= i);
  }

  function clearTimers() {
    for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
    timers = [];
  }

  function restartAnimations() {
    var nodes = el.querySelectorAll(
      '.op-hud, .op-kicker, .op-letter, .op-rule, .op-rule i, .op-sub, .op-meta, .op-actions, .op-beats, .op-progress i'
    );
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].style.animation = 'none';
      void nodes[i].offsetWidth;
      nodes[i].style.animation = '';
    }
  }

  function onMove(e) {
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    px = clamp((e.clientX / w - 0.5) * 2, -1, 1);
    py = clamp((e.clientY / h - 0.5) * 2, -1, 1);
  }
  function resetParallax() { px = 0; py = 0; }
  function unbindParallax() {
    el.removeEventListener('mousemove', onMove);
    el.removeEventListener('mouseleave', resetParallax);
    px = 0; py = 0; parX = 0; parY = 0;
  }

  function onResize() {
    if (!visible) return;
    fitCanvas();
    if (reduced()) {
      staticFrame = true; render(DURATION); updateCount(DURATION, true); staticFrame = false;
    }
  }

  /* ============================ 播放与退场 ============================ */
  function play(opts) {
    opts = opts || {};
    clearTimers();
    clearTimeout(hideTimer);
    cancelAnimationFrame(rafScene);
    visible = true;
    finished = false;
    returnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    el.hidden = false;
    setBackgroundInert(true);
    el.classList.remove('is-leaving', 'is-fast');
    document.body.classList.remove('splash-reveal');
    setPhase(0);
    countShown = -1;
    fitCanvas();

    var red = reduced();
    if (red) {
      setPhase(PHASES.length - 1);
      staticFrame = true;
      render(DURATION);
      updateCount(DURATION, true);
      staticFrame = false;
      try { (enterBtn || el).focus({ preventScroll: true }); } catch (e) { }
    } else {
      restartAnimations();
      startTime = performance.now();
      rafScene = requestAnimationFrame(frame);
      try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
      timers.push(setTimeout(function () { setPhase(1); }, PHASES[1].at));
      timers.push(setTimeout(function () { setPhase(2); }, PHASES[2].at));
      timers.push(setTimeout(function () {
        if (visible && document.activeElement === el && enterBtn) {
          try { enterBtn.focus({ preventScroll: true }); } catch (e) { }
        }
      }, 1750));
    }

    if (hudClock) hudClock.textContent = utc();
    sfx('open');

    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(function () { if (hudClock && visible) hudClock.textContent = utc(); }, 1000);

    timers.push(setTimeout(function () { finish(true); }, red ? SHORT : DURATION));

    finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
    unbindParallax();
    if (!red && finePointer) {
      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', resetParallax);
    }
  }

  function finish(natural) {
    if (finished) return;
    finished = true;
    visible = false;
    clearTimers();
    cancelAnimationFrame(rafScene);
    unbindParallax();
    if (clockTimer) { clearInterval(clockTimer); clockTimer = 0; }

    el.classList.add('is-leaving');
    if (!natural) el.classList.add('is-fast');
    document.body.classList.add('splash-reveal');
    sfx(natural ? 'confirm' : 'tap');
    document.dispatchEvent(new CustomEvent('splash:done'));

    hideTimer = setTimeout(function () {
      el.hidden = true;
      el.classList.remove('is-leaving', 'is-fast');
      document.body.classList.remove('splash-reveal');
      hideTimer = 0;
      setBackgroundInert(false);
      var back = returnFocus;
      returnFocus = null;
      if (back && document.contains(back) && !el.contains(back)) {
        try { back.focus({ preventScroll: true }); } catch (e) { }
      }
      try { sessionStorage.setItem(KEY, '1'); } catch (e) { }
    }, reduced() ? 0 : (natural ? 900 : 440));
  }

  function bind() {
    if (enterBtn) enterBtn.addEventListener('click', function () { finish(false); });
    if (skipBtn) skipBtn.addEventListener('click', function () { finish(false); });
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', function (e) {
      if (!visible) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(false); return; }
      if (e.key === 'Tab') {
        var f = splashFocusables();
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1], active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !el.contains(active)) { e.preventDefault(); last.focus(); }
        } else if (active === last || !el.contains(active)) {
          e.preventDefault(); first.focus();
        }
        return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest('button')) {
        e.preventDefault();
        finish(false);
      }
    });
  }

  function boot() {
    bind();
    var params = new URLSearchParams(location.search);
    var force = params.get('splash') === '1';
    var off = params.get('splash') === '0';
    var seen = false;
    try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) { seen = false; }

    if (off) { el.hidden = true; return; }
    if (force || (!seen && !reduced())) {
      requestAnimationFrame(function () { setTimeout(function () { play({ force: force }); }, 40); });
    } else if (!seen) {
      play({ force: true });
    }
  }

  window.Splash = {
    play: function (o) { play(Object.assign({ force: true }, o || {})); },
    setCount: setCount
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
