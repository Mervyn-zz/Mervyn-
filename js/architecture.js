/* CONSTELLATION ARCHITECTURE — 星链星座架构剖面
 * 用当前 TLE 快照统计壳层 / 高度 / 倾角分布，并可一键跳转回轨道视图筛选。
 * 纯展示模块：通过 architecture:jump 自定义事件与 app.js 通信，不直接操作全局状态。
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

  var SHELLS = [
    { key: '53', label: '53° 主力壳层', short: '53°', color: '#67e8f9', alt: '约 550 km', test: function (s) { return s.incDeg >= 48 && s.incDeg < 60; } },
    { key: '43', label: '43° 低倾角壳层', short: '43°', color: '#a78bfa', alt: '约 530 km', test: function (s) { return s.incDeg >= 35 && s.incDeg < 48; } },
    { key: '70', label: '70° 中倾角壳层', short: '70°', color: '#ffb27a', alt: '约 560 km', test: function (s) { return s.incDeg >= 60 && s.incDeg < 90; } },
    { key: '97', label: '97° 极轨壳层', short: '97°', color: '#8ef0b6', alt: '约 560 km', test: function (s) { return s.incDeg >= 90; } }
  ];
  var ALT_BANDS = [
    { key: 'low', label: '< 350 km', color: '#ff9d5c', note: '升轨 / 离轨阶段', test: function (a) { return a < 350; } },
    { key: 'mid1', label: '350–450 km', color: '#67e8f9', note: '低轨部署', test: function (a) { return a >= 350 && a < 450; } },
    { key: 'mid2', label: '450–560 km', color: '#a78bfa', note: '主力运行带', test: function (a) { return a >= 450 && a < 560; } },
    { key: 'high', label: '≥ 560 km', color: '#8ef0b6', note: '高层壳 / 极轨', test: function () { return true; } }
  ];

  function altOf(s) {
    var RE = global.Orbital && global.Orbital.RE ? global.Orbital.RE : 6371.0088;
    return s.a - RE;
  }
  function kpi(v, unit, label, hint) {
    return '<div class="arch-kpi"><b>' + esc(v) + (unit ? '<small>' + esc(unit) + '</small>' : '') + '</b>' +
      '<span>' + esc(label) + '</span><em>' + esc(hint || '') + '</em></div>';
  }
  function barRow(o) {
    var w = Math.max(1.5, pct(o.count, o.total));
    return '<button class="arch-bar" data-jump-mode="' + esc(o.mode) + '" data-jump-key="' + esc(o.key) + '" ' +
      'title="在轨道视图中筛选：' + esc(o.label) + '">' +
      '<span class="arch-bar-label"><i style="background:' + o.color + '"></i>' + esc(o.label) +
        (o.note ? '<em>' + esc(o.note) + '</em>' : '') + '</span>' +
      '<span class="arch-bar-track"><i style="width:' + w.toFixed(2) + '%;background:' + o.color + '"></i></span>' +
      '<span class="arch-bar-num">' + fmt(o.count) + '<small>' + pct(o.count, o.total).toFixed(1) + '%</small></span>' +
      '</button>';
  }
  function shellMap(counts, total) {
    var cx = 400, cy = 178;
    var parts = ['<svg class="arch-svg" viewBox="0 0 800 320" role="img" aria-label="星链轨道壳层剖面示意，可点击环带筛选">'];
    parts.push('<defs><radialGradient id="archEarth" cx="35%" cy="28%"><stop offset="0" stop-color="#2d3b57"/><stop offset=".55" stop-color="#101827"/><stop offset="1" stop-color="#05070d"/></radialGradient></defs>');
    parts.push('<line x1="40" y1="252" x2="760" y2="252" stroke="rgba(255,255,255,.12)" stroke-dasharray="3 7"/>');
    SHELLS.forEach(function (b, i) {
      var r = 112 + i * 33;
      var c = counts[b.key] || 0;
      var opacity = total ? Math.min(.95, .26 + c / total * 2.4) : .2;
      var ry = r * .34;
      parts.push('<ellipse class="arch-orbit" data-jump-mode="shell" data-jump-key="' + b.key + '" ' +
        'cx="' + cx + '" cy="' + cy + '" rx="' + r + '" ry="' + ry.toFixed(1) +
        '" fill="none" stroke="' + b.color + '" stroke-opacity="' + opacity.toFixed(2) + '" stroke-width="' + (1 + c / Math.max(1, total) * 5).toFixed(1) + '">' +
        '<title>' + esc(b.label) + ' · ' + fmt(c) + ' 颗（' + pct(c, total).toFixed(1) + '%）— 点击在轨道视图中筛选</title></ellipse>');
      parts.push('<text class="arch-orbit-label" x="' + (cx + r + 8) + '" y="' + (cy - ry + 4).toFixed(1) + '" fill="' + b.color + '">' +
        b.short + ' ' + fmt(c) + '</text>');
    });
    parts.push('<circle cx="' + cx + '" cy="' + cy + '" r="72" fill="url(#archEarth)" stroke="rgba(255,255,255,.22)"/>');
    parts.push('<path d="M344 178h112M400 106v144M348 146q52 28 104 0M348 210q52-28 104 0" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="1"/>');
    parts.push('<text x="400" y="182" text-anchor="middle" fill="rgba(255,255,255,.58)" font-size="10" letter-spacing="3">EARTH</text>');
    parts.push('</svg>');
    parts.push('<p class="arch-map-hint">环带亮度与线宽反映卫星数量 · 点击环带筛选轨道视图</p>');
    return parts.join('');
  }

  function matrix(counts, total) {
    var cells = ['<div class="arch-matrix-cell head"><b>壳层 / 高度</b></div>'];
    ALT_BANDS.forEach(function (b) {
      cells.push('<div class="arch-matrix-cell head"><b>' + esc(b.label) + '</b><small>' + esc(b.note) + '</small></div>');
    });
    var max = 1;
    SHELLS.forEach(function (s) {
      ALT_BANDS.forEach(function (a) {
        max = Math.max(max, counts[s.key + '|' + a.key] || 0);
      });
    });
    SHELLS.forEach(function (s) {
      cells.push('<div class="arch-matrix-cell head side"><b>' + esc(s.short) + '</b><small>' + esc(s.alt) + '</small></div>');
      ALT_BANDS.forEach(function (a) {
        var c = counts[s.key + '|' + a.key] || 0;
        var lv = c ? Math.max(1, Math.ceil(c / max * 4)) : 0;
        cells.push('<button class="arch-matrix-cell" data-lv="' + lv + '" data-jump-mode="shell" data-jump-key="' + s.key + '" ' +
          'title="' + esc(s.label) + ' × ' + esc(a.label) + '：' + fmt(c) + ' 颗（' + pct(c, total).toFixed(1) + '%）— 点击筛选该壳层">' +
          '<b>' + fmt(c) + '</b><small>' + pct(c, total).toFixed(1) + '%</small></button>');
      });
    });
    return cells.join('');
  }

  function render(sats) {
    var host = $('#view-architecture');
    if (!host) return;
    var list = sats || [];
    if (!list.length) {
      $('#arch-kpis').innerHTML = '<div class="arch-empty">轨道数据加载中…</div>';
      $('#arch-shells').innerHTML = '';
      $('#arch-altitude').innerHTML = '';
      $('#arch-map').innerHTML = '';
      $('#arch-matrix').innerHTML = '';
      return;
    }
    var total = list.length, altSum = 0, incSum = 0, pMin = Infinity, pMax = 0;
    var shellCounts = {}, altCounts = {}, cross = {};
    SHELLS.forEach(function (b) { shellCounts[b.key] = 0; });
    ALT_BANDS.forEach(function (b) { altCounts[b.key] = 0; });
    list.forEach(function (s) {
      var a = altOf(s);
      altSum += a; incSum += (s.incDeg || 0);
      if (s.periodMin) { pMin = Math.min(pMin, s.periodMin); pMax = Math.max(pMax, s.periodMin); }
      var shellKey = null, altKey = null;
      for (var i = 0; i < SHELLS.length; i++) if (SHELLS[i].test(s)) { shellKey = SHELLS[i].key; shellCounts[shellKey]++; break; }
      for (var j = 0; j < ALT_BANDS.length; j++) if (ALT_BANDS[j].test(a)) { altKey = ALT_BANDS[j].key; altCounts[altKey]++; break; }
      if (shellKey && altKey) {
        var k = shellKey + '|' + altKey;
        cross[k] = (cross[k] || 0) + 1;
      }
    });
    $('#arch-kpis').innerHTML =
      kpi(fmt(total), '颗', '当前星表卫星', 'SupGP / 镜像快照') +
      kpi((altSum / total).toFixed(0), 'km', '平均轨道高度', '半长轴换算') +
      kpi((incSum / total).toFixed(1), '°', '平均轨道倾角', 'TLE 倾角字段') +
      kpi(isFinite(pMin) ? pMin.toFixed(0) + '–' + pMax.toFixed(0) : '—', 'min', '轨道周期范围', '两体模型推算');

    $('#arch-map').innerHTML = shellMap(shellCounts, total);
    $('#arch-shells').innerHTML = SHELLS.map(function (b) {
      return barRow({ mode: 'shell', key: b.key, label: b.label, note: b.alt, color: b.color, count: shellCounts[b.key], total: total });
    }).join('');
    $('#arch-altitude').innerHTML = ALT_BANDS.map(function (b) {
      return barRow({ mode: 'activity', key: b.key, label: b.label, note: b.note, color: b.color, count: altCounts[b.key], total: total });
    }).join('');
    $('#arch-matrix').innerHTML = matrix(cross, total);
    $('#arch-note').textContent = '统计基于当前 ' + fmt(total) + ' 颗卫星的 TLE / SupGP 快照；高度为半长轴换算的平均轨道高度，瞬时高度会随轨道相位变化。点击任意分布条可回到轨道视图并应用同一筛选。';
  }

  function jump(mode, key) {
    sfx('select');
    var ev;
    try { ev = new CustomEvent('architecture:jump', { detail: { mode: mode, key: key } }); }
    catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent('architecture:jump', true, true, { mode: mode, key: key }); }
    document.dispatchEvent(ev);
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var goto = e.target.closest('[data-arch-goto]');
    if (goto && $('#view-architecture').contains(goto)) {
      var target = document.querySelector('#subnav .subtab[data-view="' + goto.dataset.archGoto + '"]');
      sfx('select');
      if (target) target.click();
      return;
    }
    var b = e.target.closest('[data-jump-mode]');
    if (!b || !$('#view-architecture').contains(b)) return;
    jump(b.dataset.jumpMode, b.dataset.jumpKey);
  });

  global.ArchitectureView = { render: render };
})(window);
