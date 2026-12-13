/**
 * Device detection. Loaded in <head> so the is-mobile-device class is set before first paint.
 * Mobile browsers restrict real-time audio analysis of streams, so audio visuals,
 * the Audio Inspector and the waves canvas are disabled there; CSS provides an ambient drift instead.
 */
(function () {
  'use strict';

  const MOBILE_MAX_WIDTH = 768;
  const userAgent = navigator.userAgent || '';

  function isMobileDevice() {
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
    // iPadOS reports a desktop Safari user agent but is touch-only
    const iPadOS = /Macintosh/.test(userAgent) && navigator.maxTouchPoints > 1;
    // A narrow window alone (desktop resize) does not count; it must also be a touch device
    const touchNarrow = navigator.maxTouchPoints > 0 && window.innerWidth <= MOBILE_MAX_WIDTH;
    return uaMobile || iPadOS || touchNarrow;
  }

  function matchesMobileViewport() {
    return window.innerWidth <= MOBILE_MAX_WIDTH;
  }

  // Evaluated once so the layout does not change mid-session
  const mobile = isMobileDevice();
  const root = document.documentElement;

  if (mobile) {
    root.classList.add('is-mobile-device');
  }

  window.Device = {
    // Device classification is stable; viewport matching remains responsive to resizing.
    isMobile: function () { return mobile; },
    matchesMobileViewport: matchesMobileViewport
  };
})();
