/* GLASSWORK 接入层 —— kubai-liquid-glass 技能
 * 职责：
 *  1) 首个绘制前标记 WebKit 引擎（Safari / iOS），避免超椭圆 + backdrop-filter 在真机空白；
 *  2) 给悬浮在星空/地球背景上的控件打上 .glass 材质标记（清单驱动，纯色填充态自动跳过）；
 *  3) Chromium：为每个表面接边缘折射 lens.js；
 *  4) WebGL 折射 refract.js：Safari/iOS/Firefox 用 WebGL 重绘背景折射，受 8 表面上限约束；
 *  5) 背景/主题/尺寸变化后的两帧重绘（--redraw: transform）。
 * 不改变任何点击/拖拽交互：liquid.js 的形变逻辑原样保留。
 */
(function (global) {
  'use strict';

  var reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ua = navigator.userAgent || '';
  // iPadOS 会把自身报告为 Mac，需按触屏判定；与官方规则一致。
  var isWebKit = /Safari\//.test(ua) && !/Chrome\//.test(ua) && !/Chromium\//.test(ua) && !/Edg\//.test(ua);
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isWebKit || isIOS) document.documentElement.setAttribute('data-engine', 'webkit');

  // ---- 改造清单：悬浮在星空/地球/渐变背景上的控件 ----
  // 采用稳定选择器；JS 动态生成的卡片由 MutationObserver 补标记。
  var SURFACE_SELECTOR = [
    // 顶栏与开屏
    '.appbar', '.circle-btn', '.icon-toggle', '.replay-btn', '.dots-btn',
    '.sp-enter', '.sp-skip',
    // 视图切换与筛选
    '.filter-strip', '.f-group', '.f-group button', '.chip',
    '.mini-tag', '.text-link',
    // 抽屉与表单
    '.drawer', '.close-btn', '.drawer input[type="search"]', '.drawer button',
    '#sat-search', '#locate-btn', '.switch', '.wide-btn', '.outline-btn', '.solid-btn',
    // 播放控制条
    '.playbar', '.play-btn', '.speed-control', '.speed-control button',
    '.pass-entry',
    // 底部胶囊导航
    '.tabbar', '.tab-indicator', '.tab',
    // 链路 / 提示 / 弹窗
    '.chain-panel', '.toast', '.modal-backdrop', '.modal', '.modal-close',
    // 各类卡片
    '.ver-card', '.tl-card', '.launch-card', '.reel-card',
    '.site-card', '.type-card', '.fh-card', '.tr-row',
    '.lab-tab', '.ins-tab', '.lab-select',
    '.stat-card', '.kpi', '.glass-inset',
    // 二级导航条（若存在）
    '.subnav', '.subtab'
  ].join(',');

  // 胶囊形控件：半径 >= 高度一半，保持圆端
  var PILL_SELECTOR = [
    '.tabbar', '.tab-indicator', '.tab', '.circle-btn', '.play-btn',
    '.icon-toggle', '.replay-btn', '.dots-btn', '.mini-tag', '.chip',
    '.sp-enter', '.sp-skip'
  ].join(',');

  // 已被原样式判定为纯色填充的选择器：不打玻璃标记，保留设计语言
  var SKIP_SELECTOR = '.chip.active, .f-group button.active, .tab-indicator, .toast-icon, .pip, i.lg-glint, i.lg-edge';

  var marked = new WeakSet();
  function mark(el) {
    if (!el || el.nodeType !== 1 || marked.has(el)) return;
    if (!el.matches || !el.matches(SURFACE_SELECTOR)) return;
    if (el.matches && el.matches(SKIP_SELECTOR)) return;
    // 纯色 active 态跳过（含动态切换：切换时由下方 observer 处理）
    if (el.classList && el.classList.contains('active') && /chip|f-group/.test(el.className)) return;
    marked.add(el);
    el.classList.add('glass');
    el.setAttribute('data-kind', 'dark');
    if (el.matches && el.matches(PILL_SELECTOR)) el.setAttribute('data-pill', '');
    registrations.push(el);
  }

  function markTree(root) {
    if (!root) return;
    var isDoc = root.nodeType === 9;
    if (root.nodeType !== 1 && !isDoc) return;
    if (!isDoc) mark(root);
    var list = root.querySelectorAll ? root.querySelectorAll(SURFACE_SELECTOR) : [];
    for (var i = 0; i < list.length; i++) mark(list[i]);
  }

  var registrations = [];
  markTree(document);

  // active 态切换：white-on-glass 与实心互切，保持对比
  document.addEventListener('click', function () {
    var actives = document.querySelectorAll('.chip.active, .f-group button.active');
    for (var i = 0; i < actives.length; i++) actives[i].classList.add('glass');
  }, true);

  // ---- 动态节点补标记 ----
  if (global.MutationObserver) {
    var pending = false;
    var mo = new MutationObserver(function (records) {
      if (pending) return;
      pending = true;
      global.requestAnimationFrame(function () {
        pending = false;
        for (var r = 0; r < records.length; r++) {
          var added = records[r].addedNodes;
          for (var a = 0; a < added.length; a++) {
            var n = added[a];
            if (n.nodeType === 1) markTree(n);
          }
        }
        scheduleRefractionRefresh();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  // ---- 两帧重绘：Safari 在背景变化后不会自动重画 backdrop ----
  function redraw(el) {
    if (!el) return;
    el.style.setProperty('--redraw', 'transform');
    global.requestAnimationFrame(function () {
      global.requestAnimationFrame(function () {
        el.style.removeProperty('--redraw');
      });
    });
  }
  global.glassworkRedraw = function () {
    var list = document.querySelectorAll('.glass');
    for (var i = 0; i < list.length && i < 40; i++) redraw(list[i]);
  };

  // ---- 异步加载三个 Glasswork 模块并接线 ----
  var base = new URL('../vendor/glasswork/', document.baseURI).href;
  var lensSupported = false;
  var refraction = null;
  var refractionCanvas = null;
  var lenses = [];

  function lensOptions() {
    return { rim: 40, edge: 1.1, power: 2.6, dispersion: 0.15 };
  }

  function scheduleRefractionRefresh() {
    if (refraction && refraction.wake) refraction.wake();
  }

  function initLens(lensMod) {
    lensSupported = lensMod.isLensSupported();
    if (!lensSupported) return;
    // 首帧后再逐个惰性创建滤镜，避免阻塞首屏
    var queue = registrations.filter(function (el) {
      return el.isConnected && el.getBoundingClientRect().width >= 32 && el.getBoundingClientRect().height >= 32;
    });
    var i = 0;
    function next() {
      if (i >= queue.length) return;
      var el = queue[i++];
      try { lenses.push(lensMod.liquidGlass(el, lensOptions())); } catch (e) { /* 单个失败不影响其他 */ }
      (global.requestIdleCallback ? global.requestIdleCallback(next, { timeout: 400 }) : setTimeout(next, 16));
    }
    global.requestAnimationFrame(function () { setTimeout(next, 0); });
  }

  function initRefraction(refractMod) {
    if (lensSupported || typeof WebGL2RenderingContext !== 'function') return;
    // 背景源：三维地球 canvas。WebGL canvas 默认 preserveDrawingBuffer=false，
    // 此时 texImage2D 读到空缓冲，折射画布会全透明——按官方降级约定改用 CSS 玻璃。
    var globeCanvasReadable = false;
    try {
      var probe = document.querySelector('#globe-host canvas');
      var pgl = probe && (probe.getContext('webgl2') || probe.getContext('webgl'));
      globeCanvasReadable = !!(pgl && pgl.getContextAttributes() && pgl.getContextAttributes().preserveDrawingBuffer);
    } catch (e) { globeCanvasReadable = false; }
    if (!globeCanvasReadable) return; // 背景不可读：不启用 WebGL 路径，CSS 玻璃完整保留

    function source() {
      var canvas = document.querySelector('#globe-host canvas');
      if (!canvas) return null;
      var host = document.getElementById('globe-host');
      var visible = host && getComputedStyle(host).opacity !== '0';
      return visible ? { el: canvas, moving: true, external: true } : null;
    }
    // 8 表面上限：只取真正可见、且是「面板」而非全屏遮罩的玻璃表面。
    // 排除隐藏/视口外/超大遮罩，避免把整屏地球当成玻璃绘制出彩虹色散。
    function surfaces() {
      var vw = global.innerWidth, vh = global.innerHeight;
      var stage = document.documentElement.getBoundingClientRect();
      var list = [];
      for (var i = 0; i < registrations.length; i++) {
        var el = registrations[i];
        if (!el.isConnected) continue;
        if (el.classList.contains('modal-backdrop')) continue; // 全屏遮罩不参与折射
        var cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.05) continue;
        var b = el.getBoundingClientRect();
        if (b.width < 44 || b.height < 32) continue;
        if (b.bottom <= 0 || b.top >= vh || b.right <= 0 || b.left >= vw) continue; // 视口外（收起的抽屉等）
        var area = b.width * b.height;
        if (area > vw * vh * 0.45) continue; // 超大容器不参与，避免整屏折射
        var radius = parseFloat(cs.borderTopLeftRadius) || 0;
        list.push({
          el: el, area: area,
          x: b.left - stage.left, y: b.top - stage.top, w: b.width, h: b.height,
          radius: Math.min(radius, b.width / 2, b.height / 2),
          rim: Math.max(4, Math.min(40, Math.min(b.width, b.height) / 3.5)),
          edge: 1.1, power: 2.6, dispersion: 0.15,
          blur: 2, saturate: 1.6, contrast: 0.8, brightness: 0.8, keep: 1
        });
      }
      list.sort(function (a, b) { return b.area - a.area; });
      return list.slice(0, 8).map(function (s) {
        delete s.el; delete s.area; return s;
      });
    }

    refractionCanvas = document.createElement('canvas');
    refractionCanvas.className = 'glasswork-refraction';
    refractionCanvas.hidden = true;
    document.body.insertBefore(refractionCanvas, document.body.firstChild);

    try {
      refraction = refractMod.createRefraction(refractionCanvas, { source: source, surfaces: surfaces });
    } catch (e) { refraction = null; }
    if (!refraction) return;

    refraction.setEnabled(true);
    document.documentElement.setAttribute('data-refract', 'webgl');
    // 背景是外部 canvas：每帧由 globe 渲染后通知；用 rAF 节流跟随
    function loop() {
      if (refraction && source()) refraction.frame();
      global.requestAnimationFrame(loop);
    }
    global.requestAnimationFrame(loop);

    // 读不到背景（跨域/失败）时回退到 CSS 玻璃
    refractionCanvas.addEventListener('refractionfailed', function () {
      if (refraction) refraction.setEnabled(false);
      document.documentElement.removeAttribute('data-refract');
    });
    global.glassworkRefract = refraction;
  }

  Promise.all([
    import(base + 'lens.js').catch(function () { return null; }),
    import(base + 'refract.js').catch(function () { return null; })
  ]).then(function (mods) {
    if (mods[0]) initLens(mods[0]);
    if (mods[1]) initRefraction(mods[1]);
    // 首帧后重绘一次，确保 Safari 正确绘制
    global.requestAnimationFrame(function () { global.glassworkRedraw && global.glassworkRedraw(); });
  }).catch(function () { /* 模块加载失败时 CSS 玻璃仍完整可用 */ });

  global.Glasswork = {
    mark: mark,
    markAll: function () { markTree(document); },
    redraw: global.glassworkRedraw,
    surfaces: registrations
  };
})(window);
