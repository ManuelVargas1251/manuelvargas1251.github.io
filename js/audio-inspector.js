/**
 * Audio inspector UI controller.
 * Owns inspector DOM state and delegates audio/wave actions to audio-reactive.js.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioInspector = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORAGE_TAB = 'inspector-tab';
  const STORAGE_MODE = 'inspector-wave-mode';

  function readStored(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }

  function writeStored(key, value) {
    try { window.localStorage.setItem(key, value); } catch (err) { /* private mode */ }
  }

  function toDbFs(normalized) {
    if (normalized <= 0.005) return '-∞ dBFS';
    return `${Math.max(-60, 20 * Math.log10(normalized)).toFixed(1)} dBFS`;
  }

  function create(options) {
    const ui = {};
    let activeTab = 'waves';
    let lastArgs = null;

    function cacheElements() {
      ui.panel = document.getElementById('audio-inspector');
      ui.status = document.getElementById('inspector-audio-status');
      ui.sourceBadge = document.getElementById('inspector-source-badge');
      ui.closeBtn = document.getElementById('inspector-close-btn');
      ui.tabs = Array.prototype.slice.call(document.querySelectorAll('.inspector-tab'));
      ui.tabPanels = {
        waves: document.getElementById('inspector-tab-waves'),
        gradient: document.getElementById('inspector-tab-gradient')
      };
      ui.modeBtns = Array.prototype.slice.call(document.querySelectorAll('[data-wave-mode]'));
      ui.soloBtns = Array.prototype.slice.call(document.querySelectorAll('[data-solo-band]'));
      ui.soloStatus = document.getElementById('solo-status');
      ui.waveBassPct = document.getElementById('pct-wave-bass');
      ui.waveBassBar = document.getElementById('bar-wave-bass');
      ui.waveMidPct = document.getElementById('pct-wave-mid');
      ui.waveMidBar = document.getElementById('bar-wave-mid');
      ui.waveHighPct = document.getElementById('pct-wave-high');
      ui.waveHighBar = document.getElementById('bar-wave-high');
      ui.fftSize = document.getElementById('val-fft-size');
      ui.sampleRate = document.getElementById('val-sample-rate');
      ui.waveBars = document.getElementById('val-wave-bars');
      ui.waveLayout = document.getElementById('val-wave-layout');
      ui.waveMode = document.getElementById('val-wave-mode');
      ui.loudnessDb = document.getElementById('val-loudness-db');
      ui.loudnessPct = document.getElementById('pct-loudness');
      ui.loudnessBar = document.getElementById('bar-loudness');
      ui.bassDb = document.getElementById('val-bass-db');
      ui.bassPct = document.getElementById('pct-bass');
      ui.bassBar = document.getElementById('bar-bass');
      ui.tintAlpha = document.getElementById('val-tint-alpha');
      ui.colorSwatch = document.getElementById('inspector-color-swatch');
      ui.dayColor = document.getElementById('val-day-color');
      ui.pulseRadius = document.getElementById('val-pulse-radius');
      ui.pulseXy = document.getElementById('val-pulse-xy');
      ui.gradientAngle = document.getElementById('val-gradient-angle');
      ui.angleNeedle = document.getElementById('angle-needle');
      ui.gradientPos = document.getElementById('val-gradient-pos');
      ui.bgScale = document.getElementById('val-bg-scale');
      ui.audioContext = document.getElementById('val-audio-context');
    }

    function setBar(percent, bar, level) {
      if (percent) percent.textContent = `${(level * 100).toFixed(0)}%`;
      if (bar) bar.style.width = `${Math.min(100, level * 100).toFixed(1)}%`;
    }

    function updateWavesTab() {
      const snapshot = options.getSnapshot();
      const waves = window.Waves;
      if (!waves) return;
      const levels = waves.getLevels();
      setBar(ui.waveBassPct, ui.waveBassBar, levels.bass);
      setBar(ui.waveMidPct, ui.waveMidBar, levels.mid);
      setBar(ui.waveHighPct, ui.waveHighBar, levels.high);
      if (ui.fftSize) ui.fftSize.textContent = snapshot.spectrumAnalyser ? String(snapshot.spectrumAnalyser.fftSize) : '1024';
      if (ui.sampleRate) ui.sampleRate.textContent = snapshot.audioContext ? `${snapshot.audioContext.sampleRate} Hz` : '- Hz';
      if (ui.waveBars) ui.waveBars.textContent = String(waves.getBarCount());
      if (ui.waveLayout) ui.waveLayout.textContent = waves.isMobile() ? 'mobile' : 'desktop';
      if (ui.waveMode) ui.waveMode.textContent = waves.getMode();
    }

    function update(args) {
      lastArgs = args;
      const values = args[0];
      const dayInfo = options.getDayInfo();
      const snapshot = options.getSnapshot();
      const isBuffering = values.isPlaying && snapshot.audio && snapshot.audio.readyState < 3 && !snapshot.audio.paused;

      if (ui.status) {
        ui.status.textContent = isBuffering ? '⏳ Buffering' : values.isPlaying ? '▶ Playing' : '○ Idle';
        ui.status.className = `inspector-status${isBuffering ? ' is-buffering' : values.isPlaying ? ' is-active' : ''}`;
      }
      if (ui.panel) ui.panel.classList.toggle('is-active', values.isPlaying && !isBuffering);
      if (ui.sourceBadge) ui.sourceBadge.textContent = options.getSourceLabel();
      if (!ui.panel || ui.panel.classList.contains('is-collapsed')) return;
      if (activeTab === 'waves') {
        updateWavesTab();
        return;
      }

      if (ui.loudnessDb) ui.loudnessDb.textContent = toDbFs(values.loudness);
      if (ui.loudnessPct) ui.loudnessPct.textContent = `${(values.loudness * 100).toFixed(0)}%`;
      if (ui.loudnessBar) ui.loudnessBar.style.width = `${Math.min(100, values.loudness * 100).toFixed(1)}%`;
      if (ui.bassDb) ui.bassDb.textContent = toDbFs(values.bass);
      if (ui.bassPct) ui.bassPct.textContent = `${(values.bass * 100).toFixed(0)}%`;
      if (ui.bassBar) ui.bassBar.style.width = `${Math.min(100, values.bass * 100).toFixed(1)}%`;
      if (ui.tintAlpha) ui.tintAlpha.textContent = values.alpha.toFixed(3);
      if (ui.colorSwatch) {
        ui.colorSwatch.style.backgroundColor = dayInfo.hex;
        ui.colorSwatch.style.boxShadow = `0 0 8px ${dayInfo.hex}`;
      }
      if (ui.dayColor) {
        ui.dayColor.textContent = dayInfo.hex;
        ui.dayColor.style.color = dayInfo.hex;
      }
      if (ui.pulseRadius) ui.pulseRadius.textContent = `${values.phaseDeg.toFixed(0)}°`;
      if (ui.pulseXy) ui.pulseXy.textContent = `Auto-gain ×${values.gain.toFixed(2)}`;
      if (ui.gradientAngle) ui.gradientAngle.textContent = `${values.angleDeg.toFixed(1)}°`;
      if (ui.angleNeedle) ui.angleNeedle.style.transform = `rotate(${values.angleDeg.toFixed(1)}deg)`;
      if (ui.gradientPos) ui.gradientPos.textContent = `${values.posPercent.toFixed(1)}%`;
      if (ui.bgScale) ui.bgScale.textContent = `${values.speed.toFixed(2)} rad/s`;
      if (ui.audioContext) {
        const state = snapshot.audioContext ? snapshot.audioContext.state : 'idle';
        ui.audioContext.textContent = state;
        ui.audioContext.style.color = state === 'running' ? '#219653' : '#888';
      }
    }

    function refresh() {
      if (lastArgs) update(lastArgs);
    }

    function setActiveTab(name, focusTab) {
      activeTab = name === 'gradient' ? 'gradient' : 'waves';
      ui.tabs.forEach(function (tab) {
        const selected = tab.dataset.tab === activeTab;
        tab.classList.toggle('is-active', selected);
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        if (selected && focusTab) tab.focus();
      });
      Object.keys(ui.tabPanels).forEach(function (key) {
        ui.tabPanels[key].hidden = key !== activeTab;
      });
      writeStored(STORAGE_TAB, activeTab);
      refresh();
    }

    function setSolo(band) {
      ui.soloBtns.forEach(function (button) {
        const selected = button.dataset.soloBand === band;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      if (ui.soloStatus) {
        ui.soloStatus.textContent = band
          ? `Solo: ${band.charAt(0).toUpperCase()}${band.slice(1)}`
          : 'Solo off. Click a wave or use the solo buttons.';
      }
    }

    function setWaveMode(mode) {
      if (!options.setWaveMode(mode)) return false;
      ui.modeBtns.forEach(function (button) {
        const selected = button.dataset.waveMode === mode;
        button.classList.toggle('is-active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      ui.soloBtns.forEach(function (button) { button.disabled = mode !== 'bands'; });
      writeStored(STORAGE_MODE, mode);
      refresh();
      return true;
    }

    function setup() {
      cacheElements();
      if (!ui.panel) return false;

      if (ui.closeBtn) {
        ui.closeBtn.addEventListener('click', function () {
          ui.panel.classList.add('is-collapsed');
          const toggle = document.getElementById('visualizer-toggle-btn');
          if (toggle) {
            toggle.setAttribute('aria-expanded', 'false');
            toggle.classList.remove('active', 'is-active');
          }
        });
      }

      const toggle = document.getElementById('visualizer-toggle-btn');
      if (toggle) {
        toggle.setAttribute('aria-expanded', 'false');
        toggle.classList.remove('active', 'is-active');
        toggle.addEventListener('click', function (event) {
          const collapsed = ui.panel.classList.toggle('is-collapsed');
          toggle.setAttribute('aria-expanded', String(!collapsed));
          toggle.classList.toggle('active', !collapsed);
          toggle.classList.toggle('is-active', !collapsed);
          if (!collapsed) refresh();
          if (event.detail > 0) toggle.blur();
        });
      }

      ui.panel.addEventListener('click', function (event) {
        const button = event.target.closest('button');
        if (event.detail > 0 && button && document.activeElement === button) button.blur();
      });
      ui.tabs.forEach(function (tab, index) {
        tab.addEventListener('click', function () { setActiveTab(tab.dataset.tab, false); });
        tab.addEventListener('keydown', function (event) {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const step = event.key === 'ArrowRight' ? 1 : -1;
          const next = ui.tabs[(index + step + ui.tabs.length) % ui.tabs.length];
          setActiveTab(next.dataset.tab, true);
        });
      });
      ui.modeBtns.forEach(function (button) {
        button.addEventListener('click', function () { setWaveMode(button.dataset.waveMode); });
      });
      ui.soloBtns.forEach(function (button) {
        button.addEventListener('click', function () {
          options.setSolo(options.getSolo() === button.dataset.soloBand ? null : button.dataset.soloBand);
        });
      });
      window.addEventListener('daythemechange', function () {
        refresh();
      });
      setActiveTab(readStored(STORAGE_TAB), false);
      setWaveMode(readStored(STORAGE_MODE) === 'single' ? 'single' : 'bands');
      return true;
    }

    return {
      setup,
      update,
      refresh,
      setSolo,
      setWaveMode,
      getPanel: function () { return ui.panel; }
    };
  }

  return { create };
});
