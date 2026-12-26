/* MOTION — 视口触发入场（渐进增强）
 * 目标：内容块进入视口时做一次克制的淡入上移，减少首屏与滚动时的割裂感。
 * 原则：
 *  1) 默认内容完全可见；只有 JS 启用且用户未要求减少动效时才延迟显示，
 *     保证脚本失效时内容不隐藏（渐进增强）。
 *  2) 只标记静态块级容器，不触碰虚拟列表（卫星行 / 发射卡片）与交互控件。
 *  3) IntersectionObserver 触发后立即 unobserve，动画只播放一次。
 *  4) 仅用 opacity / transform，交由合成线程处理，避免布局与重绘。
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var supported = 'IntersectionObserver' in global;

  // 只选静态内容块：视图内滚动才会看到的容器。排除虚拟列表与一切按钮/输入。
  var TARGETS = [
    '#view-progress .feature-card',
    '#view-progress .kpi-row',
    '#view-architecture .arch-panel',
    '#view-architecture .arch-note',
    '#view-lab .lab-panel-card',
    '#view-lab .lab-note',
    '#view-cadence .lab-panel-card',
    '#view-cadence .lab-note',
    '#view-facilities .lab-panel-card',
    '#view-facilities .site-grid',
    '#view-facilities .type-grid',
    '#view-insights .lab-panel-card',
    '#view-insights .gen-grid',
    '#view-insights .fate-detail',
    '#view-about .about-block',
    '#view-about .about-facts',
    '#view-versions .ver-matrix'
  ].join(',');

  var STAGGER = 0.045; // 与 CSS --stagger 保持一致

  function mark(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.hasAttribute('data-reveal') || !el.matches || !el.matches(TARGETS)) return;
    el.setAttribute('data-reveal', '');
    try { observer.observe(el); } catch (e) { el.classList.add('in'); }
  }

  function markTree(root) {
    if (!root || root.nodeType !== 1) return;
    mark(root);
    var list = root.querySelectorAll ? root.querySelectorAll(TARGETS) : [];
    for (var i = 0; i < list.length; i++) mark(list[i]);
  }

  var observer = null;

  function init() {
    if (reduced || !supported) return;
    observer = new IntersectionObserver(function (entries) {
      // 同批进入的元素按视口纵向顺序依次入场，形成自上而下的轻微层次
      var entering = [];
      for (var i = 0; i < entries.length; i++) {
        if (entries[i].isIntersecting) entering.push(entries[i]);
      }
      entering.sort(function (a, b) {
        return a.boundingClientRect.top - b.boundingClientRect.top;
      });
      for (var j = 0; j < entering.length; j++) {
        var el = entering[j].target;
        el.style.setProperty('--reveal-delay', (j * STAGGER).toFixed(3) + 's');
        el.classList.add('in');
        observer.unobserve(el);
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });

    doc.documentElement.classList.add('js-motion');

    // 动态生成的容器（模块初始化时才注入）由观察器补齐标记
    var mo = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var nodes = records[i].addedNodes;
        for (var j = 0; j < nodes.length; j++) markTree(nodes[j]);
      }
    });
    mo.observe(doc.body, { childList: true, subtree: true });

    markTree(doc.body);
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();

  global.Motion = {
    enabled: function () { return !!observer; },
    count: function () { return doc.querySelectorAll('[data-reveal]').length; },
    revealed: function () { return doc.querySelectorAll('[data-reveal].in').length; }
  };
})(window);
