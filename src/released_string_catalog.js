'use strict';

/**
 * released_string_catalog.js
 *
 * Pure catalog/augmentation helpers for the released-string feature set
 * (Int/String triggers, numeric Float, string-capable Map/MapAdd,
 * string-capable Text/clipboard/console controllers).
 * No parser logic lives here; this module only describes and decorates
 * existing documentation entries.
 */

const ELIGIBLE_COMMITS = new Set([
  'e5004a8f6ff10bb0ec0abb6e024763ad537e1f60',
  'e07ab11c54df987d9e64c25a2735a862a0447289',
  'caa5f22d583c094c55c57c766c6dd360ee9fa5e2',
  'db0a5645e60bd1badcb26ebb6e752da1a642070e',
  'f0e4b7f98c719aab155ba845447fae6147fcc831',
  '691cddf58f170934fa058f0ee5d9dc6b5fdc5789',
  '9097056ff36da9019ab7820e0e19892372ca1078'
]);

const SOURCE = 'Triggers-(new).md';
const URL = 'https://github.com/ikemen-engine/Ikemen-GO/blob/e07ab11c54df987d9e64c25a2735a862a0447289/docs/pages/Triggers-(new).md';

/**
 * True only for official IKEMEN GO nightly builds at one of the
 * pinned commits, and never for custom forks.
 */
function eligible(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const target = snapshot.target;
  if (!target || target.engine !== 'IKEMEN GO') return false;
  return target.channel === 'nightly' && !target.customFork && ELIGIBLE_COMMITS.has(target.commit);
}

function buildTriggers() {
  return [
    {
      name: 'Int',
      signature: 'Int(exp)',
      description:
        'Truncates toward zero. Int(-2.9) returns -2 and Int("12") returns 12. A nonnumeric string gives Undefined and a warning.',
      arguments: 'exp - numeric expression to truncate toward zero',
      returnType: 'int',
      kind: 'trigger',
      status: 'new',
      source: SOURCE,
      url: URL,
      releasedStrings: true
    },
    {
      name: 'String',
      signature: 'String(exp)',
      formattedSignature: 'String(exp, format)',
      formattedArgument: { position: 1, name: 'format', type: 'string', optional: true, meaning: 'One format specifier, for example "%.2f".' },
      description:
        'Converts a value to a string with an optional single format specifier. String(2.5, "%.2f") returns "2.50". ' +
        'Use + to concatenate strings. A number plus a string gives Undefined and a warning. Convert the number explicitly.',
      arguments:
        'exp - expression to convert to a string; ' +
        'format - optional format string with a single format specifier (e.g. "%.2f")',
      returnType: 'string',
      kind: 'trigger',
      status: 'new',
      source: SOURCE,
      url: URL,
      releasedStrings: true
    }
  ];
}

const FLOAT_DESCRIPTION =
  'Returns the numeric value of exp. Accepts ints, floats and numeric strings; ' +
  'numeric strings are converted to numbers. Non-numeric strings yield Undefined ' +
  'with a warning.';

const MAP_ARGUMENTS = 'name, optional index';
const MAP_DESCRIPTION =
  'Read an integer, float or string by name or string expression. Defaults come from the owning DEF [Map]. ' +
  'Omitting the index is equivalent to index 0.';
const MAPADD_STRING_APPEND =
  ' Appending a string to a string concatenates them. An unset map takes the incoming string. ' +
  'Mixing a number and a string leaves the map unchanged and warns.';

const VALUE_PLACEHOLDER = 'int, float or string expression';
const VALUE_DESCRIPTION =
  'Value to add to the map element. Accepts int, float or string expressions; ' +
  'string values are stored as strings.';

const TEXT_CONTROLLER_NAME = /^(?:Text|DisplayToClipboard|AppendToClipboard|PrintToConsole)$/i;
const TEXT_LOGGER_NAME = /^(?:DisplayToClipboard|AppendToClipboard|PrintToConsole)$/i;

/**
 * Guidance for the text/params slots of the text controllers, per channel.
 * Eligible Nightly: quoted format or runtime string expression, %s string
 * params and numeric formats, at most 100 expressions. Stock stable:
 * quoted literal with numeric params only, no dynamic text or string claim.
 */
const TEXT_ACTION = {
  text: 'Displays text on screen.',
  displaytoclipboard: 'Replaces the debug clipboard message.',
  appendtoclipboard: 'Appends a new line to the debug clipboard.',
  printtoconsole: 'Prints a debug message to the console.'
};

function stockStable(snapshot) {
  const t = snapshot?.target;
  return t?.engine === 'IKEMEN GO' && t.channel === 'stable' && !t.customFork;
}

function augmentTextController(entry, channel) {
  const nightly = channel === 'nightly';
  const format = nightly
    ? 'Use a quoted format or a runtime string expression. Match %s to a string, %d to an integer and %f to a float.'
    : 'Use a quoted literal format with numeric params such as %d or %.2f.';
  const fields = new Map(entry.params.map(p => [p?.name?.toLowerCase(), p]));
  const text = {...fields.get('text'), name:'text', required:TEXT_LOGGER_NAME.test(entry.name),
    placeholder:'"format string"', description:format};
  const params = {...fields.get('params'), name:'params', required:false,
    placeholder:'life', description:'Up to 100 expressions in format order. ' + format};
  return {...entry, description:TEXT_ACTION[entry.name.toLowerCase()] + ' ' + format,
    params:[text, params, ...entry.params.filter(p => !/^(text|params)$/i.test(p?.name))]};
}

/**
 * Immutably augments a documentation entry when the snapshot is eligible.
 * Float and Map triggers (kind 'trigger'), the MapAdd controller and the
 * Text/DisplayToClipboard/AppendToClipboard/PrintToConsole controllers
 * (identified by their params array) are touched; everything else is
 * returned as the same object reference.
 */
function augment(entry, snapshot) {
  if (!entry || typeof entry !== 'object') return entry;
  if (entry.kind === 'trigger' && entry.name === 'Map' && snapshot?.target?.channel === 'stable') {
    const { indexedSignature, indexedArgument, ...plain } = entry;
    return { ...plain, signature: 'Map(name)', arguments: 'name', returnType: 'float',
      description: 'Reads a numeric map by name. Unset entries read as 0.',
      argumentSlots: [{ position: 0, name: 'name', type: 'map name', meaning: 'Bare map key.' }] };
  }
  if (Array.isArray(entry.params) && TEXT_CONTROLLER_NAME.test(entry.name)) {
    if (eligible(snapshot)) return augmentTextController(entry, 'nightly');
    if (stockStable(snapshot)) return augmentTextController(entry, 'stable');
    return entry;
  }

  if (!eligible(snapshot)) return entry;

  if (entry.kind === 'trigger') {
    if (entry.name === 'Float') {
      return Object.assign({}, entry, { description: FLOAT_DESCRIPTION });
    }
    if (entry.name === 'Map') {
      return Object.assign({}, entry, {
        signature: 'Map(name)',
        arguments: MAP_ARGUMENTS,
        returnType: 'int, float or string',
        description: MAP_DESCRIPTION
      });
    }
    return entry;
  }

  if (/^(?:Parent|Root|Team)?MapAdd$/i.test(entry.name) && Array.isArray(entry.params)) {
    const params = entry.params.map(function (param) {
      if (param && param.name === 'value') {
        return Object.assign({}, param, {
          placeholder: VALUE_PLACEHOLDER,
          description: VALUE_DESCRIPTION
        });
      }
      return param;
    });
    return Object.assign({}, entry, {
      params: params,
      description: String(entry.description || '').replace(MAPADD_STRING_APPEND, '') + MAPADD_STRING_APPEND
    });
  }

  return entry;
}

module.exports = {
  eligible: eligible,
  get triggers() {
    return buildTriggers();
  },
  augment: augment
};
