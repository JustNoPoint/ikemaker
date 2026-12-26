'use strict';

// Shared by the start-up frame request and the onion controls in the webview.
function createElementOnion(saved, maxDepth) {
  function count(value, maximum) {
    if (typeof value !== 'number' && typeof value !== 'string') return 0;
    const number = Number(value);
    return Number.isInteger(number) ? Math.max(0, Math.min(maximum, number)) : 0;
  }
  const legacyDepth = count(saved.onionDepth, 2);
  let settings = { before: legacyDepth, after: legacyDepth };
  function set(value) {
    settings = { before: count(value.before, maxDepth), after: count(value.after, maxDepth) };
  }
  if (saved.elementOnion && typeof saved.elementOnion === 'object') set(saved.elementOnion);
  const active = () => settings.before > 0 || settings.after > 0;
  return {
    settings: () => ({ ...settings }),
    active,
    set,
    cycle() {
      const { before, after } = settings;
      const depth = before === after && before <= 2 ? (before + 1) % 3 : 1;
      set({ before: depth, after: depth });
    },
    request(action, frameIndex, mode) {
      if (!active() || ['off', 'previous', 'next', 'pinned', 'frame'].includes(mode)) return null;
      return { action, frameIndex, ...settings };
    }
  };
}

module.exports = { createElementOnion };
