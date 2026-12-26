/* AUDIO — 克制的程序化界面音效（Web Audio API，无外部音频文件）
 * 设计原则：短、轻、低音量；遵守浏览器自动播放策略——AudioContext 仅首次用户手势后创建/恢复；
 * 静音状态持久化到 localStorage；任何异常都静默降级，绝不影响主界面。 */
(function () {
  'use strict';

  var KEY = 'orbital-audio-muted';
  var ctx = null, master = null, unlocked = false, muted = false;

  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { muted = false; }

  function ensureContext() {
    if (ctx) return ctx;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(ctx.destination);
      return ctx;
    } catch (e) { return null; }
  }

  // 首次用户手势解锁音频（自动播放策略要求）
  function unlock() {
    var c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') { try { c.resume(); } catch (e) { } }
    unlocked = true;
    applyMaster();
  }
  function applyMaster() {
    if (!ctx || !master) return;
    var v = (muted ? 0 : 1) * 0.16; // 总体音量克制
    try {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(v > 0 ? v : 0.0001, ctx.currentTime, 0.02);
    } catch (e) { }
  }

  /* 生成一个衰减音：freq 起始频率，type 波形，dur 时长，gain 峰值，slide 频率滑动比例 */
  function tone(freq, type, dur, gain, slide, delay) {
    if (muted || !unlocked) return;
    var c = ensureContext();
    if (!c || c.state !== 'running') return;
    try {
      var t0 = c.currentTime + (delay || 0);
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (slide && slide !== 1) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.012, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g); g.connect(master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch (e) { }
  }

  /* 极轻的噪声脉冲，用于开屏的“气声/掠过”质感 */
  function air(dur, gain, cutoff) {
    if (muted || !unlocked) return;
    var c = ensureContext();
    if (!c || c.state !== 'running') return;
    try {
      var len = Math.floor(c.sampleRate * dur);
      var buf = c.createBuffer(1, len, c.sampleRate);
      var data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1);
      var src = c.createBufferSource(); src.buffer = buf;
      var flt = c.createBiquadFilter(); flt.type = 'bandpass'; flt.frequency.value = cutoff || 900; flt.Q.value = 0.7;
      var g = c.createGain();
      var t0 = c.currentTime;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(flt); flt.connect(g); g.connect(master);
      src.start(t0);
    } catch (e) { }
  }

  var API = {
    isMuted: function () { return muted; },
    toggle: function () {
      muted = !muted;
      try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { }
      applyMaster();
      if (!muted) { unlock(); API.tap(); } // 取消静音时给一次轻反馈
      document.dispatchEvent(new CustomEvent('audio:change', { detail: { muted: muted } }));
      return muted;
    },
    unlock: unlock,
    // 轻点：按钮 / 标签 / chip 切换
    tap: function () { tone(520, 'sine', 0.05, 0.18, 0.86); },
    // 导航：视图切换，稍低更稳
    nav: function () { tone(380, 'sine', 0.09, 0.16, 1.18); tone(560, 'sine', 0.07, 0.09, 1, 0.045); },
    // 选中：卫星 / 过境条目
    select: function () { tone(660, 'sine', 0.09, 0.16, 1.34); tone(990, 'sine', 0.07, 0.07, 1, 0.05); },
    // 开屏分镜切换：柔和气流 + 低音心跳
    shot: function () { air(0.28, 0.10, 780); tone(150, 'sine', 0.30, 0.13, 0.72); },
    // 开屏进入 / 完成：上行柔和和弦
    open: function () { tone(392, 'sine', 0.34, 0.14, 1.5); tone(587, 'sine', 0.42, 0.10, 1.34, 0.07); },
    // 计算完成 / 成功确认：两音上行
    confirm: function () { tone(523, 'sine', 0.11, 0.14, 1); tone(784, 'sine', 0.16, 0.12, 1, 0.09); }
  };

  // 首次任意用户手势解锁（只解一次）
  function firstGesture() {
    unlock();
    document.removeEventListener('pointerdown', firstGesture, true);
    document.removeEventListener('keydown', firstGesture, true);
  }
  document.addEventListener('pointerdown', firstGesture, true);
  document.addEventListener('keydown', firstGesture, true);

  window.Sfx = API;
})();
