/* ORBITAL — 数据层：CelesTrak SupGP 新接口 + Satvisor 静态镜像 + 同源全量快照 + SpaceX 项目进展
 *
 * 数据链路：
 *   在线首选 → CelesTrak sup-gp.php?FILE=starlink&FORMAT=JSON（CORS *，每 2 小时更新）
 *              本文件将 JSON 字段解析为与 TLE 完全一致的紧凑行 → 全量轨道根数
 *   在线兜底 → satvisorcom/satvisor-data（GitHub Actions 每 2 小时同步）
 *              → cdn.jsdelivr.net / raw.githubusercontent.com（CORS *）→ 标准 TLE
 *   基线     → assets/starlink-data.js —— 同源全量快照，随站点发布，任何网络条件下均可用。
 *   运行策略：首屏立即载入同源快照，后台核对在线源；有更新则替换，失败则保留快照并如实标注。
 *   数量口径：records.length 即"源数据实际记录数" = 渲染数 = 列表总数，不做抽样。
 *
 *   说明：gp.php?GROUP=starlink 已迁移为 sup-gp.php?FILE=starlink&FORMAT=JSON。
 *         仅请求地址及新参数发生变化；解析后的行格式、统计口径、轨道计算与展示均保持不变。
 */
(function (global) {
  'use strict';

  var fmtNum = function (n) { return Number(n).toLocaleString('en-US'); };

  /* 在线源：首选 CelesTrak SupGP 新接口（gp.php?GROUP=starlink 的替代），随后静态镜像兜底 */
  var MIRRORS = [
    {
      id: 'supgp', label: 'CelesTrak SupGP', timeout: 14000, format: 'json',
      url: 'https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=JSON'
    },
    {
      id: 'jsdelivr', label: 'jsDelivr CDN 镜像', timeout: 11000, format: 'tle',
      url: 'https://cdn.jsdelivr.net/gh/satvisorcom/satvisor-data@master/celestrak/tle/starlink.tle'
    },
    {
      id: 'github', label: 'GitHub Raw 镜像', timeout: 9000, format: 'tle',
      url: 'https://raw.githubusercontent.com/satvisorcom/satvisor-data/master/celestrak/tle/starlink.tle'
    }
  ];
  var SUPGP_URL = 'https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=JSON';
  var MANIFEST_URL = 'https://cdn.jsdelivr.net/gh/satvisorcom/satvisor-data@master/manifest.json';
  var UPSTREAM = SUPGP_URL;

  var FIELDS = ['OBJECT_NAME', 'NORAD_CAT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY',
    'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'BSTAR'];
  var ROW = ['name', 'id', 'epochMs', 'mm', 'ecc', 'inc', 'raan', 'argp', 'M0', 'bstar'];

  function num(v, d) { var x = parseFloat(v); return isFinite(x) ? x : (d || 0); }

  /** TLE 指数记法：' 13139-2' → 0.0013139 */
  function expField(s) {
    s = String(s || '').trim();
    if (s.length < 7) return 0;
    var sign = s.charAt(0), mant = s.slice(1, 6), exp = parseInt(s.slice(6, 8), 10);
    var v = parseFloat(sign + '0.' + mant);
    return (isFinite(v) && isFinite(exp)) ? v * Math.pow(10, exp) : 0;
  }

  /** TLE line1 历元（2 位年份 + 年积日）→ Unix 毫秒 */
  function tleEpochMs(l1) {
    var yy = parseInt(l1.slice(18, 20), 10), doy = parseFloat(l1.slice(20, 32));
    if (!isFinite(yy) || !isFinite(doy)) return Date.now();
    return Date.UTC(yy >= 57 ? 1900 + yy : 2000 + yy, 0, 1) + (doy - 1) * 86400000;
  }

  /** 解析标准 3 行 / 2 行 TLE，输出与同源快照完全一致的紧凑行格式 */
  function parseTLE(text) {
    var lines = String(text).replace(/\r/g, '').split('\n');
    var rows = [], i = 0;
    while (i < lines.length) {
      var name = lines[i].trim(), l1 = lines[i + 1] || '', l2 = lines[i + 2] || '';
      if (l1.slice(0, 2) === '1 ' && l2.slice(0, 2) === '2 ') {
        i += 3;
      } else if (name.slice(0, 2) === '1 ' && l1.slice(0, 2) === '2 ') {
        l2 = l1; l1 = name; name = 'STARLINK-' + name.slice(2, 7).trim();
        i += 2;
      } else { i += 1; continue; }
      if (l1.length < 62 || l2.length < 62) continue;
      var mm = num(l2.slice(52, 63));
      if (!(mm > 0)) continue;
      rows.push([
        name, l1.slice(2, 7).trim(), tleEpochMs(l1), mm,
        num('0.' + l2.slice(26, 33).trim()),
        num(l2.slice(8, 16)), num(l2.slice(17, 25)),
        num(l2.slice(34, 42)), num(l2.slice(43, 51)),
        expField(l1.slice(53, 61))
      ]);
    }
    return rows;
  }

  /**
   * CelesTrak SupGP JSON → 与 parseTLE 完全一致的紧凑行格式。
   * gp.php?GROUP=starlink 迁移为 sup-gp.php?FILE=starlink&FORMAT=JSON 后，
   * 字段一一对应，仅解析入口不同；输出行格式、统计口径与后续计算完全不变。
   */
  function parseSupGP(json) {
    var list = Array.isArray(json) ? json
      : (json && Array.isArray(json.data) ? json.data : []);
    var rows = [], i, o, epochMs;
    for (i = 0; i < list.length; i++) {
      o = list[i];
      if (!o || !o.OBJECT_NAME || o.NORAD_CAT_ID === undefined) continue;
      var mm = num(o.MEAN_MOTION, 0);
      if (!(mm > 0)) continue;
      epochMs = Date.parse(o.EPOCH);
      if (!isFinite(epochMs)) epochMs = Date.now();
      rows.push([
        String(o.OBJECT_NAME), String(o.NORAD_CAT_ID), epochMs, mm,
        num(o.ECCENTRICITY, 0), num(o.INCLINATION, 0), num(o.RA_OF_ASC_NODE, 0),
        num(o.ARG_OF_PERICENTER, 0), num(o.MEAN_ANOMALY, 0), num(o.BSTAR, 0)
      ]);
    }
    return rows;
  }

  /** 紧凑行 → Orbital.makeSatellite 所需的 GP 字段对象 */
  function decode(rows) {
    var out = new Array(rows.length);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], o = {};
      for (var j = 0; j < FIELDS.length; j++) o[FIELDS[j]] = r[j];
      out[i] = o;
    }
    return out;
  }

  function latestEpoch(rows) {
    var m = 0;
    for (var i = 0; i < rows.length; i++) if (rows[i][2] > m) m = rows[i][2];
    return m || Date.now();
  }

  function snapshot() {
    var s = global.STARLINK_DATA;
    if (!s || !Array.isArray(s.rows) || !s.rows.length) return null;
    return {
      rows: s.rows, count: s.rows.length,
      capturedAt: s.capturedAt || s.generatedAt || null,
      capturedMs: Date.parse(s.capturedAt || s.generatedAt || '') || Date.now(),
      sourceLabel: '同源全量快照 · ' + String(s.capturedAt || '').slice(0, 10),
      generatedAt: s.generatedAt || null,
      upstream: s.upstream || UPSTREAM,
      counted: s.count
    };
  }

  /** 拉取在线源并按 format 解析为紧凑行；返回 {rows, bytes} */
  function fetchRows(mirror, force) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, mirror.timeout);
    /* SupGP 接口每 2 小时更新且按 FILE 限流，加随机参数无益且可能触发重复下载 */
    var bust = force && mirror.id !== 'supgp';
    var u = bust ? mirror.url + (mirror.url.indexOf('?') >= 0 ? '&' : '?') + 'r=' + Date.now() : mirror.url;
    var opts = { cache: bust ? 'no-store' : 'default' };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(u, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (txt) {
      var rows = mirror.format === 'json' ? parseSupGP(JSON.parse(txt)) : parseTLE(txt);
      return { rows: rows, bytes: txt.length };
    });
  }

  function makeMeta(rows, source, label, fetchedAt, extra) {
    var m = {
      records: decode(rows),
      total: rows.length,
      shown: rows.length,          // 不做抽样：全部目标都渲染、都可点击
      source: source,
      sourceLabel: label,
      epoch: latestEpoch(rows),
      fetchedAt: fetchedAt,
      warning: null,
      error: null,
      attempts: [],
      chain: [],
      syncing: false,
      upstream: UPSTREAM,
      snapshotAt: null,
      snapshotCount: 0
    };
    if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) m[k] = extra[k];
    return m;
  }

  /** 并行核对所有镜像；返回首个成功结果 + 每条链路的明确状态 */
  function runSync(force) {
    var tasks = MIRRORS.map(function (m) {
      return fetchRows(m, force).then(function (res) {
        if (res.rows.length < 1000) throw new Error('有效记录过少（' + res.rows.length + ' 条）');
        return { mirror: m, rows: res.rows, bytes: res.bytes };
      });
    });
    var settled = typeof Promise.allSettled === 'function'
      ? Promise.allSettled(tasks)
      : Promise.all(tasks.map(function (p) {
        return p.then(function (v) { return { status: 'fulfilled', value: v }; },
          function (e) { return { status: 'rejected', reason: e }; });
      }));
    return settled.then(function (results) {
      var chain = [], win = null;
      for (var i = 0; i < results.length; i++) {
        var r = results[i], m = MIRRORS[i];
        if (r.status === 'fulfilled') {
          chain.push({
            label: m.label, status: 'ok',
            detail: fmtNum(r.value.rows.length) + ' 条根数 · ' + Math.round(r.value.bytes / 1024) + ' KB'
          });
          if (!win) win = r.value;
        } else {
          var e = r.reason || {};
          var msg = e.name === 'AbortError' ? '请求超时' : (e.message || '连接失败');
          chain.push({ label: m.label, status: 'fail', detail: msg });
        }
      }
      return { win: win, chain: chain };
    });
  }

  /** 镜像成功时构造替换数据；镜像与快照一致时标记"已核对"而不制造虚假更新时间 */
  function buildSyncMeta(res, base) {
    if (!res.win) return null;
    var rows = res.win.rows;
    var same = base && latestEpoch(rows) <= latestEpoch(base.rows) && rows.length === base.rows.length;
    if (same) {
      return makeMeta(base.rows, 'snapshot', base.sourceLabel + ' · 镜像已核对', base.capturedMs, {
        verified: true, snapshotAt: base.capturedAt, snapshotCount: base.count,
        generatedAt: base.generatedAt
      });
    }
    return makeMeta(rows, 'mirror', res.win.mirror.label + ' · ' + fmtNum(rows.length) + ' 条根数', Date.now(), {
      verified: true, snapshotAt: base ? base.capturedAt : null,
      snapshotCount: base ? base.count : 0
    });
  }

  function baseChain(base) {
    return [{
      label: '同源全量快照（基线）', status: base ? 'ok' : 'fail',
      detail: base ? fmtNum(base.count) + ' 条 · ' + String(base.capturedAt || '').slice(0, 16).replace('T', ' ') + ' UTC'
        : '未找到 assets/starlink-data.js'
    }];
  }

  /**
   * 首屏载入：立即返回同源全量快照（零网络等待），随后在后台核对镜像，
   * 有更新或链路结果时通过 opts.onUpdate(meta, chain) 推送。
   */
  function load(onStage, opts) {
    var stage = onStage || function () { };
    opts = opts || {};
    var onUpdate = opts.onUpdate || function () { };
    var base = snapshot();
    var chain = baseChain(base).concat(MIRRORS.map(function (m) {
      return { label: m.label, status: 'syncing', detail: '正在核对上游更新…' };
    }));

    if (!base) {
      stage('同源快照不可用，正在连接在线数据源…', 34);
      return runSync(true).then(function (res) {
        var full = baseChain(null).concat(res.chain);
        if (res.win) {
          stage('解析在线根数并构建三维星座…', 88);
          var m = makeMeta(res.win.rows, 'mirror', res.win.mirror.label, Date.now(), { chain: full, verified: true });
          return m;
        }
        return makeMeta([], 'none', '无可用数据', Date.now(), {
          chain: full,
          error: '轨道数据加载失败：同源快照与所有在线数据源均不可用，请检查网络后重试。',
          attempts: ['同源快照缺失', '镜像同步失败']
        });
      });
    }

    stage('载入 ' + fmtNum(base.count) + ' 条真实轨道根数…', 76);
    var meta = makeMeta(base.rows, 'snapshot', base.sourceLabel, base.capturedMs, {
      chain: chain, syncing: true, snapshotAt: base.capturedAt,
      snapshotCount: base.count, generatedAt: base.generatedAt
    });

    runSync(false).then(function (res) {
      var full = baseChain(base).concat(res.chain);
      var m = buildSyncMeta(res, base);
      if (m) m.chain = full;
      onUpdate(m, full);
    }).catch(function (e) {
      onUpdate(null, baseChain(base).concat(MIRRORS.map(function (m2) {
        return { label: m2.label, status: 'fail', detail: (e && e.message) || '同步异常' };
      })));
    });

    return Promise.resolve(meta);
  }

  /** 手动同步：强制绕过缓存，等待所有链路结果后返回可替换的数据 */
  function sync(opts) {
    opts = opts || {};
    var base = snapshot();
    return runSync(true).then(function (res) {
      var full = baseChain(base).concat(res.chain);
      var m = buildSyncMeta(res, base);
      if (!m) {
        m = makeMeta(base ? base.rows : [], base ? 'snapshot' : 'none',
          base ? base.sourceLabel : '无可用数据', base ? base.capturedMs : Date.now(), {
            chain: full, snapshotAt: base ? base.capturedAt : null,
            snapshotCount: base ? base.count : 0,
            warning: base ? '在线数据源均未响应，已保留同源全量快照（' + String(base.capturedAt || '').slice(0, 10) + '），轨道数据未改变。'
              : '镜像同步失败且无同源快照可用。',
            error: base ? null : '轨道数据同步失败：镜像与同源快照均不可用，请检查网络后重试。'
          });
      } else {
        m.chain = full;
      }
      return m;
    });
  }

  /* ------------------------------------------------------------------ *
   *  SpaceX / Starship 项目进展快照（数据截至 2026-11-15，公开资料整理）
   * ------------------------------------------------------------------ */

  var PROFILES = {
    early: [[0, 0], [.06, .24], [.13, .58], [.24, .87], [.36, 1], [.5, .97], [.64, .85], [.8, .52], [.92, .16], [1, 0]],
    ballistic: [[0, 0], [.05, .2], [.11, .52], [.19, .83], [.28, 1], [.42, .99], [.58, .96], [.74, .84], [.86, .55], [.94, .16], [1, 0]],
    v3: [[0, 0], [.04, .22], [.09, .58], [.15, .92], [.2, 1], [.45, 1], [.68, .98], [.82, .86], [.92, .44], [1, 0]],
    orbital: [[0, 0], [.02, .28], [.05, .72], [.08, 1], [.3, 1], [.55, 1], [.78, 1], [.9, .99], [.96, .5], [1, 0]]
  };

  function F(o) { return o; }

  var FLIGHTS = [
    F({
      n: 1, date: '2023-04-20', time: '13:33 UTC', title: '第 1 次综合飞行测试', short: '星舰首次轨道级发射',
      version: 'Block 1', booster: 'B7', ship: 'S24', pad: 'OLP-1 · Starbase',
      payload: '无载荷', apogee: 39, orbit: '亚轨道弹道', duration: '约 4 分钟', orbits: 0,
      result: 'failure', resultLabel: '任务失利 · 飞行终止', boosterResult: '未能完成上升段', shipResult: '飞行终止系统启动',
      profile: 'early', shape: PROFILES.early,
      summary: '人类历史上推力最大的运载火箭首次升空。多台猛禽发动机在上升段失效，箭体失去姿态控制并翻滚，约 T+4 分钟触发飞行终止系统；发射台混凝土基座被尾焰严重破坏。',
      milestones: ['首次 33 台发动机全箭点火升空', '暴露发射台火焰导流系统缺陷'],
      phases: [
        ['T+00:00', '点火升空', 'B7 的 33 台猛禽发动机点火，箭体离台', 'ok'],
        ['T+00:55', 'Max-Q', '穿越最大动压区，多台发动机已失效', 'warn'],
        ['T+02:20', '热分离', '未按计划完成级间分离', 'fail'],
        ['T+03:20', '姿态失控', '箭体进入翻滚，液压/推力矢量控制异常', 'fail'],
        ['T+04:00', '飞行终止', 'FTS 启动，任务结束', 'fail']
      ],
      ref: 'https://en.wikipedia.org/wiki/SpaceX_Starship_integrated_flight_test_1'
    }),
    F({
      n: 2, date: '2023-11-18', time: '13:02 UTC', title: '第 2 次综合飞行测试', short: '首次成功热分离',
      version: 'Block 1', booster: 'B9', ship: 'S25', pad: 'OLP-1 · Starbase',
      payload: '无载荷', apogee: 149, orbit: '亚轨道弹道', duration: '约 8 分 30 秒', orbits: 0,
      result: 'partial', resultLabel: '部分达成 · 热分离成功', boosterResult: '回推点火后爆炸', shipResult: '接近 SECO 前失联',
      profile: 'early', shape: PROFILES.early,
      summary: '首次采用热分离方案，两级分离成功。助推器在回推点火后爆炸；飞船继续飞行至约 148 km，接近关机速度时因液氧排放引发起火而失联。发射台加装了水冷钢板与火焰偏转器。',
      milestones: ['首次验证热分离（Hot-staging）', '首次实现全箭 33 台发动机稳定工作至分离'],
      phases: [
        ['T+00:00', '点火升空', '33 台发动机全程正常工作', 'ok'],
        ['T+00:58', 'Max-Q', '顺利通过最大动压区', 'ok'],
        ['T+02:42', '热分离', '飞船 6 台发动机点火，两级成功分离', 'ok'],
        ['T+03:20', '助推器回推', '回推点火后发生爆炸', 'fail'],
        ['T+08:05', '飞船关机前', '接近目标速度，推进剂排放引发起火失联', 'fail'],
        ['T+08:30', '飞行终止', '飞船在加勒比海上空解体', 'fail']
      ],
      ref: 'https://en.wikipedia.org/wiki/SpaceX_Starship_integrated_flight_test_2'
    }),
    F({
      n: 3, date: '2024-03-14', time: '13:25 UTC', title: '第 3 次综合飞行测试', short: '首次进入太空并达到 SECO',
      version: 'Block 1', booster: 'B10', ship: 'S28', pad: 'OLP-1 · Starbase',
      payload: '载荷舱门与推进剂转移演示', apogee: 150, orbit: '亚轨道 · 跨大气层', duration: '约 50 分钟', orbits: 0,
      result: 'partial', resultLabel: '部分达成 · 首次入太空', boosterResult: '着陆点火异常，硬溅落', shipResult: '再入过程中失联',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '星舰首次达到预定关机速度并进入太空，完成载荷舱门开合与推进剂转移演示；取消了计划中的在轨发动机重点火。再入阶段姿态控制失效，飞船在印度洋上空解体。',
      milestones: ['首次达到轨道级速度（SECO）', '首次完成载荷舱门开合演示', '首次进行推进剂转移技术验证'],
      phases: [
        ['T+00:00', '点火升空', '33 台发动机点火', 'ok'],
        ['T+02:45', '热分离', '两级分离正常', 'ok'],
        ['T+08:35', 'SECO', '飞船达到预定速度并关机', 'ok'],
        ['T+11:00', '载荷舱演示', '舱门开合与推进剂转移演示', 'ok'],
        ['T+40:00', '在轨重点火', '因姿态不满足条件取消', 'skip'],
        ['T+49:00', '再入失联', '姿态控制不足，飞船解体', 'fail']
      ],
      ref: 'https://en.wikipedia.org/wiki/SpaceX_Starship_integrated_flight_test_3'
    }),
    F({
      n: 4, date: '2024-06-06', time: '12:50 UTC', title: '第 4 次综合飞行测试', short: '两级首次双双受控溅落',
      version: 'Block 1', booster: 'B11', ship: 'S29', pad: 'OLP-1 · Starbase',
      payload: '无载荷', apogee: 190, orbit: '亚轨道弹道', duration: '约 1 小时 6 分', orbits: 0,
      result: 'success', resultLabel: '主要目标全部达成', boosterResult: '墨西哥湾受控溅落', shipResult: '印度洋受控溅落',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '首次实现助推器与飞船分别完成着陆点火与翻转机动，并按预定落点软溅落。飞船襟翼在再入中被烧穿，但仍保持控制，为隔热瓦与飞控算法提供了关键数据。',
      milestones: ['首次两级均完成受控溅落', '首次完成飞船着陆翻转与着陆点火', '验证了襟翼受损下的姿态控制裕度'],
      phases: [
        ['T+00:00', '点火升空', '全箭正常上升，起飞后一台发动机提前关机', 'warn'],
        ['T+02:47', '热分离', '两级分离成功', 'ok'],
        ['T+03:20', '助推器回推', '完成回推并在墨西哥湾着陆点火', 'ok'],
        ['T+08:36', 'SECO', '飞船达到预定亚轨道速度', 'ok'],
        ['T+45:00', '再入大气层', '襟翼严重烧蚀但姿态可控', 'warn'],
        ['T+65:40', '着陆翻转与溅落', '印度洋预定海域精准软溅落', 'ok']
      ],
      ref: 'https://en.wikipedia.org/wiki/SpaceX_Starship_integrated_flight_test_4'
    }),
    F({
      n: 5, date: '2024-10-13', time: '12:25 UTC', title: '第 5 次综合飞行测试', short: '首次「筷子」捕获超重助推器',
      version: 'Block 1', booster: 'B12', ship: 'S30', pad: 'OLP-1 · Starbase',
      payload: '无载荷', apogee: 200, orbit: '亚轨道弹道', duration: '约 1 小时 6 分', orbits: 0,
      result: 'success', resultLabel: '历史性成功 · 首次塔架捕获', boosterResult: '发射塔机械臂成功捕获', shipResult: '印度洋精准软溅落',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '超重助推器 B12 在返回发射场后被「Mechazilla」两条机械臂在空中夹住，成为轨道级火箭一级回收的标志性突破；飞船同步完成再入与印度洋精准溅落。',
      milestones: ['世界首次发射塔机械臂捕获轨道级火箭助推器', '验证塔臂捕获的制导与控制链路'],
      phases: [
        ['T+00:00', '点火升空', '33 台发动机全功率上升', 'ok'],
        ['T+02:41', '热分离', '飞船 6 台发动机点火并分离', 'ok'],
        ['T+03:10', '助推器回推', '完成回推燃烧，返回发射场', 'ok'],
        ['T+06:50', '塔架捕获', 'B12 被机械臂成功夹住', 'ok'],
        ['T+08:28', 'SECO', '飞船进入亚轨道滑行', 'ok'],
        ['T+65:00', '再入与溅落', '印度洋预定落点软溅落', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-5'
    }),
    F({
      n: 6, date: '2024-11-19', time: '22:00 UTC', title: '第 6 次综合飞行测试', short: '首次太空发动机重点火',
      version: 'Block 1', booster: 'B13', ship: 'S31', pad: 'OLP-1 · Starbase',
      payload: '无载荷（含香蕉配重）', apogee: 190, orbit: '亚轨道弹道', duration: '约 1 小时 6 分', orbits: 0,
      result: 'success', resultLabel: '主要目标达成', boosterResult: '捕获中止，改墨西哥湾溅落', shipResult: '印度洋受控溅落',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '首次在太空成功重新点燃一台猛禽发动机，验证未来离轨与在轨机动能力。助推器塔架捕获因条件不满足主动取消，改为海上受控溅落；飞船完成再入与白天溅落。',
      milestones: ['首次在轨猛禽发动机重点火成功', '验证隔热瓦减配后的再入性能'],
      phases: [
        ['T+00:00', '点火升空', '全箭正常上升', 'ok'],
        ['T+02:40', '热分离', '两级分离成功', 'ok'],
        ['T+06:40', '助推器改道', '塔架捕获中止，转为海上溅落', 'warn'],
        ['T+08:30', 'SECO', '飞船达到预定速度', 'ok'],
        ['T+37:00', '在轨重点火', '单台猛禽发动机成功重新点火', 'ok'],
        ['T+65:00', '再入与溅落', '印度洋受控软溅落', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-6'
    }),
    F({
      n: 7, date: '2025-01-16', time: '22:37 UTC', title: '第 7 次综合飞行测试', short: 'Block 2 首飞 · 第二次助推器捕获',
      version: 'Block 2 / V2', booster: 'B14', ship: 'S33', pad: 'OLP-1 · Starbase',
      payload: '10 颗星链模拟载荷（未部署）', apogee: 146, orbit: '亚轨道弹道', duration: '约 8 分 30 秒', orbits: 0,
      result: 'partial', resultLabel: '助推器成功 · 飞船损失', boosterResult: '第二次塔架捕获成功', shipResult: '上升段起火解体',
      profile: 'early', shape: PROFILES.early,
      summary: '第二代飞船 S33 首飞。助推器 B14 再次被塔架捕获；飞船在上升段因海平面猛禽发动机硬件疲劳引发推进剂泄漏与机舱起火，失去遥测并触发飞行终止系统。',
      milestones: ['Block 2 飞船首次飞行', '第二次成功捕获超重助推器'],
      phases: [
        ['T+00:00', '点火升空', '33 台发动机点火', 'ok'],
        ['T+02:40', '热分离', '两级分离正常', 'ok'],
        ['T+06:50', '塔架捕获', 'B14 被机械臂成功夹住', 'ok'],
        ['T+07:40', '飞船异常', '发动机舱推进剂泄漏并起火', 'fail'],
        ['T+08:30', '飞行终止', '飞船在大西洋上空解体', 'fail']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-7'
    }),
    F({
      n: 8, date: '2025-03-06', time: '23:31 UTC', title: '第 8 次综合飞行测试', short: '第三次助推器捕获',
      version: 'Block 2 / V2', booster: 'B15', ship: 'S34', pad: 'OLP-1 · Starbase',
      payload: '8 颗星链模拟载荷（未部署）', apogee: 146, orbit: '亚轨道弹道', duration: '约 9 分钟', orbits: 0,
      result: 'partial', resultLabel: '助推器成功 · 飞船损失', boosterResult: '第三次塔架捕获成功', shipResult: '发动机失效并失控',
      profile: 'early', shape: PROFILES.early,
      summary: '助推器 B15 完成第三次塔架捕获。飞船在上升段末段多台发动机异常关机导致失控翻滚，载荷部署与在轨重点火均未执行，FAA 随后要求事故调查。',
      milestones: ['第三次成功捕获并回收超重助推器', '暴露 Block 2 上面级推进系统可靠性问题'],
      phases: [
        ['T+00:00', '点火升空', '全箭正常上升', 'ok'],
        ['T+02:42', '热分离', '两级分离正常', 'ok'],
        ['T+06:45', '塔架捕获', 'B15 被机械臂成功夹住', 'ok'],
        ['T+08:05', '发动机异常', '多台猛禽提前关机，飞船失控', 'fail'],
        ['T+09:00', '任务终止', '载荷部署与重点火取消', 'fail']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-8'
    }),
    F({
      n: 9, date: '2025-05-27', time: '23:36 UTC', title: '第 9 次综合飞行测试', short: '首次助推器复飞',
      version: 'Block 2 / V2', booster: 'B14-2（复用）', ship: 'S35', pad: 'OLP-1 · Starbase',
      payload: '8 颗星链模拟载荷（未部署）', apogee: 190, orbit: '亚轨道弹道', duration: '约 46 分钟', orbits: 0,
      result: 'failure', resultLabel: '任务失利', boosterResult: '高攻角再入试验中损失', shipResult: '燃料泄漏，再入解体',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '首次实现超重助推器复飞（29 台发动机为复用件）。飞船虽达到 SECO，但甲烷增压系统泄漏导致姿态失控，载荷舱门未能打开，最终在印度洋上空解体。',
      milestones: ['世界首次轨道级超重助推器复飞', '验证高攻角再入减速方案'],
      phases: [
        ['T+00:00', '点火升空', '复用助推器 B14-2 正常点火', 'ok'],
        ['T+02:40', '热分离', '两级分离成功', 'ok'],
        ['T+06:30', '助推器再入', '高攻角试验中于着陆点火阶段解体', 'fail'],
        ['T+08:30', 'SECO', '飞船达到预定速度', 'ok'],
        ['T+20:00', '载荷舱故障', '甲烷泄漏失控，舱门未能开启', 'fail'],
        ['T+46:00', '再入解体', '飞船在印度洋上空解体', 'fail']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-9'
    }),
    F({
      n: 10, date: '2025-08-26', time: '23:30 UTC', title: '第 10 次综合飞行测试', short: '全面完成飞行目标',
      version: 'Block 2 / V2', booster: 'B16', ship: 'S37', pad: 'OLP-1 · Starbase',
      payload: '8 颗星链模拟载荷', apogee: 192, orbit: '亚轨道弹道', duration: '约 1 小时 6 分', orbits: 0,
      result: 'success', resultLabel: '全部主要目标达成', boosterResult: '墨西哥湾受控溅落', shipResult: '印度洋精准软溅落',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '连续三次失利后首次全目标达成：成功部署 8 颗星链模拟器、完成在轨猛禽重点火、再入后尽管发动机段受损仍精准溅落至目标点 3 米范围内。',
      milestones: ['首次成功部署星链模拟载荷', '首次完成 Block 2 在轨重点火', '溅落精度达到米级'],
      phases: [
        ['T+00:00', '点火升空', '上升段一台发动机提前关机但不影响任务', 'warn'],
        ['T+02:40', '热分离', '两级分离成功', 'ok'],
        ['T+06:20', '助推器溅落', '模拟发动机失效后受控溅落', 'ok'],
        ['T+08:20', 'SECO', '飞船达到预定速度', 'ok'],
        ['T+18:00', '载荷部署', '8 颗星链模拟载荷全部释放', 'ok'],
        ['T+38:00', '在轨重点火', '单台猛禽发动机重启成功', 'ok'],
        ['T+66:00', '再入与溅落', '印度洋精准软溅落', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-10'
    }),
    F({
      n: 11, date: '2025-10-13', time: '23:23 UTC', title: '第 11 次综合飞行测试', short: 'Block 2 与 Pad 1 收官之作',
      version: 'Block 2 / V2', booster: 'B15-2（复用）', ship: 'S38', pad: 'OLP-1 · Starbase',
      payload: '8 颗星链模拟载荷', apogee: 196, orbit: '亚轨道弹道', duration: '约 1 小时 6 分', orbits: 0,
      result: 'success', resultLabel: '全部主要目标达成', boosterResult: '墨西哥湾受控溅落', shipResult: '印度洋精准软溅落',
      profile: 'ballistic', shape: PROFILES.ballistic,
      summary: '第二代星舰与改造前 1 号发射台的最后一飞。完成载荷部署、在轨重点火、隔热瓦极限测试与动态倾斜再入机动，飞船再入后状态明显优于第 10 飞，为 V3 架构定型提供数据。',
      milestones: ['Block 2 / V2 时代正式收官', '完成动态倾斜再入机动验证', '主动移除部分隔热瓦开展极限测试'],
      phases: [
        ['T+00:00', '点火升空', '24 台复用发动机参与飞行', 'ok'],
        ['T+02:45', '热分离', '两级分离成功', 'ok'],
        ['T+06:30', '助推器溅落', '验证 V3 着陆剖面后受控溅落', 'ok'],
        ['T+08:20', 'SECO', '飞船达到预定速度', 'ok'],
        ['T+18:00', '载荷部署', '8 颗星链模拟载荷释放', 'ok'],
        ['T+38:00', '在轨重点火', '单台猛禽重启成功', 'ok'],
        ['T+66:00', '再入与溅落', '襟翼压力测试后精准溅落', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-11'
    }),
    F({
      n: 12, date: '2026-05-22', time: '22:30 UTC', title: '第 12 次综合飞行测试', short: 'V3 / Block 3 首飞 · 2 号发射台启用',
      version: 'Block 3 / V3', booster: 'B19', ship: 'S39', pad: 'OLP-2 · Starbase',
      payload: '20 颗模拟器 + 2 颗改装星链 V3', apogee: 196, orbit: '亚轨道弹道', duration: '约 1 小时', orbits: 0,
      result: 'partial', resultLabel: '飞船目标达成 · 助推器损失', boosterResult: '硬溅落（FAA 立案调查）', shipResult: '印度洋受控溅落',
      profile: 'v3', shape: PROFILES.v3,
      summary: '第三代星舰与 Raptor 3 发动机首飞，同时启用新建的 2 号轨道发射台 OLP-2。飞船上升段损失一台真空版发动机仍达到预定轨迹并部署载荷；助推器回推点火失败、硬溅落，FAA 随后启动事故调查并于 7 月 13 日结案。',
      milestones: ['V3 / Block 3 构型首次飞行', 'Raptor 3 发动机首次飞行', 'OLP-2 二号发射台首次启用', '首次使用 2 颗真实星链 V3 采集隔热罩影像'],
      phases: [
        ['T+00:00', '点火升空', 'B19 的 33 台 Raptor 3 点火，OLP-2 首用', 'ok'],
        ['T+02:18', '热分离', 'S39 六台发动机点火并分离', 'ok'],
        ['T+03:10', '助推器回推', '仅部分发动机重启，提前终止燃烧', 'fail'],
        ['T+06:50', '助推器溅落', '着陆点火异常，高速撞击墨西哥湾', 'fail'],
        ['T+08:05', 'SECO', '损失一台真空发动机仍达到预定速度', 'warn'],
        ['T+17:00', '载荷部署', '20 颗模拟器 + 2 颗改装 V3 释放', 'ok'],
        ['T+38:00', '在轨重点火', '因发动机状态取消', 'skip'],
        ['T+65:00', '再入与溅落', '印度洋受控溅落', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-12'
    }),
    F({
      n: 13, date: '2026-07-24', time: '22:51 UTC', title: '第 13 次综合飞行测试', short: '首次部署 20 颗星链 V3 卫星',
      version: 'Block 3 / V3', booster: 'B20', ship: 'S40', pad: 'OLP-2 · Starbase',
      payload: '20 颗 Starlink V3', apogee: 196, orbit: '亚轨道弹道', duration: '约 1 小时 5 分', orbits: 0,
      result: 'success', resultLabel: '飞船全部目标达成', boosterResult: '硬溅落', shipResult: '首次完整溅落并保持完好',
      profile: 'v3', shape: PROFILES.v3,
      summary: '首次部署 20 颗真实的新一代星链 V3 卫星，全部建立射频与激光链路并回传遥测，随后按计划在约 20 分钟后受控再入烧毁。飞船完成在轨单台猛禽重点火、动态倾斜再入与三发动机着陆点火，首次在倾覆后保持完整。',
      milestones: ['首次部署新一代 Starlink V3 卫星', '首次完成 V3 飞船在轨重点火', '首次实现溅落后船体完整保留', '验证 V3 卫星激光链路与遥测'],
      phases: [
        ['T+00:00', '点火升空', 'B20 / S40 从 OLP-2 升空', 'ok'],
        ['T+02:21', '热分离', '六台发动机点火，两级分离', 'ok'],
        ['T+03:03', '助推器回推', '33 台发动机全推力回推，但提前终止', 'warn'],
        ['T+06:53', '助推器溅落', '部分发动机未点燃，硬溅落', 'fail'],
        ['T+08:05', 'SECO', '飞船达到预定速度', 'ok'],
        ['T+16:40', '载荷部署', '20 颗 Starlink V3 全部释放', 'ok'],
        ['T+38:58', '在轨重点火', '单台海平面猛禽重启成功', 'ok'],
        ['T+65:21', '着陆翻转与溅落', '印度洋软溅落，船体保持完整', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-13'
    }),
    F({
      n: 14, date: '2026-09-28', time: '12:48 UTC', title: '第 14 次综合飞行测试', short: '首次正式入轨与业务化载荷部署',
      version: 'Block 3 / V3', booster: 'B21', ship: 'S41', pad: 'OLP-2 · Starbase',
      payload: '26 颗业务化 Starlink V3（Group 31-1）', apogee: 275, orbit: '近地轨道 ~275 km', duration: '约 3 小时 8 分', orbits: 1,
      result: 'success', resultLabel: '首次入轨 · 载荷部署成功', boosterResult: '墨西哥湾受控溅落', shipResult: '北太平洋溅落后倾覆爆炸',
      profile: 'orbital', shape: PROFILES.orbital,
      summary: '星舰首次真正进入地球轨道并部署业务化载荷。上升段一台真空发动机提前关机，一度宣布不执行入轨；复核冗余后于 T+25 分钟以单台发动机完成入轨点火，26 颗 Starlink V3 全部进入运营轨道。任务提前结束，飞船在北太平洋溅落后倾覆爆炸。',
      milestones: ['星舰首次完成入轨点火', '首次部署 26 颗业务化 Starlink V3', '载荷质量约 44 吨，创星舰新高'],
      phases: [
        ['T+00:00', '点火升空', 'B21 / S41 从 OLP-2 升空', 'ok'],
        ['T+00:02:30', '热分离', '两级分离，一台发动机提前关机', 'warn'],
        ['T+00:07:00', '助推器溅落', '墨西哥湾受控溅落', 'ok'],
        ['T+00:25:00', '入轨点火', '单台猛禽完成轨道插入，~275 km', 'ok'],
        ['T+00:35:00', '载荷部署', '26 颗业务化 Starlink V3 全部释放', 'ok'],
        ['T+02:00:00', '提前离轨', '取消原定 6 圈 / 约 10 小时任务', 'warn'],
        ['T+03:08:00', '溅落', '北太平洋溅落后倾覆爆炸', 'warn']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-14'
    }),
    F({
      n: 15, date: '2026-11-13', time: '22:47 UTC', title: '第 15 次综合飞行测试', short: '首次飞船塔架捕获 · 全复用里程碑',
      version: 'Block 3 / V3', booster: 'B22', ship: 'S42「Don’t Panic」', pad: 'OLP-2 · Starbase',
      payload: '26 颗业务化 Starlink V3（Group 31-2）', apogee: 275, orbit: '近地轨道 ~275 km', duration: '22 小时 33 分', orbits: 14,
      result: 'success', resultLabel: '历史性突破 · 首次捕获飞船', boosterResult: '低燃料告警，捕获中止并在墨西哥湾自毁', shipResult: '发射塔机械臂成功捕获（世界首次）',
      profile: 'orbital', shape: PROFILES.orbital, featured: true,
      summary: '星舰项目迄今最长的一次任务：S42 在约 275 km 轨道绕地 14 圈、飞行 22 小时 33 分，部署 26 颗 Starlink V3（其中 3 颗搭载相机扫描隔热罩），随后离轨再入、穿越云层、点燃三台发动机完成着陆翻转，于 11 月 14 日 21:20 UTC 被发射塔机械臂捕获 —— 人类首次回收完成轨道任务的上面级。B22 因推进剂余量不足主动中止捕获，改道墨西哥湾并在触水前触发自毁。',
      milestones: ['世界首次由发射塔机械臂捕获星舰飞船', '首次完成 14 圈 / 逾 22 小时长时在轨任务', '部署 26 颗 Starlink V3，单星新增 1 Tbps 容量', '首次验证 V3 飞船完整返回发射场流程'],
      phases: [
        ['T+00:00', '点火升空', 'B22 + S42 从 OLP-2 升空，首次尝试双级捕获', 'ok'],
        ['T+00:02:30', '热分离', '分离后一台发动机未重启，回推以 32 台执行', 'warn'],
        ['T+00:06:30', '助推器中止', '低燃料告警触发自动中止，改道墨西哥湾自毁', 'fail'],
        ['T+00:26:00', '入轨点火', 'S42 进入约 275 km 近地轨道', 'ok'],
        ['T+00:35:00', '载荷部署开始', '3 颗卫星搭载相机用于扫描隔热罩', 'ok'],
        ['T+01:17:00', '部署完成', '26 颗 Starlink V3 全部释放并建立链路', 'ok'],
        ['T+21:36:00', '离轨点火', '单台猛禽点火约 10 秒，脱离轨道', 'ok'],
        ['T+22:20:00', '再入与翻转', '三台发动机点火完成着陆翻转', 'ok'],
        ['T+22:33:00', '塔架捕获', '机械臂成功夹住 S42，飞船隔热罩状态良好', 'ok']
      ],
      ref: 'https://www.spacex.com/launches/starship-flight-15'
    })
  ];

  var MILESTONES = [
    { date: '2026-11-14', title: '星舰首次实现飞船塔架捕获，全复用闭环接近完成', tag: '全复用', desc: '第 15 飞返回的 S42 被 Starbase 发射塔机械臂捕获，标志着上面级不再一次性消耗；同次任务助推器回收仍未成功，双级完全回收留待后续验证。' },
    { date: '2026-10', title: 'Starlink V3 开始规模化组网，单星容量达 1 Tbps', tag: '星链 V3', desc: '第 14、15 飞累计部署 52 颗业务化 V3 卫星；据 SpaceX 披露，每颗 V3 可为星座新增约 1 Tbps 容量，26 颗约等于 10 次 Falcon 9 的 V2 Mini 发射量。' },
    { date: '2026-07-13', title: 'FAA 结束第 12 飞助推器事故调查', tag: '监管', desc: 'SpaceX 完成由 FAA 主导的助推器损失调查并落实四项整改，为第 13 飞恢复飞行许可铺平道路。' },
    { date: '2026-05-23', title: 'Starbase 2 号轨道发射台 OLP-2 正式启用', tag: '基础设施', desc: '为 V3 架构新建的发射台配备更强火焰偏转器与水淹冷却系统，加注速度更快，面向高频次发射设计。' },
    { date: '2025-10-14', title: 'Block 2 / V2 时代收官，Pad 1 进入改造', tag: '迭代', desc: '第 11 飞后二代星舰正式退役，V3 组合体高度超过 124 m，Raptor 3 单台推力由约 230 t 提升至约 280 t。' },
    { date: '2024-10-13', title: '首次「筷子」捕获超重助推器', tag: '回收', desc: '第 5 飞首次由发射塔机械臂在空中夹住 B12，开启轨道级火箭一级复用新路径；此后累计完成 3 次捕获、2 次助推器复飞。' }
  ];

  var KPI = [
    { value: '15', unit: '次', label: '综合飞行测试', hint: '2023.04 — 2026.11' },
    { value: '2', unit: '次', label: '正式进入地球轨道', hint: '第 14 / 15 飞' },
    { value: '1', unit: '次', label: '飞船塔架捕获', hint: '2026.11.14 首次实现' },
    { value: '52', unit: '颗', label: '业务化 V3 卫星在轨', hint: '单星容量约 1 Tbps' }
  ];

  global.Data = {
    load: load,
    sync: sync,
    parseTLE: parseTLE,
    mirrors: MIRRORS,
    upstream: UPSTREAM,
    manifestUrl: MANIFEST_URL,
    rowFields: ROW,
    flights: FLIGHTS,
    milestones: MILESTONES,
    kpi: KPI,
    profiles: PROFILES
  };
})(window);
