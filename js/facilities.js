/* LAUNCH FACILITIES — 发射设施与任务谱系
 * 三个模块：发射场档案 / 任务类型百科 / 猎鹰重型全档案。
 * 数据取自现有 LAUNCH_DATA，通过自定义事件复用跳转与任务弹窗。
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

  var FAC = { ready: false, tab: 'sites', items: [] };
  var SITE_META = {
    'SLC-40, Florida': { name: 'SLC-40', place: '卡纳维拉尔角 · 佛州', color: '#67e8f9', note: '猎鹰 9 号主力工位，承担星链与商业发射' },
    'SLC-4E, California': { name: 'SLC-4E', place: '范登堡基地 · 加州', color: '#a78bfa', note: '西海岸工位，主攻极轨与太阳同步轨道' },
    'LC-39A, Florida': { name: 'LC-39A', place: '肯尼迪航天中心 · 佛州', color: '#ffb27a', note: '载人航天与猎鹰重型工位，阿波罗 legacy' },
    'SLC-4E': { name: 'SLC-4E', place: '范登堡基地 · 加州', color: '#a78bfa', note: '西海岸工位（早期档案写法）' }
  };
  var TYPE_META = {
    starlink: { name: '星链星座', color: '#67e8f9', desc: 'Starlink 宽带星座批量部署，当前发射量的主体。' },
    commercialSatellite: { name: '商业卫星', color: '#a78bfa', desc: '为全球运营商发射的通信、遥感与数据中继卫星。' },
    nssl: { name: '国家安全', color: '#ffb27a', desc: '美国国家安全航天任务，含 NROL / USSF 系列载荷。' },
    resupply: { name: '货运补给', color: '#8ef0b6', desc: '向国际空间站运送物资与设备的 Cargo Dragon 任务。' },
    rideshare: { name: '拼车发射', color: '#f5d08a', desc: 'Transporter / Bandwagon 系列，一箭多星共享入轨。' },
    hsf: { name: '载人航天', color: '#ff8fa3', desc: 'Crew Dragon 载人任务，往返国际空间站。' },
    science: { name: '科学探测', color: '#7dd3fc', desc: '望远镜、行星探测与空间科学载荷。' },
    other: { name: '其他验证', color: '#9aa3b2', desc: '技术验证与未归类任务。' }
  };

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
  function recovered(x) {
    var v = x.land || '';
    return v === 'Droneship' || v === 'Landing Zone' || v === 'Landing Zone, Droneship';
  }
  function siteKey(s) { return SITE_META[s] ? s : 'SLC-4E'; }
  function siteOf(s) { return SITE_META[siteKey(s)]; }

  /* ---------- 模块 4：发射场档案 ---------- */
  function renderSites() {
    var groups = {};
    FAC.items.forEach(function (x) { (groups[siteKey(x.site)] = groups[siteKey(x.site)] || []).push(x); });
    var keys = Object.keys(groups).sort(function (a, b) { return groups[b].length - groups[a].length; });
    var west = keys.filter(function (k) { return /加州|California/.test(SITE_META[k].place); })
      .reduce(function (s, k) { return s + groups[k].length; }, 0);

    $('#site-kpis').innerHTML =
      kpi(keys.length, '座', '现役工位', '档案覆盖') +
      kpi(SITE_META[keys[0]].name, '', '最繁忙工位', fmt(groups[keys[0]].length) + ' 次发射') +
      kpi(pct(west, FAC.items.length).toFixed(1) + '%', '', '西海岸占比', '范登堡 SLC-4E') +
      kpi(fmt(FAC.items.length), '次', '累计发射', '全部工位合计');

    $('#site-grid').innerHTML = keys.map(function (k) {
      var arr = groups[k], meta = SITE_META[k];
      var f9 = arr.filter(function (x) { return x.v === 'F9'; }).length;
      var fh = arr.length - f9;
      var ok = arr.filter(function (x) { return x.ok; }).length;
      var rec = arr.filter(recovered).length;
      var types = {};
      arr.forEach(function (x) { types[x.ty] = (types[x.ty] || 0) + 1; });
      var top = Object.keys(types).sort(function (a, b) { return types[b] - types[a]; })[0];
      var dates = arr.map(function (x) { return x.d; }).filter(Boolean).sort();
      var years = {}; arr.forEach(function (x) { years[x.y] = (years[x.y] || 0) + 1; });
      var maxY = Math.max.apply(null, Object.keys(years).map(function (y) { return years[y]; }));
      var spark = Object.keys(years).sort().map(function (yr) {
        return '<i title="' + yr + '：' + years[yr] + ' 次" style="height:' + Math.max(4, pct(years[yr], maxY)).toFixed(0) + '%"></i>';
      }).join('');
      return '<button class="site-card" data-site="' + esc(k) + '" title="在发射记录中查看该工位的任务">' +
        '<span class="site-top"><i style="background:' + meta.color + '"></i><b>' + esc(meta.name) + '</b><em>' + esc(meta.place) + '</em></span>' +
        '<span class="site-num">' + fmt(arr.length) + '<small>次发射</small></span>' +
        '<span class="site-desc">' + esc(meta.note) + '</span>' +
        '<span class="site-spark">' + spark + '</span>' +
        '<span class="site-stats"><em>F9 <b>' + f9 + '</b></em><em>FH <b>' + fh + '</b></em>' +
        '<em>成功 <b>' + pct(ok, arr.length).toFixed(0) + '%</b></em><em>回收 <b>' + pct(rec, arr.length).toFixed(0) + '%</b></em></span>' +
        '<span class="site-foot">主力任务：' + esc((TYPE_META[top] || {}).name || top) +
        ' · 首射 ' + esc(dates[0] || '—') + ' · 最近 ' + esc(dates[dates.length - 1] || '—') + ' <i>↗</i></span>' +
        '</button>';
    }).join('');
    $('#site-note').textContent = '工位统计基于任务档案中的发射场字段；早期档案中 SLC-4E 存在两种写法，已合并计算。成功率与回收率按该工位全部任务计算，含尚未发射的条目。';
  }

  /* ---------- 模块 5：任务类型百科 ---------- */
  function renderTypes() {
    var groups = {};
    FAC.items.forEach(function (x) { (groups[x.ty] = groups[x.ty] || []).push(x); });
    var keys = Object.keys(TYPE_META).sort(function (a, b) { return (groups[b] || []).length - (groups[a] || []).length; });
    var st = groups.starlink || [];
    var civil = (groups.nssl || []).length + (groups.science || []).length;

    $('#type-kpis').innerHTML =
      kpi(keys.length, '类', '任务类型', '完整谱系') +
      kpi(pct(st.length, FAC.items.length).toFixed(1) + '%', '', '星链占比', fmt(st.length) + ' 次') +
      kpi(civil, '次', '政府与科学', '国家安全 + 科学') +
      kpi(fmt((groups.hsf || []).length), '次', '载人飞行', 'Crew Dragon');

    $('#type-grid').innerHTML = keys.map(function (k) {
      var meta = TYPE_META[k], arr = groups[k] || [];
      var dates = arr.map(function (x) { return x.d; }).filter(Boolean).sort();
      var rep = arr.filter(function (x) { return x.img; }).slice(-1)[0] || arr[arr.length - 1];
      var img = rep && rep.img ? '<img src="' + esc(rep.img) + '" alt="" loading="lazy" decoding="async" data-fallback="assets/rocket-f9.svg">' : '';
      return '<button class="type-card" data-type="' + esc(k) + '" title="在发射记录中查看该类型任务">' +
        '<span class="type-img">' + img + '<i style="background:' + meta.color + '"></i></span>' +
        '<span class="type-body"><span class="type-head"><b>' + esc(meta.name) + '</b><em>' + esc(k.toUpperCase()) + '</em></span>' +
        '<span class="type-desc">' + esc(meta.desc) + '</span>' +
        '<span class="type-track"><i style="width:' + pct(arr.length, FAC.items.length).toFixed(2) + '%;background:' + meta.color + '"></i></span>' +
        '<span class="type-stats"><b>' + fmt(arr.length) + '</b><small>' + pct(arr.length, FAC.items.length).toFixed(1) + '%</small>' +
        '<em>' + esc(dates[0] || '—') + ' → ' + esc(dates[dates.length - 1] || '—') + '</em></span>' +
        '<span class="type-rep">代表任务：' + esc(rep ? rep.t : '—') + ' <i>↗</i></span>' +
        '</span></button>';
    }).join('');
    $('#type-note').textContent = '任务类型沿用 SpaceX 任务档案的分类口径；占比按 717 条猎鹰任务计算。点击任一类型可跳转发射记录并自动应用对应筛选。';
  }

  /* ---------- 模块 6：猎鹰重型全档案 ---------- */
  function renderHeavy() {
    var arr = FAC.items.filter(function (x) { return x.v === 'FH'; }).slice().sort(function (a, b) { return b.d.localeCompare(a.d); });
    var ok = arr.filter(function (x) { return x.ok; }).length;
    var nssl = arr.filter(function (x) { return x.ty === 'nssl'; }).length;
    var sites = {}; arr.forEach(function (x) { sites[x.site] = (sites[x.site] || 0) + 1; });
    $('#fh-kpis').innerHTML =
      kpi(arr.length, '次', '猎鹰重型发射', '全档案记录') +
      kpi(pct(ok, arr.length).toFixed(0) + '%', '', '任务成功率', ok + ' / ' + arr.length) +
      kpi(nssl, '次', '国家安全任务', '占比 ' + pct(nssl, arr.length).toFixed(0) + '%') +
      kpi(Object.keys(sites).length, '座', '使用工位', Object.keys(sites).map(function (s) { return siteOf(s).name; }).join(' / '));

    $('#fh-grid').innerHTML = arr.map(function (x) {
      var meta = siteOf(x.site);
      return '<button class="fh-card" data-flight="' + x.n + '" title="打开任务档案：' + esc(x.t) + '">' +
        '<span class="fh-img"><img src="' + esc(x.img || 'assets/rocket-fh.svg') + '" alt="' + esc(x.t) + '" loading="lazy" decoding="async" data-fallback="assets/rocket-fh.svg">' +
        '<i>#' + x.n + '</i></span>' +
        '<span class="fh-body"><span class="fh-date">' + esc(x.d) + '</span>' +
        '<b>' + esc(x.t) + '</b>' +
        '<span class="fh-tags"><i style="color:' + meta.color + '">' + esc(meta.name) + '</i>' +
        '<i>' + esc((TYPE_META[x.ty] || {}).name || x.ty) + '</i>' +
        '<i class="' + (x.ok ? 'ok' : 'no') + '">' + (x.ok ? '任务成功' : x.st) + '</i></span>' +
        '<span class="fh-desc">' + esc((x.desc || '').slice(0, 110)) + ((x.desc || '').length > 110 ? '…' : '') + '</span>' +
        '<span class="fh-foot">' + (x.wc ? '官方 webcast 可用' : '无 webcast') + ' <i>↗</i></span>' +
        '</span></button>';
    }).join('');
    $('#fh-note').textContent = '猎鹰重型于 2018 年首飞，档案共 ' + arr.length + ' 次任务，覆盖国家安全、深空科学与商业卫星。点击卡片打开完整任务档案；有 webcast 的任务可在档案中跳转官方影像。';
  }

  function setTab(name) {
    FAC.tab = name;
    $$('#facilities .ins-tab').forEach(function (b) {
      var on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#facilities .ins-panel').forEach(function (p) { p.classList.toggle('active', p.id === 'facilities-' + name); });
    var box = $('#facilities-scroll');
    if (box) box.scrollTop = 0;
  }

  function init() {
    if (!FAC.ready) {
      var L = global.LAUNCH_DATA;
      if (!L || !L.items) { $('#facilities .ins-inner').innerHTML = '<p class="lab-note">发射档案数据未加载。</p>'; FAC.ready = true; return; }
      FAC.items = L.items; FAC.ready = true;
    }
    renderSites(); renderTypes(); renderHeavy(); setTab(FAC.tab);
  }

  function bind() {
    var root = $('#facilities');
    if (!root) return;
    root.addEventListener('click', function (e) {
      var t = e.target;
      var tab = t.closest('.ins-tab');
      if (tab) { setTab(tab.dataset.tab); sfx('tap'); return; }
      var site = t.closest('[data-site]');
      if (site) { emit('feature:launches', { q: siteOf(site.dataset.site).name }); return; }
      var type = t.closest('[data-type]');
      if (type) { emit('feature:launches', { q: '', ty: type.dataset.type }); return; }
      var fl = t.closest('[data-flight]');
      if (fl) emit('feature:flight', { n: +fl.dataset.flight });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  global.FacilitiesView = { init: init, setTab: setTab };
})(window);
