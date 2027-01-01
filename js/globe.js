/* ORBITAL — 三维地球场景
 * 全量卫星点云（万级目标分批传播）、轨道流光、任意目标拾取、悬停与点击反馈。
 */
(function (global) {
  'use strict';

  var T = global.THREE;
  var O = global.Orbital;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function prefersReduced() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function makeSpriteTexture() {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var x = c.getContext('2d');
    var g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.16, 'rgba(255,255,255,.92)');
    g.addColorStop(0.42, 'rgba(255,255,255,.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  }

  /** 把蓝色地球贴图转为黑白灰：陆地浅灰、海洋深灰，贴合参考图的单色地球 */
  function desaturateEarth(dataUrl, done) {
    var img = new Image();
    img.onload = function () {
      try {
        var c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        var x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        var d = x.getImageData(0, 0, c.width, c.height), p = d.data;
        for (var i = 0; i < p.length; i += 4) {
          var l = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114;
          // 分段映射：海洋近黑、陆地中灰、云层高光压平，避免灰度化后过曝成「月球」
          var v = l < 70 ? l * 0.32
            : (l < 160 ? 26 + (l - 70) * 1.05
              : Math.min(128, 120 + (l - 160) * 0.14));
          p[i] = v * 0.94; p[i + 1] = v * 0.98; p[i + 2] = Math.min(255, v * 1.04);
        }
        x.putImageData(d, 0, 0);
        done(c.toDataURL('image/jpeg', 0.88));
      } catch (e) { done(dataUrl); }
    };
    img.onerror = function () { done(dataUrl); };
    img.src = dataUrl;
  }

  function makeGrid() {
    var pts = [], i, j;
    for (i = 0; i < 12; i++) {
      var lon = i * Math.PI / 6;
      for (j = 0; j < 90; j++) {
        var a = -Math.PI / 2 + j * Math.PI / 90;
        var b = -Math.PI / 2 + (j + 1) * Math.PI / 90;
        pts.push(
          Math.cos(a) * Math.cos(lon) * 1.003, Math.sin(a) * 1.003, -Math.cos(a) * Math.sin(lon) * 1.003,
          Math.cos(b) * Math.cos(lon) * 1.003, Math.sin(b) * 1.003, -Math.cos(b) * Math.sin(lon) * 1.003
        );
      }
    }
    for (i = 1; i < 6; i++) {
      var lat = -Math.PI / 2 + i * Math.PI / 6;
      for (j = 0; j < 120; j++) {
        var a2 = j * Math.PI / 60, b2 = (j + 1) * Math.PI / 60;
        pts.push(
          Math.cos(lat) * Math.cos(a2) * 1.003, Math.sin(lat) * 1.003, -Math.cos(lat) * Math.sin(a2) * 1.003,
          Math.cos(lat) * Math.cos(b2) * 1.003, Math.sin(lat) * 1.003, -Math.cos(lat) * Math.sin(b2) * 1.003
        );
      }
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
    return new T.LineSegments(geo, new T.LineBasicMaterial({
      color: 0x7fb6ee, transparent: true, opacity: 0.075, depthWrite: false
    }));
  }

  function makeStars(texture) {
    var n = 1300, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      var u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
      var r = 12 + Math.random() * 20, s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(th);
      var w = 0.5 + Math.random() * 0.5;
      col[i * 3] = w * (0.82 + Math.random() * 0.18);
      col[i * 3 + 1] = w * (0.88 + Math.random() * 0.12);
      col[i * 3 + 2] = w;
    }
    var geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    return new T.Points(geo, new T.PointsMaterial({
      size: 0.09, map: texture, vertexColors: true, transparent: true, opacity: 0.34,
      depthWrite: false, blending: T.AdditiveBlending, sizeAttenuation: true
    }));
  }

  /* 卫星点：轻微闪烁 + 悬停/选中放大高亮 */
  var SAT_VERT = [
    'attribute vec3 aColor;',
    'attribute float aSize;',
    'attribute float aPhase;',
    'attribute float aHi;',
    'attribute float aDim;',
    'uniform float uTime;',
    'uniform float uScale;',
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'varying float vHi;',
    'void main(){',
    '  vColor = aColor;',
    '  vHi = aHi;',
    '  float tw = 0.84 + 0.16 * sin(uTime * 1.5 + aPhase);',
    '  vAlpha = tw * (1.0 + aHi * 0.7) * mix(1.0, 0.075, aDim);',
    '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
    '  gl_PointSize = aSize * (1.0 + aHi * 1.9) * uScale / max(0.2, -mv.z) * (0.88 + tw * 0.18);',
    '  gl_Position = projectionMatrix * mv;',
    '}'
  ].join('\n');

  var SAT_FRAG = [
    'varying vec3 vColor;',
    'varying float vAlpha;',
    'varying float vHi;',
    'void main(){',
    '  vec2 uv = gl_PointCoord - 0.5;',
    '  float d = length(uv);',
    '  if (d > 0.5) discard;',
    '  float glow = pow(smoothstep(0.5, 0.0, d), 1.45);',
    '  float core = 1.0 - smoothstep(0.0, 0.16, d);',
    '  vec3 c = mix(vColor, vec3(1.0), min(0.9, core * 0.34 + vHi * 0.45));',
    '  gl_FragColor = vec4(c * (0.86 + glow * 0.66 + vHi * 0.5), (0.24 + glow * 1.02) * vAlpha);',
    '}'
  ].join('\n');

  /* 轨道流光：沿弧长推进的高亮带 + 底层暗线保证连续性 */
  var LINE_VERT = [
    'attribute float aT;',
    'varying float vT;',
    'void main(){',
    '  vT = aT;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
    '}'
  ].join('\n');

  var LINE_FRAG = [
    'uniform float uTime;',
    'uniform float uOpacity;',
    'uniform vec3 uA;',
    'uniform vec3 uB;',
    'varying float vT;',
    'void main(){',
    '  vec3 c = mix(uA, uB, vT);',
    '  float wave = pow(max(0.0, sin((vT * 7.0 - uTime * 0.42) * 6.2831853)), 6.0);',
    '  float a = (0.32 + wave * 0.68) * uOpacity;',
    '  gl_FragColor = vec4(c * (0.72 + wave * 0.8), a);',
    '}'
  ].join('\n');

  function lineMaterial(a, b, opacity) {
    return new T.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uOpacity: { value: opacity },
        uA: { value: new T.Color(a) }, uB: { value: new T.Color(b) }
      },
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG,
      transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending
    });
  }

  function Globe(host, callbacks) {
    this.host = host;
    this.cb = callbacks || {};
    this.timeMs = Date.now();
    this.sats = [];
    this.selected = null;
    this.selectedIndex = -1;
    this.hoverIndex = -1;
    this.opts = { showOrbit: true, showTrack: false, exag: 2.6, autorot: !prefersReduced() };
    this.yaw = -0.5; this.pitch = 0.28;
    this.targetYaw = -0.5; this.targetPitch = 0.28;
    this.dist = 3.3; this.targetDist = 3.3;
    this.lastInteract = 0;
    this.pathTimer = 0;
    this.drawProgress = 0;
    this.pointers = new Map();
    this.pinchDist = 0;
    this.moved = 0;
    this.batchIndex = 0;
    this.batches = 3;
    this.pointSize = 0.03;
    this.hoverTick = 0;
    this.rippleTime = 0;
    this._initScene();
    this._initControls();
    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
  }

  Globe.prototype._initScene = function () {
    var w = this.host.clientWidth || window.innerWidth;
    var h = this.host.clientHeight || window.innerHeight;

    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(42, w / h, 0.05, 120);
    this.targetDist = this.dist = w < 700 ? 6.6 : 3.5;
    this.camera.position.set(0, 0, this.dist);

    // WebKit/Firefox 走 Glasswork 的 WebGL 折射（refract.js），需要可读的
    // drawingBuffer；Chromium 用 SVG 边缘折射，无需此开销。
    var _ua = navigator.userAgent || '';
    var _needReadable = /Safari\//.test(_ua) && !/Chrome\//.test(_ua) && !/Chromium\//.test(_ua) && !/Edg\//.test(_ua)
      || /Firefox\//.test(_ua);
    this.renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!_needReadable });
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(0x000000, 0);
    if (T.sRGBEncoding !== undefined) this.renderer.outputEncoding = T.sRGBEncoding;
    this.host.appendChild(this.renderer.domElement);

    var sprite = makeSpriteTexture();
    this.world = new T.Group();
    this.world.rotation.order = 'YXZ';
    this.scene.add(this.world);

    var self = this;
    this.earthMat = new T.MeshPhongMaterial({
      color: 0xffffff, specular: new T.Color(0x1c1c1c), shininess: 6,
      emissive: new T.Color(0x2b2b2b), emissiveIntensity: 0.35
    });
    desaturateEarth(global.EARTH_TEXTURE || '', function (url) {
      var tex = new T.TextureLoader().load(url);
      if (T.sRGBEncoding !== undefined) tex.encoding = T.sRGBEncoding;
      tex.anisotropy = self.renderer.capabilities.getMaxAnisotropy();
      self.earthMat.map = tex;
      self.earthMat.emissiveMap = tex;
      self.earthMat.needsUpdate = true;
    });
    this.earth = new T.Mesh(new T.SphereGeometry(1, 96, 64), this.earthMat);
    this.world.add(this.earth);

    // 极淡的白色边缘光，参考图的亮环主要来自密集卫星点云而非大气蓝色辉光
    this.atmosphere = new T.Mesh(
      new T.SphereGeometry(1.06, 64, 48),
      new T.ShaderMaterial({
        vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying vec3 vN; varying vec3 vP; void main(){ vec3 v = normalize(-vP); float f = pow(1.0 - abs(dot(normalize(vN), v)), 3.2); gl_FragColor = vec4(0.72,0.78,0.86,1.0) * clamp(f,0.0,1.0) * 0.2; }',
        side: T.BackSide, blending: T.AdditiveBlending, transparent: true, depthWrite: false
      })
    );
    this.world.add(this.atmosphere);

    this.scene.add(makeStars(sprite));
    this.scene.add(new T.AmbientLight(0xffffff, 0.86));
    this.sun = new T.DirectionalLight(0xffffff, 0.22);
    this.world.add(this.sun);

    /* ---- 全量卫星点云 ---- */
    this.satGeo = new T.BufferGeometry();
    this.satGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(0), 3));
    this.satGeo.setAttribute('aColor', new T.BufferAttribute(new Float32Array(0), 3));
    this.satGeo.setAttribute('aSize', new T.BufferAttribute(new Float32Array(0), 1));
    this.satGeo.setAttribute('aPhase', new T.BufferAttribute(new Float32Array(0), 1));
    this.satGeo.setAttribute('aHi', new T.BufferAttribute(new Float32Array(0), 1));
    this.satGeo.setAttribute('aDim', new T.BufferAttribute(new Float32Array(0), 1));
    this.satMat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: h * 0.5 * this.pixelRatio } },
      vertexShader: SAT_VERT, fragmentShader: SAT_FRAG,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    this.satPoints = new T.Points(this.satGeo, this.satMat);
    this.satPoints.frustumCulled = false;
    this.world.add(this.satPoints);

    /* ---- 选中标记：双环 + 核心 + 地心指示线 ---- */
    this.marker = new T.Group();
    this.markerGlow = new T.Sprite(new T.SpriteMaterial({
      map: sprite, color: 0x9ceeff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, depthTest: false
    }));
    this.markerGlow.scale.set(0.2, 0.2, 1);
    this.markerCore = new T.Sprite(new T.SpriteMaterial({
      map: sprite, color: 0xffffff, transparent: true, depthWrite: false, depthTest: false
    }));
    this.markerCore.scale.set(0.05, 0.05, 1);
    this.markerRing = new T.Mesh(
      new T.RingGeometry(0.045, 0.052, 64),
      new T.MeshBasicMaterial({ color: 0x9ceeff, side: T.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false })
    );
    this.markerRing2 = new T.Mesh(
      new T.RingGeometry(0.072, 0.076, 64),
      new T.MeshBasicMaterial({ color: 0xa78bfa, side: T.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false, depthTest: false })
    );
    this.marker.add(this.markerGlow, this.markerCore, this.markerRing, this.markerRing2);
    this.marker.visible = false;
    this.world.add(this.marker);

    this.radialGeo = new T.BufferGeometry();
    this.radialGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
    this.radialLine = new T.Line(this.radialGeo, new T.LineBasicMaterial({
      color: 0x67e8f9, transparent: true, opacity: 0.13, depthWrite: false
    }));
    this.radialLine.frustumCulled = false;
    this.radialLine.visible = false;
    this.world.add(this.radialLine);

    /* ---- 点击涟漪（三维扩散环） ---- */
    this.ripple = new T.Mesh(
      new T.RingGeometry(0.028, 0.038, 48),
      new T.MeshBasicMaterial({ color: 0xeafcff, side: T.DoubleSide, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: T.AdditiveBlending })
    );
    this.ripple.visible = false;
    this.world.add(this.ripple);

    /* ---- 轨道线 / 地面轨迹（流光 + 底层暗线） ---- */
    function makePath(a, b, opacity, baseColor, baseOpacity) {
      var g = new T.BufferGeometry();
      var flow = new T.Line(g, lineMaterial(a, b, opacity));
      var base = new T.Line(g, new T.LineBasicMaterial({
        color: baseColor, transparent: true, opacity: baseOpacity, depthWrite: false, depthTest: true
      }));
      flow.frustumCulled = base.frustumCulled = false;
      flow.visible = base.visible = false;
      return { geo: g, flow: flow, base: base };
    }
    this.orbit = makePath(0x8ce9ff, 0xffffff, 0.34, 0x8ce9ff, 0.07);
    this.track = makePath(0xffb27a, 0xff8f9a, 0.42, 0xffb27a, 0.08);
    this.world.add(this.orbit.flow, this.orbit.base, this.track.flow, this.track.base);

    this.raycaster = new T.Raycaster();
    this.raycaster.params.Points.threshold = 0.024;
    this.raycaster.params.Line.threshold = 0.035;
    this.resize();
  };

  Globe.prototype._initControls = function () {
    var self = this, el = this.renderer.domElement;
    el.style.touchAction = 'none';
    el.style.cursor = 'grab';

    el.addEventListener('pointerdown', function (e) {
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      self.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      self.moved = 0;
      self.lastInteract = performance.now();
      el.style.cursor = 'grabbing';
      if (self.pointers.size === 2) {
        var p = Array.from(self.pointers.values());
        self.pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      }
    });

    el.addEventListener('pointermove', function (e) {
      var prev = self.pointers.get(e.pointerId);
      if (!prev) {
        // 无拖拽时的悬停拾取（节流）
        var now = performance.now();
        if (now - self.hoverTick > 75) {
          self.hoverTick = now;
          self._hoverAt(e.clientX, e.clientY);
        }
        return;
      }
      var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      self.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      self.moved += Math.abs(dx) + Math.abs(dy);
      self.lastInteract = performance.now();
      if (self.pointers.size === 2) {
        var p = Array.from(self.pointers.values());
        var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        if (self.pinchDist) self.targetDist = clamp(self.targetDist - (d - self.pinchDist) * 0.006, 1.7, 8);
        self.pinchDist = d;
      } else {
        self.targetYaw += dx * 0.0052;
        self.targetPitch = clamp(self.targetPitch + dy * 0.0045, -1.25, 1.25);
      }
    });

    function end(e) {
      var wasSingle = self.pointers.size === 1;
      self.pointers.delete(e.pointerId);
      el.style.cursor = self.hoverIndex >= 0 ? 'pointer' : 'grab';
      if (self.pointers.size < 2) self.pinchDist = 0;
      if (wasSingle && self.moved < 7) self._clickAt(e.clientX, e.clientY);
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', function () {
      if (!self.pointers.size) self._setHover(-1, null, 0, 0);
    });

    el.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.targetDist = clamp(self.targetDist + e.deltaY * 0.0022, 1.7, 8);
      self.lastInteract = performance.now();
    }, { passive: false });
  };

  Globe.prototype._ndc = function (cx, cy) {
    var r = this.renderer.domElement.getBoundingClientRect();
    return new T.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  };

  /** 判断世界坐标点是否被地球球体遮挡（射线与单位球求交） */
  Globe.prototype._occluded = function (camLocal, p) {
    var dx = p.x - camLocal.x, dy = p.y - camLocal.y, dz = p.z - camLocal.z;
    var a = dx * dx + dy * dy + dz * dz;
    var b = 2 * (camLocal.x * dx + camLocal.y * dy + camLocal.z * dz);
    var c = camLocal.x * camLocal.x + camLocal.y * camLocal.y + camLocal.z * camLocal.z - 1;
    var disc = b * b - 4 * a * c;
    if (disc <= 0) return false;
    var t = (-b - Math.sqrt(disc)) / (2 * a);
    return t > 0.001 && t < 0.999;
  };

  Globe.prototype._bestHit = function (cx, cy) {
    if (!this.sats.length) return null;
    this.world.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this._ndc(cx, cy), this.camera);
    var hits = this.raycaster.intersectObject(this.satPoints, false);
    if (!hits.length) return null;
    var inv = new T.Matrix4().copy(this.world.matrixWorld).invert();
    var camLocal = this.camera.position.clone().applyMatrix4(inv);
    var best = null, fallback = null;
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (h.index == null || !this.sats[h.index]) continue;
      if (!fallback) fallback = h;
      var p = new T.Vector3().fromBufferAttribute(this.satGeo.attributes.position, h.index);
      if (this._occluded(camLocal, p)) continue;
      if (!best || (h.distanceToRay != null && best.distanceToRay != null && h.distanceToRay < best.distanceToRay)) best = h;
    }
    var pick = best || fallback;
    if (!pick) return null;
    return { sat: this.sats[pick.index], index: pick.index };
  };

  Globe.prototype._setHover = function (index, sat, x, y) {
    if (this.hoverIndex === index) {
      if (sat && this.cb.onHover) this.cb.onHover(sat, x, y);
      return;
    }
    var hi = this.satGeo.attributes.aHi;
    if (hi) {
      if (this.hoverIndex >= 0 && this.hoverIndex < hi.count) hi.array[this.hoverIndex] = this.hoverIndex === this.selectedIndex ? 1 : 0;
      if (index >= 0 && index < hi.count) hi.array[index] = 1;
      hi.needsUpdate = true;
    }
    this.hoverIndex = index;
    var el = this.renderer.domElement;
    el.style.cursor = index >= 0 ? 'pointer' : (this.pointers.size ? 'grabbing' : 'grab');
    if (this.cb.onHover) this.cb.onHover(sat, x, y);
  };

  Globe.prototype._hoverAt = function (cx, cy) {
    if (this.pointers.size) return;
    var hit = this._bestHit(cx, cy);
    if (hit) this._setHover(hit.index, hit.sat, cx, cy);
    else this._setHover(-1, null, 0, 0);
  };

  Globe.prototype._clickAt = function (cx, cy) {
    var hit = this._bestHit(cx, cy);
    if (hit) {
      this._rippleAt(hit.index);
      if (this.cb.onPick) this.cb.onPick(hit.sat, cx, cy);
      return;
    }
    // 点击轨道线 / 地面轨迹：等价于选中该轨道所属目标，进入详情
    var lines = [];
    if (this.orbit.flow.visible) lines.push(this.orbit.flow);
    if (this.track.flow.visible) lines.push(this.track.flow);
    if (lines.length && this.selected) {
      var ls = this.raycaster.intersectObjects(lines, false);
      if (ls.length) {
        this._rippleAt(this.selectedIndex);
        if (this.cb.onPick) this.cb.onPick(this.selected, cx, cy);
      }
    }
  };

  Globe.prototype._rippleAt = function (index) {
    var attr = this.satGeo.attributes.position;
    if (index < 0 || !attr || index >= attr.count) return;
    this.ripple.position.fromBufferAttribute(attr, index);
    this.ripple.quaternion.copy(this.camera.quaternion);
    this.ripple.scale.setScalar(0.6);
    this.ripple.material.opacity = 0.95;
    this.ripple.visible = true;
    this.rippleTime = 0.001;
  };

  Globe.prototype.setSatellites = function (sats) {
    this.sats = sats;
    var n = sats.length;
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    var size = new Float32Array(n), phase = new Float32Array(n);
    var hi = new Float32Array(n), dim = new Float32Array(n);
    // 万级目标时约 3 CSS px：足够细密，密集处叠加成参考图那样的壳层亮环
    this.pointSize = clamp(0.029 * Math.pow(1800 / Math.max(1, n), 0.10), 0.018, 0.042);
    for (var i = 0; i < n; i++) {
      var c = sats[i].color;
      var whiten = ((i * 7919) % 13) < 6 ? 0.58 : 0.1;   // 部分点偏白，形成冷白色星点感
      col[i * 3] = c[0] + (1 - c[0]) * whiten;
      col[i * 3 + 1] = c[1] + (1 - c[1]) * whiten;
      col[i * 3 + 2] = c[2] + (1 - c[2]) * whiten;
      size[i] = this.pointSize * (0.85 + (i % 7) * 0.045);
      phase[i] = (i * 2.399963) % (Math.PI * 2);
    }
    this.satGeo.setAttribute('position', new T.BufferAttribute(pos, 3));
    this.satGeo.setAttribute('aColor', new T.BufferAttribute(col, 3));
    this.satGeo.setAttribute('aSize', new T.BufferAttribute(size, 1));
    this.satGeo.setAttribute('aPhase', new T.BufferAttribute(phase, 1));
    this.satGeo.setAttribute('aHi', new T.BufferAttribute(hi, 1));
    this.satGeo.setAttribute('aDim', new T.BufferAttribute(dim, 1));
    this.satGeo.attributes.position.setUsage(T.DynamicDrawUsage);
    this.satGeo.attributes.aHi.setUsage(T.DynamicDrawUsage);
    this.satGeo.attributes.aDim.setUsage(T.DynamicDrawUsage);
    this.satPoints.visible = n > 0;
    this.hoverIndex = -1;
    this.selectedIndex = this.selected ? this.sats.indexOf(this.selected) : -1;
    if (this.selectedIndex < 0) this.selected = null;
    if (this.selectedIndex >= 0) this.satGeo.attributes.aHi.array[this.selectedIndex] = 1;
    this.batchIndex = 0;
    this.pathTimer = 0;
    // 首帧完整计算一次，避免分批期间出现位置为零的点
    O.fillPositions(this.sats, this.timeMs, this.opts.exag, pos, 0, n);
    this.satGeo.attributes.position.needsUpdate = true;
  };

  Globe.prototype.setSelected = function (sat) {
    var hi = this.satGeo.attributes.aHi;
    if (hi && this.selectedIndex >= 0 && this.selectedIndex !== this.hoverIndex && this.selectedIndex < hi.count) {
      hi.array[this.selectedIndex] = 0;
    }
    this.selected = sat || null;
    this.selectedIndex = sat ? this.sats.indexOf(sat) : -1;
    if (this.selectedIndex >= 0 && hi) { hi.array[this.selectedIndex] = 1; hi.needsUpdate = true; }
    else if (hi) hi.needsUpdate = true;
    this.marker.visible = !!sat;
    this.radialLine.visible = !!sat;
    this.pathTimer = 0;
    this.drawProgress = 0;
    if (!sat) {
      this.orbit.flow.visible = this.orbit.base.visible = false;
      this.track.flow.visible = this.track.base.visible = false;
      if (this.cb.onLabel) this.cb.onLabel(null);
    }
  };

  /** 筛选联动：不匹配的目标压暗到 7.5% 亮度，但保留在点云中且仍可点击 */
  Globe.prototype.setFilter = function (predicate) {
    var attr = this.satGeo.attributes.aDim;
    if (!attr) return;
    var arr = attr.array;
    for (var i = 0; i < this.sats.length; i++) {
      arr[i] = predicate && !predicate(this.sats[i]) ? 1 : 0;
    }
    attr.needsUpdate = true;
  };

  Globe.prototype.setOptions = function (o) {
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) this.opts[k] = o[k];
    this.pathTimer = 0;
    if (!this.opts.showOrbit) this.orbit.flow.visible = this.orbit.base.visible = false;
    if (!this.opts.showTrack) this.track.flow.visible = this.track.base.visible = false;
  };

  Globe.prototype.setTime = function (ms) { this.timeMs = ms; };

  Globe.prototype.resize = function () {
    var w = this.host.clientWidth || window.innerWidth;
    var h = this.host.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.satMat.uniforms.uScale.value = h * 0.5 * this.pixelRatio;
    if (w < 700 && this.targetDist < 5.4) this.targetDist = 6.6;
  };

  function pathGeometry(arr) {
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(arr, 3));
    var count = arr.length / 3;
    var t = new Float32Array(count);
    for (var k = 0; k < count; k++) t[k] = k / Math.max(1, count - 1);
    g.setAttribute('aT', new T.BufferAttribute(t, 1));
    return g;
  }

  Globe.prototype._setPath = function (path, arr, visible) {
    var old = path.geo;
    path.geo = pathGeometry(arr);
    path.flow.geometry = path.geo;
    path.base.geometry = path.geo;
    if (old) old.dispose();
    path.flow.visible = path.base.visible = visible;
  };

  Globe.prototype._refreshPaths = function () {
    var sat = this.selected;
    if (!sat) return;
    if (this.opts.showOrbit) this._setPath(this.orbit, O.orbitPath(sat, this.timeMs, this.opts.exag, 240), true);
    if (this.opts.showTrack) this._setPath(this.track, O.groundTrack(sat, this.timeMs, 95, 240), true);
  };

  Globe.prototype.frame = function (dt) {
    var ms = this.timeMs, now = performance.now();

    if (this.opts.autorot && now - this.lastInteract > 2600 && !this.pointers.size) {
      this.targetYaw += dt * 0.000035;
    }
    var k = 1 - Math.pow(0.0025, dt / 1000);
    this.yaw += (this.targetYaw - this.yaw) * k;
    this.pitch += (this.targetPitch - this.pitch) * k;
    this.dist += (this.targetDist - this.dist) * k;
    this.world.rotation.y = this.yaw;
    this.world.rotation.x = this.pitch;
    this.camera.position.z = this.dist;

    var sd = O.sunDirection(ms);
    this.sun.position.set(sd[0] * 10, sd[2] * 10, -sd[1] * 10);

    /* 万级目标：每帧只更新 1/3，三帧完成一轮，渲染始终 60fps */
    var n = this.sats.length;
    if (n) {
      var attr = this.satGeo.attributes.position;
      var chunk = Math.ceil(n / this.batches);
      var from = this.batchIndex * chunk;
      O.fillPositions(this.sats, ms, this.opts.exag, attr.array, from, Math.min(from + chunk, n));
      attr.needsUpdate = true;
      this.batchIndex = (this.batchIndex + 1) % this.batches;
    }
    this.satMat.uniforms.uTime.value = prefersReduced() ? 0 : now / 1000;
    this.orbit.flow.material.uniforms.uTime.value = prefersReduced() ? 0 : now / 1000;
    this.track.flow.material.uniforms.uTime.value = prefersReduced() ? 0 : now / 1000;

    this.pathTimer -= dt;
    if (this.pathTimer <= 0) {
      this._refreshPaths();
      this.pathTimer = 900;
    }

    /* 轨道绘出动画：流光叠加在逐段展开的基线上 */
    if (this.selected && this.opts.showOrbit && this.orbit.flow.visible) {
      this.drawProgress = Math.min(1, (this.drawProgress || 0) + dt / 700);
      var total = this.orbit.geo.attributes.position ? this.orbit.geo.attributes.position.count : 0;
      var count = Math.max(2, Math.floor(total * this.drawProgress));
      this.orbit.geo.setDrawRange(0, count);
    }

    /* 点击涟漪扩散 */
    if (this.rippleTime > 0) {
      this.rippleTime += dt;
      var rp = this.rippleTime / 620;
      if (rp >= 1) { this.rippleTime = 0; this.ripple.visible = false; }
      else {
        this.ripple.scale.setScalar(0.6 + rp * 3.4);
        this.ripple.material.opacity = 0.95 * (1 - rp);
        this.ripple.quaternion.copy(this.camera.quaternion);
      }
    }

    /* 选中标记、地心指示线与 HTML 标签 */
    if (this.selected) {
      var ss = O.stateAt(this.selected, ms);
      var sp = O.ecefToScene(ss.ecef, this.opts.exag);
      this.marker.position.set(sp[0], sp[1], sp[2]);
      this.marker.visible = true;
      this.markerRing.lookAt(this.camera.position);
      this.markerRing2.lookAt(this.camera.position);
      var pulseClock = prefersReduced() ? 0 : now;
      var pulse = 1 + Math.sin(pulseClock * 0.004) * 0.16;
      this.markerRing.scale.setScalar(pulse);
      this.markerRing2.scale.setScalar(1.1 + Math.sin(pulseClock * 0.0026 + 1.2) * 0.22);
      this.markerGlow.scale.set(0.2 * pulse, 0.2 * pulse, 1);

      var ra = this.radialGeo.attributes.position.array;
      ra[0] = 0; ra[1] = 0; ra[2] = 0;
      ra[3] = sp[0]; ra[4] = sp[1]; ra[5] = sp[2];
      this.radialGeo.attributes.position.needsUpdate = true;

      var world = this.world;
      this.camera.updateMatrixWorld(true);
      world.updateMatrixWorld(true);
      var inv = new T.Matrix4().copy(world.matrixWorld).invert();
      var camLocal = this.camera.position.clone().applyMatrix4(inv);
      var pt = new T.Vector3(sp[0], sp[1], sp[2]);
      var normal = pt.clone().normalize();
      var toCam = camLocal.clone().sub(pt);
      var front = normal.dot(toCam) > -0.06;
      // 位于地球背面时淡化标记，避免误读为地表高亮
      var mo = front ? 1 : 0.3;
      this.markerGlow.material.opacity = mo;
      this.markerCore.material.opacity = mo;
      this.markerRing.material.opacity = 0.9 * mo;
      this.markerRing2.material.opacity = 0.45 * mo;
      var projected = pt.clone().applyMatrix4(world.matrixWorld).project(this.camera);
      var rect = this.renderer.domElement.getBoundingClientRect();
      var x = (projected.x * 0.5 + 0.5) * rect.width + rect.left;
      var y = (-projected.y * 0.5 + 0.5) * rect.height + rect.top;
      if (this.cb.onLabel) this.cb.onLabel(this.selected.name, x, y, front && projected.z < 1);
    } else if (this.cb.onLabel) {
      this.cb.onLabel(null);
    }

    this.renderer.render(this.scene, this.camera);
  };

  Globe.prototype.start = function (onFrame) {
    var self = this, last = performance.now();
    function loop(now) {
      var dt = Math.min(80, now - last); last = now;
      if (onFrame) onFrame(dt);
      self.frame(dt);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  };

  global.Globe = Globe;
})(window);
