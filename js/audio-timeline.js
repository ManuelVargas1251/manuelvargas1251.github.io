/**
 * Audio timeline controller for rate appearance and phase-preserving speed changes.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioTimeline = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  let speedFrame = null;
  let activeTimelineRate = null;

  function normalizeTimelineRate(nextTimelineRate) {
    return nextTimelineRate === 'bass' || nextTimelineRate === 'mid' || nextTimelineRate === 'high'
      ? nextTimelineRate
      : 'full';
  }

  function setTimelineRate(nextTimelineRate) {
    const timelineRate = normalizeTimelineRate(nextTimelineRate);
    const controls = document.querySelector('.audio-controls-wrapper');
    if (!controls) return;
    controls.dataset.audioTimelineRate = timelineRate;
    if (activeTimelineRate === timelineRate) return;
    activeTimelineRate = timelineRate;

    const targetRate = timelineRate === 'bass'
      ? 0.9 / 1.3
      : timelineRate === 'mid'
        ? 0.9 / 0.95
        : timelineRate === 'high'
          ? 0.9 / 0.55
          : 1;
    const timeline = document.querySelectorAll(
      '.audio-timeline-segment, #audio-timeline-gradient'
    );
    const animations = Array.from(timeline).flatMap(function (element) {
      return element.getAnimations ? element.getAnimations() : [];
    });
    if (!animations.length) {
      activeTimelineRate = null;
      if (speedFrame) cancelAnimationFrame(speedFrame);
      speedFrame = requestAnimationFrame(function () {
        speedFrame = null;
        setTimelineRate(timelineRate);
      });
      return;
    }

    if (speedFrame) cancelAnimationFrame(speedFrame);
    const initialRates = animations.map(function (animation) {
      return animation.playbackRate;
    });
    const startedAt = performance.now();

    function ramp(timestamp) {
      const progress = Math.min(1, (timestamp - startedAt) / 900);
      const eased = progress * (2 - progress);
      animations.forEach(function (animation, index) {
        const rate = initialRates[index] + (targetRate - initialRates[index]) * eased;
        if (animation.updatePlaybackRate) animation.updatePlaybackRate(rate);
        else animation.playbackRate = rate;
      });
      if (progress < 1) speedFrame = requestAnimationFrame(ramp);
      else speedFrame = null;
    }

    speedFrame = requestAnimationFrame(ramp);
  }

  function updateAppearance(timelineRate, energy, darkness) {
    const root = document.documentElement;
    const normalizedEnergy = Math.min(1, Math.max(0, energy));
    const appearanceDarkness = Math.min(1, Math.max(0, darkness));
    const normalizedTimelineRate = normalizeTimelineRate(timelineRate);
    setTimelineRate(normalizedTimelineRate);
    root.style.setProperty('--audio-timeline-rate', normalizedTimelineRate);
    root.style.setProperty(
      '--audio-timeline-saturation',
      (
        2 - appearanceDarkness * 0.55 +
        normalizedEnergy * (1 - appearanceDarkness * 0.2)
      ).toFixed(3)
    );
    root.style.setProperty(
      '--audio-timeline-brightness',
      (
        0.68 + appearanceDarkness * 0.67 +
        normalizedEnergy * (0.16 + appearanceDarkness * 0.29)
      ).toFixed(3)
    );
    root.style.setProperty(
      '--audio-timeline-contrast',
      (
        1.28 - appearanceDarkness * 0.16 +
        normalizedEnergy * (0.27 - appearanceDarkness * 0.02)
      ).toFixed(3)
    );
  }

  return {
    setTimelineRate: setTimelineRate,
    updateAppearance: updateAppearance,
    reset: function () {
      activeTimelineRate = null;
    }
  };
});
