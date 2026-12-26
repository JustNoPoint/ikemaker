'use strict';
// System Lua differences from the 1.0.0 baseline (script.go at 81c6da71d689) in
// Nightly db0a5645e60b, read from systemScriptInit in that script.go.
// f0e4b7f98c71 and caa5f22d583c carry a byte-identical script.go. Source-verified only.
// 691cddf58f17 adds only the character trigger dialogueVar; its system functions are unchanged.

const COMMITS = Object.freeze(['db0a5645e60bd1badcb26ebb6e752da1a642070e', 'caa5f22d583c094c55c57c766c6dd360ee9fa5e2', 'f0e4b7f98c719aab155ba845447fae6147fcc831', '691cddf58f170934fa058f0ee5d9dc6b5fdc5789', '9097056ff36da9019ab7820e0e19892372ca1078']);
const REMOVED = Object.freeze(['getCharPreloadStatus', 'getStagePreloadStatus', 'preloading', 'queueCharPreload', 'queueStagePreload']);

const TRANS = 'trans: string: default, none, add, add1, addalpha, sub or subadd.';
const ADDED = Object.freeze([
  { name: 'animPaletteCopy', signature: 'animPaletteCopy(anim)',
    description: 'Give this animation its own isolated palette backing. The same userdata is returned, not a new animation.',
    parameters: '1: anim: Anim: Animation userdata. nil returns nil.',
    returns: 'anim: Anim|nil: the same userdata, or nil if it was nil or the palette could not be copied.' },
  { name: 'animSetTrans', signature: 'animSetTrans(anim, trans, src, dst)',
    description: 'Set animation blending. Omit both alpha arguments to use defaults; when supplying src, also supply dst.',
    parameters: `1: anim: Anim.; 2: ${TRANS}; 3: src: int: Optional.; 4: dst: int: Required when src is supplied.` },
  { name: 'localRandom', signature: 'localRandom(min, max)',
    description: 'Return instance-local randomness for visual effects. It is not synchronized across netplay or replays.',
    parameters: '1: min: number: Optional.; 2: max: number: Optional. No arguments: [0,1); one argument: integer [1,min]; two arguments: integer [min,max].',
    returns: 'number' },
  { name: 'playerVariables', signature: 'playerVariables(id)',
    description: 'Snapshot a player\'s variables and maps.',
    parameters: '1: id: int: Player ID (whole, non-negative).',
    returns: 'table|nil: nil for an invalid or unknown ID; otherwise cnsvar, cnsfvar, sysvar, sysfvar and map, each an array of {key, value} rows sorted by key. NaN and infinite floats are strings; map values may be number, string, boolean or "(Undefined)".' },
  { name: 'readTeamAhead', signature: 'readTeamAhead(side, ref)',
    description: 'Queue a character to be read ahead for a team. It only queues and reports no status.',
    parameters: '1: side: int: Team side, 1 or 2.; 2: ref: int: 0-based character index in the select list.' },
  { name: 'rectSetTrans', signature: 'rectSetTrans(rect, trans, src, dst)',
    description: 'Set rectangle blending. Alpha is changed only when src is supplied; then dst is required.',
    parameters: `1: rect: Rect.; 2: ${TRANS}; 3: src: int: Optional.; 4: dst: int: Required when src is supplied.` },
  { name: 'resolveCharDef', signature: 'resolveCharDef(path)',
    description: 'Resolve a character definition path.',
    parameters: '1: path: string: Character name or .def path.',
    returns: 'string: the resolved path. No value is returned when it cannot be resolved.' },
  { name: 'resolveStageDef', signature: 'resolveStageDef(path)',
    description: 'Resolve a stage definition path.',
    parameters: '1: path: string: Stage name or .def path.',
    returns: 'string: the resolved path. No value is returned when it cannot be resolved.' },
  { name: 'runStateController', signature: 'runStateController(playerId, code)',
    description: 'Compile ZSS controller code and run it once on a live player. Intended for debug input; it changes match state.',
    parameters: '1: playerId: int: Target player ID.; 2: code: string: ZSS controller code.',
    returns: 'success: boolean, error: string|nil: two values.' },
  { name: 'startPreloads', signature: 'startPreloads()', description: 'Start select-screen preloading.' },
  { name: 'textImgSetTrans', signature: 'textImgSetTrans(ts, trans, src, dst)',
    description: 'Set text sprite blending. Omit both alpha arguments to use defaults; when supplying src, also supply dst.',
    parameters: `1: ts: TextSprite.; 2: ${TRANS}; 3: src: int: Optional.; 4: dst: int: Required when src is supplied.` },
  { name: 'unloadMatch', signature: 'unloadMatch()', description: 'Unload the current match.' }
].map(Object.freeze));

const PALETTE = '2: palette: int|table: 1-based palette index, or {group, index} (0–65535 each) to address that palette directly. A missing pair raises an error.';
const ANIM = '1: anim: Anim: Animation userdata.';
// Each value receives the baseline entry and returns the fields that differ.
const CHANGED = Object.freeze({
  animLoadPalettes: () => ({ signature: 'animLoadPalettes(anim, param, slot)',
    parameters: `${ANIM}; 2: param: int: Palette parameter passed to loadActPalettes.; 3: slot: int: Optional. 1-based palette slot up to the configured PaletteMax. Omitting it differs from 0: 0 or any out-of-range value does nothing.` }),
  animPaletteGet: () => ({ signature: 'animPaletteGet(anim, palette)', parameters: `${ANIM}; ${PALETTE}` }),
  animPaletteSet: () => ({ signature: 'animPaletteSet(anim, palette, colors)',
    parameters: `${ANIM}; ${PALETTE}; 3: colors: table: Entries are {r, g, b, a}, keyed by 1-based color index.` }),
  animPrepare: () => ({ signature: 'animPrepare(anim)',
    description: 'Prepare an animation for per-character palettes. The former charRef argument is no longer read.',
    parameters: ANIM,
    returns: 'preparedAnim: Anim: a copy when palette usage is enabled, otherwise the original.' }),
  animSetPalFX: base => ({ parameters: `${base.parameters}; Also accepted on this build: sinscroll (table int32[2]: {amount, period}), waveform (string; an unknown name raises an error) and scroll (number).` }),
  computeRanking: () => ({ returns: 'cleared: boolean.; place: int32: Ranking position, or 0.; nameEntry: boolean: Third value on this build.' }),
  getCharInfo: base => ({ returns: `${base.returns}; portrait_pal (int) and, when the character defines them, select_portraits (by role: anim, spr, offset, scale).` }),
  loading: () => ({ returns: 'loading: boolean: true while the loader is busy.' }),
  mapSet: () => ({ parameters: '1: name: string: Map name.; 2: value: number|string: A number is stored as a number; other values are stored as text.; 3: mapType: string: Optional. "add" adds to the existing value, anything else replaces it.' }),
  netLoadingReady: () => ({ returns: 'ready: boolean: true when ready or not in netplay; false while waiting or on a connection error (no Lua error is raised).' }),
  sndPlay: base => ({ signature: base.signature.replace(/\)$/, ', keepOnMatchEnd)'),
    parameters: `${base.parameters}; 9: keepOnMatchEnd: boolean: Optional. Default: false. Keep playing when the match ends.` }),
  textImgSetTextWrap: () => ({ description: 'Set word wrapping for a text sprite.',
    parameters: '1: ts: TextSprite.; 2: wrap: boolean|string|number: A boolean turns wrapping on or off; a string or number selects a wrap setting.' }),
  toggleClsnDisplay: () => ({ description: 'Toggle display of collision boxes. Debug mode is no longer required.' })
});

module.exports = { COMMITS, REMOVED, ADDED, CHANGED };
