/* STARLINK — 三段式轨道叙事开场 v7
 * 01 建立链路 → 02 轨道解算 → 03 星座就绪 → 自然揭开主体
 * 保留 window.Splash.play / setCount 与 splash:done 事件，主站逻辑无需改动。
 * 视频已移出开屏，位于主页「介绍影像」栏目。 */
(function () {
  'use strict';

  var el = document.getElementById('splash');
  if (!el) return;

  var KEY = 'starlink.splash.v1';
  var DURATION = 5400;
  var SHORT = 1800;
  var PHASES = [
    { at: 0, label: '01 / 建立链路' },
    { at: 1300, label: '02 / 轨道解算' },
    { at: 2900, label: '03 / 星座就绪' }
  ];

  var enterBtn = document.getElementById('sp-enter');
  var skipBtn = document.getElementById('sp-skip');
  var countEl = document.getElementById('sp-count');
  var beatLabel = document.getElementById('op-beat-label');
  var bars = Array.prototype.slice.call(el.querySelectorAll('.op-beat-bars i'));
  var hudClock = document.getElementById('op-hud-clock');
  var svg = el.querySelector('.op-orbits');

  var target = 10608;
  var visible = false, finished = false;
  var timers = [], hideTimer = 0, countTimer = 0, clockTimer = 0;
  var rafCount = 0, rafParallax = 0, parallaxPending = false;
  var px = 0, py = 0, finePointer = false;
  var returnFocus = null;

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
    if (Number(n) > 0) {
      target = Number(n);
      if (countEl && !visible) countEl.textContent = fmt(target);
    }
  }

  function setPhase(i) {
    el.dataset.phase = String(i + 1);
    if (beatLabel) beatLabel.textContent = PHASES[i].label;
    for (var j = 0; j < bars.length; j++) bars[j].classList.toggle('on', j <= i);
  }

  function clearTimers() {
    for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
    timers = [];
  }

  function restartAnimations() {
    var nodes = el.querySelectorAll(
      '.op-grid, .op-scan, .op-hud, .op-planet, .op-planet-halo, .op-orbit-ring, ' +
      '.op-ping, .op-satellite, .op-readout, .op-kicker, .op-letter, .op-rule, ' +
      '.op-rule i, .op-sub, .op-meta, .op-actions, .op-beats, .op-progress i'
    );
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].style.animation = 'none';
      void nodes[i].offsetWidth;
      nodes[i].style.animation = '';
    }
  }

  function animateCount() {
    if (!countEl) return;
    countTimer = setTimeout(function () {
      var start = performance.now(), dur = 1400;
      function step(now) {
        if (!visible) return;
        var t = Math.min(1, (now - start) / dur);
        var e = 1 - Math.pow(1 - t, 3);
        countEl.textContent = fmt(Math.round(target * e));
        if (t < 1) rafCount = requestAnimationFrame(step);
      }
      rafCount = requestAnimationFrame(step);
    }, 1700);
  }

  function onMove(e) {
    var w = window.innerWidth || 1, h = window.innerHeight || 1;
    px = (e.clientX / w - .5) * 2;
    py = (e.clientY / h - .5) * 2;
    if (parallaxPending) return;
    parallaxPending = true;
    rafParallax = requestAnimationFrame(function () {
      parallaxPending = false;
      el.style.setProperty('--px', px.toFixed(3));
      el.style.setProperty('--py', py.toFixed(3));
    });
  }
  function resetParallax() {
    px = 0; py = 0;
    el.style.setProperty('--px', '0');
    el.style.setProperty('--py', '0');
  }
  function unbindParallax() {
    el.removeEventListener('mousemove', onMove);
    el.removeEventListener('mouseleave', resetParallax);
    cancelAnimationFrame(rafParallax);
    parallaxPending = false;
    resetParallax();
  }

  function play(opts) {
    opts = opts || {};
    clearTimers();
    clearTimeout(countTimer);
    clearTimeout(hideTimer);
    cancelAnimationFrame(rafCount);
    visible = true;
    finished = false;
    returnFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    el.hidden = false;
    setBackgroundInert(true);
    el.classList.remove('is-leaving', 'is-fast');
    document.body.classList.remove('splash-reveal');
    setPhase(0);
    if (countEl) countEl.textContent = reduced() ? fmt(target) : '0';
    try { (enterBtn || el).focus({ preventScroll: true }); } catch (e) { }
    restartAnimations();

    try {
      if (svg) { svg.setCurrentTime(0); if (reduced()) svg.pauseAnimations(); else svg.unpauseAnimations(); }
    } catch (e) { }

    if (hudClock) hudClock.textContent = utc();
    sfx('open');

    var total = reduced() ? SHORT : DURATION;
    if (reduced()) {
      setPhase(PHASES.length - 1);
      if (countEl) countEl.textContent = fmt(target);
    } else {
      timers.push(setTimeout(function () { setPhase(1); }, PHASES[1].at));
      timers.push(setTimeout(function () { setPhase(2); }, PHASES[2].at));
      animateCount();
    }
    timers.push(setTimeout(function () { finish(true); }, total));

    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(function () { if (hudClock && visible) hudClock.textContent = utc(); }, 1000);

    finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
    unbindParallax();
    if (!reduced() && finePointer) {
      el.addEventListener('mousemove', onMove);
      el.addEventListener('mouseleave', resetParallax);
    }

    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  }

  function finish(natural) {
    if (finished) return;
    finished = true;
    visible = false;
    clearTimers();
    clearTimeout(countTimer);
    cancelAnimationFrame(rafCount);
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
    }, reduced() ? 0 : (natural ? 900 : 420));
  }

  function bind() {
    if (enterBtn) enterBtn.addEventListener('click', function () { finish(false); });
    if (skipBtn) skipBtn.addEventListener('click', function () { finish(false); });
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
