'use strict';

const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseDef, unquote, kind } = require('./def_model');

const motifFamilies = ['TitleBG', 'SelectBG', 'VersusBG', 'ContinueBG', 'VictoryBG',
  'WinBG', 'OptionBG', 'ReplayBG', 'PauseBG', 'AttractBG', 'ChallengerBG', 'HiscoreBG'];
const familyName = /^[A-Za-z][A-Za-z0-9_]*$/;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pathKey = filename => process.platform === 'win32' ? filename.toLowerCase() : filename;

function contains(root, filename) {
  const relative = path.relative(root, filename);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function safeMediaPath(declared) {
  return typeof declared === 'string' && /^[\x20-\x7e]+\.webm$/i.test(declared) &&
    !/["';:\\*?<>|[\]]/.test(declared) &&
    declared.split('/').every(piece => piece && piece !== '.' && piece !== '..' && piece === piece.trim() &&
      !piece.endsWith('.') && !/\.zip$/i.test(piece) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(piece));
}

function candidates(owner, root, declared, maker = false) {
  if (!safeMediaPath(declared)) throw Error('The video path needs safe relative names ending in .webm.');
  const bases = [path.dirname(owner)];
  if (!maker && !path.extname(owner)) bases.push(owner);
  bases.push(root, path.join(root, 'data'));
  const names = /^video\//i.test(declared) && !maker ? [declared] : [declared, 'video/' + declared];
  const all = bases.flatMap(base => names.map(name => path.resolve(base, name)));
  if (maker) all.push(path.resolve(declared));
  return all.filter((candidate, index) => all.findIndex(other => pathKey(other) === pathKey(candidate)) === index);
}

function readLayout(bytes, ownerFilename) {
  const hasBom = bytes.subarray(0, 3).equals(Buffer.from([239, 187, 191]));
  const bom = hasBom ? bytes.subarray(0, 3) : Buffer.alloc(0);
  const source = bytes.subarray(bom.length).toString('latin1');
  if (/\x00|\r(?!\n)/.test(source)) throw Error('Choose a DEF with ASCII-compatible text and LF or CRLF line endings.');
  const document = parseDef(source, ownerFilename);
  const newline = /\r?\n/.exec(source)?.[0] || '\r\n';
  const sections = document.sections.filter(section => section.name);
  const named = name => sections.filter(section => section.normalized === name);
  const scenes = sections.filter(section => /^scene\s+\d+$/.test(section.normalized)).map(section => {
    const bg = section.entries.filter(entry => entry.normalized === 'bg.name');
    const end = section.entries.filter(entry => entry.normalized === 'end.time');
    const family = bg[0] ? unquote(bg[0].value) : '';
    return { name: section.name, line: section.line, family, bg, end,
      endTime: /^\d+$/.test(end[0]?.value || '') ? Number(end[0].value) : null };
  });
  return { bom, source, newline, sections, named, scenes, document };
}

function layoutKind(layout) {
  const role = kind(layout.document);
  if (role === 'screenpack') return 'motif';
  if (role === 'stage' && layout.named('bgdef').length === 1) return 'stage';
  if (layout.named('scenedef').length <= 1 && layout.scenes.some(scene => scene.bg.length)) return 'storyboard';
  throw Error('The selected file needs an unambiguous Stage, Motif, or Storyboard layout.');
}

function hasDefinition(layout, family) {
  return layout.named(family.toLowerCase() + 'def').length === 1;
}

function hasStoryboardFamily(layout, family) {
  const normalized = family.toLowerCase();
  return hasDefinition(layout, family) || layout.named(normalized + 'def').length === 0 &&
    layout.sections.some(section => section.normalized.split(/\s+/)[0] === normalized);
}

function inspectOwner(bytes, ownerFilename) {
  const layout = readLayout(bytes, ownerFilename);
  const role = layoutKind(layout);
  const families = role === 'stage' ? ['BG'] : role === 'motif' ?
    motifFamilies.filter(family => hasDefinition(layout, family)) : [];
  const scenes = role === 'storyboard' ? layout.scenes.filter(scene => {
    return scene.bg.length === 1 && scene.end.length <= 1 && familyName.test(scene.family) &&
      hasStoryboardFamily(layout, scene.family) &&
      layout.scenes.filter(other => other.name.toLowerCase() === scene.name.toLowerCase()).length === 1;
  }).map(({ name, line, family, endTime }) => ({ name, line, family, endTime })) : [];
  return { kind: role, families, scenes };
}

function finite(value, label, minimum = -100000, maximum = 100000) {
  if (!Number.isFinite(value) || value < minimum || value > maximum) throw Error('Invalid ' + label + '.');
  return value;
}

function decimal(value) {
  const text = String(value);
  const match = /^(-?)(\d)(?:\.(\d+))?e-(\d+)$/.exec(text);
  if (!match) return text;
  const [, sign, first, rest = '', exponent] = match;
  return sign + '0.' + '0'.repeat(Number(exponent) - 1) + first + rest;
}

function createPlan(bytes, ownerFilename, declared, choice, durationMs, outputHash) {
  if (!safeMediaPath(declared)) throw Error('Unsafe relative WebM path.');
  finite(durationMs, 'video duration', 1, Number.MAX_SAFE_INTEGER);
  const layout = readLayout(bytes, ownerFilename);
  const owner = inspectOwner(bytes, ownerFilename);
  if (choice.kind !== owner.kind) throw Error('The reviewed DEF role changed.');
  let family = choice.family;
  let affected = [];
  if (owner.kind === 'storyboard') {
    const scene = owner.scenes.find(item => item.line === choice.sceneLine && item.family === family);
    if (!scene) throw Error('The exact storyboard scene and background family could not be verified.');
    const peers = layout.scenes.filter(item => item.family.toLowerCase() === family.toLowerCase());
    if (layout.sections.some(section => /^(?:[a-z]{2}\.)?scene(?:\s|$)/.test(section.normalized) &&
      !/^scene\s+\d+$/.test(section.normalized))) {
      throw Error('Confirm shared-family impact in a storyboard with numbered scene headers.');
    }
    if (peers.some(item => item.bg.length !== 1 || item.end.length > 1)) {
      throw Error('A scene sharing this background has ambiguous settings.');
    }
    affected = peers.map(({ name, line, endTime }) => ({ name, line, endTime }));
    if (affected.length > 1 && choice.shared !== true) throw Error('Review all scenes that share this background first.');
  } else {
    family = owner.families.find(item => item.toLowerCase() === String(family).toLowerCase());
    if (!family) throw Error('Choose a background family with one existing definition.');
  }
  const layer = choice.layer ?? 0;
  if (layer !== 0 && layer !== 1) throw Error('Choose background layer 0 or foreground layer 1.');
  const scaleMode = choice.scaleMode ?? 'none';
  if (!['none', 'stretch', 'fit', 'fitwidth', 'fitheight', 'zoomfill'].includes(scaleMode)) throw Error('Choose a supported video scaling mode.');
  const x = finite(choice.x ?? 0, 'X position');
  const y = finite(choice.y ?? 0, 'Y position');
  const scaleX = finite(choice.scaleX ?? 1, 'X scale', 0.001, 1000);
  const scaleY = finite(choice.scaleY ?? 1, 'Y scale', 0.001, 1000);
  const names = new Set(layout.sections.map(section => section.normalized));
  let suffix = 1;
  let header = family + ' Imported Video';
  while (names.has(header.toLowerCase())) header = family + ' Imported Video ' + ++suffix;
  const lines = [
    '[' + header + ']', 'type = video', 'path = "' + declared + '"',
    'start = ' + decimal(x) + ', ' + decimal(y),
    'scalestart = ' + decimal(scaleX) + ', ' + decimal(scaleY),
    'scalemode = ' + scaleMode, 'layerno = ' + layer,
    'volume = 0', 'loop = ' + (choice.loop === true ? 1 : 0)
  ];
  const beforeHash = hash(bytes);
  if (outputHash !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(outputHash)) throw Error('The video hash could not be verified.');
    const id = hash(JSON.stringify([beforeHash, header, outputHash])).slice(0, 20);
    lines.splice(1, 0, '; ikemaker:gif-video:v1 id=' + id + ' preset=engine-webm-vp9 sha256=' + outputHash);
  }
  const newline = layout.newline;
  const separator = layout.source.endsWith('\n') ? newline : newline + newline;
  const addedText = lines.join(newline) + newline;
  const after = Buffer.concat([layout.bom, Buffer.from(layout.source + separator + addedText, 'latin1')]);
  const lower = family.toLowerCase();
  const controls = layout.sections.some(section => section.normalized === lower + 'ctrldef' ||
    section.normalized === lower + 'ctrl' || section.normalized.startsWith(lower + 'ctrl '));
  const startLayer = layout.named(lower + 'def')[0]?.entries.find(entry => entry.normalized === 'startlayer')?.value;
  return { ownerFilename, kind: owner.kind, family, affected, durationMs, declared,
    section: header, addedText, controls, startLayer, beforeHash, afterHash: hash(after), after };
}

module.exports = { candidates, contains, createPlan, hash, inspectOwner, pathKey, safeMediaPath };
