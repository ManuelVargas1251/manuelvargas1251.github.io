// The single day-palette source for static and audio-reactive consumers.
const dayThemes = [
  {
    light: { accent: '#b83b68', gradient: { start: '#d8f3fe', end: '#fff3d1' } },
    dark: { accent: '#efb3c3', gradient: { start: '#46253b', end: '#174943' } }
  }, // Sunday
  {
    light: { accent: '#6b498f', gradient: { start: '#dcfceb', end: '#ffe0d6' } },
    dark: { accent: '#d8b3e6', gradient: { start: '#382a3f', end: '#162d48' } }
  }, // Monday
  {
    light: { accent: '#2a698a', gradient: { start: '#ffe3ec', end: '#d5f7e6' } },
    dark: { accent: '#d9e7a4', gradient: { start: '#314529', end: '#34264d' } }
  }, // Tuesday
  {
    light: { accent: '#1b7a70', gradient: { start: '#efe3fc', end: '#fff1d0' } },
    dark: { accent: '#aee2dc', gradient: { start: '#174c4c', end: '#493153' } }
  }, // Wednesday
  {
    light: { accent: '#437752', gradient: { start: '#ffe7d8', end: '#daeafc' } },
    dark: { accent: '#c7d5ef', gradient: { start: '#1d355f', end: '#4a2942' } }
  }, // Thursday
  {
    light: { accent: '#b26227', gradient: { start: '#dcf8f7', end: '#fbe0f3' } },
    dark: { accent: '#dec5ff', gradient: { start: '#382c5b', end: '#234b41' } }
  }, // Friday
  {
    light: { accent: '#ad454b', gradient: { start: '#fff6d5', end: '#d7f2f8' } },
    dark: { accent: '#efbdd0', gradient: { start: '#522a46', end: '#273c55' } }
  }  // Saturday
];

const appearanceEffects = {
  light: {
    browserColor: '#fff',
    tint: {
      mixTarget: { r: 255, g: 255, b: 255 },
      mixAmount: 0.8,
      alphaDivisor: 0.2
    },
    waves: {
      crest: { source: 'accent' },
      middle: { source: 'mix', color: [255, 255, 255], alphaScale: 0.5 },
      base: [255, 255, 255, 0]
    }
  },
  dark: {
    browserColor: 'gradient-start',
    tint: {
      mixTarget: { r: 255, g: 255, b: 255 },
      mixAmount: 0.35,
      alphaScale: 0.7
    },
    waves: {
      crest: { source: 'mix', color: [7, 12, 18], alphaScale: 0.82 },
      middle: {
        source: 'gradient-end',
        mixTarget: [9, 18, 26],
        mixAmount: 0.48,
        alphaScale: 0.68
      },
      base: [10, 18, 25, 0]
    }
  }
};

function getDayTheme(dayIndex, appearance = 'light') {
  const day = dayThemes[dayIndex];
  return day && day[appearance] ? day[appearance] : dayThemes[0].light;
}

function getResolvedDayTheme(dayIndex, appearance = 'light', darkness) {
  const appearanceKey = appearanceEffects[appearance] ? appearance : 'light';
  const amount = typeof darkness === 'number'
    ? Math.min(1, Math.max(0, darkness))
    : appearanceKey === 'dark' ? 1 : 0;
  const light = getDayTheme(dayIndex, 'light');
  const dark = getDayTheme(dayIndex, 'dark');
  const mixColor = (from, to) => interpolateHexColor(from, to, amount);
  const tint = {
    mixTarget: {
      r: 255,
      g: 255,
      b: 255
    },
    mixAmount: lerpNumber(appearanceEffects.light.tint.mixAmount, appearanceEffects.dark.tint.mixAmount, amount),
    alphaScale: lerpNumber(1 / appearanceEffects.light.tint.alphaDivisor, appearanceEffects.dark.tint.alphaScale, amount)
  };
  const theme = {
    accent: mixColor(light.accent, dark.accent),
    gradient: {
      start: mixColor(light.gradient.start, dark.gradient.start),
      end: mixColor(light.gradient.end, dark.gradient.end)
    }
  };
  const startRgb = hexToRgb(theme.gradient.start);
  const endRgb = hexToRgb(theme.gradient.end);
  const accentRgb = hexToRgb(theme.accent);
  const tintRgb = {
    r: Math.round(lerpNumber(accentRgb.r, (startRgb.r + endRgb.r) / 2, 0.72)),
    g: Math.round(lerpNumber(accentRgb.g, (startRgb.g + endRgb.g) / 2, 0.72)),
    b: Math.round(lerpNumber(accentRgb.b, (startRgb.b + endRgb.b) / 2, 0.72))
  };
  theme.gradient.middle = `#${[tintRgb.r, tintRgb.g, tintRgb.b]
    .map(channel => channel.toString(16).padStart(2, '0'))
    .join('')}`;
  return {
    dayIndex,
    appearance: amount >= 0.5 ? 'dark' : 'light',
    darkness: amount,
    ...theme,
    effects: {
      browserColor: appearanceEffects.dark.browserColor === 'gradient-start' && amount === 1
        ? theme.gradient.start
        : mixColor('#ffffff', dark.gradient.start, amount),
      tint,
      waves: {
        darkness: amount,
        light: appearanceEffects.light.waves,
        dark: appearanceEffects.dark.waves
      }
    }
  };
}

function resolveAppearance(appearance) {
  return appearanceEffects[appearance] ? appearance : currentAppearance;
}

let currentDayIndex = new Date().getDay();
let currentAppearance = 'light';
let currentDarkness = 0;
let currentResolvedTheme = getResolvedDayTheme(currentDayIndex, currentAppearance, currentDarkness);

function hexToRgba(hex, alpha) {
  let cleanHex = hex.replace('#', '');
  let r = parseInt(cleanHex.substring(0, 2), 16);
  let g = parseInt(cleanHex.substring(2, 4), 16);
  let b = parseInt(cleanHex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function smoothstep(value) {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped * clamped * (3 - 2 * clamped);
}

function lerpNumber(from, to, amount) {
  return from + (to - from) * amount;
}

function hexToRgb(hex) {
  const cleanHex = hex.replace('#', '');
  return {
    r: parseInt(cleanHex.substring(0, 2), 16),
    g: parseInt(cleanHex.substring(2, 4), 16),
    b: parseInt(cleanHex.substring(4, 6), 16)
  };
}

function interpolateHexColor(from, to, amount) {
  const start = hexToRgb(from);
  const end = hexToRgb(to);
  const channel = (a, b) => Math.round(lerpNumber(a, b, amount)).toString(16).padStart(2, '0');
  return `#${channel(start.r, end.r)}${channel(start.g, end.g)}${channel(start.b, end.b)}`;
}

function resolveAppearanceSchedule(time) {
  const date = time instanceof Date ? time : new Date(time);
  const minute = date.getHours() * 60 + date.getMinutes();
  let darkness = 0;

  const dawnStart = 5 * 60 + 45;
  const dawnEnd = 7 * 60 + 15;
  const duskStart = 17 * 60;
  const duskEnd = 18 * 60 + 30;

  if (minute < dawnStart) {
    darkness = 1;
  } else if (minute < dawnEnd) {
    darkness = 1 - smoothstep((minute - dawnStart) / (dawnEnd - dawnStart));
  } else if (minute >= duskStart && minute < duskEnd) {
    darkness = smoothstep((minute - duskStart) / (duskEnd - duskStart));
  } else if (minute >= duskEnd) {
    darkness = 1;
  }

  return {
    appearance: darkness >= 0.5 ? 'dark' : 'light',
    darkness,
    transition: darkness > 0 && darkness < 1
  };
}

function applyDayTheme(dayIndex, appearance, darkness) {
  const today = typeof dayIndex === 'number' ? dayIndex : new Date().getDay(); // 0-6
  const hasExplicitAppearance = appearance === 'light' || appearance === 'dark';
  const nextAppearance = resolveAppearance(appearance);
  const nextDarkness = typeof darkness === 'number'
    ? Math.min(1, Math.max(0, darkness))
    : hasExplicitAppearance
      ? nextAppearance === 'dark' ? 1 : 0
      : currentDarkness;
  const resolvedTheme = getResolvedDayTheme(today, nextAppearance, nextDarkness);
  const activeColor = resolvedTheme.accent;
  const gradient = resolvedTheme.gradient;

  currentDayIndex = today;
  currentAppearance = nextAppearance;
  currentDarkness = nextDarkness;
  currentResolvedTheme = resolvedTheme;

  // Target all links inside the header (both the title and Projects/Contact)
  const headerLinks = document.querySelectorAll('header a');
  headerLinks.forEach(link => {
    link.style.color = activeColor;
  });

  // Dynamically update CSS variables for gradient stops and active day color
  const softTint = hexToRgba(activeColor, 0.12);
  document.documentElement.style.setProperty('--gradient-start', gradient.start);
  document.documentElement.style.setProperty('--day-tint', softTint);
  document.documentElement.style.setProperty('--gradient-end', gradient.end);
  document.documentElement.style.setProperty('--day-color', activeColor);
  document.documentElement.dataset.themeAppearance = resolvedTheme.appearance;
  document.documentElement.dataset.themeDay = String(today);
  document.documentElement.dataset.themeTransition = nextDarkness.toFixed(3);
  document.documentElement.style.setProperty('--theme-darkness', nextDarkness.toFixed(3));
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.content = resolvedTheme.effects.browserColor;
  }
  window.dispatchEvent(new CustomEvent('daythemechange', {
    detail: { dayIndex: today, appearance: resolvedTheme.appearance, darkness: nextDarkness }
  }));
}

if (typeof window !== 'undefined') {
  window.applyDayTheme = applyDayTheme;
  window.dayThemes = dayThemes;
  window.getDayTheme = getDayTheme;
  window.getResolvedDayTheme = getResolvedDayTheme;
  window.resolveAppearanceSchedule = resolveAppearanceSchedule;
  window.getCurrentDayTheme = function () {
    return { dayIndex: currentDayIndex, appearance: currentAppearance, darkness: currentDarkness, resolved: currentResolvedTheme };
  };
}

const initialSchedule = resolveAppearanceSchedule(new Date());
document.documentElement.classList.add('is-initial-theme');
applyDayTheme(undefined, initialSchedule.appearance, initialSchedule.darkness);

// The background is resolved before first paint. Once links exist, fade from
// neutral fallback gray into the already-active theme accent.
requestAnimationFrame(function () {
  requestAnimationFrame(function () {
    const schedule = resolveAppearanceSchedule(new Date());
    applyDayTheme(undefined, schedule.appearance, schedule.darkness);
    document.documentElement.classList.remove('is-initial-theme');
  });
});

// Must match the 0.6s :root transition in styles.css
const TRANSITION_MS = 600;
const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function initThemeToy() {
  const toy = document.getElementById('theme-toy');
  if (!toy) return;
  const toggle = toy.querySelector('.theme-toy-btn');
  const radius = 130;
  let current = new Date().getDay();
  let locked = false;
  let dragging = false;
  let wasOpen = false;
  let hovered = null;

  // Fan the days out over the quarter-arc from left (180deg) to up (270deg)
  const items = dayLabels.map((label, i) => {
    const btn = document.createElement('button');
    const angle = (180 + 90 * i / 6) * Math.PI / 180;
    const theme = getDayTheme(i);
    const tint = hexToRgba(theme.accent, 0.18);
    btn.type = 'button';
    btn.className = 'theme-day';
    btn.textContent = label;
    btn.dataset.day = i;
    btn.setAttribute('aria-label', dayNames[i]);
    btn.style.setProperty('--x', `${Math.round(radius * Math.cos(angle))}px`);
    btn.style.setProperty('--y', `${Math.round(radius * Math.sin(angle))}px`);
    btn.style.background = `linear-gradient(${tint}, ${tint}), #fff`;
    btn.style.color = theme.accent;
    btn.addEventListener('click', () => select(i));
    toy.appendChild(btn);
    return btn;
  });

  function markCurrent() {
    items.forEach((btn, i) => btn.classList.toggle('is-current', i === current));
  }

  function setOpen(open) {
    toy.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }

  function setHover(btn) {
    if (hovered === btn) return;
    if (hovered) hovered.classList.remove('is-hover');
    hovered = btn;
    if (hovered) hovered.classList.add('is-hover');
  }

  function select(i) {
    if (locked) return;
    locked = true;
    toy.classList.add('is-locked');
    current = i;
    markCurrent();
    setOpen(false);
    applyDayTheme(i);
    setTimeout(() => {
      locked = false;
      toy.classList.remove('is-locked');
    }, TRANSITION_MS);
  }

  toggle.addEventListener('pointerdown', e => {
    if (locked) return;
    wasOpen = toy.classList.contains('is-open');
    dragging = true;
    toggle.setPointerCapture(e.pointerId);
    if (!wasOpen) setOpen(true);
  });

  toggle.addEventListener('pointermove', e => {
    if (!dragging) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    setHover(el && el.closest('.theme-day'));
  });

  toggle.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    const target = hovered;
    setHover(null);
    if (target) select(Number(target.dataset.day));
    else if (wasOpen) setOpen(false);
  });

  toggle.addEventListener('pointercancel', () => {
    dragging = false;
    setHover(null);
  });

  // detail === 0 means keyboard activation; pointer input is handled above
  toggle.addEventListener('click', e => {
    if (e.detail === 0 && !locked) setOpen(!toy.classList.contains('is-open'));
  });

  document.addEventListener('pointerdown', e => {
    if (!toy.contains(e.target)) setOpen(false);
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') setOpen(false);
  });

  markCurrent();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initThemeToy);
} else {
  initThemeToy();
}
