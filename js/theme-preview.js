/**
 * Inspector-only Light/Dark/Automatic appearance preview.
 * The module owns preview controls and manual transition timing; theme values remain
 * in color-change.js and audio values remain in audio-reactive.js.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioThemePreview = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(options) {
    const buttons = Array.prototype.slice.call(document.querySelectorAll('[data-theme-preview]'));
    const timeInput = document.getElementById('theme-preview-time');
    const status = document.getElementById('theme-preview-status');
    let mode = 'light';
    let simulated = false;
    let manualTransitionTimer = null;
    let manualTintFrame = null;

    function setManualTransition() {
      document.documentElement.classList.add('is-manual-transition');
      window.clearTimeout(manualTransitionTimer);
      if (manualTintFrame) cancelAnimationFrame(manualTintFrame);

      const startedAt = performance.now();
      const updateManualTint = function (now) {
        document.documentElement.style.setProperty(
          '--day-tint',
          options.getTintColor(options.getDayInfo().rgb, options.getAlpha())
        );
        if (now - startedAt < 3050) {
          manualTintFrame = requestAnimationFrame(updateManualTint);
        } else {
          manualTintFrame = null;
        }
      };

      manualTintFrame = requestAnimationFrame(updateManualTint);
      manualTransitionTimer = window.setTimeout(function () {
        document.documentElement.classList.remove('is-manual-transition');
      }, 3050);
    }

    function resolveAppearance(nextMode, timeValue) {
      if (nextMode !== 'automatic') {
        return { appearance: nextMode, darkness: nextMode === 'dark' ? 1 : 0 };
      }
      const parts = simulated ? String(timeValue || '19:00').split(':').map(Number) : null;
      const previewDate = parts
        ? new Date(2000, 0, 1, parts[0] || 0, parts[1] || 0)
        : new Date();
      return options.resolveSchedule(previewDate);
    }

    function set(nextMode, animate = true, preserveSimulation = false) {
      if (!['light', 'dark', 'automatic'].includes(nextMode)) return;
      if (animate && nextMode !== 'automatic') setManualTransition();
      mode = nextMode;
      if (nextMode === 'automatic' && !preserveSimulation) simulated = false;
      if (options.onModeChange) options.onModeChange(preserveSimulation ? 'preview' : nextMode);
      const now = new Date();
      const timeValue = simulated && timeInput
        ? timeInput.value
        : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const preview = resolveAppearance(mode, timeValue);
      const current = options.getCurrentTheme();
      options.applyTheme(current.dayIndex, preview.appearance, preview.darkness);

      buttons.forEach(function (button) {
        const active = button.dataset.themePreview === mode;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });

      if (status) {
        const modeLabel = mode.charAt(0).toUpperCase() + mode.slice(1);
        const resolvedLabel = preview.appearance.charAt(0).toUpperCase() + preview.appearance.slice(1);
        status.textContent = mode === 'automatic'
          ? preview.transition
            ? `Automatic · Transition ${Math.round(preview.darkness * 100)}% at ${timeValue}`
            : `Automatic · ${resolvedLabel} at ${timeValue}`
          : `${modeLabel} · ${resolvedLabel === 'Light' ? 'Current page' : 'Preview'}`;
      }
    }

    function setup() {
      buttons.forEach(function (button) {
        button.addEventListener('click', function () {
          set(button.dataset.themePreview);
        });
      });
      if (timeInput) {
        timeInput.addEventListener('input', function () {
          if (mode === 'automatic') {
            simulated = true;
            set('automatic', false, true);
          }
        });
      }
      set('automatic', false);
    }

    return {
      setup,
      set,
      getMode: function () { return mode; }
    };
  }

  return { create };
});
