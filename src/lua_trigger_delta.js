'use strict';
// Lua character trigger contracts that differ between IKEMEN GO 1.0.0
// (script.go at 81c6da71d689) and Nightly db0a5645e60b (caa5f22d583c carries a
// byte-identical script.go). Registered by triggerFunctions, not as system
// functions, and unrelated to CNS trigger syntax. They read the current
// redirected character, so they need a live player context. Source-verified only.

const STABLE_COMMIT = '81c6da71d689625e20db79586815b695da00dd6d';
const CATEGORY = 'Character triggers';

// Registered in both builds with a different internal body, where script.go
// shows no argument or return change. Formatting or values produced by helpers
// outside script.go are not verified. No entry is offered for these.
const IMPLEMENTATION_ONLY = Object.freeze(['angle', 'clsnVar', 'hitDefVar', 'moveType', 'p2MoveType', 'p2StateType',
  'physics', 'prevMoveType', 'prevStateType', 'stateType', 'teamMode', 'xAngle', 'yAngle']);

// Changed public contracts. newKeys are selector strings only Nightly accepts.
const keyed = (name, signature, parameters, returns, what, newKeys, example) =>
  ({ name, newKeys, both: { signature, parameters, returns, description: what, example } });
const BY_ID = '1: id: int.; 2: index: int: Which match of that id.; 3: name: string: Property name.';
const CHANGED = Object.freeze([
  { name: 'map',
    stable: { signature: 'map(name)', parameters: '1: name: string: Map name (not case sensitive).',
      returns: 'number', description: 'Read a map value.', example: "map('combo')" },
    nightly: { signature: 'map(name, index)', parameters: '1: name: string: Map name (not case sensitive).; 2: index: int: Optional. 0 reads the base name, a positive number reads that bracket index of the name, and a negative number is invalid.',
      returns: 'number|string: the stored type.', description: 'Read a map value.', example: "map('combo', 2)" } },
  { name: 'const',
    stable: { signature: 'const(name)', parameters: '1: name: string: Constant name.', returns: 'number',
      description: 'Read a character constant.', example: "const('data.life')" },
    nightly: { signature: 'const(name)', parameters: '1: name: string: Constant name.', returns: 'number|string: text constants are returned as strings.',
      description: 'Read a character constant.', example: "const('data.life')" } },
  { name: 'stageConst',
    stable: { signature: 'stageConst(name)', parameters: '1: name: string: Stage constant name.', returns: 'number',
      description: 'Read a stage constant.', example: "stageConst('name')" },
    nightly: { signature: 'stageConst(name)', parameters: '1: name: string: Stage constant name.', returns: 'number|string: text constants are returned as strings.',
      description: 'Read a stage constant.', example: "stageConst('name')" } },
  { name: 'hitDefAttr',
    stable: { signature: 'hitDefAttr()', parameters: '', returns: 'string: empty unless the move type is A.',
      description: 'Read the HitDef attribute.', example: 'hitDefAttr()' },
    nightly: { signature: 'hitDefAttr()', parameters: '', returns: 'string: reported in any move type.',
      description: 'Read the HitDef attribute.', example: 'hitDefAttr()' } },
  { name: 'reversalDefAttr',
    stable: { signature: 'reversalDefAttr()', parameters: '', returns: 'string: empty unless the move type is A.',
      description: 'Read the ReversalDef attribute.', example: 'reversalDefAttr()' },
    nightly: { signature: 'reversalDefAttr()', parameters: '', returns: 'string: reported in any move type.',
      description: 'Read the ReversalDef attribute.', example: 'reversalDefAttr()' } },
  keyed('bgmVar', 'bgmVar(name)', '1: name: string: Music property.', 'value of the property',
    'Read a music property.', ['samplerate'], "bgmVar('position')"),
  keyed('soundVar', 'soundVar(id, name)', '1: id: int.; 2: name: string: Sound property.', 'value of the property',
    'Read a property of a playing sound.', ['samplerate'], "soundVar(0, 'priority')"),
  keyed('explodVar', 'explodVar(id, index, name)', BY_ID, 'value of the property',
    'Read an explod property.', ['animprefix', 'shader'], "explodVar(100, 0, 'animelem')"),
  keyed('projVar', 'projVar(id, index, name)', BY_ID, 'value of the property',
    'Read a projectile property.', ['animprefix', 'shader'], "projVar(100, 0, 'animelem')"),
  keyed('getHitVar', 'getHitVar(name)', '1: name: string: GetHitVar field.', 'value of the field',
    'Read a get-hit variable.', ['hit', 'reversed', 'sparkx', 'sparky'], "getHitVar('hitcount')"),
  keyed('moveHitVar', 'moveHitVar(name)', '1: name: string: MoveHitVar field.', 'value of the field',
    'Read a move-hit variable.', ['cornerpush.velmul'], "moveHitVar('cornerpush.veloff')"),
  keyed('palFxVar', 'palFxVar(name)', '1: name: string: PalFX field; bg. and all. prefixes select those effects.', 'value of the field',
    'Read a palette effect value.', ['scroll', 'bg.scroll', 'all.scroll'], "palFxVar('hue')"),
  keyed('stageBgVar', 'stageBgVar(id, index, name)', BY_ID, 'value of the property',
    'Read a stage background element property. The animation element numbers are returned as stored.',
    ['animelem', 'animelemtime', 'animloopcount', 'animtime'], "stageBgVar(0, 0, 'actionno')"),
  { ...keyed('stageVar', 'stageVar(name)', '1: name: string: Stage setting.', 'value of the setting, or "" when unknown',
    'Read a stage setting.', ['camera.zboundtop', 'camera.zboundbot', 'camera.ztension', 'camera.ztensionvel',
      'camera.zautocenter', 'bound.zscreentop', 'bound.zscreenbottom', 'shadow.shader', 'reflection.shader'],
    "stageVar('camera.boundlow')"),
    note: { stable: 'On 1.0.0, scaling.botscale returns the top scale.', nightly: 'scaling.botscale now returns the bottom scale.' } }
]);

const simple = (name, signature, returns, description, parameters = '') =>
  Object.freeze({ name, signature, parameters, returns, description, example: signature });
// Registered only by Nightly.
const ADDED = Object.freeze([
  Object.freeze({ ...simple('analog', 'analog(axis)', 'number', 'Read an analog input axis. Any other axis name raises an error.',
    '1: axis: string: leftx, lefty, rightx, righty, lefttrigger or righttrigger.'), example: "analog('leftx')" }),
  simple('animLoopCount', 'animLoopCount()', 'number', 'Loop count of the current animation, or 0 without one.'),
  simple('animPrefix', 'animPrefix()', 'string', 'Effect prefix of the current animation; "s" for the character\'s own.'),
  simple('bindID', 'bindID()', 'number', 'ID reported by the current binding.'),
  simple('customBoundLeft', 'customBoundLeft()', 'number', 'Left custom bound.'),
  simple('customBoundRight', 'customBoundRight()', 'number', 'Right custom bound.'),
  simple('customBoundZTop', 'customBoundZTop()', 'number', 'Top custom depth bound.'),
  simple('customBoundZBottom', 'customBoundZBottom()', 'number', 'Bottom custom depth bound.'),
  simple('groundAngle', 'groundAngle()', 'number', 'Current ground angle.'),
  simple('inRunState', 'inRunState()', 'boolean', 'Whether the character is in a run state.'),
  simple('spritePlayerNo', 'spritePlayerNo()', 'number', 'One-based player number whose sprites are in use.')
]);
// Registered from one Nightly commit on.
const LATER = Object.freeze([
  Object.freeze({ ...simple('dialogueVar', 'dialogueVar(name)', 'string for cue; boolean for skipped; number for line, side and playerid. Any other name raises an error.',
    'Read the text being typed by Dialogue or VictoryQuote. A cue is returned for one frame; a skipped cue is not returned.',
    '1: name: string: cue, line, side, playerid or skipped (not case sensitive).'), example: "dialogueVar('cue') == 'voice1'",
    commits: Object.freeze(['691cddf58f170934fa058f0ee5d9dc6b5fdc5789', '9097056ff36da9019ab7820e0e19892372ca1078']) })
]);

// Catalog entries for one build: 'stable' or 'nightly'.
function triggerEntries(build, commit) {
  const nightly = build === 'nightly';
  const revision = nightly ? commit : STABLE_COMMIT;
  const short = revision.slice(0, 12);
  const label = `Source-verified ${nightly ? 'Nightly' : 'Stable'} ${short}`;
  const entry = (name, value, extra = '') => ({
    name, signature: value.signature, parameters: value.parameters, returns: value.returns,
    description: [value.description, extra, `Needs a live player context. Example: ${value.example}`].filter(Boolean).join(' '),
    kind: 'function', category: CATEGORY, source: `Source-verified ${short}`, documentationLabel: label,
    url: `https://github.com/ikemen-engine/Ikemen-GO/blob/${revision}/src/script.go`
  });
  const changed = CHANGED.map(item => {
    if (!item.newKeys) return entry(item.name, item[build]);
    const keys = `${nightly ? 'Added since 1.0.0' : 'Not on this build'}: ${item.newKeys.join(', ')}.`;
    return entry(item.name, item.both, [keys, item.note?.[build]].filter(Boolean).join(' '));
  });
  return nightly ? [...changed, ...[...ADDED, ...LATER.filter(item => item.commits.includes(commit))].map(item => entry(item.name, item))] : changed;
}

module.exports = { STABLE_COMMIT, CATEGORY, IMPLEMENTATION_ONLY, CHANGED, ADDED, LATER, triggerEntries };
