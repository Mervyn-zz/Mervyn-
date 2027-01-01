/* LAYOUT V2 · 导航外壳行为：面包屑、抽屉导航、快捷栏
   不接管任何业务功能；只读取视图状态与转发已有的点击入口。 */
(function () {
  'use strict';

  var MAP = {
    orbit: ['实时轨道', '轨道视图'],
    intro: ['介绍影像', '完整影片'],
    versions: ['实时轨道', '卫星版本'],
    pass: ['实时轨道', '过境预报'],
    architecture: ['实时轨道', '星座架构'],
    launches: ['版本发射活动', '发射记录'],
    progress: ['版本发射活动', '项目进展'],
    lab: ['版本发射活动', '任务实验室'],
    reel: ['版本发射活动', '官方影像馆'],
    cadence: ['版本发射活动', '发射节奏'],
    facilities: ['版本发射活动', '设施与任务'],
    insights: ['版本发射活动', '深度洞察'],
    about: ['关于我', '关于我']
  };

  function $(s) { return document.querySelector(s); }
  var pending = false;
  var submenuOpen = false;
  var pendingOpen = false; // 从其他栏目返回轨道时，等视图真正切换完成后再弹出菜单

  function currentView() {
    var el = $('.view.active');
    return el ? el.id.replace(/^view-/, '') : 'orbit';
  }

  function submenuItems() {
    var sw = $('#mobile-switch');
    return sw ? Array.prototype.slice.call(sw.querySelectorAll('[role="menuitemradio"]')) : [];
  }

  // 二级菜单：由底部底栏「轨道」按钮弹出，收起时同步无障碍状态
  function setSubmenu(open) {
    var sw = $('#mobile-switch');
    if (!sw) return;
    var wasOpen = submenuOpen;
    submenuOpen = !!open;
    sw.classList.toggle('open', submenuOpen);
    sw.setAttribute('aria-hidden', submenuOpen ? 'false' : 'true');
    document.body.classList.toggle('submenu-open', submenuOpen);
    var qo = $('#quick-orbit');
    if (qo) qo.setAttribute('aria-expanded', submenuOpen ? 'true' : 'false');
    if (submenuOpen) {
      var items = submenuItems();
      var current = items.filter(function (b) { return b.getAttribute('aria-checked') === 'true'; })[0] || items[0];
      items.forEach(function (b) { b.tabIndex = b === current ? 0 : -1; });
      if (current) {
        var active0 = document.activeElement;
        (function focusWhenVisible(tries) {
          if (!submenuOpen || !current) return;
          var vis = window.getComputedStyle(sw).visibility;
          if (vis === 'visible' || tries > 40) {
            if (document.activeElement === active0 || document.activeElement === document.body) {
              try { current.focus({ preventScroll: true }); } catch (e) { }
            }
            return;
          }
          setTimeout(function () { focusWhenVisible(tries + 1); }, 16);
        })(0);
      }
    } else if (wasOpen) {
      submenuItems().forEach(function (b) { b.tabIndex = 0; });
      if (sw.contains(document.activeElement) && qo) {
        try { qo.focus({ preventScroll: true }); } catch (e) { }
      }
    }
  }

  function setupTablist(list) {
    if (!list) return;
    list.addEventListener('keydown', function (e) {
      var tabs = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]')).filter(function (t) { return !t.hidden && t.offsetParent !== null; });
      if (!tabs.length) return;
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      var next = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next >= 0) {
        e.preventDefault();
        tabs[next].focus();
        tabs[next].click();
      }
    });
  }

  function paint() {
    pending = false;
    var v = currentView();
    if (v === 'orbit' && pendingOpen) {
      pendingOpen = false;
      if (window.innerWidth <= 760) setSubmenu(true);
    } else if (v !== 'orbit') {
      pendingOpen = false;
      if (submenuOpen) setSubmenu(false);
    }
    var pair = MAP[v] || MAP.orbit;
    var cat = $('#crumb-cat'), view = $('#crumb-view');
    if (cat) cat.textContent = pair[0];
    if (view) view.textContent = pair[1];
    var q = $('#quick-orbit');
    if (q) q.classList.toggle('is-active', v === 'orbit');
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(paint);
  }

  function setNav(open) {
    if (open) setSubmenu(false);
    document.body.classList.toggle('nav-open', !!open);
    ['#nav-toggle', '#mobile-nav-btn'].forEach(function (s) {
      var b = $(s);
      if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  function init() {
    paint();

    // 视图由 app.js 的 setView 切换；这里只观察 class 变化，不介入切换逻辑
    var views = Array.prototype.slice.call(document.querySelectorAll('.view'));
    views.forEach(function (el) {
      new MutationObserver(schedule).observe(el, {
        attributes: true, attributeFilter: ['class']
      });
    });

    ['#nav-toggle', '#mobile-nav-btn'].forEach(function (s) {
      var b = $(s);
      if (b) b.addEventListener('click', function () {
        setNav(!document.body.classList.contains('nav-open'));
      });
    });
    var close = $('#nav-close');
    if (close) close.addEventListener('click', function () { setNav(false); });
    var scrim = $('#nav-scrim');
    if (scrim) scrim.addEventListener('click', function () { setNav(false); });

    // 选中栏目/页面后自动收起抽屉；点击本身仍由 app.js 处理
    document.addEventListener('click', function (e) {
      if (e.target.closest('#tabs .tab, #subnav .subtab')) setNav(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { setNav(false); setSubmenu(false); }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) setNav(false);
      if (window.innerWidth > 760) setSubmenu(false);
    });

    // 二级菜单：点选任意一项后自动收起；点击菜单外部或遮罩同样收起
    var sw = $('#mobile-switch');
    if (sw) {
      sw.addEventListener('click', function (e) {
        if (e.target.closest('button')) setSubmenu(false);
      });
      sw.addEventListener('keydown', function (e) {
        var items = submenuItems();
        if (!items.length) return;
        if (e.key === 'Tab') {
          e.preventDefault();
          setSubmenu(false);
          return;
        }
        var i = items.indexOf(document.activeElement);
        if (i < 0) return;
        var next = -1;
        if (e.key === 'ArrowDown') next = (i + 1) % items.length;
        else if (e.key === 'ArrowUp') next = (i - 1 + items.length) % items.length;
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = items.length - 1;
        if (next >= 0) {
          e.preventDefault();
          items.forEach(function (b, k) { b.tabIndex = k === next ? 0 : -1; });
          items[next].focus();
        }
      });
    }
    Array.prototype.slice.call(document.querySelectorAll('[role="tablist"]')).forEach(setupTablist);
    var subScrim = $('#msub-scrim');
    if (subScrim) subScrim.addEventListener('click', function () { setSubmenu(false); });
    document.addEventListener('click', function (e) {
      if (!submenuOpen) return;
      if (e.target.closest('#mobile-switch') || e.target.closest('#quick-orbit')) return;
      // 栏目切换另有视图监听负责收起，避免拦截页面过渡时补发的点击
      if (e.target.closest('#tabs, #subnav')) return;
      setSubmenu(false);
    });

    // 底部底栏「轨道」：切回轨道视图并弹出二级菜单；已在轨道页则再点一次收起
    var qo = $('#quick-orbit');
    if (qo) qo.addEventListener('click', function () {
      var onOrbit = currentView() === 'orbit';
      setNav(false);
      if (onOrbit) {
        if (window.innerWidth <= 760) setSubmenu(!submenuOpen);
        return;
      }
      var tab = $('#tabs .tab[data-view="orbit"]');
      if (window.innerWidth <= 760) {
        pendingOpen = true;
        if (tab) tab.click();
        else { pendingOpen = false; }
      } else if (tab) {
        tab.click();
      }
    });
    var qc = $('#quick-chain');
    if (qc) qc.addEventListener('click', function () {
      var btn = $('#chain-btn');
      if (btn) btn.click();
      setNav(false);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
