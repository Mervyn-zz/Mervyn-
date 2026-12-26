/* SPACEX MISSION LAB — 任务实验室
 * 三个模块：回收复用统计 / 星舰飞行对比 / 官方影像馆。
 * 数据完全取自现有 LAUNCH_DATA 与 Data.flights；通过自定义事件复用 app.js 的视图跳转与弹窗。
 */
(function (global) {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmt = function (n) { return Number(n || 0).toLocaleString('en-US'); };
  var pct = function (a, b) { return b ? (a / b * 100) : 0; };
  var sfx = function (name) { try { if (global.Sfx && global.Sfx[name]) global.Sfx[name](); } catch (e) { } };

  var LAB = { ready: false, tab: 'reuse', a: 1, b: 15, reel: 'all', items: [], flights: [] };
  var TYPES = {
    starlink: '星链', hsf: '载人航天', resupply: '货运补给', nssl: '国家安全',
    rideshare: '拼车发射', science: '科学探测', commercialSatellite: '商业卫星', other: '其他'
  };
  var SITE = {
    'SLC-40, Florida': 'SLC-40 · 佛州', 'SLC-4E, California': 'SLC-4E · 加州',
    'LC-39A, Florida': 'LC-39A · 佛州', 'SLC-4E': 'SLC-4E · 加州'
  };
  var FEATURED = [
    { n: 32, tag: '首次复用回收一级' },
    { n: 704, tag: '载人龙飞船' },
    { n: 694, tag: '猎鹰重型 · 太空望远镜' },
    { n: 712, tag: '星链批量组网' },
    { n: 702, tag: '拼车发射' },
    { n: 703, tag: '猎鹰重型 · 国安任务' },
    { n: 717, tag: '最新国家安全任务' }
  ];

  function typeName(t) { return TYPES[t] || t || '其他'; }
  function siteName(s) { return SITE[s] || s || '未知发射场'; }
  function recovered(x) {
    var v = x.land || '';
    return v === 'Droneship' || v === 'Landing Zone' || v === 'Landing Zone, Droneship';
  }
  function durMin(s) {
    var h = /(\d+)\s*小时/.exec(s || ''), m = /(\d+)\s*分/.exec(s || '');
    return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  }
  function kpi(v, unit, label, hint) {
    return '<div class="lab-kpi"><b>' + esc(v) + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</b>' +
      '<span>' + esc(label) + '</span><em>' + esc(hint || '') + '</em></div>';
  }
  function bar(o) {
    var w = Math.max(1.4, pct(o.count, o.total));
    return '<button class="lab-bar" data-jump="' + esc(o.jump) + '" title="在发射记录中查看：' + esc(o.label) + '">' +
      '<span class="lab-bar-label">' + (o.color ? '<i style="background:' + o.color + '"></i>' : '') + esc(o.label) + '</span>' +
      '<span class="lab-bar-track"><i style="width:' + w.toFixed(2) + '%;background:' + (o.color || 'var(--cyan)') + '"></i></span>' +
      '<span class="lab-bar-num">' + fmt(o.count) + '<small>' + pct(o.count, o.total).toFixed(1) + '%</small></span>' +
      '</button>';
  }
  function emit(name, detail) {
    sfx(name === 'lab:flight' || name === 'lab:mission' ? 'open' : 'select');
    var ev;
    try { ev = new CustomEvent(name, { detail: detail }); }
    catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent(name, true, true, detail); }
    document.dispatchEvent(ev);
  }

  function renderReuse() {
    var all = LAB.items, total = all.length;
    if (!total) return;
    var ok = all.filter(recovered).length;
    var sea = all.filter(function (x) { return x.land === 'Droneship' || x.land === 'Landing Zone, Droneship'; }).length;
    var land = all.filter(function (x) { return x.land === 'Landing Zone'; }).length;
    var exp = total - ok;
    $('#lab-reuse-kpis').innerHTML =
      kpi(fmt(total), '次', '猎鹰任务总数', 'Falcon 9 / Heavy') +
      kpi(fmt(ok), '次', '一级成功回收', '海上 + 陆上') +
      kpi(pct(ok, total).toFixed(1), '%', '回收成功率', '按全部任务计') +
      kpi(fmt(sea) + ' / ' + fmt(land), '', '海上 / 陆上', '回收方式分布');

    var years = (global.LAUNCH_DATA && global.LAUNCH_DATA.years) || [];
    $('#lab-reuse-years').innerHTML = years.map(function (y) {
      var list = all.filter(function (x) { return x.y === y; });
      var good = list.filter(recovered).length;
      return bar({ label: y, count: good, total: list.length, jump: 'y:' + y, color: '#67e8f9' });
    }).join('');
    var counts = {};
    all.forEach(function (x) { counts[x.ty] = (counts[x.ty] || 0) + 1; });
    var colors = ['#a78bfa', '#67e8f9', '#8ef0b6', '#ffb27a', '#ff8fa3', '#9aa6ff'];
    var types = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    $('#lab-reuse-types').innerHTML = types.map(function (t, i) {
      return bar({ label: typeName(t), count: counts[t], total: total, jump: 'ty:' + t, color: colors[i % colors.length] });
    }).join('');
    var siteCounts = {};
    all.forEach(function (x) { siteCounts[x.site] = (siteCounts[x.site] || 0) + 1; });
    $('#lab-reuse-sites').innerHTML = Object.keys(siteCounts).sort(function (a, b) { return siteCounts[b] - siteCounts[a]; }).map(function (s, i) {
      return bar({ label: siteName(s), count: siteCounts[s], total: total, jump: 'q:' + s, color: ['#8ef0b6', '#ffb27a', '#a78bfa', '#67e8f9'][i % 4] });
    }).join('');
    $('#lab-reuse-note').textContent = '回收判定以任务档案的一级回收字段为准：Droneship / Landing Zone 视为成功回收，Expended 与未明确字段计入未回收。点击任意分布条可跳转到发射记录并自动筛选。';
    $('#lab-reuse-exp').textContent = '未回收 ' + fmt(exp) + ' 次';
  }

  function flightOptions() {
    return LAB.flights.map(function (f) {
      return '<option value="' + f.n + '">' + esc(f.date) + ' · ' + esc(f.short || f.title) + '</option>';
    }).join('');
  }
  function statusClass(r) { return r === 'success' ? 'ok' : (r === 'partial' ? 'warn' : 'fail'); }
  function metric(label, a, b, max, unit) {
    var wa = max ? Math.min(100, a / max * 100) : 0, wb = max ? Math.min(100, b / max * 100) : 0;
    return '<div class="lab-metric"><div class="lab-metric-head"><b>' + esc(label) + '</b>' +
      '<span class="a">' + fmt(a) + esc(unit) + '</span><span class="b">' + fmt(b) + esc(unit) + '</span></div>' +
      '<div class="lab-metric-track"><i class="a" style="width:' + wa.toFixed(1) + '%"></i></div>' +
      '<div class="lab-metric-track"><i class="b" style="width:' + wb.toFixed(1) + '%"></i></div></div>';
  }
  function flightCard(f, side) {
    return '<article class="lab-flight-card ' + side + '">' +
      '<div class="lab-flight-top"><span class="lab-flight-no">FLIGHT ' + f.n + '</span><span class="lab-flight-status ' + statusClass(f.result) + '">' + esc(f.resultLabel) + '</span></div>' +
      '<h3>' + esc(f.short || f.title) + '</h3>' +
      '<div class="lab-flight-date">' + esc(f.date) + ' <span>·</span> ' + esc(f.version) + '</div>' +
      '<div class="lab-flight-facts">' +
        '<div><span>助推器</span><b>' + esc(f.booster) + '</b></div><div><span>飞船</span><b>' + esc(f.ship) + '</b></div>' +
        '<div><span>载荷</span><b>' + esc(f.payload) + '</b></div><div><span>轨道</span><b>' + esc(f.orbit) + '</b></div>' +
      '</div>' +
      '<div class="lab-flight-outcome"><span>助推器：<b>' + esc(f.boosterResult) + '</b></span><span>飞船：<b>' + esc(f.shipResult) + '</b></span></div>' +
      '<button class="outline-btn lab-open-flight" data-flight="' + f.n + '">查看完整飞行档案 →</button>' +
      '</article>';
  }
  function renderCompare() {
    var a = LAB.flights.filter(function (f) { return f.n === LAB.a; })[0];
    var b = LAB.flights.filter(function (f) { return f.n === LAB.b; })[0];
    if (!a || !b) return;
    $('#lab-flight-a').value = String(LAB.a);
    $('#lab-flight-b').value = String(LAB.b);
    $('#lab-compare-cards').innerHTML = flightCard(a, 'a') + flightCard(b, 'b');
    var maxAlt = Math.max(300, a.apogee, b.apogee);
    var da = durMin(a.duration), db = durMin(b.duration), maxDur = Math.max(60, da, db);
    var maxOrbit = Math.max(15, a.orbits, b.orbits);
    $('#lab-compare-metrics').innerHTML =
      metric('最大高度', a.apogee, b.apogee, maxAlt, ' km') +
      metric('飞行时长', da, db, maxDur, ' min') +
      metric('入轨圈数', a.orbits, b.orbits, maxOrbit, ' 圈');
    $('#lab-compare-note').textContent = '第 ' + a.n + ' 飞与第 ' + b.n + ' 飞对比 · 时长由档案文字换算为分钟；飞行结果、助推器与飞船结局均取自星舰综合飞行测试档案。';
  }

  function renderReel() {
    var map = {};
    LAB.items.forEach(function (x) { map[x.n] = x; });
    var list = FEATURED.map(function (f) { return Object.assign({}, map[f.n], { tag: f.tag }); }).filter(function (x) { return x && x.wc; });
    if (LAB.reel !== 'all') list = list.filter(function (x) { return x.ty === LAB.reel; });
    $('#lab-reel-filters').innerHTML = [['all', '全部'], ['commercialSatellite', '商业卫星'], ['hsf', '载人航天'], ['starlink', '星链'], ['nssl', '国家安全'], ['science', '科学探测'], ['rideshare', '拼车发射']].map(function (o) {
      return '<button class="chip' + (LAB.reel === o[0] ? ' active' : '') + '" data-reel="' + o[0] + '">' + o[1] + '</button>';
    }).join('');
    $('#lab-reel-grid').innerHTML = list.length ? list.map(function (x) {
      return '<button class="reel-card" data-mission="' + x.n + '">' +
        '<span class="reel-img"><img src="' + esc(x.img) + '" alt="' + esc(x.t) + '" loading="lazy" decoding="async" data-fallback="assets/rocket-' + esc(x.v.toLowerCase()) + '.svg">' +
        '<i class="reel-play">▶</i><i class="reel-tag">' + esc(x.tag) + '</i></span>' +
        '<span class="reel-body"><em>' + esc(typeName(x.ty)) + ' · ' + esc(x.d) + '</em>' +
        '<b>' + esc(x.t) + '</b><small>FLIGHT #' + x.n + ' · ' + esc(x.v === 'FH' ? 'FALCON HEAVY' : 'FALCON 9') + '</small></span></button>';
    }).join('') : '<div class="lab-empty">该分类暂无精选影像</div>';
    $('#lab-reel-count').textContent = fmt(list.length) + ' 部精选官方影像';
    $('#lab-reel-grid').querySelectorAll('img').forEach(function (img) {
      img.addEventListener('error', function () {
        if (img.dataset.fallback && img.src.indexOf(img.dataset.fallback) < 0) img.src = img.dataset.fallback;
      });
    });
  }

  function setTab(name) {
    LAB.tab = name;
    $$('#view-lab .lab-tab').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#view-lab .lab-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'lab-' + name); });
    var box = $('#lab-scroll');
    if (box) box.scrollTop = 0;
    sfx('tap');
  }

  function init() {
    if (LAB.ready) return;
    var L = global.LAUNCH_DATA;
    if (!L || !L.items) return;
    LAB.items = L.items;
    LAB.flights = (global.Data && global.Data.flights) || [];
    if (!LAB.flights.length) return;
    LAB.ready = true;
    $('#lab-flight-a').innerHTML = flightOptions();
    $('#lab-flight-b').innerHTML = flightOptions();
    renderReuse();
    renderCompare();
    renderReel();
    setTab('reuse');
  }

  function bind() {
    $('#lab-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.lab-tab');
      if (b) setTab(b.dataset.tab);
    });
    $('#lab-flight-a').addEventListener('change', function (e) { LAB.a = +e.target.value; renderCompare(); sfx('select'); });
    $('#lab-flight-b').addEventListener('change', function (e) { LAB.b = +e.target.value; renderCompare(); sfx('select'); });
    $('#lab-swap').addEventListener('click', function () {
      var a = LAB.a; LAB.a = LAB.b; LAB.b = a; renderCompare(); sfx('tap');
    });
    $('#lab-compare-cards').addEventListener('click', function (e) {
      var b = e.target.closest('.lab-open-flight');
      if (b) emit('lab:flight', { n: +b.dataset.flight });
    });
    $('#lab-reel-filters').addEventListener('click', function (e) {
      var b = e.target.closest('[data-reel]');
      if (!b) return;
      LAB.reel = b.dataset.reel; renderReel(); sfx('tap');
    });
    $('#lab-shuffle').addEventListener('click', function () {
      var map = {};
      LAB.items.forEach(function (x) { map[x.n] = x; });
      var pool = FEATURED.filter(function (f) { return map[f.n] && map[f.n].wc; });
      var pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) { LAB.reel = 'all'; renderReel(); emit('lab:mission', { n: pick.n }); }
    });
    $('#lab-reel-grid').addEventListener('click', function (e) {
      var b = e.target.closest('[data-mission]');
      if (b) emit('lab:mission', { n: +b.dataset.mission });
    });
    $('#lab-reuse').addEventListener('click', function (e) {
      var b = e.target.closest('[data-jump]');
      if (!b) return;
      var raw = b.dataset.jump, i = raw.indexOf(':');
      emit('lab:jump', { type: raw.slice(0, i), value: raw.slice(i + 1) });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  global.LabView = { init: init, setTab: setTab };
})(window);
