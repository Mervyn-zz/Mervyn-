/* ============================================================
   kubai-effects.js — 五个 kubai 技能的行为层
   依赖：css/kubai-effects.css
   模块：HoloCard / RingCards / ScrollCards / ShockwaveGlow / Continuity
   全部渐进增强；任何一步失败都保持站点原有行为。
   ============================================================ */
(function () {
  'use strict';

  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var HAS_VT = typeof document.startViewTransition === 'function';

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function sfx(name) {
    try {
      var m = window.Sfx || (window.AudioFX && window.AudioFX.sfx);
      if (m && m[name]) m[name]();
    } catch (e) { /* 音效非必需 */ }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function onReady(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  /* ============================================================
     1) HOLO CARD —— 版本卡镭射化
     ============================================================ */
  var HoloCard = (function () {
    var FINISHES = ['prism', 'rainbow', 'pearl', 'sparkle', 'chrome'];
    var SEAL_DEG = [228, 285, 300, 235, 200];
    var cards = [];
    var raf = 0;
    var t0 = performance.now();

    function init() {
      var wrap = $('#ver-cards');
      if (!wrap) return;
      build(wrap);
      new MutationObserver(function () { build(wrap); }).observe(wrap, { childList: true });
      loop();
    }

    function build(wrap) {
      $$('.ver-card', wrap).forEach(function (card, i) {
        if (card.classList.contains('kb-holo')) return;
        var finish = FINISHES[i % FINISHES.length];
        card.classList.add('kb-holo');
        card.setAttribute('data-kb-finish', finish);
        card.style.setProperty('--kb-seal-hue', SEAL_DEG[i % SEAL_DEG.length]);

        // 把原有内容包进正面（保留原始 DOM 与事件）
        var face = document.createElement('div');
        face.className = 'kb-holo-face kb-holo-front';
        while (card.firstChild) face.appendChild(card.firstChild);
        card.appendChild(face);

        // 背面：从正面文本派生，不引入新数据
        var code = $('.ver-code', face);
        var name = $('.ver-cname', face);
        var role = $('.ver-crole', face);
        var scenes = $$('.ver-cfoot .ver-pill', face).map(function (x) { return x.textContent.trim(); });
        var back = document.createElement('div');
        back.className = 'kb-holo-face kb-holo-back';
        back.setAttribute('aria-hidden', 'true');
        back.innerHTML =
          '<div class="kb-holo-back-top"><span class="kb-holo-back-code">' + esc(code ? code.textContent : '') + '</span>' +
          '<span class="kb-holo-back-mark">ARCHIVE · REVERSE</span></div>' +
          '<div class="kb-holo-back-name">' + esc(name ? name.textContent : '') + '</div>' +
          '<div class="kb-holo-back-role">' + esc(role ? role.textContent : '') + '</div>' +
          '<div class="kb-holo-back-scenes">' + scenes.map(function (s) { return '<i>' + esc(s) + '</i>'; }).join('') + '</div>' +
          '<div class="kb-holo-back-seal"></div>';
        card.appendChild(back);

        // 光层
        ['kb-holo-foil', 'kb-holo-glare', 'kb-holo-rim', 'kb-holo-edge'].forEach(function (cls) {
          var l = document.createElement('div');
          l.className = 'kb-holo-layer ' + cls;
          l.setAttribute('aria-hidden', 'true');
          card.appendChild(l);
        });

        // 翻面触发（span 避免 button 内嵌 button）
        var flip = document.createElement('span');
        flip.className = 'kb-holo-flip';
        flip.setAttribute('role', 'button');
        flip.setAttribute('tabindex', '0');
        flip.setAttribute('aria-label', '翻看卡片背面');
        flip.textContent = '⟲';
        card.appendChild(flip);

        var st = { el: card, flip: flip, back: back, i: i,
          rx: 0, ry: 0, vrx: 0, vry: 0,
          lx: 34, ly: 22, vlx: 0, vly: 0,
          hover: 0, turned: 0, turnV: 0, target: 0 };
        cards.push(st);

        flip.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          st.target = st.target > .5 ? 0 : 1;
          flip.setAttribute('aria-pressed', st.target > .5 ? 'true' : 'false');
          back.setAttribute('aria-hidden', st.target > .5 ? 'false' : 'true');
          card.classList.add('flipping');
          setTimeout(function () { card.classList.remove('flipping'); }, 850);
          sfx('tap');
        });
        flip.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip.click(); }
        });

        card.addEventListener('pointermove', function (e) {
          if (e.target.closest('.kb-holo-flip')) return;
          var r = card.getBoundingClientRect();
          st.fx = (e.clientX - r.left) / r.width;
          st.fy = (e.clientY - r.top) / r.height;
          st.hasPointer = true;
        });
        card.addEventListener('pointerenter', function () { st.entered = true; });
        card.addEventListener('pointerleave', function () { st.entered = false; st.hasPointer = false; });
      });
    }

    function loop() {
      var dt = 1 / 60;
      var t = (performance.now() - t0) / 1000;
      for (var k = 0; k < cards.length; k++) {
        var s = cards[k];
        if (!s.el.isConnected) { cards.splice(k--, 1); continue; }

        var on = s.entered ? 1 : 0;
        s.hover += (on - s.hover) * (1 - Math.exp(-7 * dt));
        s.el.style.setProperty('--kb-on', s.hover.toFixed(3));

        // 翻转弹簧 stiffness 70 / damping 11
        s.turnV += (70 * (s.target - s.turned) - 11 * s.turnV) * dt;
        s.turned += s.turnV * dt;
        var faceRot = s.turned * 180;

        var tx = 0, ty = 0, tlx = 34, tly = 22;
        if (REDUCED) {
          // 无倾斜 / 无晃动
        } else if (s.hasPointer && s.fx != null) {
          tx = -((s.fy * 2 - 1)) * 12;
          ty = (s.fx * 2 - 1) * 12;
          tlx = s.fx * 100; tly = s.fy * 100;
        } else {
          tx = 2.2 * Math.sin(.9 * t + .6) + .8 * Math.sin(2.3 * t);
          ty = 3.2 * Math.sin(.7 * t) + .9 * Math.sin(1.9 * t + 1.2);
          tlx = 34 + ty * 3; tly = 22 - tx * 3;
        }
        // 倾斜弹簧 stiffness 140 / damping 15
        s.vrx += (140 * (tx - s.rx) - 15 * s.vrx) * dt; s.rx += s.vrx * dt;
        s.vry += (140 * (ty - s.ry) - 15 * s.vry) * dt; s.ry += s.vry * dt;
        // 光：无超调 stiffness 160 / damping 25.3
        s.vlx += (160 * (tlx - s.lx) - 25.3 * s.vlx) * dt; s.lx += s.vlx * dt;
        s.vly += (160 * (tly - s.ly) - 25.3 * s.vly) * dt; s.ly += s.vly * dt;

        var lift = s.target > .5 ? -10 : (s.el.classList.contains('active') ? -6 : (s.entered ? -8 : 0));
        s.el.style.setProperty('--kb-lift', lift.toFixed(2) + 'px');
        s.el.style.setProperty('--kb-rx', s.rx.toFixed(3) + 'deg');
        s.el.style.setProperty('--kb-ry', s.ry.toFixed(3) + 'deg');
        s.el.style.setProperty('--mx', s.lx.toFixed(2) + '%');
        s.el.style.setProperty('--my', s.ly.toFixed(2) + '%');
        s.el.style.setProperty('--kb-seal',
          (SEAL_DEG[s.i % SEAL_DEG.length] + s.ry * 6 + Math.atan2(s.ly - 50, s.lx - 50) * 86).toFixed(1) + 'deg');
        // 翻面：超过 90° 时切换可见面
        var showingBack = faceRot > 90;
        if (showingBack !== s.showingBack) {
          s.showingBack = showingBack;
          $('.kb-holo-front', s.el).style.visibility = showingBack ? 'hidden' : '';
          s.back.style.visibility = showingBack ? '' : 'hidden';
          s.el.classList.toggle('showing-back', showingBack);
        }
        // 把翻转叠加进卡片的 3D 变换（绕 Y），与倾斜合成
        s.el.style.setProperty('--kb-flip', faceRot.toFixed(2) + 'deg');
        s.el.style.transform = 'translate3d(0,' + lift.toFixed(2) + 'px,0) rotateX(' + s.rx.toFixed(3) + 'deg) rotateY(' + (s.ry + faceRot).toFixed(3) + 'deg)';
        // 镜像光：背面左右翻转
        s.back.style.setProperty('--mx', (100 - s.lx).toFixed(2) + '%');
        s.back.style.setProperty('--my', s.ly.toFixed(2) + '%');
      }
      raf = requestAnimationFrame(loop);
    }
    return { init: init };
  })();

  /* ============================================================
     2) RING CARDS —— 景深环形卡片（CSS 3D 降级路径）
     ============================================================ */
  var RingCards = (function () {
    var PALETTES = [
      ['#ff7a3d', '#ff3d77', '#ffc46b', '#7a2cff'],
      ['#00c2c7', '#2f6bff', '#9ff3e0', '#0b2a6f'],
      ['#ff8fb1', '#ffd1dc', '#b84dff', '#ff5a5f'],
      ['#ffe14d', '#7ee081', '#ff9f1c', '#2ec4b6'],
      ['#6a5cff', '#b18cff', '#ff7ad9', '#1b1464'],
      ['#2af598', '#009efd', '#b3ffab', '#12123a']
    ];
    var CFG = { pers: 860, rim: 160, dispersion: 25, flow: 20, corner: 32,
      persOut: 1500, blur: 14, fade: 50, cw: 150, ch: 250, gap: 18 };
    var N = 22, step = CFG.cw + CFG.gap, R = N * step / (2 * Math.PI);
    var stage, row, cards = [], offset = 0, bend = 1, bendTarget = 1;
    var dragging = false, dragX = 0, vel = 0, lastX = 0;
    var flowAngle = 0, lastT = 0, raf = 0;

    function init() {
      var reel = $('#view-reel');
      if (!reel) return;
      var bar = $('.lab-reel-bar', reel);
      if (!bar || $('.kb-ring-wrap', reel)) return;

      var wrap = document.createElement('div');
      wrap.className = 'kb-ring-wrap';
      wrap.setAttribute('aria-label', '官方影像环形展廊');
      wrap.innerHTML =
        '<div class="kb-ring-bar">' +
          '<div class="kb-ring-title"><span>IMMERSIVE REEL</span><b>官方影像 · 环形展廊</b></div>' +
          '<div class="kb-ring-seg" role="group" aria-label="视角切换">' +
            '<button type="button" data-view="in" class="active" aria-pressed="true">环内</button>' +
            '<button type="button" data-view="out" aria-pressed="false">环外</button>' +
          '</div>' +
          '<button type="button" class="kb-ring-tune" aria-expanded="false" aria-controls="kb-ring-panel">参数 ⚙</button>' +
        '</div>' +
        '<div class="kb-ring-stage" id="kb-ring-stage"><div class="kb-ring-row" id="kb-ring-row"></div>' +
          '<div class="kb-ring-progress"><i></i></div></div>' +
        '<div class="kb-ring-panel" id="kb-ring-panel">' +
          slider('pers', '透视', 600, 1400, CFG.pers, 'px') +
          slider('rim', '玻璃边', 0, 240, CFG.rim, 'px') +
          slider('dispersion', '色散', 0, 60, CFG.dispersion, '%') +
          slider('flow', '流速', 0, 60, CFG.flow, '%') +
          slider('corner', '圆角', 0, 60, CFG.corner, 'px') +
          slider('blur', '景深', 0, 30, CFG.blur, 'px') +
          slider('fade', '远端淡化', 0, 100, CFG.fade, '%') +
          '<button type="button" class="outline-btn kb-ring-reset">恢复默认</button>' +
        '</div>';
      bar.parentNode.insertBefore(wrap, bar);
      stage = $('.kb-ring-stage', wrap);
      row = $('.kb-ring-row', wrap);
      applyCfg();
      renderCards();
      bind(wrap);
      lastT = performance.now();
      raf = requestAnimationFrame(loop);
      // 影像馆每次重渲染时，同步卡片背面图片
      new MutationObserver(function () { renderCards(); })
        .observe($('#lab-reel-grid') || document.body, { childList: true, subtree: true });
    }

    function slider(key, label, min, max, val, unit) {
      return '<label>' + label + '<b data-kbv="' + key + '">' + val + unit + '</b>' +
        '<input type="range" data-kbk="' + key + '" min="' + min + '" max="' + max + '" value="' + val + '"></label>';
    }

    function renderCards() {
      if (!row) return;
      var imgs = $$('.reel-card img').map(function (i) { return { src: i.getAttribute('src'), alt: i.alt }; });
      if (!imgs.length) return;
      if (cards.length) return; // 只在首次填充，避免筛选时重建
      for (var i = 0; i < N; i++) {
        var src = imgs[i % imgs.length];
        var p = PALETTES[i % PALETTES.length];
        var el = document.createElement('div');
        el.className = 'kb-ring-card';
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', src.alt || ('影像 ' + (i + 1)));
        el.style.setProperty('--c0', p[0]); el.style.setProperty('--c1', p[1]);
        el.style.setProperty('--c2', p[2]); el.style.setProperty('--c3', p[3]);
        el.innerHTML =
          '<div class="kb-ring-face kb-ring-front"></div>' +
          '<div class="kb-ring-face kb-ring-back"><img src="' + esc(src.src) + '" alt="' + esc(src.alt) + '" loading="lazy"><b>' + esc(src.alt || '') + '</b></div>';
        row.appendChild(el);
        cards.push({ el: el, i: i, turn: 0 });
      }
    }

    function applyCfg() {
      if (!stage) return;
      var cp = bend > 0 ? CFG.pers : CFG.persOut;
      stage.style.setProperty('--kb-pers', cp + 'px');
      stage.style.setProperty('--kb-rim', CFG.rim + 'px');
      stage.style.setProperty('--kb-rim-on', bend > 0 ? '1' : '0');
      stage.style.setProperty('--kb-corner', CFG.corner + 'px');
      stage.style.setProperty('--kb-flow-dur', (24 - CFG.flow / 60 * 18).toFixed(1) + 's');
      stage.style.setProperty('--kb-cw', CFG.cw + 'px');
      stage.style.setProperty('--kb-ch', CFG.ch + 'px');
    }

    function bind(wrap) {
      $$('.kb-ring-seg button', wrap).forEach(function (b) {
        b.addEventListener('click', function () {
          var out = b.dataset.view === 'out';
          bendTarget = out ? -1 : 1;
          $$('.kb-ring-seg button', wrap).forEach(function (x) {
            var on = x === b;
            x.classList.toggle('active', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          sfx('tap');
        });
      });
      var tune = $('.kb-ring-tune', wrap), panel = $('#kb-ring-panel');
      tune.addEventListener('click', function () {
        var open = panel.classList.toggle('open');
        tune.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      $$('input[data-kbk]', panel).forEach(function (inp) {
        inp.addEventListener('input', function () {
          CFG[inp.dataset.kbk] = +inp.value;
          var unit = inp.parentElement.querySelector('b');
          unit.textContent = inp.value + (inp.dataset.kbk === 'pers' || inp.dataset.kbk === 'rim' || inp.dataset.kbk === 'corner' || inp.dataset.kbk === 'blur' ? 'px' : '%');
          applyCfg();
        });
      });
      $('.kb-ring-reset', panel).addEventListener('click', function () {
        var def = { pers: 860, rim: 160, dispersion: 25, flow: 20, corner: 32, blur: 14, fade: 50 };
        for (var k in def) { CFG[k] = def[k]; var inp = $('input[data-kbk="' + k + '"]', panel); if (inp) inp.value = def[k]; }
        applyCfg(); sfx('tap');
      });

      stage.addEventListener('pointerdown', function (e) {
        dragging = true; dragX = e.clientX; lastX = e.clientX; vel = 0;
        stage.setPointerCapture(e.pointerId);
      });
      stage.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var dx = e.clientX - dragX;
        offset += dx;
        vel = e.clientX - lastX;
        dragX = e.clientX; lastX = e.clientX;
      });
      function end() { dragging = false; }
      stage.addEventListener('pointerup', end);
      stage.addEventListener('pointercancel', end);

      // 点击卡片：若已翻到图片面，则打开对应 webcast
      row.addEventListener('click', function (e) {
        var c = e.target.closest('.kb-ring-card');
        if (!c) return;
        var idx = +c.dataset.idx || 0;
        var source = $$('.reel-card')[idx % Math.max(1, $$('.reel-card').length)];
        if (source) { source.scrollIntoView({ block: 'nearest' }); source.click(); }
      });
    }

    function loop(now) {
      var dt = Math.min(.05, (now - lastT) / 1000); lastT = now;
      // 视角缓动 1100ms
      bend += (bendTarget - bend) * Math.min(1, dt * 3.4);
      if (Math.abs(bend - bendTarget) < .002) bend = bendTarget;
      applyCfg();

      if (!dragging) {
        offset -= vel * .9;
        vel *= Math.pow(.0025, dt); // 快速衰减
        var nearest = Math.round(offset / step) * step;
        offset += (nearest - offset) * Math.min(1, dt * 6);
      }
      if (!REDUCED) flowAngle += CFG.flow / 100 * dt * .9;

      var cp = bend > 0 ? CFG.pers : CFG.persOut;
      var Rr = R;
      var flipT = (1 - bend) / 2; // 0 环内 → 1 环外
      var frameW = stage.clientWidth || 800, frameH = stage.clientHeight || 360;
      var vis = 0;
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        var s = ((i * step - offset) % (N * step) + N * step) % (N * step);
        if (s >= N * step / 2) s -= N * step;
        var curv = bend / Rr;
        var a = s * curv;
        var x = curv === 0 ? s : Math.sin(a) / curv;
        var z = curv === 0 ? 0 : (1 - Math.cos(a)) / curv;
        var scale = cp / (cp - z);
        var sx = x * scale, sy = 0;
        var off = Math.abs(sx) > frameW * .62 || (cp - z) < 140;
        if (off) { c.el.style.visibility = 'hidden'; continue; }
        vis++;
        c.el.style.visibility = 'visible';
        // 依距离翻面（从中间向外），环外显示图片
        var lag = Math.min(1, Math.abs(s) / (6 * step));
        var turn = Math.PI * Math.max(0, Math.min(1, flipT * 1.55 - lag * .55));
        var blur = 0;
        if (bend < 0) {
          var across = Math.max(0, Math.min(1, (Math.abs(sx) - 110) / (frameW / 2 - 110)));
          var back = Math.max(0, Math.min(1, -z / (2 * Rr)));
          blur = Math.max(CFG.blur * Math.pow(across, 1.4), CFG.blur * Math.pow(Math.max(0, (back - .25) / .55), 1.2));
        }
        c.el.style.setProperty('--kb-x', x.toFixed(2));
        c.el.style.setProperty('--kb-z', z.toFixed(2));
        c.el.style.setProperty('--kb-a', a.toFixed(4));
        c.el.style.setProperty('--kb-flow', (flowAngle * 100).toFixed(1) + '%');
        c.el.style.transform = 'translate3d(calc(var(--kb-x) * 1px), 0, calc(var(--kb-z) * 1px)) rotateY(' + (a + turn).toFixed(3) + 'rad)';
        // 翻面超过 90° 时切换正反面（图片面朝观察者）
        var showBack = turn > Math.PI / 2;
        if (showBack !== c.showBack) {
          c.showBack = showBack;
          var f = c.el.querySelector('.kb-ring-front'), bk = c.el.querySelector('.kb-ring-back');
          if (f) f.style.visibility = showBack ? 'hidden' : '';
          if (bk) bk.style.visibility = showBack ? '' : 'hidden';
        }
        c.el.style.opacity = String(Math.max(.35, 1 - (bend < 0 ? Math.max(0, -z / (2 * Rr)) * CFG.fade / 130 : 0)));
        c.el.style.filter = blur > .5 ? 'blur(' + blur.toFixed(1) + 'px)' : 'none';
      }
      var prog = $('.kb-ring-progress i');
      if (prog) prog.style.setProperty('--kb-prog', ((-offset / step % N + N) % N / N * 70).toFixed(1) + '%');
      raf = requestAnimationFrame(loop);
    }
    return { init: init };
  })();

  /* ============================================================
     3) SCROLL CARDS —— 发射记录滚动层叠卡
     ============================================================ */
  var ScrollCards = (function () {
    function init() {
      var grid = $('#launch-grid');
      if (!grid || $('.kb-stack-wrap')) return;
      // 取前 5 条有图任务（数据来自 window.LAUNCH_DATA，只读）
      var items = [];
      try { items = (window.LAUNCH_DATA && window.LAUNCH_DATA.items) || []; } catch (e) { }
      var picks = items.filter(function (x) { return x && x.img && x.t; }).slice(0, 5);
      if (picks.length < 3) return;

      var wrap = document.createElement('section');
      wrap.className = 'kb-stack-wrap';
      wrap.setAttribute('aria-label', '精选任务滚动展廊');
      wrap.innerHTML =
        '<div class="kb-stack-head"><span>FEATURED FLIGHTS</span><b>精选任务 · 横向展廊</b><em>左右滑动查看</em></div>' +
        '<div class="kb-stack">' + picks.map(function (x, i) {
          return '<article class="kb-stack-card" aria-label="' + esc(x.t) + '">' +
            '<div class="kb-stack-media"><img src="' + esc(x.img) + '" alt="' + esc(x.t) + '" loading="lazy" decoding="async">' +
              '<span class="kb-stack-no">FLIGHT #' + esc(x.n) + '</span></div>' +
            '<div class="kb-stack-body"><span class="kb-kicker">' + esc(x.d || '') + ' UTC · ' + esc(x.v === 'FH' ? 'FALCON HEAVY' : 'FALCON 9') + '</span>' +
              '<h3>' + esc(x.t) + '</h3><p>' + esc(x.summary || x.inote || 'SpaceX 官方任务档案精选条目。') + '</p>' +
              '<div class="kb-meta"><span>' + esc(x.site || '') + '</span><span>' + esc(x.st || '') + '</span></div></div>' +
            '</article>';
        }).join('') + '</div>' +
        '<div class="kb-stack-dots" aria-hidden="true">' + picks.map(function (_, i) { return '<i' + (i ? '' : ' class="on"') + '></i>'; }).join('') + '</div>';
      grid.parentNode.insertBefore(wrap, grid);

      // 横向展廊：滚动驱动改为横向位置，卡片不再纵向层叠，避免文字互相覆盖。
      var stack = $('.kb-stack', wrap);
      var cardsEls = $$('.kb-stack-card', wrap);
      var dots = $$('.kb-stack-dots i', wrap);
      var ticking = false;

      function update() {
        ticking = false;
        var max = Math.max(1, stack.scrollWidth - stack.clientWidth);
        var cur = Math.round((stack.scrollLeft / max) * (cardsEls.length - 1));
        dots.forEach(function (d, i) { d.classList.toggle('on', i === cur); });
      }
      function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
      stack.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      var mo = new MutationObserver(function () {
        if (document.getElementById('view-launches').classList.contains('active')) onScroll();
      });
      mo.observe($('#view-launches'), { attributes: true, attributeFilter: ['class'] });
      update();
    }
    return { init: init };
  })();

  /* ============================================================
     4) SHOCKWAVE GLOW —— 搜索框点击触发
     ============================================================ */
  var ShockwaveGlow = (function () {
    var RINGS_DARK = [[80,140,255],[160,110,255],[255,110,180],[255,190,140]];
    var running = false;
    function init() {
      var input = $('#sat-search');
      var panel = $('#sat-panel');
      if (!input || !panel) return;
      if (getComputedStyle(panel).position === 'static') panel.style.position = 'relative';

      var canvas = document.createElement('canvas');
      canvas.className = 'kb-shock-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      panel.appendChild(canvas);
      var ctx = canvas.getContext('2d');
      var lens = document.createElement('div');
      lens.className = 'kb-shock-lens';
      lens.setAttribute('aria-hidden', 'true');
      panel.appendChild(lens);

      // Chromium 轻微弯折：SVG feDisplacementMap 数量级随强度变化
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
      svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
      svg.innerHTML = '<filter id="kb-shock-displace" x="-20%" y="-20%" width="140%" height="140%">' +
        '<feTurbulence type="turbulence" baseFrequency="0.012" numOctaves="1" seed="7" result="n"/>' +
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="0" xChannelSelector="R" yChannelSelector="G" id="kb-shock-dm"/>' +
        '</filter>';
      document.body.appendChild(svg);
      var dm = $('#kb-shock-dm');

      input.addEventListener('focus', function () { fire(); });
      input.addEventListener('pointerdown', function () { fire(); });

      function fire() {
        if (running || REDUCED) return;
        running = true;
        var r = panel.getBoundingClientRect();
        var ir = input.getBoundingClientRect();
        var dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.max(1, Math.round(r.width * dpr));
        canvas.height = Math.max(1, Math.round(r.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var ox = ir.left - r.left + ir.width / 2;
        var oy = ir.top - r.top + ir.height / 2;
        var maxR = Math.hypot(Math.max(ox, r.width - ox), Math.max(oy, r.height - oy)) + 110;
        var t0 = null, dur = 1000;
        canvas.classList.add('on');
        lens.classList.add('on');
        sfx('tap');

        function frame(now) {
          if (t0 === null) t0 = now; // 以首帧 rAF 时间戳为基准，避免与 performance.now 基准不一致
          var t = Math.max(0, Math.min(1, (now - t0) / dur));
          if (!isFinite(t)) t = 0;
          var radius = 40 + (maxR - 40) * (1 - Math.pow(2, -9 * t)) / (1 - Math.pow(2, -9));
          var strength = Math.max(0, Math.min(1, Math.min(1, t / .03) * (1 - Math.pow(t, 2.2))));
          if (!isFinite(strength)) strength = 0;
          ctx.clearRect(0, 0, r.width, r.height);
          var w = 110;
          if (!isFinite(radius)) radius = 40;
          var rOuter = Math.max(1, radius + w * .6);
          var rInner = Math.max(0, Math.min(radius - w * 1.6, rOuter - 1));
          for (var i = 0; i < RINGS_DARK.length; i++) {
            var col = RINGS_DARK[i];
            var grad = ctx.createRadialGradient(ox, oy, rInner, ox, oy, rOuter);
            var c = i - 1.5;
            grad.addColorStop(Math.max(0, Math.min(1, (c + 1.5) / 4)), 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + (strength * .26).toFixed(3) + ')');
            ctx.fillStyle = grad;
            ctx.globalAlpha = strength * .42;
            ctx.beginPath(); ctx.arc(ox, oy, radius + w * .6, 0, Math.PI * 2); ctx.fill();
          }
          ctx.globalAlpha = 1;
          // 色散：极细偏移环
          ctx.globalCompositeOperation = 'screen';
          ctx.strokeStyle = 'rgba(120,180,255,' + (strength * .12).toFixed(3) + ')';
          ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(ox - 2, oy, radius, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,150,190,' + (strength * .09).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(ox + 2, oy, radius, 0, Math.PI * 2); ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';

          if (dm) dm.setAttribute('scale', (strength * 3.2).toFixed(2));
          if (t < 1) requestAnimationFrame(frame);
          else { canvas.classList.remove('on'); lens.classList.remove('on'); if (dm) dm.setAttribute('scale', '0'); running = false; }
        }
        requestAnimationFrame(frame);
      }
    }
    return { init: init };
  })();

  /* ============================================================
     5) UI CONTINUITY —— View Transitions 共享元素过渡
     ============================================================ */
  var Continuity = (function () {
    var busy = false;

    function init() {
      if (!HAS_VT || REDUCED) return;

      // 正确的 View Transition 模式：在捕获阶段拦下目标点击，
      // 在 startViewTransition 的 callback 内同步派发到原容器，
      // 让 app.js / lab.js 的真实监听器在快照更新阶段执行，
      // 这样 root 交叉淡入与共享元素才真正对应状态变化。
      document.addEventListener('click', intercept, true);

      function intercept(e) {
        if (busy || e.defaultPrevented || e.__kbVT) return;
        var t = e.target;
        if (!t || !t.closest) return;

        // ① 一级/二级视图切换
        var nav = t.closest('.tab[data-cat], .subtab[data-view]');
        // ② 发射卡 / 影像卡 → 详情弹窗
        var card = t.closest('.launch-card, .reel-card');
        if (!nav && !card) return;

        // 只拦截「会真正改变状态」的点击，避免重复切换引发 skipped
        if (nav) {
          var v = nav.dataset.view;
          if (v && $('.view.active') && $('.view.active').id === 'view-' + v) return;
        }

        var origin = nav || card;                            // 派发到原始按钮，保证冒泡到 app.js 的具体容器监听器
        if (!origin) return;
        var sharedImg = null;

        // 共享元素：卡片图片 → 弹窗 hero 图片
        if (card) {
          sharedImg = card.querySelector('img');
          if (sharedImg) sharedImg.style.viewTransitionName = 'kb-share';
        }

        e.preventDefault();
        e.stopPropagation();
        busy = true;

        var evt = new MouseEvent('click', {
          bubbles: true, cancelable: true, view: window,
          clientX: e.clientX, clientY: e.clientY, button: e.button
        });
        evt.__kbVT = true; // 标记，避免 callback 内派发被再次拦截

        var transition;
        try {
          transition = document.startViewTransition(function () {
            origin.dispatchEvent(evt); // 冒泡到 #subnav / #tabs / #launch-grid / #lab-reel-grid 的原生监听器
            if (sharedImg) {
              // 同一时刻只允许一个元素持有该名字，否则浏览器会报 duplicate name
              sharedImg.style.viewTransitionName = '';
              var hero = $('#modal-content .modal-hero img, #modal-content img');
              if (hero) hero.style.viewTransitionName = 'kb-share';
            }
          });
        } catch (err) {
          busy = false;
          if (sharedImg) sharedImg.style.viewTransitionName = '';
          // 降级：直接执行原切换
          origin.dispatchEvent(evt);
          return;
        }

        // 所有 Promise 都要 catch，避免快速连切时未处理的 AbortError
        if (transition.ready) transition.ready.catch(function () { });
        if (transition.updateCallbackDone) transition.updateCallbackDone.catch(function () { });
        var done = function () {
          busy = false;
          if (sharedImg) { try { sharedImg.style.viewTransitionName = ''; } catch (x) { } }
          $$('[style*="view-transition-name"]').forEach(function (el) {
            el.style.viewTransitionName = '';
          });
        };
        if (transition.finished) transition.finished.then(done, done);
        else setTimeout(done, 600);
      }
    }
    return { init: init };
  })();

  /* ============================================================
     启动
     ============================================================ */
  onReady(function () {
    [HoloCard, RingCards, ScrollCards, ShockwaveGlow, Continuity].forEach(function (m) {
      try { m.init(); } catch (e) { /* 单模块失败不影响其他 */ }
    });
    window.KubaiEffects = {
      holo: HoloCard, ring: RingCards, scroll: ScrollCards,
      shockwave: ShockwaveGlow, continuity: Continuity
    };
  });
})();
