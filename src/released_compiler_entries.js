'use strict';

const URL = 'https://github.com/ikemen-engine/Ikemen-GO/blob/e07ab11c54df987d9e64c25a2735a862a0447289/src/compiler.go';

function redirections(url) {
  return [
    {
      name: 'Root',
      kind: 'redirection',
      signature: 'Root',
      description: 'Redirects the expression to the root character of the current helper chain.',
      arguments: 'none',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'Root, ${1:Life}',
    },
    {
      name: 'Parent',
      kind: 'redirection',
      signature: 'Parent',
      description: 'Redirects the expression to the character that created the current helper.',
      arguments: 'none',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'Parent, ${1:Life}',
    },
    {
      name: 'Partner',
      kind: 'redirection',
      signature: 'Partner(index)',
      description: 'Redirects the expression to a teammate; index selects the partner (default 0).',
      arguments: 'index - optional, defaults to 0',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'Partner(${1:0}), ${2:Life}',
    },
    {
      name: 'Enemy',
      kind: 'redirection',
      signature: 'Enemy(index)',
      description: 'Redirects the expression to an opponent; index selects the enemy (default 0).',
      arguments: 'index - optional, defaults to 0',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'Enemy(${1:0}), ${2:Life}',
    },
    {
      name: 'EnemyNear',
      kind: 'redirection',
      signature: 'EnemyNear(index)',
      description: 'Redirects the expression to the nearest opponent; index selects by distance (default 0).',
      arguments: 'index - optional, defaults to 0',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'EnemyNear(${1:0}), ${2:Life}',
    },
    {
      name: 'PlayerID',
      kind: 'redirection',
      signature: 'PlayerID(id)',
      description: 'Redirects the expression to the player with the given unique ID; requires a valid ID.',
      arguments: 'id - player ID',
      url,
      releasedExtras: 'both',
      redirectSnippet: 'PlayerID(${1:ID}), ${2:Life}',
    },
  ];
}

function catalogRows() {
  const controllers = [
    {
      name: 'SaveState',
      description: 'Requests the engine to save its current state. Stock version; takes no parameters.',
      url: URL,
      params: [],
      releasedExtras: 'both'
    },
    {
      name: 'LoadState',
      description: 'Requests the engine to load a previously saved state. Stock version; takes no parameters.',
      url: URL,
      params: [],
      releasedExtras: 'both'
    },
    {
      name: 'BindToPlayer',
      description: 'Nightly-only controller that binds the character to another player. Time defaults to 1 and facing to 0. Negative id clears the bind; binding to self is invalid.',
      url: URL,
      params: [
        { name: 'redirectid', type: 'int', placeholder: '0', required: false },
        { name: 'id', type: 'int', placeholder: '2', required: false },
        { name: 'time', type: 'int', placeholder: '1', required: false },
        { name: 'facing', type: 'int', placeholder: '0', required: false },
        { name: 'pos', type: 'float, float, float', placeholder: '0, 0, 0', required: false }
      ],
      releasedExtras: 'nightly'
    }
  ];

  const triggers = [
    ...redirections(URL),
    {
      name: 'BindID',
      signature: 'BindID',
      description: 'Nightly-only trigger returning the ID of the player the character is bound to.',
      url: URL,
      arguments: 'none',
      returnType: 'int',
      kind: 'trigger',
      releasedExtras: 'nightly'
    },
    {
      name: 'CustomBoundLeft',
      signature: 'CustomBoundLeft',
      description: 'Nightly-only trigger returning the left effective custom bound.',
      url: URL,
      arguments: 'none',
      returnType: 'float',
      kind: 'trigger',
      releasedExtras: 'nightly'
    },
    {
      name: 'CustomBoundRight',
      signature: 'CustomBoundRight',
      description: 'Nightly-only trigger returning the right effective custom bound.',
      url: URL,
      arguments: 'none',
      returnType: 'float',
      kind: 'trigger',
      releasedExtras: 'nightly'
    }
  ];

  triggers.push(...require('./speech_text_assistance').catalogTriggers());
  return { controllers, triggers };
}

// Only the named compiler entries were verified. Do not unlock other
// features sharing a broader capability, such as stage authoring.
const verifiedNames = new Set(['runstate','inrunstate','depthbound','modifystoryboard',
  'removestoryboard','animloopcount','animprefix']);
function available(entry, snapshot) {
  const target = snapshot?.target;
  const nightly = require('./released_string_catalog').eligible(snapshot);
  if (entry?.releasedExtras === 'both') {
    return nightly || (target?.engine === 'IKEMEN GO' && !target.customFork &&
      target.channel === 'stable' && target.commit === '81c6da71d689625e20db79586815b695da00dd6d');
  }
  if (entry?.releasedExtras === 'nightly') return nightly;
  if (entry?.releasedExtras === 'speech') return require('./speech_text_assistance').generation(snapshot) === 'colon';
  if (nightly && verifiedNames.has(String(entry?.name).toLowerCase()) &&
      (entry.kind === 'trigger' || Array.isArray(entry.params))) return true;
  return undefined;
}

module.exports = { catalogRows, available };
