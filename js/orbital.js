/* ORBITAL — 轨道力学与坐标变换
   两体开普勒传播 + J2 长期摄动（升交点赤经、近地点幅角）
   所有长度单位为 km，时间单位为 s（对外接口使用 Unix 毫秒）。 */
(function (global) {
  'use strict';

  var MU = 398600.4418;      // 地球引力常数 km^3/s^2
  var RE = 6371.0088;        // 地球平均半径 km
  var J2 = 1.08262668e-3;
  var TAU = Math.PI * 2;
  var DEG = Math.PI / 180;
  var DAY_MS = 86400000;

  function julian(ms) { return ms / DAY_MS + 2440587.5; }

  /** 格林尼治平恒星时（弧度） */
  function gmst(ms) {
    var jd = julian(ms);
    var T = (jd - 2451545.0) / 36525;
    var g = 280.46061837 + 360.98564736629 * (jd - 2451545.0)
      + 0.000387933 * T * T - T * T * T / 38710000;
    g = ((g % 360) + 360) % 360;
    return g * DEG;
  }

  /** ECI → ECEF，绕 Z 轴旋转 -GMST */
  function eciToEcef(v, theta) {
    var c = Math.cos(theta), s = Math.sin(theta);
    return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c, v[2]];
  }

  /** ECEF → Three.js 场景坐标（Y 轴指向北极，经度 0° 位于 +X） */
  function ecefToScene(v, exag) {
    var r = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
    var alt = r - RE;
    var k = (RE + alt * exag) / (RE * r);
    return [v[0] * k, v[2] * k, -v[1] * k];
  }

  function surfaceScene(lat, lon, radius) {
    var cl = Math.cos(lat);
    var x = cl * Math.cos(lon), y = cl * Math.sin(lon), z = Math.sin(lat);
    return [x * radius, z * radius, -y * radius];
  }

  /** 简化太阳视位置 → ECEF 单位向量，用于真实昼夜分界线 */
  function sunDirection(ms) {
    var n = julian(ms) - 2451545.0;
    var L = (280.460 + 0.9856474 * n) * DEG;
    var g = (357.528 + 0.9856003 * n) * DEG;
    var lam = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG;
    var eps = (23.439 - 0.0000004 * n) * DEG;
    return eciToEcef([
      Math.cos(lam),
      Math.cos(eps) * Math.sin(lam),
      Math.sin(eps) * Math.sin(lam)
    ], gmst(ms));
  }

  function norm(a) { a = a % TAU; return a < 0 ? a + TAU : a; }

  function parseEpoch(s) {
    if (typeof s === 'number') return s;
    var t = String(s || '').trim();
    var m = t.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/);
    var ms = Date.parse((m ? m[1] : t.slice(0, 19)) + 'Z');
    return isNaN(ms) ? Date.now() : ms;
  }

  /** 由 CelesTrak GP 字段构造卫星记录 */
  function makeSatellite(raw) {
    var mm = +raw.MEAN_MOTION;
    if (!(mm > 0 && isFinite(mm))) return null;
    var n = mm * TAU / 86400;                    // rad/s
    var a = Math.cbrt(MU / (n * n));             // km
    var e = +raw.ECCENTRICITY || 0;
    var inc = (+raw.INCLINATION || 0) * DEG;
    var p = a * (1 - e * e);
    var ratio = RE / p;
    var common = 1.5 * J2 * ratio * ratio * n;
    var ci = Math.cos(inc);
    return {
      name: String(raw.OBJECT_NAME || 'STARLINK').trim(),
      id: String(raw.NORAD_CAT_ID || ''),
      epochMs: parseEpoch(raw.EPOCH),
      n: n,
      a: a,
      e: e,
      inc: inc,
      incDeg: inc / DEG,
      raan: (+raw.RA_OF_ASC_NODE || 0) * DEG,
      argp: (+raw.ARG_OF_PERICENTER || 0) * DEG,
      M0: (+raw.MEAN_ANOMALY || 0) * DEG,
      raanDot: -common * ci,
      argpDot: 0.5 * common * (5 * ci * ci - 1),
      bstar: +raw.BSTAR || 0,
      periodMin: TAU / n / 60,
      meanMotion: mm,
      color: shellColor(inc / DEG)
    };
  }

  function shellColor(deg) {
    if (deg >= 90) return [0.56, 0.94, 0.71];
    if (deg >= 60) return [1.00, 0.70, 0.48];
    if (deg >= 48) return [0.40, 0.91, 0.98];
    if (deg >= 35) return [0.65, 0.61, 0.98];
    return [0.42, 0.66, 1.00];
  }

  function shellName(deg) {
    if (deg >= 90) return '极轨壳层';
    if (deg >= 60) return '70° 高纬壳层';
    if (deg >= 48) return '53° 主壳层';
    if (deg >= 35) return '43° 中纬壳层';
    return '其他倾角';
  }

  function solveKepler(M, e) {
    // 星链轨道近圆（e < 0.001），初值已足够接近，4 次迭代内必然收敛到 1e-12
    var E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
    for (var k = 0; k < 4; k++) {
      var d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= d;
      if (Math.abs(d) < 1e-12) break;
    }
    return E;
  }

  /** 给定历元的轨道平面旋转矩阵元素 */
  function plane(sat, t) {
    var O = sat.raan + sat.raanDot * t;
    var w = sat.argp + sat.argpDot * t;
    var cO = Math.cos(O), sO = Math.sin(O), cw = Math.cos(w), sw = Math.sin(w);
    var ci = Math.cos(sat.inc), si = Math.sin(sat.inc);
    return {
      r11: cO * cw - sO * sw * ci, r12: -cO * sw - sO * cw * ci,
      r21: sO * cw + cO * sw * ci, r22: -sO * sw + cO * cw * ci,
      r31: sw * si, r32: cw * si
    };
  }

  function eciFromMean(sat, M, P) {
    var e = sat.e, E = solveKepler(M, e);
    var xo = sat.a * (Math.cos(E) - e);
    var yo = sat.a * Math.sqrt(1 - e * e) * Math.sin(E);
    return {
      v: [P.r11 * xo + P.r12 * yo, P.r21 * xo + P.r22 * yo, P.r31 * xo + P.r32 * yo],
      r: sat.a * (1 - e * Math.cos(E)),
      nu: Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e),
      E: E
    };
  }

  /** 计算某时刻完整状态 */
  function stateAt(sat, ms) {
    var t = (ms - sat.epochMs) / 1000;
    var M = norm(sat.M0 + sat.n * t);
    var P = plane(sat, t);
    var o = eciFromMean(sat, M, P);
    var ecef = eciToEcef(o.v, gmst(ms));
    var r = Math.sqrt(ecef[0] * ecef[0] + ecef[1] * ecef[1] + ecef[2] * ecef[2]);
    return {
      eci: o.v,
      ecef: ecef,
      r: r,
      alt: r - RE,
      speed: Math.sqrt(Math.max(0, MU * (2 / r - 1 / sat.a))),
      lat: Math.asin(Math.max(-1, Math.min(1, ecef[2] / r))) / DEG,
      lon: Math.atan2(ecef[1], ecef[0]) / DEG,
      nu: o.nu,
      M: M
    };
  }

  /** 完整一圈轨道（惯性轨道面在当前时刻投影到地固坐标系） */
  function orbitPath(sat, ms, exag, samples) {
    samples = samples || 180;
    var out = new Float32Array((samples + 1) * 3);
    var t = (ms - sat.epochMs) / 1000;
    var P = plane(sat, t);
    var theta = gmst(ms);
    for (var k = 0; k <= samples; k++) {
      var M = k / samples * TAU;
      var o = eciFromMean(sat, M, P);
      var s = ecefToScene(eciToEcef(o.v, theta), exag);
      out[k * 3] = s[0]; out[k * 3 + 1] = s[1]; out[k * 3 + 2] = s[2];
    }
    return out;
  }

  /** 亚卫星点地面轨迹（默认前后各 45 分钟） */
  function groundTrack(sat, ms, spanMin, samples) {
    spanMin = spanMin || 90;
    samples = samples || 200;
    var out = new Float32Array((samples + 1) * 3);
    for (var k = 0; k <= samples; k++) {
      var at = ms + (k / samples - 0.5) * spanMin * 60000;
      var st = stateAt(sat, at);
      var s = surfaceScene(st.lat * DEG, st.lon * DEG, 1.007);
      out[k * 3] = s[0]; out[k * 3 + 1] = s[1]; out[k * 3 + 2] = s[2];
    }
    return out;
  }

  /**
   * 批量写入点云坐标（无临时数组、GMST 只计算一次），支持分批调用以摊平帧开销。
   * 万级目标下比逐颗 stateAt 快 3 倍以上，且数值与 stateAt 完全一致。
   */
  function fillPositions(sats, ms, exag, out, from, to) {
    var theta = gmst(ms), c = Math.cos(theta), s = Math.sin(theta);
    var end = Math.min(to, sats.length);
    for (var i = from; i < end; i++) {
      var sat = sats[i];
      var t = (ms - sat.epochMs) / 1000;
      var M = norm(sat.M0 + sat.n * t);
      var P = plane(sat, t);
      var e = sat.e, E = solveKepler(M, e);
      var xo = sat.a * (Math.cos(E) - e);
      var yo = sat.a * Math.sqrt(1 - e * e) * Math.sin(E);
      var vx = P.r11 * xo + P.r12 * yo;
      var vy = P.r21 * xo + P.r22 * yo;
      var vz = P.r31 * xo + P.r32 * yo;
      var ex = vx * c + vy * s;
      var ey = -vx * s + vy * c;
      var r = Math.sqrt(ex * ex + ey * ey + vz * vz) || 1;
      var k = (RE + (r - RE) * exag) / (RE * r);
      out[i * 3] = ex * k;
      out[i * 3 + 1] = vz * k;
      out[i * 3 + 2] = -ey * k;
    }
  }

  /* -------------------- 地面观测几何（过境预报） -------------------- */

  /** 观测站 ECEF 位置与 ENU 基向量 */
  function observer(latDeg, lonDeg) {
    var la = latDeg * DEG, lo = lonDeg * DEG;
    var cl = Math.cos(la), sl = Math.sin(la), co = Math.cos(lo), so = Math.sin(lo);
    return {
      latDeg: latDeg, lonDeg: lonDeg,
      obs: [RE * cl * co, RE * cl * so, RE * sl],
      east: [-so, co, 0],
      north: [-sl * co, -sl * so, cl],
      up: [cl * co, cl * so, sl]
    };
  }

  /** 太阳高度角（度）：正值白天、负值夜间 */
  function sunAltitude(ms, ob) {
    var s = sunDirection(ms);
    var v = s[0] * ob.up[0] + s[1] * ob.up[1] + s[2] * ob.up[2];
    return Math.asin(Math.max(-1, Math.min(1, v))) / DEG;
  }

  /**
   * 单颗卫星相对观测站的视线几何，结果写入复用的 out 对象，内部零数组分配。
   * out: { el 仰角(度), az 方位角(度, 北起顺时针), range 斜距(km), x/y/z ECEF }
   */
  function lookAt(sat, ms, ob, out) {
    var t = (ms - sat.epochMs) / 1000;
    var M = norm(sat.M0 + sat.n * t);
    var P = plane(sat, t);
    var e = sat.e, E = solveKepler(M, e);
    var xo = sat.a * (Math.cos(E) - e);
    var yo = sat.a * Math.sqrt(1 - e * e) * Math.sin(E);
    var vx = P.r11 * xo + P.r12 * yo;
    var vy = P.r21 * xo + P.r22 * yo;
    var vz = P.r31 * xo + P.r32 * yo;
    var th = gmst(ms), c = Math.cos(th), s = Math.sin(th);
    var ex = vx * c + vy * s, ey = -vx * s + vy * c, ez = vz;
    var dx = ex - ob.obs[0], dy = ey - ob.obs[1], dz = ez - ob.obs[2];
    var Ee = dx * ob.east[0] + dy * ob.east[1] + dz * ob.east[2];
    var Nn = dx * ob.north[0] + dy * ob.north[1] + dz * ob.north[2];
    var Uu = dx * ob.up[0] + dy * ob.up[1] + dz * ob.up[2];
    out.el = Math.atan2(Uu, Math.sqrt(Ee * Ee + Nn * Nn)) / DEG;
    out.az = (Math.atan2(Ee, Nn) / DEG + 360) % 360;
    out.range = Math.sqrt(dx * dx + dy * dy + dz * dz);
    out.x = ex; out.y = ey; out.z = ez;
    return out;
  }

  /** 卫星是否处于阳光照射区（圆柱地影近似） */
  function isLit(out, sunVec) {
    var proj = out.x * sunVec[0] + out.y * sunVec[1] + out.z * sunVec[2];
    if (proj > 0) return true;
    var r2 = out.x * out.x + out.y * out.y + out.z * out.z;
    return (r2 - proj * proj) > RE * RE;
  }

  global.Orbital = {
    observer: observer, sunAltitude: sunAltitude, lookAt: lookAt, isLit: isLit,
    MU: MU, RE: RE, DEG: DEG, TAU: TAU, fillPositions: fillPositions,
    gmst: gmst, eciToEcef: eciToEcef, ecefToScene: ecefToScene,
    surfaceScene: surfaceScene, sunDirection: sunDirection,
    makeSatellite: makeSatellite, shellColor: shellColor, shellName: shellName,
    stateAt: stateAt, orbitPath: orbitPath, groundTrack: groundTrack,
    parseEpoch: parseEpoch
  };
})(window);
