/* DEEP INSIGHTS — 深度洞察
 * 四个模块：星舰代际演进 / 星舰结局追踪 / 轨道要素透析 / 猎鹰任务对比器。
 * 数据取自 Data.flights、STARLINK_DATA 与 LAUNCH_DATA，通过自定义事件复用 app.js。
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

  var INS = { ready: false, tab: 'generation', sats: [], a: 717, b: 704, elemGroups: {} };
  var GEN = [
    { key: 'g1', name: 'BLOCK 1', label: '第一代 · 验证基石', color: '#67e8f9', test: function (v) { return /Block 1/.test(v); }, note: '完成首次轨道级飞行与发射塔捕获验证' },
    { key: 'g2', name: 'BLOCK 2 / V2', label: '第二代 · 入轨能力', color: '#a78bfa', test: function (v) { return /Block 2|V2/.test(v); }, note: '更大推力与热防护，挑战在轨推进与再入' },
    { key: 'g3', name: 'BLOCK 3 / V3', label: '第三代 · 运营前夜', color: '#ffb27a', test: function (v) { return /Block 3|V3/.test(v); }, note: '首次完成入轨圈数与飞船塔架捕获' }
  ];
  var FATE_B = [
    { key: 'tower', name: '塔架捕获', color: '#67e8f9', test: function (s) { return /机械臂成功捕获|塔架捕获成功/.test(s) && !/捕获中止/.test(s); } },
    { key: 'controlled', name: '受控溅落', color: '#8ef0b6', test: function (s) { return /受控溅落/.test(s); } },
    { key: 'hard', name: '硬溅落', color: '#ffb27a', test: function (s) { return /硬溅落/.test(s); } },
    { key: 'loss', name: '损失 / 自毁', color: '#ff8fa3', test: function () { return true; } }
  ];
  var FATE_S = [
    { key: 'tower', name: '塔架捕获', test: function (s) { return /机械臂成功捕获/.test(s); } },
    { key: 'controlled', name: '受控溅落', test: function (s) { return /精准软溅落|受控溅落|完整溅落|保持完好/.test(s); } },
    { key: 'loss', name: '失联 / 解体', test: function (s) { return /失联|解体|爆炸|失控|自毁|终止/.test(s); } },
    { key: 'other', name: '其他', test: function () { return true; } }
  ];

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
  function pick(list, map) {
    for (var i = 0; i < map.length - 1; i++) if (map[i].test(list)) return map[i];
    return map[map.length - 1];
  }

  /* ---------- 模块 7：星舰代际演进 ---------- */
  function renderGeneration() {
    var flights = (global.Data && global.Data.flights) || [];
    var groups = GEN.map(function (g) { return { g: g, list: flights.filter(function (f) { return g.test(f.version || ''); }) }; });
    var ok = flights.filter(function (f) { return f.result === 'success'; }).length;
    var maxAlt = flights.reduce(function (m, f) { return Math.max(m, +f.apogee || 0); }, 0);

    $('#gen-kpis').innerHTML =
      kpi(flights.length, '次', '综合飞行测试', '全周期档案') +
      kpi(groups.filter(function (x) { return x.list.length; }).length, '代', '硬件代际', 'Block 1 → V3') +
      kpi((ok / flights.length * 100).toFixed(0) + '%', '', '完全成功率', ok + ' / ' + flights.length) +
      kpi(maxAlt, 'km', '最高远地点', 'Flight ' + flights.reduce(function (a, f) { return (+f.apogee || 0) > (+a.apogee || 0) ? f : a; }, flights[0]).n);

    $('#gen-grid').innerHTML = groups.map(function (x) {
      var g = x.g, list = x.list;
      var successes = list.filter(function (f) { return f.result === 'success'; }).length;
      var alt = list.reduce(function (m, f) { return Math.max(m, +f.apogee || 0); }, 0);
      var orbit = list.reduce(function (m, f) { return Math.max(m, +f.orbits || 0); }, 0);
      var items = list.slice().reverse().map(function (f) {
        var cls = f.result === 'success' ? 'ok' : f.result === 'partial' ? 'mid' : 'no';
        return '<button class="gen-flight" data-flight="' + f.n + '"><i class="' + cls + '"></i>' +
          '<span>F' + f.n + ' · ' + esc(f.short || f.title) + '</span><em>' + esc(f.date) + '</em><b>↗</b></button>';
      }).join('');
      return '<div class="gen-card" style="--gen:' + g.color + '">' +
        '<div class="gen-head"><span>' + esc(g.name) + '</span><b>' + esc(g.label) + '</b><em>' + list.length + ' 次飞行</em></div>' +
        '<p class="gen-note">' + esc(g.note) + '</p>' +
        '<div class="gen-stats"><div><b>' + pct(successes, list.length).toFixed(0) + '%</b><span>成功率</span></div>' +
        '<div><b>' + alt + '</b><span>最高 km</span></div><div><b>' + orbit + '</b><span>最多圈数</span></div></div>' +
        '<div class="gen-list">' + (items || '<i class="gen-empty">暂无飞行记录</i>') + '</div></div>';
    }).join('');
    $('#gen-note').textContent = '代际按飞行档案中的版本字段划分（Block 1 / Block 2 V2 / Block 3 V3）；成功率仅统计 result=success 的飞行，partial 不计入。点击任一飞行可打开完整阶段档案。';
  }

  /* ---------- 模块 8：星舰结局追踪 ---------- */
  function renderFate() {
    var flights = (global.Data && global.Data.flights) || [];
    var matrix = {}, bCount = {}, sCount = {};
    FATE_B.forEach(function (b) { matrix[b.key] = {}; FATE_S.forEach(function (s) { matrix[b.key][s.key] = 0; }); bCount[b.key] = 0; });
    FATE_S.forEach(function (s) { sCount[s.key] = 0; });
    flights.forEach(function (f) {
      var b = pick(f.boosterResult || '未知', FATE_B).key;
      var s = pick(f.shipResult || '未知', FATE_S).key;
      matrix[b][s]++; bCount[b]++; sCount[s]++;
    });

    var towerB = bCount.tower, towerS = sCount.tower;
    $('#fate-kpis').innerHTML =
      kpi(flights.length, '次', '结局样本', '助推器 + 飞船') +
      kpi(towerB, '次', '助推器塔架捕获', pct(towerB, flights.length).toFixed(0) + '% 的飞行') +
      kpi(towerS, '次', '飞船塔架捕获', pct(towerS, flights.length).toFixed(0) + '% 的飞行') +
      kpi(pct(sCount.controlled, flights.length).toFixed(0) + '%', '', '飞船受控溅落', sCount.controlled + ' 次');

    var head = '<div class="fate-cell fate-head"></div>' + FATE_S.map(function (s) {
      return '<div class="fate-cell fate-head">飞船<br><b>' + s.name + '</b></div>';
    }).join('');
    var rows = FATE_B.map(function (b) {
      return '<div class="fate-cell fate-head fate-rowhead"><b>助推器</b><br>' + b.name + '</div>' +
        FATE_S.map(function (s) {
          var n = matrix[b.key][s.key];
          return '<div class="fate-cell' + (n ? ' has' : '') + '" title="' + esc(b.name) + ' × ' + esc(s.name) + '：' + n + ' 次" style="--fc:' + b.color + '">' +
            (n || '·') + '</div>';
        }).join('');
    }).join('');
    $('#fate-matrix').innerHTML = head + rows;

    function fbars(map, list, sel) {
      return list.map(function (o) {
        return '<button class="lab-bar" data-fate="' + sel + ':' + o.key + '" title="查看相关飞行">' +
          '<span class="lab-bar-label"><i style="background:' + (o.color || 'var(--cyan)') + '"></i>' + esc(o.name) + '</span>' +
          '<span class="lab-bar-track"><i style="width:' + pct(map[o.key], flights.length).toFixed(1) + '%;background:' + (o.color || 'var(--cyan)') + '"></i></span>' +
          '<span class="lab-bar-num">' + map[o.key] + '<small>' + pct(map[o.key], flights.length).toFixed(0) + '%</small></span></button>';
      }).join('');
    }
    $('#fate-booster').innerHTML = fbars(bCount, FATE_B, 'b');
    $('#fate-ship').innerHTML = fbars(sCount, FATE_S, 's');
    $('#fate-detail').innerHTML = '<span>点击任一结局分类，查看对应飞行编号与结局原文。</span>';
    $('#fate-note').textContent = '结局分类由飞行档案中的「助推器结局 / 飞船结局」文本按关键词归并，塔架捕获优先级高于溅落；部分飞行包含试验性失利，归类为「损失」。';
  }

  /* ---------- 模块 9：轨道要素透析 ---------- */
  function elemBar(o) {
    return '<button class="lab-bar" data-elem="' + esc(o.key) + '" title="查看该区间样本">' +
      '<span class="lab-bar-label">' + (o.color ? '<i style="background:' + o.color + '"></i>' : '') + esc(o.label) + '</span>' +
      '<span class="lab-bar-track"><i style="width:' + pct(o.count, o.total).toFixed(2) + '%;background:' + (o.color || 'var(--cyan)') + '"></i></span>' +
      '<span class="lab-bar-num">' + fmt(o.count) + '<small>' + pct(o.count, o.total).toFixed(1) + '%</small></span></button>';
  }
  function renderElements() {
    var sats = INS.sats || [];
    if (!sats.length) { $('#element-kpis').innerHTML = '<p class="lab-note">卫星快照尚未加载。</p>'; return; }
    var now = Date.now();
    var groups = {
      ecc: [
        { key: 'ecc:0', label: '近圆 e < 0.0002', color: '#67e8f9', test: function (s) { return s.e < 0.0002; } },
        { key: 'ecc:1', label: '低偏心率 0.0002–0.001', color: '#a78bfa', test: function (s) { return s.e >= 0.0002 && s.e < 0.001; } },
        { key: 'ecc:2', label: '偏高 e ≥ 0.001', color: '#ffb27a', test: function (s) { return s.e >= 0.001; } }
      ],
      period: [
        { key: 'period:0', label: '< 90 min · 低轨部署', color: '#ff9d5c', test: function (s) { return s.periodMin < 90; } },
        { key: 'period:1', label: '90–95 min · 主力运行', color: '#67e8f9', test: function (s) { return s.periodMin >= 90 && s.periodMin < 95; } },
        { key: 'period:2', label: '95–100 min · 高层壳', color: '#a78bfa', test: function (s) { return s.periodMin >= 95 && s.periodMin < 100; } },
        { key: 'period:3', label: '≥ 100 min · 高轨', color: '#8ef0b6', test: function () { return true; } }
      ],
      drag: [
        { key: 'drag:0', label: 'BSTAR = 0 · 无阻力模型', color: '#9aa3b2', test: function (s) { return !s.bstar; } },
        { key: 'drag:1', label: '0 < BSTAR < 0.0001', color: '#67e8f9', test: function (s) { return s.bstar > 0 && s.bstar < 0.0001; } },
        { key: 'drag:2', label: 'BSTAR ≥ 0.0001 · 阻力显著', color: '#ffb27a', test: function () { return true; } }
      ],
      epoch: [
        { key: 'epoch:0', label: '< 7 天 · 新鲜', color: '#8ef0b6', test: function (s) { return (now - s.epochMs) / 86400000 < 7; } },
        { key: 'epoch:1', label: '7–30 天 · 可用', color: '#67e8f9', test: function (s) { return (now - s.epochMs) / 86400000 >= 7 && (now - s.epochMs) / 86400000 < 30; } },
        { key: 'epoch:2', label: '≥ 30 天 · 陈旧', color: '#ff8fa3', test: function () { return true; } }
      ]
    };
    INS.elemGroups = {};
    Object.keys(groups).forEach(function (name) {
      var seen = {};
      groups[name].forEach(function (g) {
        INS.elemGroups[g.key] = sats.filter(function (s) {
          if (seen[s.id]) return false;
          if (g.test(s)) { seen[s.id] = 1; return true; }
          return false;
        });
      });
      $('#element-' + name).innerHTML = groups[name].map(function (g) {
        return elemBar({ key: g.key, label: g.label, color: g.color, count: INS.elemGroups[g.key].length, total: sats.length });
      }).join('');
    });

    var near = INS.elemGroups['ecc:0'].length;
    var avgE = sats.reduce(function (s, x) { return s + (x.e || 0); }, 0) / sats.length;
    var avgP = sats.reduce(function (s, x) { return s + (x.periodMin || 0); }, 0) / sats.length;
    var fresh = INS.elemGroups['epoch:0'].length;
    $('#element-kpis').innerHTML =
      kpi(pct(near, sats.length).toFixed(1) + '%', '', '近圆轨道占比', 'e < 0.0002') +
      kpi(avgE.toFixed(5), '', '平均偏心率', '全星座') +
      kpi(avgP.toFixed(1), 'min', '平均轨道周期', '全星座') +
      kpi(pct(fresh, sats.length).toFixed(1) + '%', '', '历元新鲜率', '7 天内更新');
    $('#element-samples').innerHTML = '<span>点击任一分布区间，查看样本卫星。</span>';
    $('#element-note').textContent = '轨道要素直接来自当前 TLE / SupGP 快照（' + fmt(sats.length) + ' 颗）；偏心率、周期、BSTAR 阻力系数与历元年龄均由原始根数换算。此页关注数据质量与轨道形态，与「星座架构」的壳层分布互为补充。';
  }

  /* ---------- 模块 10：猎鹰任务对比器 ---------- */
  function options() {
    var items = (global.LAUNCH_DATA && global.LAUNCH_DATA.items) || [];
    return items.slice().sort(function (a, b) { return b.n - a.n; }).map(function (x) {
      return '<option value="' + x.n + '">#' + x.n + ' · ' + esc(x.t) + '</option>';
    }).join('');
  }
  function byNum(n) {
    var arr = (global.LAUNCH_DATA && global.LAUNCH_DATA.items) || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].n === +n) return arr[i];
    return null;
  }
  function card(x, tag) {
    if (!x) return '<div class="mc-card"><p>未找到任务</p></div>';
    var rec = /Droneship|Landing Zone/.test(x.land || '');
    return '<div class="mc-card"><div class="mc-img"><img src="' + esc(x.img || 'assets/rocket-' + x.v.toLowerCase() + '.svg') +
      '" alt="' + esc(x.t) + '" loading="lazy" decoding="async" data-fallback="assets/rocket-' + x.v.toLowerCase() + '.svg"><i>' + tag + '</i></div>' +
      '<div class="mc-body"><span class="mc-date">' + esc(x.d) + '</span><b>' + esc(x.t) + '</b>' +
      '<div class="mc-grid2"><div><span>火箭</span><b>' + (x.v === 'FH' ? '猎鹰重型' : '猎鹰 9 号') + '</b></div>' +
      '<div><span>序号</span><b>#' + x.n + '</b></div><div><span>发射场</span><b>' + esc(x.site) + '</b></div>' +
      '<div><span>任务类型</span><b>' + esc(x.ty) + '</b></div><div><span>一级回收</span><b class="' + (rec ? 'ok' : 'no') + '">' + esc(x.land) + '</b></div>' +
      '<div><span>状态</span><b class="' + (x.ok ? 'ok' : 'no') + '">' + esc(x.st) + '</b></div></div>' +
      '<p class="mc-desc">' + esc((x.desc || '').slice(0, 160)) + ((x.desc || '').length > 160 ? '…' : '') + '</p>' +
      '<button class="outline-btn" data-flight="' + x.n + '">打开完整档案 ↗</button></div></div>';
  }
  function renderCompare() {
    var a = byNum(INS.a), b = byNum(INS.b);
    $('#compare-cards').innerHTML = card(a, 'A') + card(b, 'B');
    var gap = a && b ? Math.abs(Date.parse(a.d) - Date.parse(b.d)) / 86400000 : 0;
    $('#compare-kpis').innerHTML =
      kpi(fmt(Math.round(gap)), '天', '相隔时间', '按 UTC 日期') +
      kpi(a && b && a.v === b.v ? '相同' : '不同', '', '火箭型号', a && b ? a.v + ' / ' + b.v : '—') +
      kpi(a && b && a.site === b.site ? '相同' : '不同', '', '发射工位', a && b ? '对比 A / B' : '—') +
      kpi(a && b && /Droneship|Landing Zone/.test(a.land) && /Droneship|Landing Zone/.test(b.land) ? '均回收' : '有差异', '', '一级回收', '任务档案字段');
    $('#compare-note').textContent = '任务对比器从 717 条猎鹰任务中任选两条并排比较；差异项基于档案字段直接判定。点击卡片中的按钮可打开对应任务的完整档案。';
  }

  function setTab(name) {
    INS.tab = name;
    $$('#insights .ins-tab').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#insights .ins-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'insights-' + name); });
    var box = $('#insights-scroll');
    if (box) box.scrollTop = 0;
  }

  function init(sats) {
    if (sats && sats.length) INS.sats = sats;
    if (!INS.ready) {
      $('#ins-flight-a').innerHTML = options();
      $('#ins-flight-b').innerHTML = options();
      $('#ins-flight-a').value = INS.a;
      $('#ins-flight-b').value = INS.b;
      INS.ready = true;
    }
    renderGeneration(); renderFate(); renderElements(); renderCompare(); setTab(INS.tab);
  }

  function bind() {
    var root = $('#insights');
    if (!root) return;
    root.addEventListener('click', function (e) {
      var t = e.target;
      var tab = t.closest('.ins-tab');
      if (tab) { setTab(tab.dataset.tab); sfx('tap'); return; }
      var fl = t.closest('[data-flight]');
      if (fl) { emit('feature:flight', { n: +fl.dataset.flight }); return; }
      var fate = t.closest('[data-fate]');
      if (fate) {
        var raw = fate.dataset.fate, side = raw.slice(0, 1), key = raw.slice(2);
        var flights = (global.Data && global.Data.flights) || [];
        var map = side === 'b' ? FATE_B : FATE_S;
        var field = side === 'b' ? 'boosterResult' : 'shipResult';
        var target = map.filter(function (o) { return o.key === key; })[0];
        var matched = flights.filter(function (f) { return target && target.test(f[field] || ''); });
        $('#fate-detail').innerHTML = '<span class="fate-detail-head">' + esc(target ? target.name : '') + ' · ' + matched.length + ' 次飞行</span>' +
          matched.map(function (f) {
            return '<button class="fate-item" data-flight="' + f.n + '"><b>F' + f.n + '</b><span>' + esc(f[field]) + '</span><i>↗</i></button>';
          }).join('');
        sfx('select');
        return;
      }
      var el = t.closest('[data-elem]');
      if (el) {
        var list = INS.elemGroups[el.dataset.elem] || [];
        $('#element-samples').innerHTML = '<span class="fate-detail-head">样本 · ' + list.length + ' 颗（最多显示 20 颗）</span>' +
          list.slice(0, 20).map(function (s) {
            return '<button class="fate-item" data-sat="' + esc(s.id) + '"><b>' + esc(s.name) + '</b><span>NORAD ' + esc(s.id) + ' · e=' + (s.e || 0).toFixed(5) + ' · ' + (s.periodMin || 0).toFixed(1) + ' min</span><i>↗</i></button>';
          }).join('');
        sfx('select');
        return;
      }
      var sat = t.closest('[data-sat]');
      if (sat) { emit('feature:sat', { id: sat.dataset.sat }); return; }
    });
    $('#ins-flight-a').addEventListener('change', function (e) { INS.a = +e.target.value; renderCompare(); sfx('select'); });
    $('#ins-flight-b').addEventListener('change', function (e) { INS.b = +e.target.value; renderCompare(); sfx('select'); });
    $('#ins-swap').addEventListener('click', function () {
      var a = INS.a; INS.a = INS.b; INS.b = a;
      $('#ins-flight-a').value = INS.a; $('#ins-flight-b').value = INS.b;
      renderCompare(); sfx('tap');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  global.InsightsView = { init: init, setTab: setTab };
})(window);
