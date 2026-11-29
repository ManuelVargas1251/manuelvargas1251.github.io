/**
 * Web Audio graph for the site's analyser, spectrum, and solo filters.
 * No DOM presentation or animation timing belongs in this module.
 */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function create(config) {
    let audio = null;
    let context = null;
    let analyser = null;
    let spectrumAnalyser = null;
    let sourceNode = null;
    let data = null;
    let spectrumData = null;
    let soloGains = null;
    let soloBand = null;
    let initialized = false;

    function resume() {
      if (context && context.state === 'suspended') {
        context.resume().catch(function (err) {
          console.warn('[AudioReactive] Failed to resume AudioContext:', err);
        });
      }
    }

    function init(nextAudio) {
      if (config.disabled) return false;
      if (initialized) {
        resume();
        return true;
      }
      audio = nextAudio || document.getElementById('site-audio-player');
      if (!audio) return false;
      if (!audio.crossOrigin) audio.crossOrigin = 'anonymous';

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        console.warn('[AudioReactive] Web Audio API not supported in this browser.');
        return false;
      }

      try {
        context = new AudioContextClass();
        analyser = context.createAnalyser();
        analyser.fftSize = 128;
        analyser.minDecibels = config.minDecibels;
        analyser.maxDecibels = config.maxDecibels;
        analyser.smoothingTimeConstant = 0.5;
        data = new Uint8Array(analyser.frequencyBinCount);

        if (audio.__mediaSourceNode) {
          sourceNode = audio.__mediaSourceNode;
        } else {
          sourceNode = context.createMediaElementSource(audio);
          audio.__mediaSourceNode = sourceNode;
        }

        sourceNode.connect(analyser);
        soloGains = {};
        ['full', 'bass', 'mid', 'high'].forEach(function (band) {
          const gain = context.createGain();
          gain.gain.value = band === 'full' ? 1 : 0;
          soloGains[band] = gain;
          gain.connect(context.destination);
          let last = analyser;
          if (band === 'bass' || band === 'mid') {
            const lowpass = context.createBiquadFilter();
            lowpass.type = 'lowpass';
            lowpass.frequency.value = band === 'bass' ? 250 : 2500;
            lowpass.Q.value = Math.SQRT1_2;
            last.connect(lowpass);
            last = lowpass;
          }
          if (band === 'high' || band === 'mid') {
            const highpass = context.createBiquadFilter();
            highpass.type = 'highpass';
            highpass.frequency.value = band === 'high' ? 2500 : 250;
            highpass.Q.value = Math.SQRT1_2;
            last.connect(highpass);
            last = highpass;
          }
          last.connect(gain);
        });

        spectrumAnalyser = context.createAnalyser();
        spectrumAnalyser.fftSize = 1024;
        spectrumAnalyser.minDecibels = -90;
        spectrumAnalyser.maxDecibels = -20;
        spectrumAnalyser.smoothingTimeConstant = 0.6;
        spectrumData = new Uint8Array(spectrumAnalyser.frequencyBinCount);
        sourceNode.connect(spectrumAnalyser);
        initialized = true;
        resume();
        return true;
      } catch (err) {
        console.warn('[AudioReactive] Error initializing Web Audio graph:', err);
        return false;
      }
    }

    function setSolo(band) {
      if (band !== null && band !== 'bass' && band !== 'mid' && band !== 'high') {
        console.warn('[AudioReactive] Invalid solo band:', band);
        return false;
      }
      if (band === soloBand) return true;
      if (soloGains) {
        const now = context.currentTime;
        Object.keys(soloGains).forEach(function (key) {
          const gain = soloGains[key].gain;
          if (gain.cancelAndHoldAtTime) {
            gain.cancelAndHoldAtTime(now);
          } else {
            gain.cancelScheduledValues(now);
            gain.setValueAtTime(gain.value, now);
          }
          gain.linearRampToValueAtTime(key === (band || 'full') ? 1 : 0, now + 0.08);
        });
      }
      soloBand = band;
      return true;
    }

    function getSnapshot() {
      return {
        context,
        analyser,
        data,
        spectrumAnalyser,
        spectrumData,
        soloBand
      };
    }

    return { init, resume, setSolo, getSnapshot, getSolo: function () { return soloBand; } };
  }

  return { create };
});
