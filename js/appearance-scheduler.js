/**
 * Zero-input local-time appearance scheduler.
 * Uses the visitor's local Date; no geolocation or browser permission is required.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AppearanceScheduler = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(options) {
    let mode = 'automatic';
    let timer = null;

    function apply() {
      if (mode !== 'automatic') return;
      const current = options.getCurrentTheme();
      const scheduled = options.resolveSchedule(new Date());
      options.applyTheme(current.dayIndex, scheduled.appearance, scheduled.darkness);
      document.documentElement.dataset.themeMode = mode;
    }

    function start() {
      if (!timer) timer = window.setInterval(apply, 60 * 1000);
      apply();
    }

    function setMode(nextMode) {
      if (!['automatic', 'light', 'dark', 'preview'].includes(nextMode)) return;
      mode = nextMode;
      document.documentElement.dataset.themeMode = mode;
      if (mode === 'automatic') apply();
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible') apply();
    }

    function setup() {
      start();
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return {
      setup,
      apply,
      setMode,
      getMode: function () { return mode; }
    };
  }

  return { create };
});
