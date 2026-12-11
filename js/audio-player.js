/**
 * Persistent Audio Player Controller
 * Features:
 * - local playlist
 * - Automatic progression to next track on ended
 * - Auto-fallback to live Radio on 404/missing files/end of playlist
 * - Instant manual source toggles ("Playlist" & "Radio")
 * - Idle startup - user interaction required to start playback
 **/
(function () {
  'use strict';

  // Local playlist tracks
  const PLAYLIST = [
    {
      title: 'Manuel - Me Now (Edit)',
      src: 'assets/audio/Meow.ogg'
    }
  ];

  // Bassdrive live stream endpoints
  const RADIO_URLS = [
    'https://chi2.bassdrive.net/stream',
    'https://bassdrive.radioca.st/stream'
  ];

  const audio = document.getElementById('site-audio-player');
  const trackTitle = document.getElementById('player-track-title');
  const stateLabel = document.getElementById('player-state-label');
  const btnPlaylist = document.getElementById('btn-src-playlist');
  const btnRadio = document.getElementById('btn-src-radio');
  const btnVisualizer = document.getElementById('visualizer-toggle-btn');
  const playToggle = document.getElementById('audio-play-toggle');
  const playIcon = document.getElementById('audio-play-icon');
  const playerStatus = document.getElementById('audio-player-status');
  const controlsWrapper = document.querySelector('.audio-controls-wrapper');
  const progress = document.getElementById('audio-progress');
  const audioTime = document.getElementById('audio-time');
  const volume = document.getElementById('audio-volume');
  const volumeToggle = document.getElementById('audio-volume-toggle');

  if (!audio || !trackTitle || !stateLabel || !btnPlaylist || !btnRadio || !playToggle || !playIcon || !playerStatus || !controlsWrapper || !progress || !audioTime || !volume || !volumeToggle) {
    return;
  }

  // Ensure idle state on load
  audio.preload = 'none';

  let currentSource = 'playlist'; // 'playlist' | 'radio'
  let playlistIndex = 0;
  let radioIndex = 0;
  let hasStarted = false;

  function currentUrl() {
    return currentSource === 'radio' ? RADIO_URLS[radioIndex] : PLAYLIST[playlistIndex].src;
  }

  function currentLabel() {
    return currentSource === 'radio' ? 'Bassdrive Radio (Live)' : PLAYLIST[playlistIndex].title;
  }

  function updateActiveUI() {
    const isRadio = currentSource === 'radio';
    btnRadio.classList.toggle('active', isRadio);
    btnRadio.classList.toggle('is-active', isRadio);
    btnRadio.setAttribute('aria-pressed', String(isRadio));
    btnPlaylist.classList.toggle('active', !isRadio);
    btnPlaylist.classList.toggle('is-active', !isRadio);
    btnPlaylist.setAttribute('aria-pressed', String(!isRadio));
    trackTitle.textContent = currentLabel();
    controlsWrapper.classList.toggle('is-radio', isRadio);
    const label = hasStarted ? 'Paused' : 'Ready';
    stateLabel.textContent = label;
    playerStatus.textContent = label;
    updateMediaSessionMetadata(); // Update Media Session metadata with the current track information
  }

  function updatePlaybackUI(state) {
    const isPlaying = state === 'playing';
    playToggle.setAttribute('aria-label', isPlaying ? 'Pause audio' : 'Play audio');
    playToggle.setAttribute('aria-pressed', String(isPlaying));
    playToggle.classList.toggle('is-loading', state === 'loading');
    controlsWrapper.classList.toggle('is-playing', state === 'playing');
    controlsWrapper.classList.toggle('is-loading', state === 'loading');
    let label;
    if (state === 'playing') label = 'Now Playing';
    else if (state === 'loading') label = 'Connecting…';
    else if (state === 'error') label = 'Unavailable';
    else label = hasStarted ? 'Paused' : 'Ready';
    stateLabel.textContent = label;
    playerStatus.textContent = label;
    controlsWrapper.classList.toggle('is-started', hasStarted);
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60);
    return `${minutes}:${String(remainder).padStart(2, '0')}`;
  }

  function updateProgress() {
    const duration = audio.duration;
    const finite = Number.isFinite(duration) && duration > 0;
    progress.disabled = currentSource === 'radio' || !finite;
    progress.value = finite ? String(Math.round(audio.currentTime / duration * 1000)) : '0';
    audioTime.textContent = currentSource === 'radio' || !finite ? '0:00' : formatTime(audio.currentTime);
  }

  // Updates the Media Session metadata with the current track information
  // Feeds iOS lock screen / Control Center
  function updateMediaSessionMetadata() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentLabel(),
      artist: 'Manuel Vargas',
      album: currentSource === 'radio' ? 'Live Radio' : 'Playlist',
      artwork: [
        { src: new URL('assets/img/artwork-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }
      ]
    });
  }

  // load() clears any earlier error state so the native play button works again
  function loadAndPlay() {
    audio.src = currentUrl();
    audio.load();
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((err) => {
        console.warn('Playback interrupted or blocked:', err);
      });
    }
  }

  function playRadioStream() {
    currentSource = 'radio';
    radioIndex = 0;
    updateActiveUI();
    loadAndPlay();
  }

  function playPlaylistTrack(index = 0) {
    currentSource = 'playlist';
    playlistIndex = index % PLAYLIST.length;
    updateActiveUI();
    loadAndPlay();
  }

  // Idle source so the native play button works before any toggle is clicked
  audio.src = currentUrl();
  updateActiveUI();
  updatePlaybackUI('paused');

  // Set up Media Session action handlers for play, pause, next, and previous track actions
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', function () {
      // If it's live radio and the element is in an error or stalled state, refresh the source on play
      if (currentSource === 'radio' && (audio.error || audio.paused)) {
        audio.src = currentUrl();
        audio.load();
      }
      return audio.play().catch(function (err) {
        console.warn('Playback blocked:', err);
      });
    });
    navigator.mediaSession.setActionHandler('pause', function () {
      audio.pause();
    });
    navigator.mediaSession.setActionHandler('previoustrack', function () {
      if (currentSource === 'playlist') {
        playPlaylistTrack((playlistIndex - 1 + PLAYLIST.length) % PLAYLIST.length);
      }
    });
    navigator.mediaSession.setActionHandler('nexttrack', function () {
      if (currentSource === 'playlist') {
        playPlaylistTrack(playlistIndex + 1);
      }
    });
    audio.addEventListener('play', function () {
      navigator.mediaSession.playbackState = 'playing';
    });
    audio.addEventListener('pause', function () {
      navigator.mediaSession.playbackState = 'paused';
    });

    audio.addEventListener('loadedmetadata', updateProgress);
    audio.addEventListener('timeupdate', updateProgress);
    audio.addEventListener('durationchange', updateProgress);
    progress.addEventListener('input', function () {
      if (currentSource === 'radio' || !Number.isFinite(audio.duration)) return;
      audio.currentTime = audio.duration * Number(progress.value) / 1000;
    });

    function updateVolumeUI() {
      volume.value = String(audio.muted ? 0 : audio.volume);
      volumeToggle.setAttribute('aria-label', audio.muted || audio.volume === 0 ? 'Unmute audio' : 'Mute audio');
      volumeToggle.querySelector('span').textContent = audio.muted || audio.volume === 0 ? '🔇' : '🔊';
    }

    volume.addEventListener('input', function () {
      audio.muted = false;
      audio.volume = Number(volume.value);
      updateVolumeUI();
    });

    volumeToggle.addEventListener('click', function () {
      audio.muted = !audio.muted;
      updateVolumeUI();
    });

    audio.addEventListener('volumechange', updateVolumeUI);
    updateVolumeUI();
  }

  // --- Live Stream Stall & Wake Recovery ---
  let radioStallTimeout = null;

  audio.addEventListener('waiting', function () {
    updatePlaybackUI('loading');
    // If we are on the live radio and it gets stuck buffering after wake/pause
    if (currentSource === 'radio') {
      clearTimeout(radioStallTimeout);
      // Give it 4 seconds to recover on its own; if not, force-refresh the live stream connection
      radioStallTimeout = setTimeout(function () {
        console.warn('Radio stream stalled after sleep/wake. Reconnecting live socket...');
        audio.src = currentUrl();
        audio.load();
        audio.play().catch(function (err) {
          console.warn('Auto-reconnect play blocked:', err);
        });
      }, 4000);
    }
  });

  audio.addEventListener('playing', function () {
    hasStarted = true;
    // Clear the stall timeout once audio is flowing smoothly again
    clearTimeout(radioStallTimeout);
    updatePlaybackUI('playing');
    trackTitle.textContent = currentLabel();
    // Update Media Session metadata with the current track information
    updateMediaSessionMetadata();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'playing';
    }
  });

  // Playlist failure falls back to radio; radio failures walk through the mirrors
  audio.addEventListener('error', function () {
    console.warn(`Audio source failed: ${audio.src}`);
    if (currentSource === 'playlist') {
      playRadioStream();
    } else if (radioIndex + 1 < RADIO_URLS.length) {
      radioIndex += 1;
      loadAndPlay();
    } else {
      radioIndex = 0;
      trackTitle.textContent = 'Unavailable. Press play to retry';
      updatePlaybackUI('error');
    }
  });

  // Native play on a failed element does nothing, so reload the current source
  audio.addEventListener('play', function () {
    if (audio.error) {
      loadAndPlay();
    }
    updatePlaybackUI('loading');
  });

  audio.addEventListener('pause', function () {
    updatePlaybackUI(audio.error ? 'error' : 'paused');
  });

  // Track finished handling
  audio.addEventListener('ended', function () {
    if (currentSource === 'playlist') {
      if (playlistIndex + 1 < PLAYLIST.length) {
        // Play next song in the folder
        console.log('Track finished. Playing next track in playlist...');
        playPlaylistTrack(playlistIndex + 1);
      } else {
        // End of playlist: auto-transition to live Radio
        console.log('Playlist finished. Auto-transitioning to live radio...');
        playRadioStream();
      }
    }
  });

  // Manual Radio button
  btnRadio.addEventListener('click', function () {
    playRadioStream();
  });

  // Manual Playlist button
  btnPlaylist.addEventListener('click', function () {
    playPlaylistTrack(0);
  });

  playToggle.addEventListener('click', function () {
    if (audio.paused) {
      controlsWrapper.classList.add('has-started');
      if (audio.error || !audio.src) loadAndPlay();
      else audio.play().catch(function (err) {
        console.warn('Playback blocked:', err);
        updatePlaybackUI('error');
      });
    } else {
      audio.pause();
    }
  });

  // Visualizer button hook
  if (btnVisualizer) {
    btnVisualizer.addEventListener('click', function () {
      const isExpanded = btnVisualizer.getAttribute('aria-expanded') === 'true';
      btnVisualizer.setAttribute('aria-expanded', String(!isExpanded));
      btnVisualizer.classList.toggle('active', !isExpanded);
      btnVisualizer.classList.toggle('is-active', !isExpanded);
      console.log('Visualizer slot toggled. Connected audio element:', audio);
    });
  }
})();
