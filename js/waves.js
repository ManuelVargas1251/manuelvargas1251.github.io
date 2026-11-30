/**
 * Waves: three overlapping pastel frequency curves (bass, mid, high), or one continuous curve, on a fixed
 * canvas behind the page. Switch with setMode('bands' | 'single').
 * X axis is log frequency (low Hz left, high Hz right); each curve's height at x comes straight from
 * analyser bin energy, weighted so each band owns its own region of the axis.
 * Driven by js/audio-reactive.js, which owns the animation loop, analyser and audio lifecycle.
 * The baseline sits on top of the now-playing bar. Colors are mixed toward white and floored at
 * MIN_CHANNEL, so the layer only brightens the page.
 */
(function () {
  'use strict';

  // Half-resolution buffer; CSS scales it up and the soft shapes hide the difference
  const RENDER_SCALE = 0.5;
  const MOBILE_QUERY = '(max-width: 768px)';
  const MIN_CHANNEL = 214;
  const MAX_ALPHA = 0.35;
  const FADE_RATE = 0.08;
  // Ignore small height changes from mobile browser toolbars so the canvas is not cleared mid-scroll
  const HEIGHT_JITTER_PX = 120;
  // Re-measure the player bar periodically since fonts and controls can change its height
  const PLAYER_MEASURE_FRAMES = 60;

  const F_MIN = 40;
  const F_MAX = 16000;
  const BARS_DESKTOP = 64;
  const BARS_MOBILE = 32;
  // Heights are fractions of the free space above the player bar
  const REST_HEIGHT = 0.02;
  const MOBILE_HEIGHT_SCALE = 0.86;
  // Highs carry less energy; tilt lifts them so the right side of the graph stays alive
  const HIGH_TILT = 0.8;
  const PEAK_DECAY = 0.999;

  // Crossovers as fractions of the log-frequency axis (about 250 Hz and 2.5 kHz); bands overlap by 2 * CROSSFADE
  const CROSS_LOW = Math.log(250 / F_MIN) / Math.log(F_MAX / F_MIN);
  const CROSS_HIGH = Math.log(2500 / F_MIN) / Math.log(F_MAX / F_MIN);
  const CROSSFADE = 0.15;

  // Frequency order; attack/release are per-frame lerp factors, and floor limits quiet-band amplification.
  // whiteMix range: 0.0 - 1.111
  const BANDS = [
    { name: 'bass', maxHeight: 0.94, attack: 0.35, release: 0.08, floor: 0.30, whiteMix: 1.111, alpha: 1.6 },
    { name: 'mid', maxHeight: 0.44, attack: 0.45, release: 0.12, floor: 0.25, whiteMix: 1.111, alpha: 1.2 },
    { name: 'high', maxHeight: 0.7, attack: 0.60, release: 0.20, floor: 0.20, whiteMix: 1.111, alpha: 1.5 }
  ];
  // Draw Bass and High behind Mid; analysis arrays retain frequency order.
  const DRAW_ORDER = [0, 2, 1];
  // Below 1 lifts typical levels so everyday peaks reach about mid-page, not just the loudest hits
  const LEVEL_CURVE = 0.75;

  // Single continuous curve mode: one shared peak tracker across all bars
  const SINGLE = { maxHeight: 0.8, attack: 0.5, release: 0.12, floor: 0.35, whiteMix: 1.0, alpha: 1.6 };
  // Per-frame lerp for the crossfade between render modes
  const MODE_BLEND_RATE = 0.15;

  let canvas = null;
  let ctx = null;
  let width = 0;
  let height = 0;
  let mobile = false;
  let fade = 0;
  let resizeTimer = null;
  let playerTopPx = 0;
  let framesSinceMeasure = 0;
  let bandLevels = [];
  let weights = [];
  let peaks = BANDS.map(function () { return 0.6; });
  let mode = 'bands';
  let soloBand = null;
  let soloPhase = 0;
  let bandsAlpha = 1;
  let singleAlpha = 0;
  let singleLevels = new Float32Array(BARS_DESKTOP);
  let singlePeak = 0.6;
  let barCount = BARS_DESKTOP;
  let edges = null;
  let edgesKey = '';
  const mobileQuery = window.matchMedia ? window.matchMedia(MOBILE_QUERY) : null;

  function pastel(rgb, mixAmount) {
    function mix(c) {
      return Math.min(255, Math.max(MIN_CHANNEL, Math.round(c * (1 - mixAmount) + 255 * mixAmount)));
    }
    return { r: mix(rgb.r), g: mix(rgb.g), b: mix(rgb.b) };
  }

  function parseRgb(color) {
    const hex = color.match(/^#([0-9a-f]{6})$/i);
    if (hex) {
      const value = parseInt(hex[1], 16);
      return {
        r: (value >> 16) & 255,
        g: (value >> 8) & 255,
        b: value & 255
      };
    }
    const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) return { r: 10, g: 18, b: 25 };
    return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
  }

  function blendStop(light, dark, amount) {
    return {
      r: Math.round(light.r + (dark.r - light.r) * amount),
      g: Math.round(light.g + (dark.g - light.g) * amount),
      b: Math.round(light.b + (dark.b - light.b) * amount),
      alpha: light.alpha + (dark.alpha - light.alpha) * amount
    };
  }

  function smoothstep(a, b, x) {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /**
   * Per-bar weight of each band along the x axis; crossfades overlap so the curves blend without seams.
   */
  function allocateBands(bars) {
    bandLevels = BANDS.map(function () { return new Float32Array(bars); });
    weights = BANDS.map(function () { return new Float32Array(bars); });
    singleLevels = new Float32Array(bars);
    barCount = bars;
    for (let i = 0; i < bars; i++) {
      const t = i / (bars - 1);
      const rise = smoothstep(CROSS_LOW - CROSSFADE, CROSS_LOW + CROSSFADE, t);
      const fall = smoothstep(CROSS_HIGH - CROSSFADE, CROSS_HIGH + CROSSFADE, t);
      weights[0][i] = 1 - rise;
      weights[1][i] = rise * (1 - fall);
      weights[2][i] = fall;
    }
  }

  /**
   * Top edge of the now-playing bar in canvas pixels; the spectrum sits on top of it.
   */
  function measurePlayerTop() {
    framesSinceMeasure = 0;
    const bar = document.querySelector('.audio-player-bar');
    const cssTop = bar ? bar.getBoundingClientRect().top : canvas.clientHeight;
    playerTopPx = Math.max(1, Math.min(height, Math.round(cssTop * RENDER_SCALE)));
  }

  function resize() {
    if (!canvas) return;
    const nextMobile = mobileQuery ? mobileQuery.matches : false;
    const nextWidth = Math.max(1, Math.round(canvas.clientWidth * RENDER_SCALE));
    const nextHeight = Math.max(1, Math.round(canvas.clientHeight * RENDER_SCALE));

    const smallHeightChange = Math.abs(nextHeight - height) / RENDER_SCALE < HEIGHT_JITTER_PX;
    if (width && nextWidth === width && smallHeightChange && nextMobile === mobile) {
      measurePlayerTop();
      return;
    }

    mobile = nextMobile;
    width = nextWidth;
    height = nextHeight;
    canvas.width = width;
    canvas.height = height;
    canvas.dataset.layout = mobile ? 'mobile' : 'desktop';
    allocateBands(mobile ? BARS_MOBILE : BARS_DESKTOP);
    measurePlayerTop();
  }

  function clear() {
    fade = 0;
    peaks = BANDS.map(function () { return 0.6; });
    bandLevels.forEach(function (arr) { arr.fill(0); });
    singleLevels.fill(0);
    singlePeak = 0.6;
    if (ctx) ctx.clearRect(0, 0, width, height);
  }

  /**
   * Bin ranges per bar on a log-frequency axis, rebuilt when bar count, FFT size or sample rate change.
   */
  function buildEdges(bars, binCount, sampleRate) {
    const key = bars + ':' + binCount + ':' + sampleRate;
    if (key === edgesKey) return;
    edgesKey = key;
    const binHz = sampleRate / 2 / binCount;
    const ratio = F_MAX / F_MIN;
    edges = new Float32Array(bars + 1);
    for (let i = 0; i <= bars; i++) {
      edges[i] = (F_MIN * Math.pow(ratio, i / bars)) / binHz;
    }
  }

  /**
   * Mean bin value (0..1) over [lo, hi), interpolating between bins when the range is narrower than one bin.
   */
  function sampleRange(data, lo, hi) {
    const last = data.length - 1;
    if (hi - lo < 1) {
      const center = Math.min(last, Math.max(0, (lo + hi) / 2));
      const i = Math.floor(center);
      const frac = center - i;
      return ((data[i] * (1 - frac)) + (data[Math.min(last, i + 1)] * frac)) / 255;
    }
    let sum = 0;
    let count = 0;
    for (let i = Math.floor(lo); i < Math.min(last + 1, Math.ceil(hi)); i++) {
      sum += data[i];
      count++;
    }
    return count ? sum / (count * 255) : 0;
  }

  function updateLevels(data, sampleRate) {
    const bars = weights[0].length;
    if (!data) {
      bandLevels.forEach(function (arr) {
        for (let i = 0; i < bars; i++) arr[i] += (0 - arr[i]) * 0.15;
      });
      for (let i = 0; i < bars; i++) singleLevels[i] += (0 - singleLevels[i]) * 0.15;
      return;
    }

    buildEdges(bars, data.length, sampleRate);
    const raw = new Float32Array(bars);
    let frameMax = 0;
    for (let i = 0; i < bars; i++) {
      const tilt = 1 + HIGH_TILT * (i / (bars - 1));
      raw[i] = sampleRange(data, edges[i], edges[i + 1]) * tilt;
      if (raw[i] > frameMax) frameMax = raw[i];
    }

    singlePeak = Math.max(frameMax, singlePeak * PEAK_DECAY, SINGLE.floor);
    for (let i = 0; i < bars; i++) {
      const target = Math.min(1, raw[i] / singlePeak);
      singleLevels[i] += (target - singleLevels[i]) * (target > singleLevels[i] ? SINGLE.attack : SINGLE.release);
    }

    // Each band tracks its own slow-release peak so loud bass cannot flatten the highs
    for (let b = 0; b < BANDS.length; b++) {
      const band = BANDS[b];
      const arr = bandLevels[b];
      let bandMax = 0;
      for (let i = 0; i < bars; i++) bandMax = Math.max(bandMax, raw[i] * weights[b][i]);
      peaks[b] = Math.max(bandMax, peaks[b] * PEAK_DECAY, band.floor);
      for (let i = 0; i < bars; i++) {
        const target = Math.min(1, (raw[i] * weights[b][i]) / peaks[b]);
        arr[i] += (target - arr[i]) * (target > arr[i] ? band.attack : band.release);
      }
    }
  }

  /**
   * Filled, smoothed curve from per-bar levels. `weight` (optional) scales the rest height so a band's
   * curve sits on the baseline outside its own region.
   */
  function curvePath(arr, weight, maxHeight) {
    const bars = arr.length;
    const baseline = playerTopPx;
    const maxPx = baseline * maxHeight * (mobile ? MOBILE_HEIGHT_SCALE : 1);
    const restPx = baseline * REST_HEIGHT;
    const stepX = width / (bars - 1);

    function yAt(i) {
      return baseline - (restPx * (weight ? weight[i] : 1) + Math.pow(arr[i], LEVEL_CURVE) * maxPx);
    }

    const path = new Path2D();
    path.moveTo(0, baseline);
    path.lineTo(0, yAt(0));
    // Quadratic smoothing through midpoints gives a soft curve instead of jagged bars
    for (let i = 1; i < bars; i++) {
      const mx = ((i - 1) * stepX + i * stepX) / 2;
      const my = (yAt(i - 1) + yAt(i)) / 2;
      path.quadraticCurveTo((i - 1) * stepX, yAt(i - 1), mx, my);
    }
    path.lineTo(width, yAt(bars - 1));
    path.lineTo(width, baseline);
    path.closePath();

    let top = baseline;
    for (let i = 0; i < bars; i++) top = Math.min(top, yAt(i));
    return { path: path, top: top };
  }

  function drawCurve(arr, weight, maxHeight, whiteMix, alphaScale, rgb) {
    const crest = pastel(rgb, whiteMix);
    const current = window.getCurrentDayTheme ? window.getCurrentDayTheme().resolved : null;
    const waveEffects = current && current.effects ? current.effects.waves : {
      darkness: 0,
      light: {
        crest: { source: 'accent' },
        middle: { source: 'mix', color: [255, 255, 255], alphaScale: 0.5 },
        base: [255, 255, 255, 0]
      },
      dark: {
        crest: { source: 'mix', color: [7, 12, 18], alphaScale: 0.82 },
        middle: {
          source: 'gradient-end',
          mixTarget: [9, 18, 26],
          mixAmount: 0.48,
          alphaScale: 0.68
        },
        base: [10, 18, 25, 0]
      }
    };
    const darkness = waveEffects.darkness || 0;
    const crestBlend = Math.min(1, darkness * 1.65);
    const gradientEnd = parseRgb(current ? current.gradient.end : '#0a1219');
    const baseline = playerTopPx;
    const curve = curvePath(arr, weight, maxHeight);
    const a = MAX_ALPHA * alphaScale;
    const gradient = ctx.createLinearGradient(0, curve.top, 0, baseline);
    const lightCrest = { r: crest.r, g: crest.g, b: crest.b, alpha: a };
    const lightMiddle = { r: 255, g: 255, b: 255, alpha: a * 0.5 };
    const lightBase = { r: 255, g: 255, b: 255, alpha: 0 };
    const darkProfile = waveEffects.dark || waveEffects.light;
    const darkCrest = darkProfile.crest;
    const darkMiddle = darkProfile.middle;
    const darkBodyMix = darkMiddle.mixAmount;
    const darkBodyTarget = darkMiddle.mixTarget;
    const darkBody = {
      r: Math.round(gradientEnd.r * darkBodyMix + darkBodyTarget[0] * (1 - darkBodyMix)),
      g: Math.round(gradientEnd.g * darkBodyMix + darkBodyTarget[1] * (1 - darkBodyMix)),
      b: Math.round(gradientEnd.b * darkBodyMix + darkBodyTarget[2] * (1 - darkBodyMix))
    };
    const darkStops = {
      crest: {
        r: darkBody.r,
        g: darkBody.g,
        b: darkBody.b,
        alpha: a * darkCrest.alphaScale
      },
      middle: {
        r: darkBody.r,
        g: darkBody.g,
        b: darkBody.b,
        alpha: a * darkMiddle.alphaScale
      },
      base: { r: darkProfile.base[0], g: darkProfile.base[1], b: darkProfile.base[2], alpha: darkProfile.base[3] }
    };
    const crestStop = blendStop(lightCrest, darkStops.crest, crestBlend);
    const middleStop = blendStop(lightMiddle, darkStops.middle, crestBlend);
    const baseStop = blendStop(lightBase, darkStops.base, darkness);
    gradient.addColorStop(0, `rgba(${crestStop.r}, ${crestStop.g}, ${crestStop.b}, ${crestStop.alpha.toFixed(3)})`);
    gradient.addColorStop(0.5, `rgba(${middleStop.r}, ${middleStop.g}, ${middleStop.b}, ${middleStop.alpha.toFixed(3)})`);
    gradient.addColorStop(1, `rgba(${baseStop.r}, ${baseStop.g}, ${baseStop.b}, ${baseStop.alpha.toFixed(3)})`);
    ctx.fillStyle = gradient;
    ctx.fill(curve.path);
  }

  function draw(rgb) {
    ctx.clearRect(0, 0, width, height);
    if (bandsAlpha > 0.01) {
      for (const b of DRAW_ORDER) {
        ctx.globalAlpha = fade * bandsAlpha * (soloBand && soloBand !== BANDS[b].name ? 0.18 : 1);
        const emphasis = soloBand === BANDS[b].name ? 1.15 + 0.08 * Math.sin(soloPhase) : 1;
        drawCurve(bandLevels[b], weights[b], BANDS[b].maxHeight, BANDS[b].whiteMix, BANDS[b].alpha * emphasis, rgb);
      }
    }
    if (singleAlpha > 0.01) {
      ctx.globalAlpha = fade * singleAlpha;
      drawCurve(singleLevels, null, SINGLE.maxHeight, SINGLE.whiteMix, SINGLE.alpha, rgb);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Update bar levels from analyser frequency data (null while decaying) and draw one frame.
   */
  function update(data, dt, rgb, active, sampleRate) {
    if (!ctx) return;

    fade += ((active ? 1 : 0) - fade) * FADE_RATE;
    if (!active && fade < 0.01) {
      clear();
      return;
    }

    if (++framesSinceMeasure >= PLAYER_MEASURE_FRAMES) measurePlayerTop();
    if (soloBand) soloPhase += dt * 2;
    const singleTarget = mode === 'single' ? 1 : 0;
    singleAlpha += (singleTarget - singleAlpha) * MODE_BLEND_RATE;
    bandsAlpha += ((1 - singleTarget) - bandsAlpha) * MODE_BLEND_RATE;
    updateLevels(active ? data : null, sampleRate || 44100);
    draw(rgb);
  }

  function isSettled() {
    return fade < 0.01;
  }

  function bandPeak(b) {
    let max = 0;
    const arr = mode === 'single' ? singleLevels : bandLevels[b];
    for (let i = 0; i < arr.length; i++) {
      // Single mode has one curve, so each band reads the bars where its weight dominates
      if (mode === 'single' && weights[b][i] < 0.5) continue;
      max = Math.max(max, arr[i]);
    }
    return max;
  }

  function getLevels() {
    return { bass: bandPeak(0), mid: bandPeak(1), high: bandPeak(2) };
  }

  /**
   * Switch render mode ('bands' or 'single'); crossfades while playing, switches instantly when idle.
   */
  function setMode(next) {
    if (next !== 'bands' && next !== 'single') return false;
    if (next === 'single' && soloBand && window.AudioReactiveGradient) {
      window.AudioReactiveGradient.setSolo(null);
    }
    mode = next;
    if (fade < 0.01) {
      singleAlpha = mode === 'single' ? 1 : 0;
      bandsAlpha = 1 - singleAlpha;
    }
    return true;
  }

  function handleClick(event) {
    if (!ctx || mode !== 'bands' || (fade < 0.01 && !soloBand) || event.detail === 0 ||
        getComputedStyle(canvas).display === 'none') return;
    if (event.target.closest('a, button, input, select, textarea, label, [contenteditable], #audio-inspector, .audio-player-bar, .theme-toy')) return;
    if (window.getSelection && String(window.getSelection())) return;

    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * width / rect.width;
    const y = (event.clientY - rect.top) * height / rect.height;
    let band = null;
    if (fade >= 0.01 && x >= 0 && x <= width && y >= 0 && y <= playerTopPx) {
      for (let i = DRAW_ORDER.length - 1; i >= 0; i--) {
        const b = DRAW_ORDER[i];
        if (ctx.isPointInPath(curvePath(bandLevels[b], weights[b], BANDS[b].maxHeight).path, x, y)) {
          band = BANDS[b].name === soloBand ? null : BANDS[b].name;
          break;
        }
      }
    }
    if (window.AudioReactiveGradient) window.AudioReactiveGradient.setSolo(band);
  }

  function init() {
    canvas = document.getElementById('waves');
    if (!canvas) return false;
    ctx = canvas.getContext('2d');
    resize();
    document.addEventListener('click', handleClick);
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(resize, 150);
    });
    return true;
  }

  window.Waves = {
    init: init,
    update: update,
    clear: clear,
    isSettled: isSettled,
    getLevels: getLevels,
    setMode: setMode,
    setSolo: function (band) { soloBand = band; },
    getMode: function () { return mode; },
    getBarCount: function () { return barCount; },
    isMobile: function () { return mobile; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
