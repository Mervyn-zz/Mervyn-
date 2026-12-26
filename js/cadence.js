/* LAUNCH CADENCE — 发射节奏
 * 三个模块：发射日历热力图 / 年度节奏分析 / 周转速度榜。
 * 数据取自现有 LAUNCH_DATA（717 条猎鹰任务），通过自定义事件复用 app.js 的跳转与弹窗。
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
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var CAD = { ready: false, tab: 'calendar', year: '', items: [], byDay: {}, byYear: {} };

  function emit(name, detail) {
    sfx(name === 'feature:flight' ? 'open' : 'select');
    var ev;
    try { ev = new CustomEvent(name, { detail: detail }); }
    catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent(name, true, true, detail); }
    document.dispatchEvent(ev);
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
  function dayMs(s) { var t = Date.parse(s + 'T00:00:00Z'); return isNaN(t) ? 0 : t; }
  function shortDate(s) { return s ? s.slice(5).replace('-', '/') : '—'; }

  function prepare() {
    var L = global.LAUNCH_DATA;
    if (!L || !L.items || !L.items.length) return false;
    CAD.items = L.items.slice();
    CAD.items.forEach(function (x) {
      CAD.byDay[x.d] = (CAD.byDay[x.d] || 0) + 1;
      CAD.byYear[x.y] = (CAD.byYear[x.y] || 0) + 1;
    });
    var years = Object.keys(CAD.byYear).sort();
    CAD.year = years[years.length - 1] || '';
    var best = years[0];
    years.forEach(function (y) { if (CAD.byYear[y] > CAD.byYear[best]) best = y; });
    CAD.year = best;
    return true;
  }

  /* ---------- 模块 1：发射日历热力图 ---------- */
  function renderCalendar() {
    var host = $('#cal-year-chips');
    var years = Object.keys(CAD.byYear).sort().reverse();
    host.innerHTML = years.map(function (y) {
      return '<button class="chip' + (y === CAD.year ? ' active' : '') + '" data-year="' + y + '">' +
        y + ' <em>' + CAD.byYear[y] + '</em></button>';
    }).join('');

    $('#cal-year-label').textContent = CAD.year + ' · UTC';
    var y = +CAD.year;
    var first = new Date(Date.UTC(y, 0, 1));
    var startCol = first.getUTCDay();
    var days = new Date(Date.UTC(y + 1, 0, 1)) - first;
    days = Math.round(days / 86400000);
    var cols = Math.ceil((startCol + days) / 7);
    var dayByKey = {};
    CAD.items.forEach(function (x) {
      if (x.y !== CAD.year) return;
      (dayByKey[x.d] = dayByKey[x.d] || []).push(x);
    });

    var cells = '';
    for (var i = 0; i < cols * 7; i++) {
      var n = i - startCol + 1;
      if (n < 1 || n > days) { cells += '<i class="cal-cell empty"></i>'; continue; }
      var key = new Date(first.getTime() + (n - 1) * 86400000).toISOString().slice(0, 10);
      var list = dayByKey[key] || [];
      var lv = list.length >= 3 ? 4 : list.length === 2 ? 3 : list.length === 1 ? 2 : 0;
      var label = key + ' · ' + (list.length ? list.length + ' 次发射：' + list.map(function (x) { return x.t; }).join('、') : '无发射');
      cells += '<button class="cal-cell lv' + lv + '" data-day="' + key + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"></button>';
    }
    $('#cal-grid').innerHTML = cells;
    $('#cal-grid').closest('.cal-card').style.setProperty('--cal-cols', cols);

    var months = '';
    for (var m = 0; m < 12; m++) {
      var col = Math.floor((startCol * 86400000 + (new Date(Date.UTC(y, m, 1)) - first)) / 86400000 / 7) + 1;
      months += '<span style="grid-column:' + col + '">' + MONTHS[m] + '</span>';
    }
    $('#cal-months').innerHTML = months;

    var monthCounts = new Array(12).fill(0);
    var maxDay = 0, maxDayKey = '';
    Object.keys(dayByKey).forEach(function (k) {
      monthCounts[+k.slice(5, 7) - 1] += dayByKey[k].length;
      if (dayByKey[k].length > maxDay) { maxDay = dayByKey[k].length; maxDayKey = k; }
    });
    var busiest = monthCounts.indexOf(Math.max.apply(null, monthCounts));
    $('#cal-kpis').innerHTML =
      kpi(fmt(CAD.byYear[CAD.year]), '', CAD.year + ' 年发射', '本地档案快照') +
      kpi(MONTHS[busiest], '', '最繁忙月份', monthCounts[busiest] + ' 次发射') +
      kpi(maxDay || '—', '次', '单日最高', maxDayKey ? maxDayKey.slice(5).replace('-', '/') : '—') +
      kpi(fmt(Object.keys(dayByKey).length), '天', '有发射的天数', '占全年 ' + pct(Object.keys(dayByKey).length, days).toFixed(1) + '%');

    $('#cal-note').textContent = '日历按 UTC 日期统计 ' + CAD.year + ' 年的猎鹰发射；颜色越亮代表当日发射次数越多。点击任意有发射的日期，可跳转到发射记录并自动以该日期筛选。';
  }

  /* ---------- 模块 2：年度节奏分析 ---------- */
  function renderYearly() {
    var years = Object.keys(CAD.byYear).sort();
    var total = CAD.items.length;
    var peak = years.reduce(function (a, b) { return CAD.byYear[b] > CAD.byYear[a] ? b : a; }, years[0]);
    $('#year-kpis').innerHTML =
      kpi(fmt(total), '次', '档案覆盖发射', years.length + ' 个年份') +
      kpi(peak, '', '峰值年份', fmt(CAD.byYear[peak]) + ' 次发射') +
      kpi(fmt(Math.round(total / years.length)), '次', '年均发射', '全周期平均') +
      kpi(pct(CAD.byYear[years[years.length - 2]] || 0, CAD.byYear[years[years.length - 1]] || 1).toFixed(0) + '%', '', '近年同比', years[years.length - 1] + ' / ' + years[years.length - 2]);

    $('#year-bars').innerHTML = years.slice().reverse().map(function (y) {
      var prev = years[years.indexOf(y) - 1];
      var g = prev ? ((CAD.byYear[y] - CAD.byYear[prev]) / CAD.byYear[prev] * 100) : 0;
      var growth = prev ? (g >= 0 ? '+' : '') + g.toFixed(0) + '%' : '起点';
      var color = y === peak ? 'var(--cyan)' : (g >= 0 ? 'var(--mint)' : 'var(--orange)');
      return '<button class="lab-bar" data-year-jump="' + y + '" title="在发射记录中查看 ' + y + ' 年">' +
        '<span class="lab-bar-label">' + y + '</span>' +
        '<span class="lab-bar-track"><i style="width:' + pct(CAD.byYear[y], CAD.byYear[peak]).toFixed(2) + '%;background:' + color + '"></i></span>' +
        '<span class="lab-bar-num">' + CAD.byYear[y] + '<small>' + growth + '</small></span>' +
        '</button>';
    }).join('');

    var monthTotals = new Array(12).fill(0);
    CAD.items.forEach(function (x) { monthTotals[+x.d.slice(5, 7) - 1]++; });
    var mPeak = Math.max.apply(null, monthTotals);
    $('#year-months').innerHTML = MONTHS.map(function (m, i) {
      return '<div class="ym-col" title="' + m + '：' + monthTotals[i] + ' 次累计发射">' +
        '<i style="height:' + Math.max(3, pct(monthTotals[i], mPeak)).toFixed(1) + '%"></i>' +
        '<span>' + m.slice(0, 1) + '</span><b>' + monthTotals[i] + '</b></div>';
    }).join('');
    $('#year-note').textContent = '年度对比基于本地任务档案快照；柱状条长度为相对峰值年份的比例，右侧百分比为相对上一年的变化。月度分布为全周期同一月份的累计发射次数。';
  }

  /* ---------- 模块 3：周转速度榜 ---------- */
  function sorted() {
    return CAD.items.slice().filter(function (x) { return x.d; }).sort(function (a, b) { return dayMs(a.d) - dayMs(b.d) || a.n - b.n; });
  }
  function gapRow(a, b, gap, color) {
    return '<button class="tr-row" data-flight="' + b.n + '" title="打开任务档案：' + esc(b.t) + '">' +
      '<span class="tr-gap"><b>' + gap + '</b><small>天</small></span>' +
      '<span class="tr-pair"><i>' + esc(a.t) + '</i><em>' + shortDate(a.d) + ' · ' + esc(a.site.split(',')[0]) + '</em>' +
      '<i>' + esc(b.t) + '</i><em>' + shortDate(b.d) + ' · ' + esc(b.site.split(',')[0]) + '</em></span>' +
      '<span class="tr-arrow" style="color:' + (color || 'var(--cyan)') + '">↗</span>' +
      '</button>';
  }
  function renderTurnaround() {
    var list = sorted(), gaps = [];
    for (var i = 1; i < list.length; i++) {
      var d = Math.round((dayMs(list[i].d) - dayMs(list[i - 1].d)) / 86400000);
      if (d >= 0) gaps.push({ a: list[i - 1], b: list[i], d: d });
    }
    gaps.sort(function (a, b) { return a.d - b.d || a.b.n - b.b.n; });
    var avg = gaps.reduce(function (s, g) { return s + g.d; }, 0) / (gaps.length || 1);

    var bySite = {};
    list.forEach(function (x) { (bySite[x.site] = bySite[x.site] || []).push(x); });
    var siteBest = [];
    Object.keys(bySite).forEach(function (s) {
      var arr = bySite[s], best = null;
      for (var i = 1; i < arr.length; i++) {
        var d = Math.round((dayMs(arr[i].d) - dayMs(arr[i - 1].d)) / 86400000);
        if (d >= 0 && (!best || d < best.d)) best = { a: arr[i - 1], b: arr[i], d: d, site: s };
      }
      if (best) siteBest.push(best);
    });
    siteBest.sort(function (a, b) { return a.d - b.d; });

    $('#turn-kpis').innerHTML =
      kpi(gaps[0] ? gaps[0].d : '—', '天', '最短周转', gaps[0] ? gaps[0].b.y : '—') +
      kpi(avg.toFixed(1), '天', '平均发射间隔', '全周期') +
      kpi(siteBest[0] ? siteBest[0].d : '—', '天', '同场最短', siteBest[0] ? siteBest[0].site.split(',')[0] : '—') +
      kpi(fmt(gaps.length), '组', '相邻发射对', '按 UTC 日期');

    $('#turn-global').innerHTML = gaps.slice(0, 10).map(function (g) { return gapRow(g.a, g.b, g.d, 'var(--cyan)'); }).join('');
    $('#turn-site').innerHTML = siteBest.map(function (g) { return gapRow(g.a, g.b, g.d, 'var(--violet)'); }).join('');
    $('#turn-note').textContent = '周转间隔以相邻两次发射的 UTC 日期差计算，未包含具体时刻，因此最小值为 0 天表示同日或次日发射。点击任一条目可打开后一次任务的完整档案。';
  }

  function setTab(name) {
    CAD.tab = name;
    $$('#cadence .ins-tab').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#cadence .ins-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'cadence-' + name); });
    var box = $('#cadence-scroll');
    if (box) box.scrollTop = 0;
  }

  function init() {
    if (!CAD.ready) {
      if (!prepare()) { $('#cadence .ins-inner').innerHTML = '<p class="lab-note">发射档案数据未加载。</p>'; CAD.ready = true; return; }
      CAD.ready = true;
    }
    renderCalendar();
    renderYearly();
    renderTurnaround();
    setTab(CAD.tab);
  }

  function bind() {
    var root = $('#cadence');
    if (!root) return;
    root.addEventListener('click', function (e) {
      var t = e.target;
      var tab = t.closest('.ins-tab');
      if (tab) { setTab(tab.dataset.tab); sfx('tap'); return; }
      var yr = t.closest('[data-year]');
      if (yr) { CAD.year = yr.dataset.year; renderCalendar(); sfx('select'); return; }
      var day = t.closest('[data-day]');
      if (day && day.classList.contains('lv0')) { sfx('tap'); return; }
      if (day) { emit('feature:launches', { q: day.dataset.day }); return; }
      var yj = t.closest('[data-year-jump]');
      if (yj) { emit('feature:launches', { q: '', y: yj.dataset.yearJump }); return; }
      var fl = t.closest('[data-flight]');
      if (fl) { emit('feature:flight', { n: +fl.dataset.flight }); }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  global.CadenceView = { init: init, setTab: setTab };
})(window);
