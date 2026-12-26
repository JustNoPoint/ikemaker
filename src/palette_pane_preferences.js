'use strict';

/**
 * Workshop layout state bridge for VS Code webviews.
 *
 * workshopLayout is fully self-contained: it closes over nothing outside its
 * own body, so it can be serialized (workshopLayout.toString()) and evaluated
 * inside a webview. It returns { flatten, expand, bridge, valid }.
 *
 * Only the fixed Workshop leaf schema below is recognized. Unknown keys are
 * never flattened, expanded, diffed, or persisted to the host.
 */
function workshopLayout() {
  var MARKER = 'pwLayoutSeeded';
  var MSG_TYPE = 'palettePaneLayout';
  var ROUTES = ['editing', 'layout', 'cs'];
  var AXES = ['x', 'y'];
  var SECTIONS = ['embedded', 'live-edit'];
  var ZONES = ['left', 'right', 'top', 'bottom'];
  var MIN_SIZE = 1;
  var MAX_SIZE = 16384;

  // Fixed leaf schema: dotted path -> kind ('zone' | 'size' | 'bool').
  var SCHEMA = {};
  ROUTES.forEach(function (route) {
    SCHEMA['pwListZones.' + route] = 'zone';
    AXES.forEach(function (axis) {
      SCHEMA['pwListSizes.' + route + '.' + axis] = 'size';
    });
    SECTIONS.forEach(function (section) {
      SCHEMA['pwFolds.' + route + '.' + section] = 'bool';
    });
  });
  AXES.forEach(function (axis) {
    SCHEMA['pwCsSizes.' + axis] = 'size';
    SCHEMA['pwPairSize.' + axis] = 'size';
    SCHEMA['pwMapSize.' + axis] = 'size';
  });
  SCHEMA['pwCsSizes.narrow'] = 'size';
  SCHEMA['pwMasterSize.side'] = 'size';
  SCHEMA['pwMasterSize.stacked'] = 'size';
  SCHEMA['pwPairClosed.pwProof'] = 'bool';
  SCHEMA['pwPairClosed.pwBanks'] = 'bool';
  SCHEMA['pwCsClosed.csTools'] = 'bool';
  SCHEMA['pwCsClosed.csCanvas'] = 'bool';
  SCHEMA['pwMasterFold'] = 'bool';
  SCHEMA['pwMasterBelow'] = 'bool';
  SCHEMA['pwMapping.folded'] = 'bool';
  SCHEMA['pwBankZone'] = 'zone';
  SCHEMA['pwCsToolsZone'] = 'zone';
  SCHEMA['pwMapping.zone'] = 'zone';
  SCHEMA['pwTemplateCell'] = 'size';

  // Docked panes, per task: where each stands, its place there, its share of the room, and whether it is closed.
  var DOCK_ZONES = ['left', 'center', 'right', 'bottom'];
  var DOCKS = { template: ['tGroups', 'tRefs', 'tSource', 'tCanvas', 'tColors', 'tFilter', 'tImages', 'tPoses', 'tLines', 'tLook', 'tTable', 'tRows', 'tCheck', 'tSave', 'tMore', 'tPlan', 'tMaster', 'tOrganize', 'tInteg', 'tPack'], layout: ['palList', 'lyBank', 'lyMaster', 'lyIndex', 'lyMap', 'lyOrganize', 'lyGroups'], editing: ['palList', 'pwBanks', 'pwProof', 'ptVariations', 'ptUsed', 'ptUsage', 'ptHue'], cs: ['csTools', 'csCanvas', 'palList', 'csMasks', 'csRemap'] };
  Object.keys(DOCKS).forEach(function (route) {
    ['left', 'right', 'bottom'].forEach(function (side) { SCHEMA['pwDock.' + route + '.size.' + side] = 'size'; });
    DOCKS[route].forEach(function (id) {
      var at = 'pwDock.' + route + '.panes.' + id + '.';
      SCHEMA[at + 'zone'] = 'dock';
      ['order', 'grow', 'tall'].forEach(function (name) { SCHEMA[at + name] = 'size'; });
      SCHEMA[at + 'closed'] = 'bool';
    });
  });

  var KEYS = Object.keys(SCHEMA);

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function isRecord(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }
  const deepClone = value => structuredClone(value);
  // Own-property traversal only; inherited properties are never read.
  function readPath(obj, segs) {
    var node = obj;
    for (var i = 0; i < segs.length; i++) {
      if (!isRecord(node) || !hasOwn(node, segs[i])) {
        return { found: false, value: undefined };
      }
      node = node[segs[i]];
    }
    return { found: true, value: node };
  }
  function writePath(obj, segs, value) {
    var node = obj;
    for (var i = 0; i < segs.length - 1; i++) {
      if (!isRecord(node[segs[i]])) node[segs[i]] = {};
      node = node[segs[i]];
    }
    node[segs[segs.length - 1]] = value;
  }

  // Strict per-leaf validation. Unknown keys always fail.
  function valid(key, value) {
    if (typeof key !== 'string' || !hasOwn(SCHEMA, key)) return false;
    var kind = SCHEMA[key];
    if (kind === 'zone') return ZONES.indexOf(value) !== -1;
    if (kind === 'dock') return DOCK_ZONES.indexOf(value) !== -1;
    if (kind === 'size') {
      return typeof value === 'number' && isFinite(value) &&
        Math.floor(value) === value && value >= MIN_SIZE && value <= MAX_SIZE;
    }
    return value === true || value === false; // 'bool'
  }

  // Nested state -> plain flat object of valid allowed leaves only.
  function flatten(state) {
    var out = {};
    if (!isRecord(state)) return out;
    KEYS.forEach(function (key) {
      var hit = readPath(state, key.split('.'));
      if (hit.found && valid(key, hit.value)) out[key] = hit.value;
    });
    return out;
  }

  // Flat object -> nested settings, allowed keys and valid values only.
  function expand(flat) {
    var out = {};
    if (!isRecord(flat)) return out;
    KEYS.forEach(function (key) {
      if (!hasOwn(flat, key)) return;
      var value = flat[key];
      if (valid(key, value)) writePath(out, key.split('.'), value);
    });
    return out;
  }

  function bridge(vscode, initialFlat) {
    var api = vscode || {};
    // Sanitized defaults, captured once; unknown/invalid entries dropped.
    var defaultFlat = flatten(expand(isRecord(initialFlat) ? initialFlat : {}));

    function readSession() {
      var s = typeof api.getState === 'function' ? api.getState() : undefined;
      return isRecord(s) ? s : {};
    }
    function writeSession(s) {
      if (typeof api.setState === 'function') api.setState(s);
    }
    function send(msg) {
      if (typeof api.postMessage === 'function') return api.postMessage(msg);
    }
    function isSeeded(s) {
      return hasOwn(s, MARKER) && !!s[MARKER];
    }

    // First access only: fill absent allowed leaves from initialFlat.
    // Existing session settings and unrelated keys are preserved. Silent:
    // seeding never posts a message, so reads never broadcast.
    function ensureSeeded() {
      var current = readSession();
      if (isSeeded(current)) return;
      var next = deepClone(current);
      Object.keys(defaultFlat).forEach(function (key) {
        var segs = key.split('.');
        if (!readPath(next, segs).found) writePath(next, segs, defaultFlat[key]);
      });
      next[MARKER] = true;
      writeSession(next);
    }

    // Independent deep copy: mutating the result cannot bypass change
    // detection, and reading never posts anything.
    function getState() {
      ensureSeeded();
      return deepClone(readSession());
    }

    // Full session-state replacement (plus marker). Diffs flattened allowed
    // leaves only; null denotes absence/deletion. Because the marker is
    // written with every state, deleted keys never reseed on reload.
    function setState(next) {
      ensureSeeded();
      var before = flatten(readSession());
      var stored = deepClone(isRecord(next) ? next : {});
      stored[MARKER] = true;
      writeSession(stored);
      var after = flatten(stored);
      var changes = [];
      KEYS.forEach(function (key) {
        var hb = hasOwn(before, key);
        var ha = hasOwn(after, key);
        if (!hb && !ha) return;
        var b = hb ? before[key] : null;
        var a = ha ? after[key] : null;
        if (hb && ha && b === a) return;
        changes.push({ key: key, before: b, after: a });
      });
      if (changes.length > 0) send({ type: MSG_TYPE, changes: changes });
      return changes;
    }

    return {getState, setState, postMessage:send};
  }

  return { flatten: flatten, expand: expand, bridge: bridge, valid: valid };
}

module.exports = { workshopLayout: workshopLayout };
