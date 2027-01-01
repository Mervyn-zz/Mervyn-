/* STARLINK — 应用编排：状态、界面、轨道筛选、过境预报与交互 */
(function () {
  'use strict';

  var O = window.Orbital, D = window.Data;
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmtUTC = function (ms) { return new Date(ms).toISOString().slice(0, 19).replace('T', ' '); };
  var fmtClock = function (ms) { return new Date(ms).toISOString().slice(11, 19); };
  var fmtNum = function (n) { return Number(n).toLocaleString('en-US'); };
  var rgb = function (c) { return 'rgb(' + c.map(function (v) { return Math.round(v * 255); }).join(',') + ')'; };
  var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
  var localClock = function (ms) {
    try { return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
    catch (e) { return new Date(ms).toISOString().slice(11, 19); }
  };
  var localHM = function (ms) { return localClock(ms).slice(0, 5); };
  var sfx = function (name) { try { if (window.Sfx && window.Sfx[name]) window.Sfx[name](); } catch (e) { } };
  function syncAudioToggle() {
    if (!window.Sfx) return;
    var b = $('#audio-toggle');
    if (!b) return;
    var m = window.Sfx.isMuted();
    b.classList.toggle('muted', m);
    b.setAttribute('aria-pressed', m ? 'true' : 'false');
    b.setAttribute('aria-label', m ? '取消静音' : '静音');
    b.setAttribute('title', m ? '声音：关（点击开启）' : '声音：开（点击静音）');
  }

  var reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function prefersReducedMotion() { return !!(reduceQuery && reduceQuery.matches); }

  function syncPlayButton() {
    var b = $('#play-btn');
    if (!b) return;
    var paused = !state.playing;
    var pauseIcon = $('#icon-pause'), playIcon = $('#icon-play');
    if (pauseIcon) pauseIcon.hidden = paused;
    if (playIcon) playIcon.hidden = !paused;
    b.classList.toggle('paused', paused);
    b.setAttribute('aria-label', paused ? '继续模拟' : '暂停模拟');
    b.setAttribute('aria-pressed', paused ? 'true' : 'false');
    b.setAttribute('title', paused ? '继续模拟' : '暂停模拟');
  }

  var state = {
    view: 'orbit', sats: [], byId: {}, filtered: [], meta: null, selected: null,
    filterMode: 'shell', filterKey: 'all', query: '', flightFilter: 'all',
    mobilePanel: 'globe', drawer: null,
    playing: !prefersReducedMotion(), speed: 1, simTime: Date.now(),
    showOrbit: true, showTrack: false, exag: 2.6, autorot: !prefersReducedMotion(),
    chainOpen: false, passIndex: 0
  };
  var ROW_H = 48;
  var viewFocusReady = false;
  var globe = null, hudTimer = 0, listTimer = 0, toastTimer = null;
  // 权威编目口径（KeepTrack / GCAT，采集 2026-12-20，数据截至 2026-12-14）——主页在轨大数字以此为准
  var AUTHORITY = {
    launched: 13122, inOrbit: 11153, working: 11138, reentered: 1969, asOf: '2026-12-14'
  };

  /* 两级栏目：一级栏目 → 所含页面（二级子导航） */
  var CATEGORY = {
    orbit: ['orbit', 'versions', 'pass', 'architecture'],
    film: ['intro'],
    activity: ['launches', 'progress', 'lab', 'reel', 'cadence', 'facilities', 'insights'],
    about: ['about']
  };
  function catOf(v) {
    for (var c in CATEGORY) if (CATEGORY[c].indexOf(v) >= 0) return c;
    return 'orbit';
  }

  /* ============================ 加载 / 状态 ============================ */

  function setLoading(step, pct) {
    if (step) $('#loading-step').textContent = step;
    $('#loading-bar').style.width = pct + '%';
    $('#loading-pct').textContent = Math.round(pct) + '%';
  }
  function hideLoading() {
    setLoading('轨道数据就绪，正在进入…', 100);
    setTimeout(function () {
      $('#loading').classList.add('gone');
      setTimeout(function () { $('#loading').hidden = true; }, 700);
    }, 260);
  }
  function toast(msg, kind) {
    var t = $('#toast');
    var isError = kind === 'error';
    t.setAttribute('role', isError ? 'alert' : 'status');
    t.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    t.className = 'toast show ' + (kind || 'warn');
    t.hidden = false;
    $('#toast-text').textContent = msg;
    clearTimeout(toastTimer);
    if (!isError) toastTimer = setTimeout(closeToast, 7500);
  }
  function closeToast() {
    var t = $('#toast');
    t.classList.remove('show');
    setTimeout(function () { t.hidden = true; }, 350);
  }
  function sourceTag(m) {
    if (!m) return '—';
    if (m.error) return '数据异常';
    if (m.source === 'mirror') return '镜像 TLE 根数';
    return m.verified ? '同源快照 · 已核对' : '同源全量快照';
  }
  function ageText(ms) {
    var secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (secs < 60) return '刚刚更新';
    if (secs < 3600) return Math.floor(secs / 60) + ' 分钟前更新';
    if (secs < 86400) return Math.floor(secs / 3600) + ' 小时前更新';
    return Math.floor(secs / 86400) + ' 天前更新';
  }

  function updateStatus() {
    var m = state.meta;
    var ind = $('#status-indicator');
    if (!m) {
      ind.className = 'status-indicator loading';
      $('#status-text').textContent = '数据加载中…';
      $('#source-text').textContent = '数据源：连接中';
      $('#updated-text').textContent = '最后更新：—';
      $('#render-count').textContent = '—';
      $('#head-count').textContent = fmtNum(AUTHORITY.inOrbit);
      var aboutRender0 = $('#about-render-count');
      if (aboutRender0) aboutRender0.textContent = '—';
      return;
    }
    var compact = window.innerWidth <= 760, ok = !m.error;
    ind.className = 'status-indicator ' + (m.error ? 'error' : (m.syncing ? 'loading' : 'ok'));
    var full = m.error ? '轨道数据加载失败'
      : (m.source === 'mirror' ? '静态镜像已同步 · 全量轨道推算正常'
        : (m.verified ? '静态镜像已核对 · 数据为最新'
          : (m.syncing ? '同源全量数据就绪 · 正在核对镜像' : '同源全量快照运行中 · 轨道推算正常')));
    $('#status-text').textContent = compact
      ? (m.error ? '加载失败' : (m.syncing ? '核对镜像中' : (m.source === 'mirror' ? '镜像已同步' : (m.verified ? '已核对' : '快照模式'))))
      : full;
    $('#source-text').textContent = '数据源：' + m.sourceLabel;
    $('#updated-text').textContent = '最后更新：' + fmtUTC(m.fetchedAt) + ' UTC · ' + ageText(m.fetchedAt);
    $('#render-count').textContent = fmtNum(m.shown) + ' / ' + fmtNum(m.total) + ' 颗全部渲染 · 全部可点击';
    // 主页在轨大数字采用权威编目口径（KeepTrack / GCAT），与统计核对区一致
    $('#head-count').textContent = fmtNum(AUTHORITY.inOrbit);
    // 头部副标题标注权威口径来源，避免与渲染数混淆
    $('#head-update').textContent = '权威编目 · KeepTrack/GCAT 截至 ' + AUTHORITY.asOf + ' · 可渲染 ' + fmtNum(m.shown);
    // 关于我页「轨道根数全部渲染」显示实际 TLE 渲染数，跟随数据源同步
    var aboutRender = $('#about-render-count');
    if (aboutRender) aboutRender.textContent = fmtNum(m.total);
    $('#sat-total').textContent = fmtNum(m.total);
    $('#drawer-total').textContent = fmtNum(m.total);
    $('#hint-count').textContent = fmtNum(m.shown);
    $('#tag-count-text').textContent = '全量 ' + fmtNum(m.total);
    $('#head-update').textContent = '星表 ' + ageText(m.fetchedAt) + ' · 全部渲染';
    $('#catalog-update').textContent = '星表 ' + ageText(m.fetchedAt) + ' · ' + fmtNum(m.total) + ' 条根数';
    $('#status-retry').hidden = !m.error;
    var live = m.error ? '离线' : (m.syncing ? '核对中' : (m.source === 'mirror' ? '镜像同步' : (m.verified ? '已核对' : '快照模式')));
    $('#live-text').textContent = live;
    $('#live-pill').className = 'live-pill ' + (m.error ? 'bad' : (m.syncing || (!m.verified && m.source !== 'mirror') ? 'warn' : ''));
  }

  function renderChain() {
    var body = $('#chain-body');
    if (!body) return;
    var m = state.meta;
    if (!m) { body.innerHTML = '<div class="chain-empty">正在建立数据链路…</div>'; return; }
    var nodes = [{
      label: '上游 · CelesTrak SupGP', status: 'ok',
      detail: 'sup-gp.php?FILE=starlink&FORMAT=JSON · 每 2 小时更新；静态 TLE 镜像兜底'
    }];
    (m.chain || []).forEach(function (c) { nodes.push(c); });
    nodes.push({
      label: '当前星座', status: m.error ? 'fail' : 'ok',
      detail: fmtNum(m.total) + ' 条源记录 · ' + fmtNum(m.shown) + ' 颗已渲染 · 全部可点击查看轨道'
    });
    body.innerHTML = nodes.map(function (n, i) {
      return '<div class="chain-node ' + n.status + '" style="--i:' + i + '">' +
        '<span class="chain-dot"></span><div><b>' + esc(n.label) + '</b><small>' + esc(n.detail) + '</small></div></div>';
    }).join('');
    $('#chain-summary').textContent = m.error ? '链路异常' :
      (m.syncing ? '基线就绪 · 正在核对镜像' : (m.verified ? '链路通畅 · 数据已核对' : '基线就绪 · 镜像待核对'));
    $('#chain-count').textContent = fmtNum(m.total) + ' 颗';
    $('#chain-render').textContent = fmtNum(m.shown) + ' 颗';
    $('#chain-epoch').textContent = m.epoch ? fmtUTC(m.epoch) + ' UTC' : '—';
  }

  function toggleChain(force) {
    state.chainOpen = typeof force === 'boolean' ? force : !state.chainOpen;
    $('#chain-panel').classList.toggle('open', state.chainOpen);
    $('#chain-btn').classList.toggle('active', state.chainOpen);
    if (state.chainOpen) renderChain();
  }

  /** 初始目标选一颗位于当前视角正面、靠近视野中心的卫星 */
  function pickVisibleSat(sats) {
    if (!sats.length) return null;
    var yaw = globe.targetYaw, pitch = globe.targetPitch;
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var best = sats[0], score = -Infinity;
    var step = Math.max(1, Math.floor(sats.length / 900));
    for (var i = 0; i < sats.length; i += step) {
      var st = O.stateAt(sats[i], state.simTime);
      var p = O.ecefToScene(st.ecef, state.exag);
      var y1 = p[1] * cp - p[2] * sp, z1 = p[1] * sp + p[2] * cp;
      var x2 = p[0] * cy + z1 * sy, z2 = -p[0] * sy + z1 * cy;
      var sc = z2 - (Math.abs(x2) + Math.abs(y1)) * 0.55;
      if (sc > score) { score = sc; best = sats[i]; }
    }
    return best;
  }

  function applyData(m) {
    state.meta = m;
    var sats = m.records.map(O.makeSatellite).filter(Boolean);
    state.sats = sats;
    state.byId = {};
    sats.forEach(function (s) { state.byId[s.id] = s; });
    globe.setSatellites(sats);
    var keep = state.selected && state.byId[state.selected.id] ? state.byId[state.selected.id] : null;
    if (keep) { state.selected = keep; globe.setSelected(keep); }
    else if (sats.length) selectSat(pickVisibleSat(sats), false, true, true);
    else { state.selected = null; globe.setSelected(null); }
    renderFilterChips();
    renderList();
    updateStatus();
    updateDetail();
    updateMobileHud();
    renderChain();
    if (window.ArchitectureView) window.ArchitectureView.render(sats);
    PASS.dirty = true;
    if (window.Splash) window.Splash.setCount(AUTHORITY.inOrbit);
  }

  function onSyncUpdate(m, chain) {
    if (!state.meta) return;
    state.meta.chain = chain || state.meta.chain;
    state.meta.syncing = false;
    if (m) {
      var changed = m.total !== state.sats.length || m.source === 'mirror';
      state.meta.verified = m.verified;
      state.meta.sourceLabel = m.sourceLabel;
      state.meta.fetchedAt = m.fetchedAt;
      state.meta.epoch = m.epoch;
      if (changed) {
        applyData(m);
        toast('静态镜像同步完成：' + fmtNum(m.total) + ' 条根数 · ' + fmtNum(m.shown) + ' 颗已渲染', 'ok');
      } else { updateStatus(); updateDetail(); renderChain(); }
    } else { state.meta.verified = false; updateStatus(); renderChain(); }
  }

  async function loadData(isRefresh) {
    if (isRefresh) {
      $('#refresh-btn').classList.add('spinning');
      $('#status-text').textContent = '正在同步静态镜像…';
      $('#status-indicator').className = 'status-indicator loading';
    }
    try {
      var m = isRefresh ? await D.sync() : await D.load(setLoading, { onUpdate: onSyncUpdate });
      applyData(m);
      if (m.warning) toast(m.warning, 'warn');
      if (!isRefresh) hideLoading();
      if (m.error) {
        $('#status-retry').hidden = false;
        toast(m.error, 'error');
      } else if (isRefresh) {
        toast('同步完成：' + fmtNum(m.total) + ' 条根数 · ' + sourceTag(m), 'ok');
      }
      if (!isRefresh) setTimeout(function () { computePasses(); }, 700);
    } catch (e) {
      $('#status-retry').hidden = false;
      if (window.console && console.warn) console.warn('[starlink] data load failed', e);
      toast('轨道数据加载失败。请检查网络后点击「重试」或右上角刷新按钮重新加载。', 'error');
      if (!isRefresh) hideLoading();
    } finally { $('#refresh-btn').classList.remove('spinning'); }
  }

  /* ============================ 四维筛选 ============================ */

  var MODE_NOTE = {
    shell: '按轨道倾角壳层分组 · 数据来自 TLE 倾角字段',
    version: '按 NORAD 编号区段近似分组 · 非官方代际，准确硬件分类见「卫星版本」对照表',
    launch: '按 TLE 星表历元日期分组 · 历元日期不等于发射日期',
    activity: '按平均轨道高度分组 · 低高度常对应升轨或离轨阶段'
  };

  function makeBuckets(mode) {
    var sats = state.sats;
    if (mode === 'shell') {
      return [
        { key: '53', label: '53°', color: '#67e8f9', test: function (s) { return s.incDeg >= 48 && s.incDeg < 60; } },
        { key: '43', label: '43°', color: '#a78bfa', test: function (s) { return s.incDeg >= 35 && s.incDeg < 48; } },
        { key: '70', label: '70°', color: '#ffb27a', test: function (s) { return s.incDeg >= 60 && s.incDeg < 90; } },
        { key: '97', label: '97°', color: '#8ef0b6', test: function (s) { return s.incDeg >= 90; } },
        { key: 'other', label: '其他', color: '#8b8b91', test: function () { return true; } }
      ];
    }
    if (mode === 'activity') {
      return [
        { key: 'low', label: '< 350 km', color: '#ff9d5c', test: function (s) { return s.a - O.RE < 350; } },
        { key: 'mid1', label: '350–450', color: '#67e8f9', test: function (s) { return s.a - O.RE >= 350 && s.a - O.RE < 450; } },
        { key: 'mid2', label: '450–560', color: '#a78bfa', test: function (s) { return s.a - O.RE >= 450 && s.a - O.RE < 560; } },
        { key: 'high', label: '> 560 km', color: '#8ef0b6', test: function (s) { return true; } }
      ];
    }
    if (mode === 'launch') {
      var days = {}, keys = [];
      sats.forEach(function (s) {
        if (s._epochDay === undefined) s._epochDay = new Date(s.epochMs).toISOString().slice(0, 10);
        var d = s._epochDay;
        if (!days[d]) { days[d] = 0; keys.push(d); }
        days[d]++;
      });
      keys.sort(function (a, b) { return days[b] - days[a]; });
      var top = keys.slice(0, 4);
      return top.map(function (d, i) {
        return { key: 'd' + i, label: d.slice(5) + ' 历元', color: ['#67e8f9', '#a78bfa', '#ffb27a', '#8ef0b6'][i],
          test: function (s) { return s._epochDay === d; } };
      }).concat([{ key: 'other', label: '其他', color: '#8b8b91', test: function () { return true; } }]);
    }
    // version：NORAD 编号四分位区段
    var ids = sats.map(function (s) { return +s.id || 0; }).sort(function (a, b) { return a - b; });
    var cuts = [];
    for (var i = 1; i < 4; i++) cuts.push(ids[Math.floor(ids.length * i / 4)] || 0);
    var labels = [];
    var lo = ids[0] || 0;
    for (i = 0; i < 4; i++) {
      labels.push(lo + '–' + (i < 3 ? cuts[i] : (ids[ids.length - 1] || 0)));
      lo = cuts[i];
    }
    return labels.map(function (lb, k) {
      var a = k === 0 ? -Infinity : cuts[k - 1], b = k === 3 ? Infinity : cuts[k];
      return { key: 'v' + k, label: lb, color: ['#67e8f9', '#a78bfa', '#ffb27a', '#8ef0b6'][k], test: function (s) { var id = +s.id || 0; return id > a && id <= b; } };
    }).concat([{ key: 'other', label: '其他', color: '#8b8b91', test: function () { return true; } }]);
  }

  function groupKey(sat, buckets) {
    for (var i = 0; i < buckets.length - 1; i++) if (buckets[i].test(sat)) return buckets[i].key;
    return buckets[buckets.length - 1].key;
  }

  function currentPredicate() {
    var buckets = makeBuckets(state.filterMode);
    var key = state.filterKey, q = state.query.trim().toLowerCase();
    return function (s) {
      if (key !== 'all' && groupKey(s, buckets) !== key) return false;
      if (q && s.name.toLowerCase().indexOf(q) < 0 && s.id.indexOf(q) < 0) return false;
      return true;
    };
  }

  function renderFilterChips() {
    var buckets = makeBuckets(state.filterMode);
    var counts = { all: state.sats.length };
    state.sats.forEach(function (s) {
      var k = groupKey(s, buckets);
      counts[k] = (counts[k] || 0) + 1;
    });
    var html = '<button class="chip' + (state.filterKey === 'all' ? ' active' : '') + '" data-key="all">全部 ' + fmtNum(counts.all) + '</button>';
    buckets.forEach(function (b) {
      var n = counts[b.key] || 0;
      if (!n && b.key === 'other') return;
      html += '<button class="chip' + (state.filterKey === b.key ? ' active' : '') + '" data-key="' + esc(b.key) + '" title="' + esc(MODE_NOTE[state.filterMode]) + '">' +
        (b.key === 'other' ? '' : '<i style="background:' + b.color + '"></i>') + esc(b.label) + ' <em>' + fmtNum(n) + '</em></button>';
    });
    $('#shell-filters').innerHTML = html;
    $$('#filter-modes button').forEach(function (b) { b.classList.toggle('active', b.dataset.mode === state.filterMode); });
    $('#drawer-note').textContent = MODE_NOTE[state.filterMode];
  }

  /* ============================ 卫星列表与详情 ============================ */

  function renderList() {
    var pass = currentPredicate();
    state.filtered = state.sats.filter(pass);
    var n = state.filtered.length;
    $('#list-meta-text').textContent = n
      ? '匹配 ' + fmtNum(n) + ' 颗 · 全部可点击查看轨道'
      : '无匹配目标';
    if (globe) globe.setFilter(state.filterKey === 'all' && !state.query.trim() ? null : pass);
    var box = $('#sat-list');
    var keepTop = box.scrollTop;
    if (!box.querySelector('.vl-spacer')) box.innerHTML = '<div class="vl-spacer"><div class="vl-window"></div></div>';
    if (!n) {
      box.innerHTML = '<div class="list-empty">未找到匹配的卫星<br><small>试试切换筛选项或搜索关键词</small></div>';
      return;
    }
    box.querySelector('.vl-spacer').style.height = (n * ROW_H) + 'px';
    box.scrollTop = keepTop;
    renderListWindow();
  }

  function renderListWindow() {
    var box = $('#sat-list');
    var win = box && box.querySelector('.vl-window');
    if (!win) return;
    var n = state.filtered.length;
    if (!n) return;
    var start = Math.max(0, Math.floor(box.scrollTop / ROW_H) - 3);
    var end = Math.min(n, start + Math.ceil((box.clientHeight || 400) / ROW_H) + 7);
    var rows = [];
    for (var i = start; i < end; i++) {
      var s = state.filtered[i];
      var st = O.stateAt(s, state.simTime);
      var active = state.selected && state.selected.id === s.id;
      rows.push('<button class="sat-row' + (active ? ' active' : '') + '" data-id="' + esc(s.id) + '">' +
        '<span class="row-dot" style="background:' + rgb(s.color) + ';box-shadow:0 0 8px ' + rgb(s.color) + '"></span>' +
        '<span class="row-main"><b>' + esc(s.name) + '</b><small>NORAD ' + esc(s.id) + ' · ' + O.shellName(s.incDeg) + '</small></span>' +
        '<span class="row-alt">' + st.alt.toFixed(0) + '<small>km</small><i class="row-go">↗</i></span>' +
        '</button>');
    }
    win.style.transform = 'translateY(' + (start * ROW_H) + 'px)';
    win.innerHTML = rows.join('');
  }

  function revealSelected() {
    if (!state.selected || !state.filtered.length) return;
    var idx = -1;
    for (var i = 0; i < state.filtered.length; i++) {
      if (state.filtered[i].id === state.selected.id) { idx = i; break; }
    }
    if (idx < 0) return;
    var box = $('#sat-list');
    var y = idx * ROW_H, top = box.scrollTop, bottom = top + box.clientHeight;
    if (y < top + 8 || y + ROW_H > bottom - 8) {
      box.scrollTop = Math.max(0, y - box.clientHeight / 2 + ROW_H / 2);
      renderListWindow();
    }
  }

  function locateSelected() {
    if (!state.selected) return;
    var idx = -1;
    for (var i = 0; i < state.filtered.length; i++) {
      if (state.filtered[i].id === state.selected.id) { idx = i; break; }
    }
    if (idx < 0) { toast('当前筛选条件下未包含已选卫星，请切换筛选或清空搜索', 'warn'); return; }
    var box = $('#sat-list');
    box.scrollTop = Math.max(0, idx * ROW_H - box.clientHeight / 2 + ROW_H / 2);
    renderListWindow();
  }

  function updateMobileHud() {
    $('#mh-count').textContent = fmtNum(AUTHORITY.inOrbit);
    if (!state.selected) { $('#mh-name').textContent = '未选择'; $('#mh-alt').textContent = '—'; return; }
    $('#mh-name').textContent = state.selected.name;
    $('#mh-alt').textContent = O.stateAt(state.selected, state.simTime).alt.toFixed(0) + ' km';
  }

  function pickFeedback(x, y) {
    var layer = $('#ripple-layer');
    if (!layer || typeof x !== 'number') return;
    var el = document.createElement('span');
    el.className = 'pick-ripple';
    el.style.left = x + 'px'; el.style.top = y + 'px';
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 760);
  }

  var drawerReturnFocus = null, flightReturnFocus = null;

  function focusablesIn(container) {
    if (!container) return [];
    return Array.prototype.slice.call(container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (el) {
      if (el.hidden) return false;
      var r = el.getBoundingClientRect();
      var s = window.getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    });
  }
  function trapTabKey(container, e) {
    if (!container || e.key !== 'Tab') return;
    var items = focusablesIn(container);
    if (!items.length) { e.preventDefault(); container.focus(); return; }
    var first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !container.contains(active)) { e.preventDefault(); last.focus(); }
    } else if (active === last || !container.contains(active)) {
      e.preventDefault(); first.focus();
    }
  }
  function restoreFocus(el) {
    if (!el || !document.contains(el) || typeof el.focus !== 'function' || el.offsetParent === null) return false;
    try { el.focus({ preventScroll: true }); } catch (e) { return false; }
    return document.activeElement === el;
  }
  function openDrawerWrap(which) { return which === 'left' ? $('#sat-panel') : $('#detail-panel'); }
  function closeDrawer() {
    if (!state.drawer) return;
    if (window.innerWidth <= 760) setMobilePanel('globe');
    else setDrawer(null);
  }

  function setDrawer(which) {
    var prev = state.drawer;
    state.drawer = which;
    $('#sat-panel').classList.toggle('open', which === 'left');
    $('#detail-panel').classList.toggle('open', which === 'right');
    $('#sat-panel').setAttribute('aria-hidden', which === 'left' ? 'false' : 'true');
    $('#detail-panel').setAttribute('aria-hidden', which === 'right' ? 'false' : 'true');
    if (which && !prev) {
      drawerReturnFocus = document.activeElement;
      restoreFocus(openDrawerWrap(which));
    } else if (!which && prev) {
      var back = drawerReturnFocus;
      drawerReturnFocus = null;
      if (!restoreFocus(back)) {
        restoreFocus(window.innerWidth <= 760 ? $('#quick-orbit') : $('#constellation-btn'));
      }
    }
  }

  function setMobilePanel(which) {
    state.mobilePanel = which;
    $$('#mobile-switch button').forEach(function (b) {
      var on = b.dataset.panel === which;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    var sw = $('#mobile-switch');
    if (sw) {
      sw.classList.remove('open');
      sw.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('submenu-open');
    var qo = $('#quick-orbit');
    if (qo) qo.setAttribute('aria-expanded', 'false');
    $('#mobile-hud').classList.toggle('mobile-hidden', which !== 'globe');
    setDrawer(which === 'left' ? 'left' : (which === 'right' ? 'right' : null));
  }

  function selectSat(sat, focus, keepMobileView, quiet) {
    if (!sat) return;
    state.selected = sat;
    globe.setSelected(sat);
    $('#detail-empty').hidden = true;
    $('#detail-body').hidden = false;
    $('#d-name').textContent = sat.name;
    $('#d-norad').textContent = 'NORAD ' + sat.id;
    $('#d-shell').textContent = O.shellName(sat.incDeg);
    $('#d-source').textContent = sourceTag(state.meta);
    if (!quiet) {
      sfx('select');
      var body = $('#detail-body');
      body.classList.remove('picked'); void body.offsetWidth; body.classList.add('picked');
      if (window.innerWidth <= 760) setMobilePanel('right');
      else setDrawer('right');
    }
    if (focus) {
      var st = O.stateAt(sat, state.simTime);
      var p = O.ecefToScene(st.ecef, state.exag);
      globe.targetYaw = -Math.atan2(p[0], p[2]);
      globe.lastInteract = performance.now();
    }
    updateDetail();
    updateMobileHud();
    renderListWindow();
    if (!quiet) revealSelected();
  }

  function updateDetail() {
    var sat = state.selected;
    if (!sat) return;
    var idx = state.sats.indexOf(sat);
    $('#d-index').textContent = idx >= 0 ? '#' + fmtNum(idx + 1) + ' / ' + fmtNum(state.sats.length) : '—';
    $('#d-source').textContent = sourceTag(state.meta);
    var st = O.stateAt(sat, state.simTime);
    $('#d-alt').textContent = st.alt.toFixed(1);
    $('#d-vel').textContent = st.speed.toFixed(3);
    $('#d-inc').textContent = sat.incDeg.toFixed(2);
    $('#d-period').textContent = sat.periodMin.toFixed(2);
    $('#d-lat').textContent = st.lat.toFixed(2) + '°';
    $('#d-lon').textContent = st.lon.toFixed(2) + '°';
    $('#d-ecc').textContent = sat.e.toFixed(5);
    $('#d-age').textContent = ((state.simTime - sat.epochMs) / 3600000).toFixed(1) + ' h';
    $('#d-phase').textContent = '真近点角 ' + (st.nu * 180 / Math.PI).toFixed(0) + '°';
    var a = st.M;
    var cx = 130 + 112 * Math.cos(a), cy = 54 + 34 * Math.sin(a);
    $('#diagram-sat').setAttribute('cx', cx.toFixed(1));
    $('#diagram-sat').setAttribute('cy', cy.toFixed(1));
    $('#diagram-sat-glow').setAttribute('cx', cx.toFixed(1));
    $('#diagram-sat-glow').setAttribute('cy', cy.toFixed(1));
    var tilt = Math.round(Math.min(22, sat.incDeg / 4));
    $('#diagram-orbit').setAttribute('transform', 'rotate(' + (-tilt) + ' 130 54)');
    $('#diagram-sat').setAttribute('transform', 'rotate(' + (-tilt) + ' 130 54)');
    $('#diagram-sat-glow').setAttribute('transform', 'rotate(' + (-tilt) + ' 130 54)');
  }

  function updateLabel(name, x, y, visible) {
    var el = $('#sat-label');
    var blocked = state.view !== 'orbit' || (window.innerWidth <= 760 && state.mobilePanel !== 'globe');
    if (!name || !visible || blocked) { el.hidden = true; return; }
    el.hidden = false;
    el.style.left = Math.max(92, Math.min(window.innerWidth - 92, x)) + 'px';
    var bottomLimit = window.innerHeight - 76;
    if (window.innerWidth <= 760) {
      var anchor = window.innerHeight;
      ['#mobile-hud', '#orbit-dock'].forEach(function (sel) {
        var el = $(sel);
        if (!el || !el.getClientRects().length) return;
        anchor = Math.min(anchor, el.getBoundingClientRect().top);
      });
      bottomLimit = Math.min(bottomLimit, anchor - 20);
    }
    el.style.top = Math.max(76, Math.min(bottomLimit, y)) + 'px';
    $('#sat-label-name').textContent = name;
  }

  function onHover(sat, x, y) {
    var el = $('#hover-label');
    if (!sat || state.view !== 'orbit' || window.innerWidth <= 760) { el.hidden = true; return; }
    var st = O.stateAt(sat, state.simTime);
    el.hidden = false;
    el.style.left = Math.min(window.innerWidth - 190, Math.max(12, x + 16)) + 'px';
    el.style.top = Math.min(window.innerHeight - 74, Math.max(72, y + 14)) + 'px';
    $('#hover-name').textContent = sat.name;
    $('#hover-meta').textContent = 'NORAD ' + sat.id + ' · ' + st.alt.toFixed(0) + ' km';
  }

  /* ============================ 猎鹰发射记录 ============================ */

  var LAUNCH = { ready: false, all: [], list: [], cursor: 0, size: 36, q: '', v: 'all', ty: 'all', y: 'all' };
  var LAUNCH_TYPE = {
    starlink: '星链', hsf: '载人航天', resupply: '货运补给', nssl: '国家安全',
    rideshare: '拼车发射', science: '科学探测', commercialSatellite: '商业卫星', other: '其他'
  };
  function launchType(t) { return LAUNCH_TYPE[t] || t || '其他'; }
  function launchKpi(v, label) {
    return '<div class="launch-kpi"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>';
  }
  function initLaunch() {
    if (LAUNCH.ready) return;
    var L = window.LAUNCH_DATA;
    if (!L || !L.items || !L.items.length) { $('#launch-match').textContent = '发射档案数据未加载'; return; }
    LAUNCH.all = L.items;
    LAUNCH.ready = true;
    var years = L.years || [];
    $('#launch-kpis').innerHTML = launchKpi(fmtNum(L.total), '总发射次数') +
      launchKpi(fmtNum(L.f9), '猎鹰 9 号') +
      launchKpi(fmtNum(L.fh), '猎鹰重型') +
      launchKpi(years.length ? (years[0] - years[years.length - 1] + 1) : '—', '覆盖年份');
    var counts = {};
    L.items.forEach(function (x) { counts[x.ty] = (counts[x.ty] || 0) + 1; });
    var types = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 8);
    $('#launch-type').innerHTML = '<button class="chip active" data-v="all">全部</button>' + types.map(function (t) {
      return '<button class="chip" data-v="' + esc(t) + '">' + esc(launchType(t)) + ' <em>' + counts[t] + '</em></button>';
    }).join('');
    $('#launch-year').innerHTML = '<button class="chip active" data-v="all">全部</button>' + years.map(function (y) {
      return '<button class="chip" data-v="' + esc(y) + '">' + esc(y) + '</button>';
    }).join('');
    applyLaunchFilters();
  }
  function setChips(sel, v) {
    $$(sel + ' .chip').forEach(function (c) { c.classList.toggle('active', c.dataset.v === v); });
  }
  function applyLaunchFilters() {
    if (!LAUNCH.ready) return;
    var q = LAUNCH.q.trim().toLowerCase();
    LAUNCH.list = LAUNCH.all.filter(function (x) {
      if (LAUNCH.v !== 'all' && x.v !== LAUNCH.v) return false;
      if (LAUNCH.ty !== 'all' && x.ty !== LAUNCH.ty) return false;
      if (LAUNCH.y !== 'all' && x.y !== LAUNCH.y) return false;
      if (q && (x.t + ' ' + x.s + ' ' + x.site + ' ' + x.d + ' ' + x.desc).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    LAUNCH.cursor = 0;
    $('#launch-grid').innerHTML = '';
    $('#launch-match').textContent = fmtNum(LAUNCH.list.length) + ' / ' + fmtNum(LAUNCH.all.length) + ' 条任务 · 按发射时间倒序';
    $('#launch-reset').hidden = !(LAUNCH.q || LAUNCH.v !== 'all' || LAUNCH.ty !== 'all' || LAUNCH.y !== 'all');
    renderLaunchPage();
  }
  function renderLaunchPage() {
    if (!LAUNCH.ready || LAUNCH.cursor >= LAUNCH.list.length) {
      if (LAUNCH.ready && !LAUNCH.list.length) $('#launch-grid').innerHTML = '<div class="launch-empty">没有符合条件的发射记录</div>';
      return;
    }
    var end = Math.min(LAUNCH.cursor + LAUNCH.size, LAUNCH.list.length);
    var html = '';
    for (var i = LAUNCH.cursor; i < end; i++) {
      var x = LAUNCH.list[i];
      html += '<button class="launch-card" data-n="' + x.n + '">' +
        '<span class="launch-card-img">' +
          (x.img ? '<img src="' + esc(x.img) + '" alt="' + esc(x.t) + '" loading="lazy" decoding="async" data-fallback="assets/rocket-' + x.v.toLowerCase() + '.svg">' : '') +
          '<i class="launch-card-no">#' + x.n + '</i>' +
          '<i class="launch-card-v' + (x.v === 'FH' ? ' fh' : '') + '">' + (x.v === 'FH' ? 'FALCON HEAVY' : 'FALCON 9') + '</i>' +
        '</span>' +
        '<span class="launch-card-body">' +
          '<span class="launch-card-date">' + esc(x.d || '日期待定') + ' UTC</span>' +
          '<span class="launch-card-title">' + esc(x.t) + '</span>' +
          '<span class="launch-card-foot"><em>' + esc(launchType(x.ty)) + '</em>' +
          '<span class="' + (x.st === '已完成' ? (x.ok ? 'ok' : '') : 'wait') + '">' + esc(x.st) + '</span></span>' +
        '</span></button>';
    }
    LAUNCH.cursor = end;
    $('#launch-grid').insertAdjacentHTML('beforeend', html);
  }
  function openLaunch(n) {
    var x = LAUNCH.all.filter(function (v) { return v.n === n; })[0];
    if (!x) return;
    var meta = '<div><span>发射日期 UTC</span><b>' + esc(x.d || '待定') + '</b></div>' +
      '<div><span>运载火箭</span><b>' + (x.v === 'FH' ? '猎鹰重型' : '猎鹰 9 号') + '</b></div>' +
      '<div><span>发射场</span><b>' + esc(x.site || '—') + '</b></div>' +
      '<div><span>一级回收</span><b>' + esc(x.land || '—') + '</b></div>' +
      '<div><span>任务类型</span><b>' + esc(launchType(x.ty)) + '</b></div>' +
      '<div><span>任务编号</span><b>' + esc(x.s) + '</b></div>' +
      '<div><span>任务状态</span><b>' + esc(x.st) + '</b></div>' +
      '<div><span>飞行序号</span><b>#' + x.n + '</b></div>';
    $('#modal-content').innerHTML =
      '<div class="ld-hero">' + (x.img ? '<img src="' + esc(x.img) + '" alt="' + esc(x.t) + '" data-fallback="assets/rocket-' + x.v.toLowerCase() + '.svg">' : '') +
      '<span class="ld-hero-tag">' + esc(x.inote) + '</span></div>' +
      '<h2 class="ld-title">' + esc(x.t) + '</h2>' +
      '<div class="ld-sub">FLIGHT #' + x.n + ' <span class="dot-sep">·</span> ' + esc(x.v === 'FH' ? 'FALCON HEAVY' : 'FALCON 9') + ' <span class="dot-sep">·</span> ' + esc(x.d) + '</div>' +
      '<div class="ld-meta">' + meta + '</div>' +
      '<div class="ld-label">MISSION BRIEF / 任务简介</div>' +
      '<p class="ld-desc">' + esc(x.desc || 'SpaceX 官网未发布该任务的文字描述。') + '</p>' +
      '<div class="ld-note">图片口径：' + esc(x.inote) + '。图片来自 SpaceX 官网任务图库，任务文字资料来自 SpaceX 官网任务档案（2026-11-15 快照）。</div>';
    $('#flight-modal').classList.add('open');
    $('#flight-modal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    $('#modal-content').scrollTop = 0;
  }
  function bindLaunch() {
    $('#launch-vehicle').addEventListener('click', function (e) {
      var b = e.target.closest('.chip'); if (!b) return;
      LAUNCH.v = b.dataset.v; setChips('#launch-vehicle', LAUNCH.v); applyLaunchFilters();
    });
    $('#launch-type').addEventListener('click', function (e) {
      var b = e.target.closest('.chip'); if (!b) return;
      LAUNCH.ty = b.dataset.v; setChips('#launch-type', LAUNCH.ty); applyLaunchFilters();
    });
    $('#launch-year').addEventListener('click', function (e) {
      var b = e.target.closest('.chip'); if (!b) return;
      LAUNCH.y = b.dataset.v; setChips('#launch-year', LAUNCH.y); applyLaunchFilters();
    });
    var qTimer = 0;
    $('#launch-search').addEventListener('input', function (e) {
      clearTimeout(qTimer);
      var val = e.target.value;
      qTimer = setTimeout(function () { LAUNCH.q = val; applyLaunchFilters(); }, 160);
    });
    $('#launch-reset').addEventListener('click', function () {
      LAUNCH.q = ''; LAUNCH.v = 'all'; LAUNCH.ty = 'all'; LAUNCH.y = 'all';
      $('#launch-search').value = '';
      setChips('#launch-vehicle', 'all'); setChips('#launch-type', 'all'); setChips('#launch-year', 'all');
      applyLaunchFilters();
    });
    $('#launch-grid').addEventListener('click', function (e) {
      var b = e.target.closest('.launch-card'); if (!b) return;
      openLaunch(Number(b.dataset.n));
    });
    $('#launch-grid').addEventListener('error', function (e) {
      var img = e.target;
      if (!img || img.tagName !== 'IMG') return;
      if (img.dataset.fallback && img.src.indexOf(img.dataset.fallback) < 0) {
        img.src = img.dataset.fallback;
      } else {
        img.style.visibility = 'hidden';
      }
    }, true);
    $('#launch-scroll').addEventListener('scroll', function () {
      var box = $('#launch-scroll');
      if (box.scrollTop + box.clientHeight > box.scrollHeight - 900) renderLaunchPage();
    }, { passive: true });
  }

  /* ============================ 视图切换 ============================ */

  function moveIndicator() {
    var active = $('.tab.active');
    if (!active) return;
    var ind = $('#tab-indicator');
    ind.style.width = Math.max(0, active.offsetWidth - 4) + 'px';
    ind.style.transform = 'translateX(' + (active.offsetLeft + 2) + 'px)';
  }
  function moveSubIndicator() {
    var active = $('#subnav .subtab.active');
    var ind = $('#subnav-indicator');
    if (!active || !ind) return;
    if (active.hidden) { ind.style.opacity = '0'; return; }
    ind.style.opacity = '1';
    ind.style.width = active.offsetWidth + 'px';
    ind.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  }
  /* 根据当前栏目显示二级子导航，并标记活动页面 */
  function syncSubnav(v) {
    var cat = catOf(v);
    $$('#subnav .subtab').forEach(function (b) {
      var show = CATEGORY[cat].indexOf(b.dataset.view) >= 0;
      b.hidden = !show;
      var on = b.dataset.view === v;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('#tabs .tab').forEach(function (b) {
      b.tabIndex = b.dataset.cat === cat ? 0 : -1;
    });
    $$('#subnav .subtab').forEach(function (b) {
      b.tabIndex = (!b.hidden && b.dataset.view === v) ? 0 : -1;
    });
    var sn = $('#subnav');
    sn.classList.toggle('has-items', CATEGORY[cat].length > 1);
    document.body.classList.toggle('subnav-visible', CATEGORY[cat].length > 1);
    moveSubIndicator();
    /* 栏目项较多时，让当前页签保持在可视区域中央 */
    var activeTab = sn.querySelector('.subtab.active');
    if (activeTab && sn.scrollWidth > sn.clientWidth) {
      var target = activeTab.offsetLeft - (sn.clientWidth - activeTab.offsetWidth) / 2;
      sn.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
    }
  }

  /* ============================ 滚动进度指示 ============================ */

  var scrollBoxes = {};

  function updateScrollProgress() {
    var bar = $('#scroll-progress');
    if (!bar) return;
    var box = scrollBoxes[state.view];
    if (!box) { bar.classList.remove('on'); return; }
    var max = box.scrollHeight - box.clientHeight;
    if (max <= 6) { bar.classList.remove('on'); return; }
    bar.classList.add('on');
    bar.firstElementChild.style.transform = 'scaleX(' + Math.min(1, box.scrollTop / max).toFixed(4) + ')';
  }

  function setView(v) {
    var prevView = state.view;
    state.view = v;
    var cat = catOf(v);
    $$('.tab').forEach(function (b) {
      var on = b.dataset.cat === cat;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    syncSubnav(v);
    $('#view-orbit').classList.toggle('active', v === 'orbit');
    $('#view-intro').classList.toggle('active', v === 'intro');
    $('#view-pass').classList.toggle('active', v === 'pass');
    $('#view-progress').classList.toggle('active', v === 'progress');
    $('#view-launches').classList.toggle('active', v === 'launches');
    $('#view-versions').classList.toggle('active', v === 'versions');
    $('#view-about').classList.toggle('active', v === 'about');
    $('#view-architecture').classList.toggle('active', v === 'architecture');
    $('#view-lab').classList.toggle('active', v === 'lab');
    $('#view-reel').classList.toggle('active', v === 'reel');
    $('#view-cadence').classList.toggle('active', v === 'cadence');
    $('#view-facilities').classList.toggle('active', v === 'facilities');
    $('#view-insights').classList.toggle('active', v === 'insights');
    document.body.classList.toggle('on-orbit', v === 'orbit');
    $('#globe-scrim').classList.toggle('on', v === 'intro' || v === 'progress' || v === 'launches' || v === 'versions' || v === 'about' || v === 'architecture' || v === 'lab' || v === 'reel' || v === 'cadence' || v === 'facilities' || v === 'insights');
    var titles = {
      orbit: 'STARLINK',
      intro: 'M I S S I O N   F I L M',
      pass: 'P A S S   F O R E C A S T',
      progress: 'S P A C E X   P R O G R A M',
      launches: 'F A L C O N   F L I G H T   L O G',
      versions: 'S A T E L L I T E   V E R S I O N S',
      about: 'A B O U T   M E R V Y N',
      architecture: 'C O N S T E L L A T I O N   A R C H I T E C T U R E',
      lab: 'S P A C E X   M I S S I O N   L A B',
      reel: 'O F F I C I A L   I M A G E   R E E L',
      cadence: 'L A U N C H   C A D E N C E',
      facilities: 'L A U N C H   F A C I L I T I E S',
      insights: 'D E E P   I N S I G H T S'
    };
    var shortTitles = {
      orbit: 'STARLINK', intro: 'MISSION FILM', pass: 'PASSES', progress: 'PROGRAM', launches: 'FLIGHTS', versions: 'VERSIONS', about: 'ABOUT',
      architecture: 'ARCHITECTURE', lab: 'MISSION LAB', reel: 'IMAGE REEL', cadence: 'CADENCE', facilities: 'FACILITIES', insights: 'INSIGHTS'
    };
    var titleEl = $('#bar-title');
    titleEl.querySelector('.t-long').textContent = titles[v] || titles.orbit;
    titleEl.querySelector('.t-short').textContent = shortTitles[v] || shortTitles.orbit;
    $('#bar-back').style.visibility = v === 'orbit' ? 'hidden' : 'visible';
    moveIndicator();
    moveSubIndicator();
    if (v === 'progress') $('#progress-scroll').scrollTop = 0;
    if (v === 'launches') initLaunch();
    if (v === 'versions') $('#versions-scroll').scrollTop = 0;
    if (v === 'about') $('#about-scroll').scrollTop = 0;
    if (v === 'architecture' && window.ArchitectureView) window.ArchitectureView.render(state.sats);
    if (v === 'lab' && window.LabView) window.LabView.init();
    if (v === 'reel' && window.LabView) window.LabView.init();
    if (v === 'cadence' && window.CadenceView) window.CadenceView.init();
    if (v === 'facilities' && window.FacilitiesView) window.FacilitiesView.init();
    if (v === 'insights' && window.InsightsView) window.InsightsView.init(state.sats);
    if (v === 'pass' && PASS.dirty) computePasses();
    updateScrollProgress();
    var docTitles = {
      orbit: 'STARLINK · 在轨 / 过境 / 星舰进展',
      intro: '介绍影像 · STARLINK',
      pass: '过境预报 · STARLINK',
      progress: '星舰计划进展 · STARLINK',
      launches: '猎鹰发射记录 · STARLINK',
      versions: '卫星版本 · STARLINK',
      about: '关于我 · STARLINK',
      architecture: '星座架构 · STARLINK',
      lab: '任务实验室 · STARLINK',
      reel: '官方影像馆 · STARLINK',
      cadence: '发射节奏 · STARLINK',
      facilities: '设施与任务 · STARLINK',
      insights: '深度洞察 · STARLINK'
    };
    document.title = docTitles[v] || docTitles.orbit;
    if (prevView !== v) {
      sfx('nav');
      var activeNow = document.activeElement;
      var fromTablist = !!(activeNow && activeNow.closest && activeNow.closest('#tabs, #subnav'));
      if (viewFocusReady && !fromTablist) {
        var activeView = $('#view-' + v);
        var heading = activeView ? activeView.querySelector('h1') : null;
        if (heading) {
          if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
          try { heading.focus({ preventScroll: true }); } catch (e) { }
        }
      }
    }
  }

  /* ============================ 过境预报 ============================ */

  var PASS = {
    lat: 31.39, lon: 120.75, label: '默认观测点',
    minEl: 10, hours: 24, sample: 1600, stepMs: 90000,
    events: [], allEvents: [], ready: false, running: false, dirty: true, progress: 0, t0: 0
  };

  var AZ_NAMES = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  function azName(az) { return AZ_NAMES[Math.round(az / 45) % 8]; }
  function periodName(ms) {
    var h = new Date(ms).getHours();
    if (h < 6) return '凌晨';
    if (h < 11) return '上午';
    if (h < 14) return '中午';
    if (h < 18) return '下午';
    return '夜间';
  }
  function durText(sec) {
    var m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return m > 0 ? m + ' 分 ' + s + ' 秒' : s + ' 秒';
  }
  function magEstimate(range, el) {
    return 4.2 + 5 * Math.log(Math.max(100, range) / 500) / Math.LN10 + (90 - el) * 0.018;
  }
  function magWord(m) { return m < 3 ? '较亮' : (m < 5 ? '可见' : (m < 6 ? '较暗' : '需望远镜')); }

  function setPassProgress(txt) { $('#pass-progress').textContent = txt; }

  function computePasses() {
    if (PASS.running || !state.sats.length) return;
    PASS.running = true; PASS.ready = false; PASS.dirty = false; PASS.progress = 0;
    PASS.events = []; state.passIndex = 0;
    setPassProgress('扫描 0%');
    $('#pass-count').textContent = '—';
    $('#pass-list').innerHTML = '<div class="pass-empty">正在推算未来 24 小时可见过境…</div>';

    var sats = state.sats;
    var stride = Math.max(1, Math.ceil(sats.length / PASS.sample));
    var candidates = [];
    for (var i = 0; i < sats.length; i += stride) candidates.push(sats[i]);
    var t0 = Date.now(); PASS.t0 = t0;
    var steps = Math.floor(PASS.hours * 3600000 / PASS.stepMs);
    var ob = O.observer(PASS.lat, PASS.lon);
    var sunAlt = new Float32Array(steps + 1), sunVec = new Array(steps + 1);
    for (var j = 0; j <= steps; j++) {
      var t = t0 + j * PASS.stepMs;
      sunVec[j] = O.sunDirection(t);
      sunAlt[j] = O.sunAltitude(t, ob);
    }
    var out = { el: 0, az: 0, range: 0, x: 0, y: 0, z: 0 };
    var ci = 0, raw = [];

    function scanChunk() {
      var deadline = performance.now() + 14;
      while (ci < candidates.length && performance.now() < deadline) {
        var sat = candidates[ci++];
        var bestEl = -90, bestMs = 0;
        for (var k = 0; k <= steps; k++) {
          if (sunAlt[k] > -6) continue;
          O.lookAt(sat, t0 + k * PASS.stepMs, ob, out);
          if (out.el < 8 || !O.isLit(out, sunVec[k])) continue;
          if (out.el > bestEl) { bestEl = out.el; bestMs = t0 + k * PASS.stepMs; }
        }
        if (bestEl > 8) raw.push({ sat: sat, ms: bestMs });
      }
      PASS.progress = ci / candidates.length;
      setPassProgress('扫描 ' + Math.round(PASS.progress * 100) + '% · ' + candidates.length + ' 颗抽样');
      if (ci < candidates.length) { setTimeout(scanChunk, 0); return; }
      refine(raw, ob);
    }
    setTimeout(scanChunk, 0);
  }

  function refine(raw, ob, merge) {
    var out = { el: 0, az: 0, range: 0, x: 0, y: 0, z: 0 };
    var events = [], ri = 0;
    setPassProgress('细化 ' + raw.length + ' 个候选过境…');

    function refineChunk() {
      var deadline = performance.now() + 14;
      while (ri < raw.length && performance.now() < deadline) {
        var r = raw[ri++];
        var sv = O.sunDirection(r.ms);
        O.lookAt(r.sat, r.ms, ob, out);
        if (O.sunAltitude(r.ms, ob) > -6 || !O.isLit(out, sv)) continue;
        var start = r.ms - 4 * 60000, end = r.ms + 7 * 60000;
        var seg = [];
        for (var ms = start; ms <= end; ms += 5000) {
          O.lookAt(r.sat, ms, ob, out);
          if (out.el >= PASS.minEl) seg.push({ ms: ms, el: out.el, az: out.az, range: out.range });
          else if (seg.length) { flush(seg, r.sat, ob); seg = []; }
        }
        if (seg.length) flush(seg, r.sat, ob);
      }
      if (ri < raw.length) { setTimeout(refineChunk, 0); return; }
      finish(events, merge);
    }

    function flush(seg, sat, ob) {
      if (seg.length < 4) return;
      var peak = seg[0];
      for (var i = 1; i < seg.length; i++) if (seg[i].el > peak.el) peak = seg[i];
      var rise = seg[0], set = seg[seg.length - 1];
      var dur = (set.ms - rise.ms) / 1000;
      if (dur < 25 || peak.el < PASS.minEl + 1) return;
      var mag = magEstimate(peak.range, peak.el);
      events.push({
        sat: sat, riseMs: rise.ms, peakMs: peak.ms, setMs: set.ms,
        maxEl: peak.el, maxAz: peak.az, riseAz: rise.az, setAz: set.az,
        range: peak.range, mag: mag, dur: dur, track: seg, train: 1,
        period: periodName(rise.ms), timeText: localClock(rise.ms)
      });
    }
    setTimeout(refineChunk, 0);
  }

  function finish(events, merge) {
    events.sort(function (a, b) { return a.riseMs - b.riseMs; });
    // 3 分钟窗口内多颗卫星视为一次「列车」过境，保留仰角最高者作为主目标
    var buckets = [], last = null;
    events.forEach(function (e) {
      if (!last || e.peakMs - last.peakMs > 180000) {
        buckets.push({ peakMs: e.peakMs, main: e, count: 1 });
        last = buckets[buckets.length - 1];
        last.peakMs = e.peakMs;
      } else { last.count++; if (e.maxEl > last.main.maxEl) last.main = e; }
    });
    var grouped = buckets.slice(0, 48).map(function (b) {
      b.main.train = b.count;
      return b.main;
    });
    if (merge && PASS.allEvents) {
      // 单目标查询：把该目标的过境置顶，同时保留全量预报列表
      var first = grouped[0];
      var rest = PASS.allEvents.filter(function (e) { return !first || e.sat.id !== first.sat.id; });
      PASS.events = (first ? [first] : []).concat(rest).slice(0, 48);
    } else {
      PASS.events = grouped;
      PASS.allEvents = grouped.slice();
    }
    PASS.ready = true; PASS.running = false;
    state.passIndex = 0;
    setPassProgress(PASS.events.length + ' 次过境 · 抽样 ' + Math.min(PASS.sample, state.sats.length) + ' / ' + fmtNum(state.sats.length) + ' 颗');
    sfx('confirm'); // 过境预报计算完成的轻确认音
    $('#pass-count').textContent = PASS.events.length;
    renderPassList();
    if (PASS.events.length) selectPass(0);
    else {
      $('#pass-list').innerHTML = '<div class="pass-empty">当前观测点未来 24 小时无满足条件的可见过境</div>';
      $('#sky-wrap').innerHTML = '';
      $('#profile-wrap').innerHTML = '';
      $('#pass-table').innerHTML = '';
      $('#pass-detail').innerHTML = '<div class="pd-empty">暂无可展示的目标<br>可尝试「重新定位」更换观测点</div>';
      $('#pass-note').textContent = '可尝试「重新定位」更换观测点。';
    }
    updatePassEntry();
  }

  function updatePassEntry() {
    if (!PASS.events.length) { $('#pass-entry-time').textContent = '—'; return; }
    var e = PASS.events[0];
    $('#pass-entry-time').textContent = e.period + ' ' + localHM(e.riseMs);
  }

  function renderPassList() {
    var html = PASS.events.map(function (e, i) {
      return '<button class="pass-row' + (i === state.passIndex ? ' active' : '') + '" data-pass="' + i + '">' +
        '<span class="pr-time">' + localHM(e.riseMs) + '</span>' +
        '<span class="pr-name">' + esc(e.sat.name) + (e.train > 1 ? ' · 列车 ×' + e.train : '') + '</span>' +
        '<span class="pr-el">' + e.maxEl.toFixed(0) + '°</span></button>';
    }).join('');
    $('#pass-list').innerHTML = html || '<div class="pass-empty">暂无过境</div>';
  }

  function skyChart(e) {
    var C = 180, R = 148;
    function xy(az, el) {
      var r = R * (90 - Math.max(0, Math.min(90, el))) / 90;
      var a = az * Math.PI / 180;
      return [C + r * Math.sin(a), C - r * Math.cos(a)];
    }
    var ticks = '';
    for (var k = 0; k < 24; k++) {
      var a = k * 15 * Math.PI / 180;
      var x1 = C + R * Math.sin(a), y1 = C - R * Math.cos(a);
      var x2 = C + (R - (k % 2 ? 5 : 9)) * Math.sin(a), y2 = C - (R - (k % 2 ? 5 : 9)) * Math.cos(a);
      ticks += '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '" class="sky-tick"/>';
    }
    var pts = e.track.filter(function (_, i) { return i % Math.max(1, Math.floor(e.track.length / 44)) === 0; });
    if (pts[pts.length - 1] !== e.track[e.track.length - 1]) pts.push(e.track[e.track.length - 1]);
    var d = pts.map(function (p, i) {
      var q = xy(p.az, p.el);
      return (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
    }).join(' ');
    var a0 = xy(e.riseAz, PASS.minEl), a1 = xy(e.setAz, PASS.minEl), ap = xy(e.maxAz, e.maxEl);
    var arrow = '';
    if (pts.length > 3) {
      var p1 = xy(pts[Math.floor(pts.length / 2)].az, pts[Math.floor(pts.length / 2)].el);
      var p2 = xy(pts[Math.floor(pts.length / 2) + 1].az, pts[Math.floor(pts.length / 2) + 1].el);
      var ang = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) * 180 / Math.PI;
      arrow = '<g transform="translate(' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1) + ') rotate(' + ang.toFixed(1) + ')">' +
        '<path d="M-5 -3 L2 0 L-5 3" fill="none" stroke="#ff9d5c" stroke-width="1.4"/></g>';
    }
    return '<svg class="sky-svg" viewBox="0 0 360 360" role="img" aria-label="过境方位仰角极坐标图">' +
      '<circle cx="180" cy="180" r="' + R + '" class="sky-ring"/>' +
      '<circle cx="180" cy="180" r="' + (R * 2 / 3).toFixed(1) + '" class="sky-dash"/>' +
      '<circle cx="180" cy="180" r="' + (R / 3).toFixed(1) + '" class="sky-dash"/>' +
      '<line x1="' + (C - R) + '" y1="180" x2="' + (C + R) + '" y2="180" class="sky-cross"/>' +
      '<line x1="180" y1="' + (C - R) + '" x2="180" y2="' + (C + R) + '" class="sky-cross"/>' +
      ticks +
      '<text x="180" y="24" text-anchor="middle" class="sky-n">N</text>' +
      '<text x="342" y="184" text-anchor="middle" class="sky-dir">E</text>' +
      '<text x="180" y="350" text-anchor="middle" class="sky-dir">S</text>' +
      '<text x="18" y="184" text-anchor="middle" class="sky-dir">W</text>' +
      '<text x="188" y="' + (C - R * 2 / 3 - 5) + '" class="sky-deg">30°</text>' +
      '<text x="188" y="' + (C - R / 3 - 5) + '" class="sky-deg">60°</text>' +
      '<path d="' + d + '" class="sky-path-halo"/>' +
      '<path d="' + d + '" class="sky-path"/>' + arrow +
      '<circle cx="' + a0[0].toFixed(1) + '" cy="' + a0[1].toFixed(1) + '" r="4" class="sky-dot-start"/>' +
      '<circle cx="' + ap[0].toFixed(1) + '" cy="' + ap[1].toFixed(1) + '" r="4.2" class="sky-dot"/>' +
      '<circle cx="' + a1[0].toFixed(1) + '" cy="' + a1[1].toFixed(1) + '" r="3" class="sky-dot"/>' +
      '<text x="' + (a0[0] - 8).toFixed(1) + '" y="' + (a0[1] - 11).toFixed(1) + '" text-anchor="end" class="sky-time">' + localHM(e.riseMs) + '</text>' +
      '<text x="' + (a1[0] + 9).toFixed(1) + '" y="' + (a1[1] + 18).toFixed(1) + '" class="sky-time">' + localHM(e.setMs) + '</text>' +
      '</svg>';
  }

  /* 过境仰角—时间剖面图（副视图，增强主轨迹图的可读性） */
  function elevationProfile(e) {
    var W = 460, H = 82, padX = 8, padT = 10, padB = 18;
    var pts = e.track;
    if (!pts || pts.length < 2) return '';
    var lo = PASS.minEl, hi = Math.max(e.maxEl + 4, lo + 8);
    function px(ms) { return padX + (ms - e.riseMs) / Math.max(1, e.setMs - e.riseMs) * (W - 2 * padX); }
    function py(el) { return H - padB - (Math.max(lo, el) - lo) / (hi - lo) * (H - padT - padB); }
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + px(p.ms).toFixed(1) + ' ' + py(p.el).toFixed(1); }).join(' ');
    var area = line + ' L' + px(e.setMs).toFixed(1) + ' ' + (H - padB) + ' L' + px(e.riseMs).toFixed(1) + ' ' + (H - padB) + ' Z';
    var peakX = px(e.peakMs).toFixed(1), peakY = py(e.maxEl).toFixed(1);
    return '<svg class="profile-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="过境仰角随时间变化">' +
      '<line x1="' + padX + '" y1="' + (H - padB) + '" x2="' + (W - padX) + '" y2="' + (H - padB) + '" class="pf-axis"/>' +
      '<line x1="' + padX + '" y1="' + padT + '" x2="' + (W - padX) + '" y2="' + padT + '" class="pf-base"/>' +
      '<path d="' + area + '" class="pf-area"/>' +
      '<path d="' + line + '" class="pf-line"/>' +
      '<circle cx="' + peakX + '" cy="' + peakY + '" r="3.2" class="pf-dot"/>' +
      '<text x="' + padX + '" y="' + (H - 5) + '" class="pf-tick">' + localHM(e.riseMs) + '</text>' +
      '<text x="' + (W / 2) + '" y="' + (H - 5) + '" text-anchor="middle" class="pf-label">仰角剖面 · 峰值 ' + e.maxEl.toFixed(0) + '°</text>' +
      '<text x="' + (W - padX) + '" y="' + (H - 5) + '" text-anchor="end" class="pf-tick">' + localHM(e.setMs) + '</text>' +
      '</svg>';
  }

  /* 当前卫星详情卡：按现有数据项展示实时轨道参数与过境时序 */
  function renderPassDetail(e) {
    var sat = e.sat;
    var st = O.stateAt(sat, e.peakMs);
    var cell = function (label, value, unit) {
      return '<div class="pd-cell"><label>' + label + '</label><b>' + value + (unit ? '<small>' + unit + '</small>' : '') + '</b></div>';
    };
    $('#pass-detail').innerHTML =
      '<div class="pd-head">' +
        '<div class="pd-id-main">' +
          '<div class="pd-eyebrow">CURRENT OBJECT / 当前目标</div>' +
          '<div class="pd-name" title="' + esc(sat.name) + '">' + esc(sat.name) + '</div>' +
          '<div class="pd-sub">NORAD ' + esc(sat.id) + ' <span class="dot-sep">·</span> ' + esc(O.shellName(sat.incDeg)) + '</div>' +
        '</div>' +
        '<span class="pd-status" id="pd-status"><i></i><span>—</span></span>' +
      '</div>' +
      '<div class="pd-grid">' +
        cell('轨道高度', st.alt.toFixed(0), 'km') +
        cell('飞行速度', st.speed.toFixed(2), 'km/s') +
        cell('轨道倾角', sat.incDeg.toFixed(1), '°') +
        cell('轨道周期', sat.periodMin.toFixed(1), 'min') +
        '<div class="pd-cell"><label>峰值方位</label><b>' + Math.round(e.maxAz) + '°<span class="pd-dir">' + azName(e.maxAz) + '</span></b></div>' +
        cell('最大仰角', e.maxEl.toFixed(0), '°') +
        cell('最近斜距', e.range.toFixed(0), 'km') +
        '<div class="pd-cell"><label>预计亮度</label><b>+' + e.mag.toFixed(1) + '<small>等</small></b></div>' +
      '</div>' +
      '<div class="pd-time">' +
        '<div><span>升起 Rise</span><b>' + localClock(e.riseMs) + '</b><em>' + azName(e.riseAz) + ' ' + Math.round(e.riseAz) + '°</em></div>' +
        '<div><span>最高 Peak</span><b>' + localClock(e.peakMs) + '</b><em>' + azName(e.maxAz) + ' ' + e.maxEl.toFixed(0) + '°</em></div>' +
        '<div><span>落下 Set</span><b>' + localClock(e.setMs) + '</b><em>' + azName(e.setAz) + ' ' + Math.round(e.setAz) + '°</em></div>' +
      '</div>' +
      '<div class="pd-foot">' +
        '<span>持续 <b>' + durText(e.dur) + '</b></span>' +
        '<span>亮度 <b>' + magWord(e.mag) + '</b></span>' +
        (e.train > 1 ? '<span>列车 <b>×' + e.train + '</b></span>' : '') +
        '<span>历元 <b>' + new Date(sat.epochMs).toISOString().slice(0, 10) + '</b></span>' +
      '</div>';
    updatePassDetailStatus(e);
  }

  /* 状态徽章随倒计时刷新：待过境 / 过境中 / 已结束 */
  function updatePassDetailStatus(e) {
    var el = $('#pd-status');
    if (!el || !e) return;
    var now = Date.now();
    var cls, text;
    if (now < e.riseMs) { cls = 'upcoming'; text = '待过境'; }
    else if (now <= e.setMs) { cls = 'live'; text = '过境中'; }
    else { cls = 'done'; text = '已结束'; }
    el.className = 'pd-status ' + cls;
    el.querySelector('span').textContent = text;
  }

  function selectPass(i) {
    if (!PASS.events.length) return;
    var changed = i !== state.passIndex;
    state.passIndex = Math.max(0, Math.min(PASS.events.length - 1, i));
    if (changed) sfx('select');
    var e = PASS.events[state.passIndex];
    $$('.pass-row').forEach(function (r) { r.classList.toggle('active', +r.dataset.pass === state.passIndex); });
    $('#pass-when').textContent = e.period + ' · ' + e.timeText;
    $('#pass-train').textContent = '列车 ×' + e.train;
    $('#sky-wrap').innerHTML = skyChart(e);
    $('#profile-wrap').innerHTML = elevationProfile(e);
    renderPassDetail(e);
    var mag = e.mag.toFixed(1);
    var rows = [
      ['Rise', azName(e.riseAz) + ' · 仰角 ' + PASS.minEl + '°', localClock(e.riseMs)],
      ['Peak', azName(e.maxAz) + ' · 仰角 ' + e.maxEl.toFixed(0) + '°', localClock(e.peakMs)],
      ['Set', azName(e.setAz) + ' · 仰角 ' + PASS.minEl + '°', localClock(e.setMs)],
      ['Mag', '+' + mag + ' 等 · ' + magWord(e.mag), '按距离估算'],
      ['Duration', durText(e.dur), '斜距 ' + e.range.toFixed(0) + ' km'],
      ['Object', esc(e.sat.name), 'NORAD ' + esc(e.sat.id)]
    ];
    $('#pass-table').innerHTML = rows.map(function (r) {
      return '<div class="pt-row"><span>' + r[0] + '</span><b class="em">' + r[1] + '</b><span>' + r[2] + '</span></div>';
    }).join('');
    $('#pass-note').textContent = localHM(e.setMs) + ' 落向地平线' + (e.train > 1 ? ' · 同窗口共 ' + e.train + ' 颗目标组成列车' : '');
    updateCountdown();
  }

  function updateCountdown() {
    if (!PASS.events.length) return;
    var e = PASS.events[state.passIndex];
    var d = e.riseMs - Date.now();
    var sign = d >= 0 ? '−' : '+';
    d = Math.abs(d);
    var h = Math.floor(d / 3600000), m = Math.floor(d / 60000) % 60, s = Math.floor(d / 1000) % 60;
    $('#countdown').textContent = pad(h) + ':' + pad(m) + ':' + pad(s);
    $('.countdown-row span').textContent = 'T ' + sign;
    updatePassDetailStatus(e);
  }

  function relocate() {
    if (!navigator.geolocation) { toast('当前浏览器不支持定位，已保留默认观测点', 'warn'); return; }
    toast('正在获取观测点位置…', 'ok');
    navigator.geolocation.getCurrentPosition(function (pos) {
      PASS.lat = pos.coords.latitude; PASS.lon = pos.coords.longitude;
      PASS.label = '当前位置';
      updateObsText();
      computePasses();
      toast('观测点已更新：' + PASS.lat.toFixed(2) + '°, ' + PASS.lon.toFixed(2) + '°', 'ok');
    }, function () {
      toast('定位失败或已被拒绝，继续使用默认观测点（31.39°N 120.75°E）', 'warn');
    }, { timeout: 9000, maximumAge: 600000 });
  }

  function updateObsText() {
    var lat = Math.abs(PASS.lat).toFixed(2) + '°' + (PASS.lat >= 0 ? 'N' : 'S');
    var lon = Math.abs(PASS.lon).toFixed(2) + '°' + (PASS.lon >= 0 ? 'E' : 'W');
    $('#obs-coord').textContent = 'OBS ' + lat + ' ' + lon + ' · ' + PASS.label;
  }

  function singlePassFor(sat) {
    if (!sat || !state.sats.length || PASS.running) return;
    var ob = O.observer(PASS.lat, PASS.lon);
    var t0 = Date.now(), steps = Math.floor(24 * 3600000 / 60000);
    var out = { el: 0, az: 0, range: 0, x: 0, y: 0, z: 0 };
    var bestEl = -90, bestMs = 0;
    for (var k = 0; k <= steps; k++) {
      var ms = t0 + k * 60000;
      if (O.sunAltitude(ms, ob) > -6) continue;
      O.lookAt(sat, ms, ob, out);
      if (out.el < 8 || !O.isLit(out, O.sunDirection(ms))) continue;
      if (out.el > bestEl) { bestEl = out.el; bestMs = ms; }
    }
    if (bestEl < 8) { toast('该目标在当前观测点未来 24 小时无满足条件的可见过境', 'warn'); return; }
    PASS.allEvents = PASS.events.slice();
    refine([{ sat: sat, ms: bestMs }], ob, true);
  }

  /* ============================ 项目进展 ============================ */

  var RESULT_SHORT = { success: '圆满成功', partial: '部分达成', failure: '任务失利' };

  /* ============================ 关于我 ============================ */

  var ABOUT_SKILLS = [
    {
      t: '轨道力学与摄动模型',
      d: '两体开普勒传播叠加 J2 长期摄动；GMST 计算与 ECI ↔ ECEF 坐标转换；晨昏线、地面轨迹与肉眼可见性判定。',
      k: 'ORBITAL MECHANICS'
    },
    {
      t: '实时数据管道',
      d: '多镜像并行同步、根数批量校验与一致性比对；失败自动降级到同源快照，链路状态全程可视。',
      k: 'DATA PIPELINE'
    },
    {
      t: '三维渲染与交互',
      d: 'WebGL 点云拾取、轨道流光绘制与卫星脉冲动效；万级目标批量传播与分帧更新，保持稳定帧率。',
      k: 'WEBGL / THREE.JS'
    },
    {
      t: '前端工程',
      d: '虚拟滚动、渐进增强与响应式布局；深链接、状态持久化与键盘可达性等细节打磨。',
      k: 'FRONT-END'
    },
    {
      t: '信息设计与叙事',
      d: '以排版驱动的仪表盘、编辑式时间线与飞行剖面叙事，把工程数据讲成可被读懂的故事。',
      k: 'INFO DESIGN'
    },
    {
      t: '开源与协作',
      d: '持续维护轨道数据工具链，输出可视化实验与技术笔记，欢迎数据与模型层面的交流。',
      k: 'OPEN SOURCE'
    }
  ];

  var ABOUT_WORKS = [
    {
      y: '2026', t: 'STARLINK ORBIT TRACKER', now: true,
      d: '本项目。三维星链在轨追踪与过境预报系统：万级目标全量渲染，任意目标点击即展开轨道与地面轨迹；基于真实 TLE 的可见过境推算，输出仰角-方位极坐标天空图与 Rise / Peak / Set 数据表。',
      k: ['THREE.JS', 'WEBGL', 'TLE', 'PASS FORECAST']
    },
    {
      y: '2025', t: 'FLIGHT PROFILE · 星舰试飞剖面',
      d: '把星舰历次综合飞行测试拆成可点击的叙事时间线：飞行高度剖面曲线、关键阶段时间轴、任务结果判定与相关参数一屏内呈现。',
      k: ['SVG', 'NARRATIVE', 'SPACEX']
    },
    {
      y: '2024', t: 'TLE PIPELINE · 根数同步链路',
      d: '设计并实现轨道根数的多源同步与校验链路：并行抓取静态镜像、根数一致性自动比对、异常降级策略与链路状态面板。',
      k: ['PYTHON', 'CI', 'RELIABILITY']
    },
    {
      y: '2023', t: 'SKY PATH · 极坐标天空轨迹',
      d: '早期实验：将卫星过境轨迹映射为仰角-方位的天空图，验证可见性推算结果能否被非专业读者直观理解。',
      k: ['SVG', 'ASTRONOMY', 'UX']
    }
  ];

  function renderAbout() {
    var s = $('#about-skills');
    if (s) {
      s.innerHTML = ABOUT_SKILLS.map(function (k, i) {
        return '<div class="about-skill" style="--i:' + i + '">' +
          '<b>' + esc(k.t) + '</b><span>' + esc(k.d) + '</span><em>' + esc(k.k) + '</em></div>';
      }).join('');
    }
    var w = $('#about-works');
    if (w) {
      w.innerHTML = ABOUT_WORKS.map(function (o) {
        return '<article class="about-work' + (o.now ? ' is-current' : '') + '">' +
          '<div class="about-work-year">' + esc(o.y) + '</div>' +
          '<div><b>' + esc(o.t) + '</b><p>' + esc(o.d) + '</p>' +
          '<div class="about-work-tags">' +
          o.k.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') +
          '</div></div></article>';
      }).join('');
    }
  }

  function renderProgress() {
    $('#kpi-row').innerHTML = D.kpi.map(function (k, i) {
      return '<div class="kpi" style="--i:' + i + '"><b>' + k.value + '<small>' + k.unit + '</small></b>' +
        '<span>' + k.label + '</span><em>' + k.hint + '</em></div>';
    }).join('');
    var f = D.flights[D.flights.length - 1];
    $('#feature-card').innerHTML =
      '<div class="feature-left"><div class="eyebrow">LATEST MILESTONE · 2026.11.14</div>' +
      '<div class="feature-no">15</div><div class="feature-no-cap">FLIGHT TEST</div></div>' +
      '<div class="feature-main"><span class="feature-tag">刚刚更新 · 项目头条</span>' +
      '<h2>' + esc(f.short) + '</h2>' +
      '<p>' + esc('S42 在约 275 km 轨道绕地 14 圈、飞行 22 小时 33 分，部署 26 颗 Starlink V3 卫星，于 11 月 14 日返回 Starbase，被发射塔机械臂成功捕获。这是人类首次回收完成轨道任务的火箭上面级。') + '</p>' +
      '<div class="feature-meta"><span>助推器 B22 · 捕获中止</span><span>26 颗 V3 全部建立链路</span><span>隔热罩状态良好</span></div>' +
      '<button class="primary-btn" id="feature-cta">查看飞行可视化详情 <i>→</i></button></div>';
    $('#feature-cta').addEventListener('click', function () { openFlight(f.n); });
    renderTimeline('all');
  }

  function flightCard(f) {
    return '<article class="tl-item" data-result="' + f.result + '">' +
      '<div class="tl-rail"><span class="tl-dot ' + f.result + '"></span></div>' +
      '<button class="tl-card" data-flight="' + f.n + '">' +
      '<div class="tl-top"><span class="tl-date">' + esc(f.date.replace(/-/g, '.')) + ' · ' + esc(f.time) + '</span>' +
      '<span class="tl-badge ' + f.result + '">' + RESULT_SHORT[f.result] + '</span></div>' +
      '<div class="tl-title"><span class="tl-no">#' + f.n + '</span>' + esc(f.title) +
      '<span class="tl-go">查看可视化详情 →</span></div>' +
      '<div class="tl-sub">' + esc(f.short) + '</div>' +
      '<div class="tl-meta"><span>' + esc(f.booster) + ' / ' + esc(f.ship) + '</span>' +
      '<span>' + esc(f.orbit) + '</span><span>' + esc(f.duration) + '</span></div>' +
      '</button></article>';
  }

  function milestoneCard(m) {
    return '<article class="tl-item milestone" data-result="milestone">' +
      '<div class="tl-rail"><span class="tl-dot milestone"></span></div>' +
      '<div class="tl-card milestone-card"><div class="tl-top">' +
      '<span class="tl-date">' + esc(m.date.replace(/-/g, '.')) + '</span>' +
      '<span class="tl-badge milestone">项目里程碑 · ' + esc(m.tag) + '</span></div>' +
      '<div class="tl-title">' + esc(m.title) + '</div>' +
      '<div class="tl-desc">' + esc(m.desc) + '</div></div></article>';
  }

  function renderTimeline(filter) {
    state.flightFilter = filter;
    var items = [];
    if (filter === 'milestone') {
      items = D.milestones.map(function (m) { return { key: m.date, html: milestoneCard(m) }; });
    } else {
      var fs = D.flights.slice().reverse();
      if (filter !== 'all') fs = fs.filter(function (f) { return f.result === filter; });
      items = fs.map(function (f) { return { key: f.date, html: flightCard(f) }; });
      if (filter === 'all') items = items.concat(D.milestones.map(function (m) { return { key: m.date, html: milestoneCard(m) }; }));
    }
    items.sort(function (a, b) { return b.key.localeCompare(a.key); });
    $('#timeline').innerHTML = items.length ? items.map(function (x) { return x.html; }).join('') :
      '<div class="list-empty">该分类下暂无记录</div>';
  }

  /* ============================ 飞行详情弹层 ============================ */

  function smooth(points) {
    var d = 'M ' + points[0][0].toFixed(1) + ' ' + points[0][1].toFixed(1);
    for (var i = 0; i < points.length - 1; i++) {
      var p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ' C ' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ',' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) +
        ',' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    }
    return d;
  }
  function altAt(shape, t) {
    for (var i = 0; i < shape.length - 1; i++) {
      if (t >= shape[i][0] && t <= shape[i + 1][0]) {
        var u = (t - shape[i][0]) / (shape[i + 1][0] - shape[i][0] || 1);
        return shape[i][1] + (shape[i + 1][1] - shape[i][1]) * u;
      }
    }
    return shape[shape.length - 1][1];
  }
  function flightChart(f) {
    var X0 = 58, X1 = 736, Y0 = 205, Y1 = 30, W = X1 - X0, H = Y0 - Y1;
    var shape = f.shape || D.profiles.ballistic;
    var pts = shape.map(function (p) { return [X0 + p[0] * W, Y0 - p[1] * H]; });
    var d = smooth(pts), area = d + ' L ' + X1 + ' ' + Y0 + ' L ' + X0 + ' ' + Y0 + ' Z';
    var grid = '';
    [0, .25, .5, .75, 1].forEach(function (r) {
      var y = Y0 - r * H;
      grid += '<line x1="' + X0 + '" y1="' + y + '" x2="' + X1 + '" y2="' + y + '" class="chart-grid"/>' +
        '<text x="' + (X0 - 10) + '" y="' + (y + 4) + '" text-anchor="end" class="chart-axis">' + Math.round(f.apogee * r) + '</text>';
    });
    var karman = '';
    if (f.apogee > 115) {
      var ky = Y0 - (100 / f.apogee) * H;
      karman = '<line x1="' + X0 + '" y1="' + ky + '" x2="' + X1 + '" y2="' + ky + '" class="chart-karman"/>' +
        '<text x="' + (X1 - 4) + '" y="' + (ky - 6) + '" text-anchor="end" class="chart-karman-label">卡门线 100 km</text>';
    }
    var marks = [
      { t: 0.015, label: '升空' },
      { t: f.profile === 'orbital' ? 0.085 : 0.2, label: f.profile === 'orbital' ? '入轨' : '峰值' },
      { t: f.profile === 'orbital' ? 0.42 : 0.55, label: '载荷部署' },
      { t: 0.985, label: f.n >= 15 ? '塔架捕获' : (f.n === 5 || f.n === 7 || f.n === 8 ? '塔架捕获 / 终止' : '溅落') }
    ];
    var dots = marks.map(function (m) {
      var x = X0 + m.t * W, y = Y0 - altAt(shape, m.t) * H;
      var above = y < 68;
      return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.5" class="chart-dot"/>' +
        '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9" class="chart-dot-halo"/>' +
        '<text x="' + x.toFixed(1) + '" y="' + (above ? y + 22 : y - 14) + '" text-anchor="middle" class="chart-mark">' + m.label + '</text>';
    }).join('');
    return '<svg class="flight-chart" viewBox="0 0 760 244" preserveAspectRatio="xMidYMid meet" role="img" aria-label="飞行高度剖面">' +
      '<defs>' +
      '<linearGradient id="flightArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".14"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="flightLine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#ffffff"/><stop offset="1" stop-color="#ffb27a"/></linearGradient>' +
      '<linearGradient id="atmo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".05"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>' +
      '</defs>' +
      '<rect x="' + X0 + '" y="' + (Y0 - 34) + '" width="' + W + '" height="34" fill="url(#atmo)"/>' +
      grid + karman +
      '<path d="' + area + '" fill="url(#flightArea)"/>' +
      '<path id="flight-path" d="' + d + '" fill="none" stroke="url(#flightLine)" stroke-width="2.4" stroke-linecap="round"/>' +
      '<line x1="' + X0 + '" y1="' + Y0 + '" x2="' + X1 + '" y2="' + Y0 + '" class="chart-baseline"/>' +
      dots +
      '<text x="' + X0 + '" y="232" class="chart-axis">T+0 · 升空</text>' +
      '<text x="' + X1 + '" y="232" text-anchor="end" class="chart-axis">任务时长 ' + esc(f.duration) + ' · 峰值 ' + f.apogee + ' km</text>' +
      '<text x="' + (X0 - 10) + '" y="20" text-anchor="end" class="chart-unit">km</text>' +
      '</svg>';
  }

  var PHASE_ICON = { ok: '✓', warn: '!', fail: '×', skip: '–' };
  function renderFlight(f) {
    var facts = [
      ['飞行器构型', f.version], ['超重助推器', f.booster], ['星舰飞船', f.ship],
      ['发射工位', f.pad], ['任务载荷', f.payload], ['目标剖面', f.orbit],
      ['任务时长', f.duration], ['绕地圈数', f.orbits > 0 ? f.orbits + ' 圈' : '亚轨道，不入轨'],
      ['峰值高度', f.apogee + ' km']
    ];
    var phases = f.phases.map(function (p, i) {
      return '<div class="phase-row ' + p[3] + '" style="--i:' + i + '">' +
        '<span class="phase-icon">' + PHASE_ICON[p[3]] + '</span>' +
        '<span class="phase-time">' + esc(p[0]) + '</span>' +
        '<span class="phase-body"><b>' + esc(p[1]) + '</b><small>' + esc(p[2]) + '</small></span></div>';
    }).join('');
    return '<div class="modal-hero">' +
      '<div class="eyebrow">STARSHIP FLIGHT TEST #' + f.n + ' · ' + esc(f.date) + ' ' + esc(f.time) + '</div>' +
      '<h2>' + esc(f.title) + '</h2>' +
      '<p class="modal-sub">' + esc(f.short) + '</p>' +
      '<div class="result-strip"><span class="result-badge ' + f.result + '">' + esc(f.resultLabel) + '</span>' +
      '<span><label>助推器</label>' + esc(f.boosterResult) + '</span>' +
      '<span><label>飞船</label>' + esc(f.shipResult) + '</span></div></div>' +
      '<div class="modal-grid"><div class="modal-main">' +
      '<section class="glass-inset"><div class="section-label">飞行路径 · 高度剖面 <em>示意曲线，非遥测实测值</em></div>' +
      flightChart(f) +
      '<div class="path-legend"><span><i class="lg-line"></i>飞行高度曲线</span><span><i class="lg-karman"></i>卡门线 100 km</span><span><i class="lg-dot"></i>关键节点</span></div></section>' +
      '<section class="glass-inset"><div class="section-label">关键飞行阶段 <em>共 ' + f.phases.length + ' 个节点</em></div>' +
      '<div class="phase-list">' + phases + '</div></section>' +
      '</div><div class="modal-side">' +
      '<section class="glass-inset"><div class="section-label">任务概览</div><p class="modal-summary">' + esc(f.summary) + '</p></section>' +
      '<section class="glass-inset"><div class="section-label">任务参数</div><div class="facts">' +
      facts.map(function (x) { return '<div><label>' + esc(x[0]) + '</label><b>' + esc(x[1]) + '</b></div>'; }).join('') +
      '</div></section>' +
      '<section class="glass-inset"><div class="section-label">本次突破与看点</div><ul class="milestone-list">' +
      f.milestones.map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul></section>' +
      '<a class="ref-link" href="' + esc(f.ref) + '" target="_blank" rel="noopener noreferrer">查阅任务资料 <span>↗</span></a>' +
      '</div></div>';
  }

  function openFlight(n) {
    var f = D.flights.filter(function (x) { return x.n === n; })[0];
    if (!f) return;
    flightReturnFocus = document.activeElement;
    $('#modal-content').innerHTML = renderFlight(f);
    $('#flight-modal').classList.add('open');
    $('#flight-modal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    $('#modal-content').scrollTop = 0;
    var modal = $('#flight-modal .modal');
    if (modal) {
      try { modal.focus({ preventScroll: true }); } catch (e) { }
    }
    setTimeout(function () {
      var p = $('#flight-path');
      if (!p || !p.getTotalLength) return;
      var len = p.getTotalLength();
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
      requestAnimationFrame(function () {
        p.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.22,1,.36,1)';
        p.style.strokeDashoffset = '0';
      });
    }, 120);
  }
  function closeFlight() {
    var wasOpen = $('#flight-modal').classList.contains('open');
    var frame = $('#modal-content iframe');
    if (frame) frame.src = 'about:blank';
    $('#flight-modal').classList.remove('open');
    $('#flight-modal').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (wasOpen) {
      var back = flightReturnFocus;
      flightReturnFocus = null;
      restoreFocus(back);
    }
  }
  /* 国内可访问的固定影像源（哔哩哔哩），按任务类型优先排序 */
  var DOMESTIC_VIDEOS = [
    { bvid: 'BV1sBrqB7EHZ', title: 'Starlink V2 Mini 批量组网', kind: 'starlink' },
    { bvid: 'BV1KEFGzfEmn', title: 'Starlink 17-32 组网任务', kind: 'starlink' },
    { bvid: 'BV1Geh1z1EDE', title: '猎鹰9 30 次复用 · Starlink 10-11', kind: 'reuse' },
    { bvid: 'BV1xNsKz6EuT', title: 'B1067 复用 · Starlink 10-17', kind: 'reuse' },
    { bvid: 'BV1YL4QzEEuY', title: '星舰第 11 次飞行测试', kind: 'starship' },
    { bvid: 'BV1XG4QzJEeo', title: '星舰第 11 次试飞全程回放', kind: 'starship' },
    { bvid: 'BV12crXBoEKw', title: '星舰一级 · 筷子夹回收超重助推器', kind: 'starship-catch' },
    { bvid: 'BV1hs4YzbEuV', title: '星舰二级 · 受控溅落与回收演习', kind: 'starship-ship' },
    { bvid: 'BV1sZ421g7RX', title: '猎鹰重型 · 双助推器同时回收', kind: 'fh-landing' },
    { bvid: 'BV1Gqahz3EEU', title: '猎鹰9 · 第 500 次助推器着陆', kind: 'f9-landing' },
    { bvid: 'BV1TZ421x7J8', title: '猎鹰9 · 一级助推器随回收船返航', kind: 'f9-landing' }
  ];
  function videoSrc(bvid) {
    return 'https://player.bilibili.com/player.html?bvid=' + bvid + '&page=1&autoplay=1&high_quality=1';
  }
  function relatedVideos(x) {
    var primary = x.v === 'FH' ? 'fh-landing' : (x.ty === 'starlink' ? 'starlink' : 'f9-landing');
    var groups = [primary, 'f9-landing', 'reuse', 'starship-catch', 'starship-ship',
      'fh-landing', 'starlink', 'starship'];
    var seen = {}, out = [];
    groups.forEach(function (g) {
      DOMESTIC_VIDEOS.forEach(function (v) {
        if (v.kind === g && !seen[v.bvid]) { seen[v.bvid] = 1; out.push(v); }
      });
    });
    return out.slice(0, 6);
  }
  function openReel(n) {
    var x = LAUNCH.all.filter(function (v) { return v.n === n; })[0];
    if (!x || !x.wc) return;
    var list = relatedVideos(x);
    var first = list[0];
    var link = 'https://www.bilibili.com/video/' + first.bvid + '/';
    var chips = list.map(function (v, i) {
      return '<button type="button" class="reel-chip' + (i ? '' : ' active') + '" data-bvid="' + v.bvid + '">' + esc(v.title) + '</button>';
    }).join('');
    $('#modal-content').innerHTML =
      '<div class="reel-player reel-domestic"><iframe src="' + videoSrc(first.bvid) + '" ' +
        'title="' + esc(first.title) + '" allow="autoplay; fullscreen; picture-in-picture" ' +
        'referrerpolicy="no-referrer" allowfullscreen></iframe></div>' +
      '<h2 class="ld-title">' + esc(x.t) + '</h2>' +
      '<div class="ld-sub">FLIGHT #' + x.n + ' <span class="dot-sep">·</span> ' +
        esc(x.v === 'FH' ? 'FALCON HEAVY' : 'FALCON 9') + ' <span class="dot-sep">·</span> ' + esc(x.d) + '</div>' +
      '<div class="ld-meta"><div><span>发射场</span><b>' + esc(x.site || '—') + '</b></div>' +
      '<div><span>一级回收</span><b>' + esc(x.land || '—') + '</b></div>' +
      '<div><span>任务类型</span><b>' + esc(launchType(x.ty)) + '</b></div>' +
      '<div><span>档案编号</span><b>' + esc(x.s) + '</b></div></div>' +
      '<p class="ld-desc">' + esc(x.desc || '') + '</p>' +
      '<div class="reel-list"><span class="eyebrow">RELATED VIDEOS · 相关影像</span><div class="reel-chips">' + chips + '</div></div>' +
      '<a class="reel-link" href="' + link + '" target="_blank" rel="noopener noreferrer">在哔哩哔哩打开当前视频 ↗</a>';
    $('#flight-modal').classList.add('open');
    $('#flight-modal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    $('#modal-content').scrollTop = 0;
    sfx('open');
  }

  function bindNewFeatures() {
    document.addEventListener('architecture:jump', function (e) {
      var d = e.detail || {};
      state.filterMode = d.mode === 'activity' ? 'activity' : 'shell';
      state.filterKey = d.key || 'all';
      renderFilterChips();
      renderList();
      setView('orbit');
      toast('已在轨道视图应用筛选：' + (d.key === 'all' ? '全部' : String(d.key).toUpperCase()), 'ok');
    });
    document.addEventListener('lab:jump', function (e) {
      var d = e.detail || {};
      initLaunch();
      LAUNCH.q = d.type === 'q' ? d.value : '';
      LAUNCH.v = 'all'; LAUNCH.ty = 'all'; LAUNCH.y = 'all';
      if (d.type === 'y') LAUNCH.y = d.value;
      if (d.type === 'ty') LAUNCH.ty = d.value;
      $('#launch-search').value = LAUNCH.q;
      setChips('#launch-vehicle', LAUNCH.v);
      setChips('#launch-type', LAUNCH.ty);
      setChips('#launch-year', LAUNCH.y);
      applyLaunchFilters();
      setView('launches');
      toast('已跳转到发射记录并应用筛选', 'ok');
    });
    document.addEventListener('lab:flight', function (e) { openFlight(+(e.detail || {}).n); });
    document.addEventListener('lab:mission', function (e) { openReel(+(e.detail || {}).n); });
    document.addEventListener('feature:launches', function (e) {
      var d = e.detail || {};
      initLaunch();
      LAUNCH.q = d.q || '';
      LAUNCH.v = 'all'; LAUNCH.ty = d.ty || 'all'; LAUNCH.y = d.y || 'all';
      $('#launch-search').value = LAUNCH.q;
      setChips('#launch-vehicle', LAUNCH.v);
      setChips('#launch-type', LAUNCH.ty);
      setChips('#launch-year', LAUNCH.y);
      applyLaunchFilters();
      setView('launches');
      toast('已跳转到发射记录并应用筛选', 'ok');
    });
    document.addEventListener('feature:flight', function (e) { openFlight(+(e.detail || {}).n); });
    document.addEventListener('feature:sat', function (e) {
      var t = state.byId[(e.detail || {}).id];
      if (t) { setView('orbit'); selectSat(t, true, true); toast('已在轨道视图定位卫星：' + t.name, 'ok'); }
    });
    $('#view-architecture').addEventListener('click', function (e) {
      if (e.target.closest('[data-arch-back]')) setView('orbit');
    });
    var introEntry = $('#intro-entry');
    if (introEntry) introEntry.addEventListener('click', function () { setView('intro'); });
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-intro-back]')) setView('orbit');
    });
  }

  /* ============================ 事件绑定 ============================ */

  function bind() {
    syncAudioToggle();
    syncPlayButton();
    if (reduceQuery) {
      var onReduceChange = function () {
        var reduced = prefersReducedMotion();
        state.playing = !reduced;
        state.autorot = !reduced;
        var box = $('#t-autorot');
        if (box) box.checked = state.autorot;
        if (globe) globe.setOptions({ autorot: state.autorot });
        syncPlayButton();
      };
      if (reduceQuery.addEventListener) reduceQuery.addEventListener('change', onReduceChange);
      else if (reduceQuery.addListener) reduceQuery.addListener(onReduceChange);
    }
    document.addEventListener('audio:change', syncAudioToggle);
    $('#audio-toggle').addEventListener('click', function () { window.Sfx && window.Sfx.toggle(); });

    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (b) setView(b.dataset.view);
    });
    $('#subnav').addEventListener('click', function (e) {
      var b = e.target.closest('.subtab');
      if (b) setView(b.dataset.view);
    });
    $('#bar-back').addEventListener('click', function () { setView('orbit'); });
    $('#mobile-switch').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) setMobilePanel(b.dataset.panel);
    });
    window.addEventListener('resize', function () { moveIndicator(); moveSubIndicator(); globe.resize(); });

    $('#refresh-btn').addEventListener('click', function () { loadData(true); PASS.dirty = true; });
    $('#status-retry').addEventListener('click', function () { loadData(true); });
    $('#toast-close').addEventListener('click', closeToast);
    $('#more-btn').addEventListener('click', function () { toggleChain(); });
    $('#tag-chain').addEventListener('click', function () { toggleChain(true); });
    $('#tag-count').addEventListener('click', function () { toggleChain(true); });
    $('#replay-splash').addEventListener('click', function () {
      if (window.Splash) window.Splash.play();
    });
    $('#about-data').addEventListener('click', function () { toggleChain(true); });

    $('#constellation-btn').addEventListener('click', function () {
      if (window.innerWidth <= 760) setMobilePanel('left'); else setDrawer('left');
    });
    $('#panel-close-left').addEventListener('click', function () { setDrawer(null); if (window.innerWidth <= 760) setMobilePanel('globe'); });
    $('#panel-close-right').addEventListener('click', function () { setDrawer(null); if (window.innerWidth <= 760) setMobilePanel('globe'); });

    $('#chain-btn').addEventListener('click', function (e) { e.stopPropagation(); toggleChain(); });
    $('#chain-close').addEventListener('click', function () { toggleChain(false); });
    $('#chain-sync').addEventListener('click', function () { toggleChain(false); loadData(true); });
    $('#chain-panel').addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('click', function (e) {
      if (state.chainOpen && !e.target.closest('#chain-panel') && !e.target.closest('#chain-btn') &&
        !e.target.closest('#more-btn') && !e.target.closest('#tag-chain') && !e.target.closest('#tag-count')) toggleChain(false);
    });

    $('#filter-modes').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      state.filterMode = b.dataset.mode;
      state.filterKey = 'all';
      renderFilterChips();
      renderList();
    });
    $('#shell-filters').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      state.filterKey = b.dataset.key;
      $$('#shell-filters .chip').forEach(function (c) { c.classList.toggle('active', c === b); });
      $('#sat-list').scrollTop = 0;
      renderList();
    });

    var searchTimer;
    $('#sat-search').addEventListener('input', function (e) {
      clearTimeout(searchTimer);
      var v = e.target.value;
      searchTimer = setTimeout(function () {
        state.query = v;
        $('#sat-list').scrollTop = 0;
        renderList();
      }, 160);
    });
    $('#sat-list').addEventListener('click', function (e) {
      var row = e.target.closest('.sat-row');
      if (row) { pickFeedback(e.clientX, e.clientY); selectSat(state.byId[row.dataset.id], true); }
    });
    $('#sat-list').addEventListener('scroll', renderListWindow, { passive: true });
    $('#locate-btn').addEventListener('click', locateSelected);
    $('#detail-pass-btn').addEventListener('click', function () {
      setView('pass');
      setTimeout(function () { if (PASS.ready && !PASS.running) singlePassFor(state.selected); }, 300);
    });

    $('#t-orbit').addEventListener('change', function (e) { state.showOrbit = e.target.checked; globe.setOptions({ showOrbit: state.showOrbit }); });
    $('#t-track').addEventListener('change', function (e) { state.showTrack = e.target.checked; globe.setOptions({ showTrack: state.showTrack }); });
    $('#t-exag').addEventListener('change', function (e) {
      state.exag = e.target.checked ? 2.6 : 1;
      globe.setOptions({ exag: state.exag });
      $('.panel-note').textContent = state.exag === 1
        ? '当前为真实比例显示，轨道高度仅约地球半径的 8%，轨迹贴近地表；数值读数始终为真实物理量。'
        : '轨道位置由两体开普勒模型 + J2 长期摄动推算；高度增强模式将轨道高度放大 2.6 倍以便观察，不影响数值读数。';
    });
    $('#t-autorot').addEventListener('change', function (e) { state.autorot = e.target.checked; globe.setOptions({ autorot: state.autorot }); });
    var autorotBox = $('#t-autorot');
    if (autorotBox) autorotBox.checked = state.autorot;

    $('#play-btn').addEventListener('click', function () {
      state.playing = !state.playing;
      syncPlayButton();
    });
    $('#speed-group').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      state.speed = +b.dataset.speed;
      $$('#speed-group button').forEach(function (x) { x.classList.toggle('active', x === b); });
    });
    $('#now-btn').addEventListener('click', function () { state.simTime = Date.now(); toast('仿真时刻已回到当前 UTC 时间', 'ok'); });

    $('#pass-entry').addEventListener('click', function () { setView('pass'); });
    $('#relocate-btn').addEventListener('click', relocate);
    $('#pass-list').addEventListener('click', function (e) {
      var row = e.target.closest('.pass-row');
      if (row) selectPass(+row.dataset.pass);
    });
    $('#pass-locate-btn').addEventListener('click', function () {
      var e = PASS.events[state.passIndex];
      if (!e) return;
      setView('orbit');
      selectSat(e.sat, true);
    });
    $('#pass-map-btn').addEventListener('click', function () {
      var e = PASS.events[state.passIndex];
      if (!e) return;
      state.showTrack = true; $('#t-track').checked = true;
      globe.setOptions({ showTrack: true });
      setView('orbit');
      selectSat(e.sat, true);
      toast('已在地球上显示 ' + e.sat.name + ' 的地面轨迹', 'ok');
    });

    $('#flight-filters').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      $$('#flight-filters .chip').forEach(function (c) { c.classList.toggle('active', c === b); });
      renderTimeline(b.dataset.filter);
    });
    $('#timeline').addEventListener('click', function (e) {
      var card = e.target.closest('[data-flight]');
      if (card) openFlight(+card.dataset.flight);
    });
    $('#modal-close').addEventListener('click', closeFlight);
    $('#flight-modal').addEventListener('click', function (e) { if (e.target === $('#flight-modal')) closeFlight(); });
    $('#modal-content').addEventListener('error', function (e) {
      var img = e.target;
      if (img && img.tagName === 'IMG' && img.dataset.fallback && img.src.indexOf(img.dataset.fallback) < 0) img.src = img.dataset.fallback;
    }, true);
    $('#modal-content').addEventListener('click', function (e) {
      var chip = e.target.closest ? e.target.closest('[data-bvid]') : null;
      if (!chip) return;
      var frame = this.querySelector('.reel-player iframe');
      if (frame) frame.src = videoSrc(chip.dataset.bvid);
      $$('.reel-chip', this).forEach(function (c) { c.classList.toggle('active', c === chip); });
      var link = this.querySelector('.reel-link');
      if (link) link.href = 'https://www.bilibili.com/video/' + chip.dataset.bvid + '/';
      sfx('select');
    });
    document.addEventListener('keydown', function (e) {
      var flightOpen = $('#flight-modal').classList.contains('open');
      if (e.key === 'Escape') {
        if (flightOpen) { closeFlight(); return; }
        if (state.drawer) { closeDrawer(); return; }
        closeFlight(); closeToast(); toggleChain(false);
        return;
      }
      if (e.key === 'Tab') {
        if (flightOpen) trapTabKey($('#flight-modal .modal'), e);
        else if (state.drawer) trapTabKey(openDrawerWrap(state.drawer), e);
      }
    });
    bindLaunch();
    bindNewFeatures();
  }

  /* ============================ 帧循环 ============================ */

  function onFrame(dt) {
    if (state.playing) state.simTime += dt * state.speed;
    globe.setTime(state.simTime);
    hudTimer += dt; listTimer += dt;
    if (hudTimer > 220) {
      hudTimer = 0;
      $('#utc-time').textContent = fmtClock(Date.now());
      $('#sim-time').textContent = fmtUTC(state.simTime);
      updateDetail();
      updateMobileHud();
      if (state.view === 'pass' && PASS.ready) updateCountdown();
      if (state.meta && !state.meta.error) {
        $('#updated-text').textContent = '最后更新：' + fmtUTC(state.meta.fetchedAt) + ' UTC · ' + ageText(state.meta.fetchedAt);
        $('#head-update').textContent = '权威编目 · KeepTrack/GCAT 截至 ' + AUTHORITY.asOf + ' · 可渲染 ' + fmtNum(state.meta.shown);
      }
    }
    if (listTimer > 8000) { listTimer = 0; if (state.view === 'orbit') renderList(); }
  }

  /* ============ 回归自检：仅在 ?selftest=1 时运行，正常访问无开销 ============ */
  function selfTest() {
    var out = {};
    try {
      out.total = $('#sat-total').textContent;
      out.head = $('#head-count').textContent;
      out.render = $('#render-count').textContent;
      out.listMeta = $('#list-meta-text').textContent;
      out.chips = $$('#shell-filters .chip').map(function (c) { return c.textContent.trim(); });
      $('#filter-modes [data-mode="version"]').click();
      out.versionChips = $$('#shell-filters .chip').map(function (c) { return c.textContent.trim(); });
      $('#filter-modes [data-mode="shell"]').click();
      var c53 = $$('#shell-filters .chip').filter(function (c) { return c.dataset.key === '53'; })[0];
      if (c53) c53.click();
      out.filter53 = $('#list-meta-text').textContent;
      var all = $('#shell-filters [data-key="all"]');
      if (all) all.click();
      var box = $('#sat-list');
      box.scrollTop = box.scrollHeight;
      box.dispatchEvent(new Event('scroll'));
      var rows = $$('.sat-row');
      out.lastRowId = rows.length ? rows[rows.length - 1].dataset.id : null;
      if (rows.length) {
        rows[rows.length - 1].click();
        out.lastPicked = $('#d-name').textContent;
        out.lastIndex = $('#d-index').textContent;
        out.detailOpen = $('#detail-panel').classList.contains('open');
        out.alt = $('#d-alt').textContent;
        out.vel = $('#d-vel').textContent;
      }
      if (globe.sats.length > 6000) {
        globe.cb.onPick(globe.sats[5947], 600, 400);
        out.cloudPick = $('#d-name').textContent;
        out.cloudIndex = $('#d-index').textContent;
        out.orbitVisible = globe.orbit.flow.visible;
      }
      out.timeline = $$('.tl-card').length;
      out.kpi = $$('.kpi').length;
      out.chainNodes = $$('.chain-node').length;
      out.passEvents = PASS.events.length;
      out.passRows = $$('.pass-row').length;
      out.ptRows = $$('.pt-row').length;
      out.sky = !!$('.sky-svg');
      out.passProgress = $('#pass-progress').textContent;
      setView('launches');
      out.launchMatch = $('#launch-match').textContent;
      out.launchCards = $$('.launch-card').length;
      out.launchKpis = $$('.launch-kpi').length;
      $('#launch-vehicle [data-v="FH"]').click();
      out.launchFH = $('#launch-match').textContent;
      $('#launch-vehicle [data-v="all"]').click();
      var firstCard = $('.launch-card');
      if (firstCard) {
        firstCard.click();
        out.launchDetail = $('.ld-title') ? $('.ld-title').textContent : null;
        closeFlight();
      }
      setView('versions');
      out.catActive = $('.tab.active') ? $('.tab.active').dataset.cat : null;
      out.subtabCount = $$('#subnav .subtab:not([hidden])').length;
      out.subtabActive = $('#subnav .subtab.active') ? $('#subnav .subtab.active').dataset.view : null;
      out.verCards = $$('#view-versions .ver-card').length;
      out.verNames = window.VersionsView ? window.VersionsView.names : null;
      if (window.VersionsView) {
        window.VersionsView.select(4, false);
        out.verSelected = window.VersionsView.activeName();
        out.verDetailName = $('#view-versions .ver-dname').textContent;
        out.verPoints = $$('#view-versions .ver-points li').length;
      }
      setView('architecture');
      out.archKpis = $$('#arch-kpis .arch-kpi').length;
      out.archShells = $$('#arch-shells .arch-bar').length;
      out.archAltitude = $$('#arch-altitude .arch-bar').length;
      out.archMap = !!$('#arch-map .arch-svg');
      var archBar = $('#arch-shells .arch-bar');
      if (archBar) { archBar.click(); out.archJump = state.view + ':' + state.filterKey; }
      setView('lab');
      if (window.LabView) window.LabView.init();
      out.labTabs = $$('#lab-tabs .lab-tab').length;
      out.labReuseKpis = $$('#lab-reuse-kpis .lab-kpi').length;
      out.labReuseBars = $$('#lab-reuse .lab-bar').length;
      out.labFlights = $$('#lab-flight-a option').length;
      out.labCompareCards = $$('#lab-compare-cards .lab-flight-card').length;
      out.labReelCards = $$('#lab-reel-grid .reel-card').length;
      if (window.LabView) {
        window.LabView.setTab('compare');
        out.labCompareActive = $('#lab-compare').classList.contains('active');
        window.LabView.setTab('reuse');
      }
      setView('cadence');
      if (window.CadenceView) window.CadenceView.init();
      out.cadTabs = $$('#cadence .ins-tab').length;
      out.cadCells = $$('#cadence #cal-grid .cal-cell:not(.empty)').length;
      out.cadYearBars = $$('#cadence #year-bars .lab-bar').length;
      out.cadTurnRows = $$('#cadence #turn-global .tr-row').length;
      setView('facilities');
      if (window.FacilitiesView) window.FacilitiesView.init();
      out.facTabs = $$('#facilities .ins-tab').length;
      out.facSites = $$('#facilities #site-grid .site-card').length;
      out.facTypes = $$('#facilities #type-grid .type-card').length;
      out.facHeavy = $$('#facilities #fh-grid .fh-card').length;
      setView('insights');
      if (window.InsightsView) window.InsightsView.init(state.sats);
      out.insTabs = $$('#insights .ins-tab').length;
      out.insGenerations = $$('#insights #gen-grid .gen-card').length;
      out.insFateCells = $$('#insights #fate-matrix .fate-cell').length;
      out.insElemBars = $$('#insights .ins-panel#insights-elements .lab-bar').length;
      out.insCompareCards = $$('#insights #compare-cards .mc-card').length;
      if (window.InsightsView) {
        window.InsightsView.setTab('compare');
        out.insCompareActive = $('#insights-compare').classList.contains('active');
        window.InsightsView.setTab('generation');
      }
      out.motionEnabled = !!(window.Motion && window.Motion.enabled());
      out.motionTargets = window.Motion ? window.Motion.count() : 0;
      setView('orbit');
    } catch (e) { out.error = String(e && e.stack || e); }
    var pre = document.createElement('pre');
    pre.id = 'selftest-result';
    pre.style.display = 'none';
    pre.textContent = JSON.stringify(out);
    document.body.appendChild(pre);
  }

  /* ============================ 启动 ============================ */

  function init() {
    document.body.classList.add('on-orbit');
    globe = new window.Globe($('#globe-host'), {
      onPick: function (s, x, y) { pickFeedback(x, y); selectSat(s, false); },
      onLabel: updateLabel,
      onHover: onHover
    });
    window.__orbitalGlobe = globe;
    globe.setOptions({ autorot: state.autorot });
    updateObsText();
    bind();
    renderProgress();
    renderAbout();

    scrollBoxes.intro = $('#intro-scroll');
    scrollBoxes.pass = $('#view-pass .pass-scroll');
    scrollBoxes.progress = $('#progress-scroll');
    scrollBoxes.launches = $('#launch-scroll');
    scrollBoxes.versions = $('#versions-scroll');
    scrollBoxes.about = $('#about-scroll');
    scrollBoxes.architecture = $('#architecture-scroll');
    scrollBoxes.lab = $('#lab-scroll');
    scrollBoxes.reel = $('#reel-scroll');
    scrollBoxes.cadence = $('#cadence-scroll');
    scrollBoxes.facilities = $('#facilities-scroll');
    scrollBoxes.insights = $('#insights-scroll');
    Object.keys(scrollBoxes).forEach(function (k) {
      var b = scrollBoxes[k];
      if (b) b.addEventListener('scroll', updateScrollProgress, { passive: true });
    });
    moveIndicator();
    syncSubnav(state.view);
    globe.start(onFrame);
    updateStatus();
    renderChain();
    loadData(false);

    var params = new URLSearchParams(location.search);
    var v = params.get('view');
    if (v === 'intro' || v === 'progress' || v === 'pass' || v === 'launches' || v === 'versions' || v === 'about' || v === 'architecture' || v === 'lab' || v === 'reel' || v === 'cadence' || v === 'facilities' || v === 'insights') setView(v);
    viewFocusReady = true;
    if (params.get('panel')) setMobilePanel(params.get('panel'));
    if (params.get('chain') === '1') toggleChain(true);
    var satId = params.get('sat');
    if (satId) setTimeout(function () { var t = state.byId[satId]; if (t) selectSat(t, true, true); }, 900);
    var flight = parseInt(params.get('flight'), 10);
    if (flight > 0) setTimeout(function () { openFlight(flight); }, 400);
    if (params.get('selftest') === '1') setTimeout(selfTest, 10000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
