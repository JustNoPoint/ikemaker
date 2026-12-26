function fitDrawer(saved, space) {
  'use strict';

  var DEFAULTS = { zone: 'right', width: 300, height: 240 };
  var LIMITS = {
    width: { min: 40, max: 420 },
    height: { min: 56, max: 640 }
  };
  var ZONES = { left: 1, right: 1, top: 1, bottom: 1, center: 1 };
  var HORIZONTAL = { left: 1, right: 1, center: 1 };
  var MAIN_CONTENT_MIN = 280;
  var SEPARATOR = 6;
  var STACK_RESERVE = 166;
  var COLLAPSED_SIZE = 28;

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function normalizeZone(value) {
    var zone = typeof value === 'string' ? value : '';
    return Object.hasOwn(ZONES,zone) ? zone : DEFAULTS.zone;
  }

  function normalizeCollapsed(value) {
    return value === true;
  }

  function normalizeExtent(value, bounds, fallback) {
    if (!isFiniteNumber(value)) {
      return fallback;
    }
    var size = Math.round(value);
    if (!isFiniteNumber(size)) {
      return fallback;
    }
    if (size < bounds.min) {
      return bounds.min;
    }
    if (size > bounds.max) {
      return bounds.max;
    }
    return size;
  }

  function normalizeSpaceExtent(value) {
    if (!isFiniteNumber(value) || value < 0) {
      return 0;
    }
    return value;
  }

  var source = (saved && typeof saved === 'object') ? saved : null;
  var canvas = (space && typeof space === 'object') ? space : null;

  var preference = {
    zone: normalizeZone(source ? source.zone : null),
    collapsed: normalizeCollapsed(source ? source.collapsed : null),
    width: normalizeExtent(source ? source.width : null, LIMITS.width, DEFAULTS.width),
    height: normalizeExtent(source ? source.height : null, LIMITS.height, DEFAULTS.height)
  };

  var availableWidth = normalizeSpaceExtent(canvas ? canvas.width : null);
  var availableHeight = normalizeSpaceExtent(canvas ? canvas.height : null);

  const stacked = Boolean(HORIZONTAL[preference.zone]) &&
    availableWidth < MAIN_CONTENT_MIN + SEPARATOR + 170;
  const axis = !stacked && HORIZONTAL[preference.zone] ? 'x' : 'y';
  const size = preference.collapsed ? COLLAPSED_SIZE : axis === 'x'
    ? Math.min(preference.width, availableWidth - SEPARATOR - MAIN_CONTENT_MIN)
    : Math.min(preference.height, Math.max(230, availableHeight - STACK_RESERVE));
  return { preference, axis, size, stacked };
}

module.exports = { fitDrawer };
