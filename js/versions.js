/* STARLINK — 卫星版本视图：玻璃质感五代卡片 + 详情联动
 * 作用域严格限定在 #view-versions 内，不修改任何全局令牌。 */
(function () {
  'use strict';

  var root = document.getElementById('view-versions');
  if (!root) return;

  var VERSIONS = [
    {
      code: 'V3 · STARSHIP', short: 'V3', name: 'V3 星舰代', sub: 'STARSHIP GEN',
      accent: '#22e0ff', rgb: '34,224,255',
      role: '由星舰批量部署的高容量新一代平台',
      points: [
        '2026-09 Starship Flight 14 首次入轨部署 26 颗，Flight 15 再部署 26 颗',
        '更大的相控阵与天线口径，单星容量较 V2 Mini 大幅提升',
        '集成 Direct to Cell 能力——这是载荷变体，不是独立代际',
        '仅星舰可发射，目前处于早期部署与升轨阶段'
      ],
      status: '早期部署 / 升轨中',
      scenes: ['星舰部署', '高容量骨干', '手机直连能力']
    },
    {
      code: 'V2 MINI OPT', short: 'V2m+', name: 'V2 Mini 优化型', sub: 'OPTIMIZED',
      accent: '#8b6cff', rgb: '139,108,255',
      role: 'V2 Mini 平台的容量优化批次',
      points: [
        '2025 年起批次，提升单次发射可交付容量',
        '仍属 V2 Mini 家族，不是全尺寸 V2，也不是独立代际',
        '保持猎鹰 9 号发射与激光星间链路',
        '与早期 V2 Mini 共同构成当前部署主力'
      ],
      status: '主力批次',
      scenes: ['容量优化', '宽带主力', '全球覆盖']
    },
    {
      code: 'V2 · MINI', short: 'V2m', name: 'V2 mini', sub: 'MINI',
      accent: '#4d9dff', rgb: '77,157,255',
      role: '猎鹰 9 号可发射的第二代主力',
      points: [
        '针对猎鹰 9 号整流罩优化的 Gen2 版本，约 800 kg',
        '配备激光星间链路，推进系统由氪改为氩',
        '单星容量约为 V1.5 的数倍，2023 年起大规模部署',
        '搭载 Direct to Cell 载荷的卫星仍归 V2 Mini，不算独立代际'
      ],
      status: '大规模部署中',
      scenes: ['宽带主力', '全球覆盖', '星间组网']
    },
    {
      code: 'V1.5', short: 'V1.5', name: 'V1.5', sub: 'LASER LINK',
      accent: '#2ad6a0', rgb: '42,214,160',
      role: '首次引入激光星间链路的改进型',
      points: [
        '在 V1.0 基础上增加星间激光链路',
        '数据可经太空中继，减少地面站依赖',
        '支撑跨洋与极地等偏远区域覆盖'
      ],
      status: '已部署 · 逐步退役',
      scenes: ['星间组网', '跨洋覆盖']
    },
    {
      code: 'V1.0', short: 'V1.0', name: 'V1.0', sub: 'FIRST GEN',
      accent: '#ff9e5e', rgb: '255,158,94',
      role: '奠定星座的第一代量产卫星',
      points: [
        '星链首批规模化量产型号',
        '以 Ku / Ka 频段提供宽带服务',
        '依赖地面站，无星间链路',
        '完成星座从 0 到 1 的验证'
      ],
      status: '历史版本 · 陆续退役',
      scenes: ['早期星座', '宽带验证']
    }
  ];

  function satSVG() {
    return '' +
      '<svg viewBox="0 0 160 72" xmlns="http://www.w3.org/2000/svg">' +
        '<rect class="ver-panel" x="4"  y="19" width="48" height="34" rx="3"/>' +
        '<rect class="ver-panel" x="108" y="19" width="48" height="34" rx="3"/>' +
        '<line class="ver-grid" x1="20" y1="19" x2="20" y2="53"/>' +
        '<line class="ver-grid" x1="36" y1="19" x2="36" y2="53"/>' +
        '<line class="ver-grid" x1="124" y1="19" x2="124" y2="53"/>' +
        '<line class="ver-grid" x1="140" y1="19" x2="140" y2="53"/>' +
        '<line class="ver-grid" x1="4" y1="36" x2="52" y2="36"/>' +
        '<line class="ver-grid" x1="108" y1="36" x2="156" y2="36"/>' +
        '<line class="ver-line" x1="52" y1="36" x2="62" y2="36"/>' +
        '<line class="ver-line" x1="98" y1="36" x2="108" y2="36"/>' +
        '<rect class="ver-body" x="62" y="26" width="36" height="20" rx="3"/>' +
        '<path class="ver-line" d="M80 26 L80 13 M74 13 L86 13"/>' +
        '<circle cx="80" cy="11" r="2.4" fill="var(--accent)"/>' +
      '</svg>';
  }

  var cardsEl = root.querySelector('#ver-cards');
  var detailEl = root.querySelector('#ver-detail');
  var dBody = root.querySelector('#ver-dbody');
  var vcodeEl = root.querySelector('#ver-vcode');
  var bigSatEl = root.querySelector('#ver-big-sat');
  var current = -1;

  function sfx(name) { try { if (window.Sfx && window.Sfx[name]) window.Sfx[name](); } catch (e) { } }

  VERSIONS.forEach(function (v, i) {
    var b = document.createElement('button');
    b.className = 'ver-card';
    b.type = 'button';
    b.style.setProperty('--accent', v.accent);
    b.style.setProperty('--accent-rgb', v.rgb);
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML =
      '<div class="ver-card-top"><span class="ver-code">' + v.code + '</span><span class="ver-dot-on"></span></div>' +
      '<div class="ver-icon">' + satSVG() + '</div>' +
      '<div class="ver-cname">' + v.name + '</div>' +
      '<div class="ver-crole">' + v.role + '</div>' +
      '<div class="ver-cfoot"><span class="ver-pill"><i></i>' + v.status + '</span></div>';
    b.addEventListener('pointermove', function (e) {
      var r = b.getBoundingClientRect();
      b.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
      b.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
    });
    b.addEventListener('click', function () { select(i, true); });
    cardsEl.appendChild(b);
  });

  function select(i, withSound) {
    if (i === current) return;
    current = i;
    var v = VERSIONS[i];

    Array.prototype.forEach.call(cardsEl.children, function (el, k) {
      var on = k === i;
      el.classList.toggle('active', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    // 局部令牌：只写在视图根节点上，绝不影响主站全局 --accent
    detailEl.style.setProperty('--accent', v.accent);
    detailEl.style.setProperty('--accent-rgb', v.rgb);
    root.style.setProperty('--accent', v.accent);
    root.style.setProperty('--accent-rgb', v.rgb);

    bigSatEl.innerHTML = satSVG();
    vcodeEl.textContent = v.sub;
    dBody.innerHTML =
      '<div class="ver-kicker">' + v.code + ' &nbsp;/&nbsp; ' + v.sub + '</div>' +
      '<div class="ver-dname">' + v.name + '</div>' +
      '<div class="ver-drole">' + v.role + '</div>' +
      '<div class="ver-dsec"><h3>核心特点</h3>' +
        '<ul class="ver-points">' + v.points.map(function (p) { return '<li>' + p + '</li>'; }).join('') + '</ul>' +
      '</div>' +
      '<div class="ver-tags">' + v.scenes.map(function (s) { return '<span class="ver-tag">' + s + '</span>'; }).join('') + '</div>' +
      '<div class="ver-status"><i></i>' + v.status + '</div>';

    detailEl.classList.remove('show'); void detailEl.offsetWidth; detailEl.classList.add('show');
    if (withSound) sfx('select');
  }

  cardsEl.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    var next = current + (e.key === 'ArrowRight' ? 1 : -1);
    next = (next + VERSIONS.length) % VERSIONS.length;
    select(next, true);
    cardsEl.children[next].focus();
  });

  // 默认展示 V2 mini（当前主力），不发声（首屏无用户手势）
  select(2, false);

  // 供 app.js 自检与外部调用
  window.VersionsView = {
    count: VERSIONS.length,
    names: VERSIONS.map(function (v) { return v.name; }),
    current: function () { return current; },
    select: select,
    activeName: function () { return current >= 0 ? VERSIONS[current].name : null; }
  };
})();
