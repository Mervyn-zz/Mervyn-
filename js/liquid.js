/* LIQUID BUTTONS — 统一液态玻璃按钮材质与拖拽形变
 * 设计目标：半透明 / 高光跟随 / 折射边缘 / 层次阴影 / 粘滞拉伸 / 弹性回弹
 * 实现原则：只追加视觉层与指针视觉反馈，不拦截、不阻止任何原有点击事件。
 */
(function (global) {
  'use strict';

  var SELECTOR = 'button, [role="button"], a.ref-link';
  var ACTIVE = null;
  var hoverBtn = null, hoverX = 0, hoverY = 0, hoverFrame = 0;
  var reduceMotion = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function addLayer(el, cls) {
    if (el.querySelector(':scope > .' + cls)) return;
    var i = document.createElement('i');
    i.className = cls;
    i.setAttribute('aria-hidden', 'true');
    el.appendChild(i);
  }

  function markButton(el) {
    if (!el || el.nodeType !== 1 || el.classList.contains('liquid-btn')) return;
    if (!el.matches || !el.matches(SELECTOR)) return;
    // 仅给原本 static 的按钮建立定位上下文，绝不覆盖已有的 absolute/fixed 定位
    if (global.getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.classList.add('liquid-btn');
    addLayer(el, 'lg-glint');
    addLayer(el, 'lg-edge');
  }

  function markTree(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches && root.matches(SELECTOR)) markButton(root);
    var list = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
    for (var i = 0; i < list.length; i++) markButton(list[i]);
  }

  function setVar(el, name, value) {
    el.style.setProperty(name, value);
  }

  function resetVars(el) {
    setVar(el, '--lg-tx', '0px');
    setVar(el, '--lg-ty', '0px');
    setVar(el, '--lg-sx', '1');
    setVar(el, '--lg-sy', '1');
    setVar(el, '--lg-rot', '0deg');
    setVar(el, '--lg-pull', '0');
  }

  function targetOf(e) {
    var t = e.target;
    if (!t || t.nodeType !== 1) return null;
    return t.closest ? t.closest('.liquid-btn') : null;
  }

  document.addEventListener('pointermove', function (e) {
    var btn = targetOf(e);
    if (!btn) return;

    if (ACTIVE && ACTIVE.el === btn) {
      if (!reduceMotion) {
        var dx = e.clientX - ACTIVE.x;
        var dy = e.clientY - ACTIVE.y;
        var ax = Math.abs(dx), ay = Math.abs(dy);
        // 弹性跟随：按钮只跟随部分位移，产生粘滞迟滞感
        var tx = dx * 0.155, ty = dy * 0.155;
        // 沿拖拽轴拉伸、垂直轴轻微收缩，模拟液滴被拉长的形态
        var sx = 1 + Math.min(ax / 150, 0.26) - Math.min(ay / 320, 0.055);
        var sy = 1 + Math.min(ay / 150, 0.26) - Math.min(ax / 320, 0.055);
        // 轻微倾斜让形变更有方向感
        var rot = Math.max(-7, Math.min(7, (dx / Math.max(60, ACTIVE.w)) * 4.2));
        var pull = Math.min(Math.hypot(dx, dy) / 130, 1);
        setVar(btn, '--lg-tx', tx.toFixed(2) + 'px');
        setVar(btn, '--lg-ty', ty.toFixed(2) + 'px');
        setVar(btn, '--lg-sx', sx.toFixed(3));
        setVar(btn, '--lg-sy', sy.toFixed(3));
        setVar(btn, '--lg-rot', rot.toFixed(2) + 'deg');
        setVar(btn, '--lg-pull', pull.toFixed(3));
      }
      return;
    }

    // 未按下时：高光点跟随鼠标。合并到每帧一次，避免高频布局读取与样式写入。
    hoverBtn = btn; hoverX = e.clientX; hoverY = e.clientY;
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(function () {
      hoverFrame = 0;
      var el = hoverBtn;
      if (!el || (ACTIVE && ACTIVE.el === el)) return;
      var r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      setVar(el, '--lg-x', (((hoverX - r.left) / r.width) * 100).toFixed(1) + '%');
      setVar(el, '--lg-y', (((hoverY - r.top) / r.height) * 100).toFixed(1) + '%');
    });
  }, { passive: true });

  document.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    var btn = targetOf(e);
    if (!btn) return;
    var r = btn.getBoundingClientRect();
    ACTIVE = { el: btn, x: e.clientX, y: e.clientY, w: r.width, h: r.height };
    btn.classList.add('lg-dragging');
    setVar(btn, '--lg-x', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
    setVar(btn, '--lg-y', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
    // 不调用 preventDefault / setPointerCapture，保证 click 与冒泡完全正常
  }, { passive: true });

  function endDrag() {
    if (!ACTIVE) return;
    var btn = ACTIVE.el;
    ACTIVE = null;
    if (!btn) return;
    btn.classList.remove('lg-dragging');
    resetVars(btn);
  }

  document.addEventListener('pointerup', endDrag, { passive: true });
  document.addEventListener('pointercancel', endDrag, { passive: true });
  global.addEventListener('blur', endDrag);
  document.addEventListener('visibilitychange', function () { if (document.hidden) endDrag(); });

  // 动态列表（卫星行、发射卡片、版本卡）由观察器自动补齐视觉层
  var observer = new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var nodes = records[i].addedNodes;
      for (var j = 0; j < nodes.length; j++) markTree(nodes[j]);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  markTree(document.body);

  global.LiquidButtons = {
    refresh: function () { markTree(document.body); },
    count: function () { return document.querySelectorAll('.liquid-btn').length; }
  };
})(window);
