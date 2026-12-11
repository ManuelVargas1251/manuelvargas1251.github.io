/**
 * Audio-Reactive Background Gradients & Audio Inspector
 * 
 * Features:
 * - Hooks into existing #site-audio-player with a single Web Audio AudioContext & AnalyserNode (fftSize = 128).
 * - Calibrated analyser range (-80 to -20 dB) plus slow-release auto-gain for compressed radio and quiet playlist tracks.
 * - Live Audio Inspector (Waves and Gradient tabs) showing loudness, bass, wave bands and all animation parameters in real time.
 * - Layered visual animation: slow linear-gradient aurora drift (angle + stop positions) wide day-tint band that blooms with bass.
 * - Streamlined live status detection: Buffering, Live Radio, and Playlist awareness.
 * - Zero-waste lifecycle: pauses RAF on mobile screen lock/tab hide (document.visibilitychange).
 * - Respects prefers-reduced-motion accessibility preferences.
 * - Global Spacebar keyboard shortcut to toggle audio play/pause (ignoring text inputs and form fields).
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioReactiveGradient = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Mobile browsers restrict stream analysis (and createMediaElementSource can mute cross-origin audio on iOS)
  const audioReactiveDisabled = !!(window.Device && window.Device.isMobile());

  // Baseline alpha matching color-change.js resting day-tint state
  const BASELINE_ALPHA = 0.12;

  // Analyser node dynamic calibration constants
  const ANALYSER_MIN_DB = -80.0;
  const ANALYSER_MAX_DB = -20.0;

  // Measured Bassdrive radio peaks (normalized analyser output) with these dB bounds
  const LOUDNESS_REF = 0.34;
  const BASS_REF = 0.73;
  // Auto-gain peak tracker: floor limits amplification of near-silence, decay is per frame
  const PEAK_FLOOR_RATIO = 0.4;
  const PEAK_DECAY = 0.999;
  const PEAK_HEADROOM = 1.1;

  // Aurora drift (radians per second) and resting gradient geometry
  const BASE_SPEED = 0.25;
  const BASS_SPEED_BOOST = 0.9;
  const REST_ANGLE = 135;
  const REST_POS = 50;
  const MAX_ALPHA = 0.20;
  // Tint color is the day color mixed toward white; weight is its effective day-color strength
  const TINT_WHITE_MIX = 0.8;

  // Module state
  let audio = null;
  const audioEngine = window.AudioEngine.create({
    disabled: audioReactiveDisabled,
    minDecibels: ANALYSER_MIN_DB,
    maxDecibels: ANALYSER_MAX_DB
  });
  let soloBand = null;

  let isLoopRunning = false;
  let animationFrameId = null;
  let isEnabled = true;

  // Interpolated visual values
  let currentLoudness = 0;
  let currentBass = 0;
  let currentArcEnergy = 0;
  let currentAlpha = BASELINE_ALPHA;
  let currentAngle = REST_ANGLE;
  let currentPos = REST_POS;
  let currentSpeed = BASE_SPEED;
  let phase = 0;
  let lastTimestamp = 0;
  let peakLoudness = LOUDNESS_REF;
  let peakBass = BASS_REF;

  // Accessibility motion preference
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let prefersReducedMotion = motionQuery ? motionQuery.matches : false;

  let inspector = null;
  let themePreview = null;
  let appearanceScheduler = null;
  let arcSpeedFrame = null;

  function setArcBand(nextBand) {
    const band = nextBand || 'full';
    const controls = document.querySelector('.audio-controls-wrapper');
    if (!controls) return;
    controls.dataset.audioBand = band;

    const targetRate = band === 'bass'
      ? 0.9 / 1.3
      : band === 'mid'
        ? 0.9 / 0.95
        : band === 'high'
          ? 0.9 / 0.55
          : 1;
    const arcs = document.querySelectorAll('.audio-live-strand, #audio-live-day-gradient');
    const animations = Array.from(arcs).flatMap(function (element) {
      return element.getAnimations ? element.getAnimations() : [];
    });
    if (!animations.length) {
      if (arcSpeedFrame) cancelAnimationFrame(arcSpeedFrame);
      arcSpeedFrame = requestAnimationFrame(function () {
        arcSpeedFrame = null;
        setArcBand(band);
      });
      return;
    }

    if (arcSpeedFrame) cancelAnimationFrame(arcSpeedFrame);
    const initialRates = animations.map(function (animation) { return animation.playbackRate; });
    const startedAt = performance.now();
    function ramp(timestamp) {
      const progress = Math.min(1, (timestamp - startedAt) / 900);
      const eased = progress * (2 - progress);
      animations.forEach(function (animation, index) {
        const rate = initialRates[index] + (targetRate - initialRates[index]) * eased;
        if (animation.updatePlaybackRate) animation.updatePlaybackRate(rate);
        else animation.playbackRate = rate;
      });
      if (progress < 1) arcSpeedFrame = requestAnimationFrame(ramp);
      else arcSpeedFrame = null;
    }
    arcSpeedFrame = requestAnimationFrame(ramp);
  }

  /**
   * Linear interpolation helper
   */
  function lerp(start, end, factor) {
    return start + (end - start) * factor;
  }

  /**
   * Parse hex or rgb color string into an { r, g, b } object
   */
  function parseColorToRgb(colorStr) {
    if (!colorStr) return null;
    const str = colorStr.trim();

    if (str.startsWith('#')) {
      let hex = str.slice(1);
      if (hex.length === 3) {
        hex = hex.split('').map(c => c + c).join('');
      }
      if (hex.length >= 6) {
        return {
          r: parseInt(hex.substring(0, 2), 16),
          g: parseInt(hex.substring(2, 4), 16),
          b: parseInt(hex.substring(4, 6), 16)
        };
      }
    }

    const rgbMatch = str.match(/rgba?\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgbMatch) {
      return {
        r: parseInt(rgbMatch[1], 10),
        g: parseInt(rgbMatch[2], 10),
        b: parseInt(rgbMatch[3], 10)
      };
    }

    return null;
  }

  /**
   * Light day-color tint: pulsing strength never darkens the page the way a raw dark day color would.
   */
  function pastelTint(rgb, weight) {
    const current = window.getCurrentDayTheme ? window.getCurrentDayTheme().resolved : null;
    const state = window.getCurrentDayTheme ? window.getCurrentDayTheme() : null;
    const manual = document.documentElement.classList.contains('is-manual-transition');
    const darkness = manual
      ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--theme-darkness')) || 0
      : state ? state.darkness : 0;
    const blended = state && window.getResolvedDayTheme
      ? window.getResolvedDayTheme(state.dayIndex, 'light', darkness)
      : null;
    const tintRgb = blended ? parseColorToRgb(blended.accent) : { r: rgb.r, g: rgb.g, b: rgb.b };
    const tint = current && blended ? blended.effects.tint : {
      mixTarget: { r: 255, g: 255, b: 255 },
      mixAmount: TINT_WHITE_MIX,
      alphaScale: 1 / (1 - TINT_WHITE_MIX)
    };
    const mix = (c, target) => Math.round(c * (1 - tint.mixAmount) + target * tint.mixAmount);
    const a = Math.min(1, weight * tint.alphaScale);
    const pastel = {
      r: mix(tintRgb.r, tint.mixTarget.r),
      g: mix(tintRgb.g, tint.mixTarget.g),
      b: mix(tintRgb.b, tint.mixTarget.b)
    };
    const surface = getComputedStyle(document.documentElement).getPropertyValue('--gradient-start').trim();
    const surfaceRgb = parseColorToRgb(surface) || { r: 255, g: 255, b: 255 };
    return `rgb(${Math.round(pastel.r * (0.32 + a) + surfaceRgb.r * (0.68 - a))}, ${Math.round(pastel.g * (0.32 + a) + surfaceRgb.g * (0.68 - a))}, ${Math.round(pastel.b * (0.32 + a) + surfaceRgb.b * (0.68 - a))})`;
  }

  /**
   * Retrieve active day theme info
   */
  function getActiveDayInfo() {
    let rawColor = '';
    if (typeof document !== 'undefined' && document.documentElement) {
      rawColor = document.documentElement.style.getPropertyValue('--day-color') ||
                 getComputedStyle(document.documentElement).getPropertyValue('--day-color');
    }

    let parsed = parseColorToRgb(rawColor);
    let hexStr = rawColor ? rawColor.trim() : '';

    if (!parsed) {
      const today = new Date().getDay();
      const theme = window.getDayTheme && window.getDayTheme(today);
      hexStr = theme ? theme.accent : '#b83b68';
      parsed = parseColorToRgb(hexStr);
    }

    return {
      rgb: parsed || { r: 184, g: 59, b: 104 },
      hex: hexStr || '#b83b68'
    };
  }

  /**
   * Safely resume AudioContext if suspended
   */
  function ensureAudioContextResumed() {
    audioEngine.resume();
  }

  /**
   * Initialize Web Audio API components once on user interaction
   */
  function initAudioContext() {
    if (!audio) {
      audio = document.getElementById('site-audio-player');
      if (!audio) return false;
    }
    return audioEngine.init(audio);
  }
  // Set the solo band for audio output (full, bass, mid, high)
  function setSolo(band) {
    if (band !== null && band !== 'bass' && band !== 'mid' && band !== 'high') {
      console.warn('[AudioReactive] Invalid solo band:', band);
      return false;
    }
    if (band && (!window.Waves || window.Waves.getMode() !== 'bands' || !initAudioContext())) return false;
    if (band === soloBand) return true;
    if (!audioEngine.setSolo(band)) return false;
    soloBand = band;
    setArcBand(soloBand);
    if (window.Waves) window.Waves.setSolo(band);
    if (inspector) inspector.setSolo(band);
    return true;
  }

  /**
   * Get active audio source label for the inspector header
   */
  function getAudioSourceLabel() {
    if (!audio) return 'Playlist';
    const src = audio.src || '';
    if (src.includes('bassdrive') || src.includes('/stream')) {
      return '🔴 Bassdrive Radio (Live)';
    }
    const trackTitle = document.getElementById('player-track-title');
    if (trackTitle && trackTitle.textContent) {
      return trackTitle.textContent;
    }
    return 'Manuel - Me Now (Edit)';
  }

  /**
   * Update the Audio Inspector in index.html
   */
  function updateInspectorUI(loudness, bass, alpha, speed, angleDeg, posPercent, phaseDeg, gain, isPlaying) {
    if (inspector) {
      inspector.update([{
        loudness, bass, alpha, speed, angleDeg, posPercent, phaseDeg, gain, isPlaying
      }]);
    }
  }

  /**
   * Apply CSS custom properties to :root for organic breathing and pulsing
   */
  function applyCssModulations(alpha, angleDeg, posPercent) {
    const root = document.documentElement;
    const dayInfo = getActiveDayInfo();
    const rgb = dayInfo.rgb;

    root.style.setProperty('--day-tint', pastelTint(rgb, alpha));
    root.style.setProperty('--gradient-angle', `${angleDeg.toFixed(1)}deg`);
    root.style.setProperty('--aurora-pos-a', `${posPercent.toFixed(1)}%`);

    // Raw reactive values for extended CSS styling
    root.style.setProperty('--audio-loudness', currentLoudness.toFixed(3));
    root.style.setProperty('--audio-bass', currentBass.toFixed(3));
    root.style.setProperty('--audio-arc-band', soloBand || 'full');
    const darkness = Math.min(1, Math.max(
      0,
      parseFloat(getComputedStyle(root).getPropertyValue('--theme-darkness')) || 0
    ));
    root.style.setProperty('--audio-arc-saturation', (
      lerp(2, 1.45, darkness) + currentArcEnergy * lerp(1, 0.8, darkness)
    ).toFixed(3));
    root.style.setProperty('--audio-arc-brightness', (
      lerp(0.68, 1.35, darkness) + currentArcEnergy * lerp(0.16, 0.45, darkness)
    ).toFixed(3));
    root.style.setProperty('--audio-arc-contrast', (
      lerp(1.28, 1.12, darkness) + currentArcEnergy * lerp(0.27, 0.25, darkness)
    ).toFixed(3));
  }

  /**
   * Reset CSS custom properties to default resting values
   */
  function resetCssModulations() {
    const root = document.documentElement;
    const dayInfo = getActiveDayInfo();
    const rgb = dayInfo.rgb;

    root.classList.remove('audio-reactive');
    root.style.setProperty('--day-tint', pastelTint(rgb, BASELINE_ALPHA));
    root.style.setProperty('--gradient-angle', `${REST_ANGLE}deg`);
    root.style.setProperty('--aurora-pos-a', `${REST_POS}%`);
    root.style.setProperty('--audio-loudness', '0');
    root.style.setProperty('--audio-bass', '0');
    root.style.setProperty('--audio-arc-band', soloBand || 'full');
    setArcBand(soloBand);
    root.style.setProperty('--audio-arc-saturation',
      document.documentElement.dataset.themeAppearance === 'dark' ? '1.45' : '2');
    root.style.setProperty('--audio-arc-brightness',
      document.documentElement.dataset.themeAppearance === 'dark' ? '1.35' : '0.68');
    root.style.setProperty('--audio-arc-contrast',
      document.documentElement.dataset.themeAppearance === 'dark' ? '1.12' : '1.28');

    currentLoudness = 0;
    currentBass = 0;
    currentArcEnergy = 0;
    currentAlpha = BASELINE_ALPHA;
    currentAngle = REST_ANGLE;
    currentPos = REST_POS;
    currentSpeed = BASE_SPEED;
    phase = 0;
    if (window.Waves) window.Waves.clear();

    updateInspectorUI(0, 0, BASELINE_ALPHA, BASE_SPEED, REST_ANGLE, REST_POS, 0, 1, false);
  }

  function resetPeakTracking() {
    peakLoudness = LOUDNESS_REF;
    peakBass = BASS_REF;
  }

  /**
   * Auto-gain: scale a raw level by its slowly decaying peak so compressed radio
   * and quieter local tracks both span the usable 0..1 range without pinning.
   */
  function normalizeLevels() {
    peakLoudness = Math.max(currentLoudness, peakLoudness * PEAK_DECAY, LOUDNESS_REF * PEAK_FLOOR_RATIO);
    peakBass = Math.max(currentBass, peakBass * PEAK_DECAY, BASS_REF * PEAK_FLOOR_RATIO);
    const loudRef = peakLoudness * PEAK_HEADROOM;
    // Bass is contrast-stretched so only hits near the tracked peak bloom the band
    const bassRatio = currentBass / peakBass;
    return {
      loud: Math.min(1, currentLoudness / loudRef),
      bass: Math.min(1, Math.max(0, (bassRatio - 0.5) / 0.5)),
      gain: LOUDNESS_REF / loudRef
    };
  }

  /**
   * Main requestAnimationFrame animation loop
   */
  function renderFrame(timestamp) {
    if (!isLoopRunning) return;

    const dt = lastTimestamp ? Math.min(0.1, (timestamp - lastTimestamp) / 1000) : 0.016;
    lastTimestamp = timestamp;

    const isPlaybackActive = audio && !audio.paused && !audio.ended;
    const engine = audioEngine.getSnapshot();

    if (isPlaybackActive && engine.analyser && engine.data && !prefersReducedMotion && isEnabled) {
      engine.analyser.getByteFrequencyData(engine.data);

      let sum = 0;
      for (let i = 0; i < engine.data.length; i++) {
        sum += engine.data[i];
      }
      const targetLoudness = sum / (engine.data.length * 255);

      // Bass: bins 1-3, centered on bin 2
      const targetBass = ((engine.data[1] || 0) * 0.25 + (engine.data[2] || 0) * 0.50 + (engine.data[3] || 0) * 0.25) / 255;

      currentLoudness = lerp(currentLoudness, targetLoudness, 0.14);
      currentBass = lerp(currentBass, targetBass, 0.20);
      const level = normalizeLevels();
      const bandAverage = (start, end) => {
        let total = 0;
        for (let i = start; i <= end; i++) total += engine.data[i] || 0;
        return total / ((end - start + 1) * 255);
      };
      const targetArcEnergy = soloBand === 'bass'
        ? level.bass
        : soloBand === 'mid'
          ? Math.min(1, bandAverage(4, 15) * 2.2)
          : soloBand === 'high'
            ? Math.min(1, bandAverage(16, engine.data.length - 1) * 4)
            : Math.min(1, level.bass * 0.7 + level.loud * 0.3);
      currentArcEnergy = lerp(
        currentArcEnergy,
        targetArcEnergy,
        targetArcEnergy > currentArcEnergy ? 0.35 : 0.08
      );

      const targetAlpha = Math.min(MAX_ALPHA, BASELINE_ALPHA + level.loud * 0.02 + level.bass * 0.06);
      // Fast attack on kicks, slower release
      currentAlpha = lerp(currentAlpha, targetAlpha, targetAlpha > currentAlpha ? 0.30 : 0.08);

      // Integrated phase keeps the drift continuous when speed changes
      currentSpeed = lerp(currentSpeed, BASE_SPEED + level.bass * BASS_SPEED_BOOST, 0.05);
      phase += dt * currentSpeed;

      const targetAngle = REST_ANGLE + 25 * Math.sin(phase) + level.bass * 6;
      const targetPos = REST_POS + 15 * Math.sin(phase * 0.63 + 1.3) + level.bass * 4;
      currentAngle = lerp(currentAngle, targetAngle, 0.08);
      currentPos = lerp(currentPos, targetPos, 0.08);

      document.documentElement.classList.add('audio-reactive');
      applyCssModulations(currentAlpha, currentAngle, currentPos);
      if (window.Waves) {
        engine.spectrumAnalyser.getByteFrequencyData(engine.spectrumData);
        window.Waves.update(engine.spectrumData, dt, getActiveDayInfo().rgb, true, engine.context.sampleRate);
      }
      updateInspectorUI(currentLoudness, currentBass, currentAlpha, currentSpeed, currentAngle, currentPos, (phase * 180 / Math.PI) % 360, level.gain, true);

      animationFrameId = requestAnimationFrame(renderFrame);
    } else {
      // Decay to the static resting state, then stop the loop
      currentLoudness = lerp(currentLoudness, 0, 0.15);
      currentBass = lerp(currentBass, 0, 0.15);
      currentArcEnergy = lerp(currentArcEnergy, 0, 0.12);
      currentAlpha = lerp(currentAlpha, BASELINE_ALPHA, 0.12);
      currentSpeed = lerp(currentSpeed, BASE_SPEED, 0.1);
      currentAngle = lerp(currentAngle, REST_ANGLE, 0.1);
      currentPos = lerp(currentPos, REST_POS, 0.1);
      if (window.Waves) window.Waves.update(null, dt, getActiveDayInfo().rgb, false);

      const settled = Math.abs(currentAlpha - BASELINE_ALPHA) <= 0.002 &&
        currentBass <= 0.005 &&
        Math.abs(currentAngle - REST_ANGLE) <= 0.3 &&
        Math.abs(currentPos - REST_POS) <= 0.3 &&
        (!window.Waves || window.Waves.isSettled());

      if (!settled) {
        applyCssModulations(currentAlpha, currentAngle, currentPos);
        updateInspectorUI(currentLoudness, currentBass, currentAlpha, currentSpeed, currentAngle, currentPos, (phase * 180 / Math.PI) % 360, 1, false);
        animationFrameId = requestAnimationFrame(renderFrame);
      } else {
        resetCssModulations();
        stopAnimationLoop();
      }
    }
  }

  /**
   * Start requestAnimationFrame loop if not already running
   */
  function startAnimationLoop() {
    if (isLoopRunning) return;
    if (audioReactiveDisabled) return;
    if (prefersReducedMotion || !isEnabled) return;
    if (document.visibilityState === 'hidden') return;
    if (!audio || audio.paused || audio.ended) return;

    isLoopRunning = true;
    lastTimestamp = 0;
    animationFrameId = requestAnimationFrame(renderFrame);
  }

  /**
   * Stop requestAnimationFrame loop and cancel pending frame
   */
  function stopAnimationLoop() {
    isLoopRunning = false;
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
  }

  /**
   * Global keyboard shortcuts (Spacebar playback and desktop I inspector toggle)
   */
  function handleKeyDown(event) {
    const isSpace = event.key === ' ' || event.code === 'Space';
    const isInspectorShortcut = event.key.toLowerCase() === 'i' && !audioReactiveDisabled;
    const isDarkShortcut = event.key.toLowerCase() === 'd' && !audioReactiveDisabled;
    if (!isSpace && !isInspectorShortcut && !isDarkShortcut) return;
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;

    const target = event.target;
    const isInput = (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable ||
      (target.closest && target.closest('input, textarea, select, [contenteditable="true"]'))
    );

    if (isInput) return;

    // Preserve native button / link keyboard triggers for Spacebar
    if (isSpace && (target.tagName === 'BUTTON' || target.tagName === 'A')) {
      return;
    }

    if (isInspectorShortcut) {
      const btnVisualizer = document.getElementById('visualizer-toggle-btn');
      if (btnVisualizer && getComputedStyle(btnVisualizer).display !== 'none') {
        event.preventDefault();
        btnVisualizer.click();
      }
      return;
    }

    if (isDarkShortcut) {
      event.preventDefault();
      if (themePreview) themePreview.set('dark');
      return;
    }

    if (!audio) {
      audio = document.getElementById('site-audio-player');
      if (!audio) return;
    }

    // Prevent default browser page scrolling on Spacebar
    event.preventDefault();

    initAudioContext();

    if (audio.paused) {
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch(function (err) {
          console.warn('[AudioReactive] Spacebar play prevented:', err);
        });
      }
    } else {
      audio.pause();
    }
  }

  /**
   * One-time user interaction listener to wake / initialize AudioContext
   */
  function handleFirstInteraction() {
    initAudioContext();
    ensureAudioContextResumed();

    // Clean up one-time wake listeners
    window.removeEventListener('pointerdown', handleFirstInteraction);
    window.removeEventListener('touchstart', handleFirstInteraction);
    window.removeEventListener('keydown', handleFirstInteraction);
  }

  /**
   * Hook lifecycle events to audio player and window
   */
  function setupEventListeners() {
    if (!audio) return;

    // Initialize context and start loop when audio starts playing
    audio.addEventListener('play', function () {
      initAudioContext();
      ensureAudioContextResumed();
      startAnimationLoop();
    });

    audio.addEventListener('playing', function () {
      ensureAudioContextResumed();
      startAnimationLoop();
    });

    // Stream reconnects and wake-from-sleep stalls can leave the context suspended
    audio.addEventListener('waiting', ensureAudioContextResumed);
    audio.addEventListener('stalled', ensureAudioContextResumed);

    // New source has a different loudness profile
    audio.addEventListener('loadstart', resetPeakTracking);

    // Gracefully handle pause and track end
    audio.addEventListener('pause', function () {
      // Loop continues momentarily to lerp gracefully to resting state, then halts
      if (!isLoopRunning && (currentBass > 0.005 || Math.abs(currentAlpha - BASELINE_ALPHA) > 0.002 || Math.abs(currentAngle - REST_ANGLE) > 0.3 || (window.Waves && !window.Waves.isSettled()))) {
        isLoopRunning = true;
        lastTimestamp = 0;
        animationFrameId = requestAnimationFrame(renderFrame);
      } else {
        updateInspectorUI(0, 0, BASELINE_ALPHA, BASE_SPEED, REST_ANGLE, REST_POS, 0, 1, false);
      }
    });

    audio.addEventListener('ended', function () {
      resetCssModulations();
      stopAnimationLoop();
    });

    // Mobile / tab switching optimization: document.visibilitychange
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        // Completely pause animation loop when tab is hidden or phone locked (Zero waste)
        stopAnimationLoop();
      } else if (document.visibilityState === 'visible') {
        ensureAudioContextResumed();
        if (audio && !audio.paused && !audio.ended && !prefersReducedMotion && isEnabled) {
          startAnimationLoop();
        } else if (!isLoopRunning) {
          // Paused while hidden: drop any frozen mid-decay frame
          resetCssModulations();
        }
      }
    });

    // Respect user accessibility prefers-reduced-motion setting dynamically
    if (motionQuery) {
      motionQuery.addEventListener('change', function (e) {
        prefersReducedMotion = e.matches;
        if (prefersReducedMotion) {
          stopAnimationLoop();
          resetCssModulations();
        } else if (audio && !audio.paused && !audio.ended && document.visibilityState === 'visible' && isEnabled) {
          startAnimationLoop();
        }
      });
    }

    // Attach global keyboard shortcuts
    document.addEventListener('keydown', handleKeyDown);

    // One-time interaction listeners for audio context initialization
    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true, once: true });
    window.addEventListener('touchstart', handleFirstInteraction, { passive: true, once: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true, once: true });

    window.addEventListener('daythemechange', function () {
      const dayInfo = getActiveDayInfo();
      document.documentElement.style.setProperty(
        '--day-tint',
        pastelTint(dayInfo.rgb, currentAlpha)
      );
      if (inspector) inspector.refresh();
    });
  }

  /**
   * Main module initialization
   */
  function init() {
    audio = document.getElementById('site-audio-player');
    if (!audio) {
      return false;
    }

    // Ensure audio element has crossorigin="anonymous" for Web Audio CORS compatibility
    if (!audio.crossOrigin) {
      audio.crossOrigin = 'anonymous';
    }

    inspector = window.AudioInspector.create({
      getSnapshot: function () {
        const engine = audioEngine.getSnapshot();
        return { audio, audioContext: engine.context, spectrumAnalyser: engine.spectrumAnalyser };
      },
      getDayInfo: getActiveDayInfo,
      getSourceLabel: getAudioSourceLabel,
      getSolo: function () { return soloBand; },
      setSolo: setSolo,
      setWaveMode: function (mode) {
        if (!window.Waves || !window.Waves.setMode(mode)) return false;
        return true;
      }
    });
    inspector.setup();
    setupEventListeners();
    themePreview = window.AudioThemePreview.create({
      getTintColor: pastelTint,
      getDayInfo: getActiveDayInfo,
      getAlpha: function () { return currentAlpha; },
      getCurrentTheme: window.getCurrentDayTheme,
      applyTheme: window.applyDayTheme,
      resolveSchedule: window.resolveAppearanceSchedule,
      onModeChange: function (mode) {
        if (appearanceScheduler) appearanceScheduler.setMode(mode);
      }
    });
    themePreview.setup();
    appearanceScheduler = window.AppearanceScheduler.create({
      getCurrentTheme: window.getCurrentDayTheme,
      resolveSchedule: window.resolveAppearanceSchedule,
      applyTheme: window.applyDayTheme
    });
    appearanceScheduler.setup();
    resetCssModulations();

    return true;
  }

  // Auto-initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Public module API
  return {
    init: init,
    initAudioContext: initAudioContext,
    start: startAnimationLoop,
    stop: stopAnimationLoop,
    reset: resetCssModulations,
    getAudioContext: function () { return audioEngine.getSnapshot().context; },
    getAnalyser: function () { return audioEngine.getSnapshot().analyser; },
    setSolo: setSolo,
    getSolo: function () { return soloBand; },
    getLoudness: function () { return currentLoudness; },
    getBass: function () { return currentBass; },
    setEnabled: function (enabled) {
      isEnabled = !!enabled;
      if (!isEnabled) {
        resetCssModulations();
        stopAnimationLoop();
      } else if (audio && !audio.paused && !audio.ended) {
        startAnimationLoop();
      }
    }
  };
});
