'use strict';

const fs = require('fs');
const path = require('path');
const { maskedLine } = require('./basic_syntax_diagnostics');
const { controllerByName } = require('./live_coding_catalog');

function coordinate(value) {
  const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(String(value || ''));
  return match ? { group: Number(match[1]), number: Number(match[2]) } : null;
}

// Only these hold a palette group, index. PalNo and pal.defaults are slot numbers.
const DIRECT_OWNERS = new Set(['explod', 'helper', 'projectile']);
const UNVERIFIED_OWNERS = new Set(['modifyexplod', 'modifyprojectile']);
const REASONS = {
  dynamic: 'Dynamic, defaulted or incomplete palette reference requires manual review.',
  slot: 'RemapPal source 1,1 with a group 1 destination can follow the Nightly selected-slot rule, so the physical palette is not known.',
  defaults: 'pal.defaults lists selected-slot numbers, not palette group,index pairs; review it manually.',
  redirect: 'redirectid may target another player’s palettes.',
  owner: 'Palette mention without a controller that is verified to read it; review manually.'
};

// Blank comments and strings without moving any UTF-16 offset.
function maskSource(source, kind) {
  let input = source;
  if (kind === 'lua') input = input.replace(/--\[\[[\s\S]*?\]\]/g, block => block.replace(/[^\r\n]/g, ' '));
  return input.split(/(\r?\n)/).map((part, index) => {
    if (index % 2) return part;
    if (kind === 'cns' && /^\s*\[/.test(part)) return part.replace(/;.*$/, rest => ' '.repeat(rest.length));
    let line = maskedLine(part, kind === 'zss' ? 'zss' : 'ikemen-cns').text;
    if (kind === 'lua') line = line.split('--')[0];
    return line.padEnd(part.length, ' ');
  }).join('');
}

function parameter(source, masked, key, from, to) {
  while (from < to && /\s/.test(masked[from])) from++;
  while (to > from && /\s/.test(masked[to - 1])) to--;
  const raw = source.slice(from, to);
  return { key, raw, start: from, end: to, clean: raw === masked.slice(from, to) };
}

function zssControllers(source, masked) {
  const blocks = [], stack = [];
  for (let index = 0; index < masked.length; index++) {
    if (masked[index] === '{') {
      let back = index - 1; while (back >= 0 && /\s/.test(masked[back])) back--;
      let start = back; while (start >= 0 && /[A-Za-z0-9_]/.test(masked[start])) start--;
      const name = masked.slice(start + 1, back + 1).toLowerCase();
      stack.push({ name, at: start + 1, open: index, nested: false });
      if (stack.length > 1) stack[stack.length - 2].nested = true;
    } else if (masked[index] === '}' && stack.length) blocks.push({ ...stack.pop(), close: index });
  }
  while (stack.length) blocks.push({ ...stack.pop(), close: masked.length, open_ended: true });
  const output = [];
  for (const block of blocks) {
    if (block.nested || !(controllerByName.has(block.name) || block.name === 'remappal')) continue;
    const params = [];
    let from = block.open + 1;
    for (let index = from; index <= block.close; index++) {
      if (index !== block.close && masked[index] !== ';') continue;
      const match = /^(\s*)([A-Za-z_][A-Za-z0-9_.]*)\s*:/.exec(masked.slice(from, index));
      if (match) params.push({ ...parameter(source, masked, match[2].toLowerCase(), from + match[0].length, index), keyAt: from + match[1].length });
      from = index + 1;
    }
    output.push({ name: block.name, at: block.at, from: block.at, to: block.close + 1, params, broken: Boolean(block.open_ended) });
  }
  return output;
}

function cnsControllers(source, masked) {
  const output = [];
  let section = null, offset = 0;
  const flush = end => {
    if (section?.state && section.name) output.push({ ...section, to: end });
    section = null;
  };
  for (const part of masked.split(/(\n)/)) {
    const line = part.replace(/\r$/, '');
    if (/^\s*\[/.test(line)) { flush(offset); section = { state: /^\s*\[\s*state(?!def)\b/i.test(line), name: '', at: offset, from: offset, params: [] }; }
    else if (section) {
      const match = /^(\s*)([A-Za-z_][A-Za-z0-9_.]*)\s*=/.exec(line);
      if (match) {
        const param = { ...parameter(source, masked, match[2].toLowerCase(), offset + match[0].length, offset + line.length), keyAt: offset + match[1].length };
        // A trailing CNS comment is already outside the trimmed value.
        if (param.key === 'type') { section.name = masked.slice(param.start, param.end).toLowerCase(); section.at = param.keyAt; }
        section.params.push(param);
      }
    }
    offset += part.length;
  }
  flush(offset);
  return output;
}

function parts(raw) {
  const output = [];
  let depth = 0, from = 0;
  for (let index = 0; index <= raw.length; index++) {
    if (raw[index] === '(' || raw[index] === '[') depth++;
    else if (raw[index] === ')' || raw[index] === ']') depth--;
    else if (index === raw.length || (raw[index] === ',' && !depth)) { output.push(raw.slice(from, index).trim()); from = index + 1; }
  }
  return output;
}

function reference(field, param) {
  const values = parts(param.raw), literal = param.clean && values.length <= 2 && values.every(value => /^-?\d+$/.test(value));
  const item = { field, raw: param.raw, coordinate: null, start: param.start, end: param.end };
  if (literal && values.every(value => Number(value) >= 0)) {
    item.coordinate = { group: Number(values[0]), number: Number(values[1] || 0) };
    if (values.length === 1) item.implicitNumber = true;
  } else if (literal) item.sentinel = true;
  else item.dynamic = true;
  return item;
}

// Could this written value evaluate to group 1 (and, for a source, number 1)?
function mayBe(param, moved, number) {
  if (!param) return false;
  const values = parts(param.raw);
  if (number !== undefined && values.length < 2) return false;
  let group = values[0], index = values[1];
  const next = moved && /^\d+$/.test(group) && /^\d+$/.test(index || '') ? moved.get(`${Number(group)},${Number(index)}`) : null;
  if (next) { group = String(next.group); index = String(next.number); }
  const fits = (value, wanted) => !/^-?\d+$/.test(value) || Number(value) === wanted;
  return fits(group, 1) && (number === undefined || fits(index, number));
}
const selectedSlotPair = (pair, moved) => mayBe(pair.source, moved, 1) && mayBe(pair.dest, moved);

function collectFindings(filename, source) {
  const kind = /\.zss$/i.test(filename) ? 'zss' : /\.lua$/i.test(filename) ? 'lua' : 'cns';
  const masked = maskSource(source, kind), found = [], claimed = [];
  const controllers = kind === 'zss' ? zssControllers(source, masked) : kind === 'cns' ? cnsControllers(source, masked) : [];
  for (const controller of controllers) {
    const named = key => controller.params.filter(param => param.key === key);
    const redirected = named('redirectid').length > 0;
    if (controller.name === 'remappal') {
      claimed.push([controller.from, controller.to]);
      const sources = named('source'), dests = named('dest'), pair = { source: sources[0], dest: dests[0] };
      const references = [...sources.map(param => reference('source', param)), ...dests.map(param => reference('dest', param))];
      const doubtful = controller.broken || sources.length > 1 || dests.length !== 1 || references.some(item => item.dynamic || item.implicitNumber);
      const reason = redirected ? 'redirect' : selectedSlotPair(pair) ? 'slot' : doubtful ? 'dynamic' : '';
      found.push({ at: controller.at, references, reason, pair, locked: Boolean(reason) });
      continue;
    }
    const direct = named('remappal');
    if (!direct.length) continue;
    // Other controllers never own the option, so their values are not palette numbers.
    claimed.push([controller.from, controller.to]);
    const owns = DIRECT_OWNERS.has(controller.name);
    if (!owns && !UNVERIFIED_OWNERS.has(controller.name)) continue;
    const references = direct.map(param => reference('value', param));
    const reason = !owns ? 'owner' : redirected ? 'redirect' : controller.broken || direct.length > 1 || references[0].dynamic || references[0].implicitNumber ? 'dynamic' : '';
    found.push({ at: direct[0].keyAt, references, reason, locked: Boolean(reason) });
  }
  claimed.sort((a, b) => a[0] - b[0]);
  let cursor = 0;
  for (const match of masked.matchAll(/\bremappal\b/gi)) {
    while (cursor < claimed.length && claimed[cursor][1] <= match.index) cursor++;
    if (cursor < claimed.length && claimed[cursor][0] <= match.index) continue;
    found.push({ at: match.index, references: [], reason: 'owner', locked: true });
  }
  if (/\.def$/i.test(filename)) for (const match of masked.matchAll(/^[ \t]*pal\.defaults[ \t]*=([^\r\n]*)/gim)) {
    found.push({ at: match.index, references: [], reason: 'defaults', slots: match[1].split(',').map(value => Number(value.trim())).filter(Number.isInteger) });
  }
  return found.sort((a, b) => a.at - b.at);
}

function scanPaletteReferenceText(filename, text, options = {}) {
  const findings = [], source = String(text || ''), maxFindings=options.maxFindings===undefined?Number.MAX_SAFE_INTEGER:Math.max(0,Number(options.maxFindings)||0),maxOccurrences=options.maxOccurrences===undefined?Number.MAX_SAFE_INTEGER:Math.max(0,Number(options.maxOccurrences)||0);
  let occurrenceCount = 0, incomplete = false, line = 1, scanned = 0;
  for (const found of collectFindings(String(filename || ''), source)) {
    const room = maxOccurrences - occurrenceCount;
    if (findings.length >= maxFindings || room <= 0) { incomplete = true; break; }
    for (; scanned < found.at; scanned++) if (source[scanned] === '\n') line++;
    const references = found.references.slice(0, room), lineStart = source.lastIndexOf('\n', found.at - 1) + 1, lineEnd = source.indexOf('\n', found.at);
    const finding = { filename, line, text: source.slice(found.at ? lineStart : 0, lineEnd < 0 ? source.length : lineEnd).trim(), references, unresolved: Boolean(found.reason) };
    if (found.reason) finding.reason = REASONS[found.reason];
    if (found.slots) finding.slots = found.slots;
    // Guard evidence for the proposal step; not part of the reported finding.
    Object.defineProperty(finding, 'guard', { value: { pair: found.pair, locked: found.locked }, enumerable: false });
    findings.push(finding);
    occurrenceCount += references.length;
    if (references.length < found.references.length) { incomplete = true; break; }
  }
  Object.defineProperty(findings,'summary',{value:{findingCount:findings.length,occurrenceCount,incomplete},enumerable:false});
  return findings;
}

function auditPaletteReferences(files, shifted = [], options = {}) {
  const moved = new Map((shifted || []).map((entry) => [`${entry.from.group},${entry.from.number}`, entry.to]));
  const maxFindings=Math.max(1,Number(options.maxFindings)||Number.MAX_SAFE_INTEGER),maxOccurrences=Math.max(1,Number(options.maxOccurrences)||Number.MAX_SAFE_INTEGER),findings=[];let occurrenceCount=0,incomplete=false;
  for(const file of files||[]){const scanned=scanPaletteReferenceText(file.filename,file.text,{maxFindings:maxFindings-findings.length,maxOccurrences:maxOccurrences-occurrenceCount});findings.push(...scanned);occurrenceCount+=scanned.summary.occurrenceCount;if(scanned.summary.incomplete){incomplete=true;break}}
  for (const finding of findings) {
    const { pair, locked } = finding.guard;
    // A move must not create the selected-slot pair either.
    const creates = !locked && pair && moved.size && selectedSlotPair(pair, moved);
    if (creates) { finding.unresolved = true; finding.reason = REASONS.slot; }
    // Without a proposed move (removal checks) a slot list stays cautious.
    if (finding.slots && moved.size) {
      finding.unresolved = (shifted || []).some(entry => [entry.from, entry.to].some(value => value.group === 1 && finding.slots.includes(value.number)));
      if (!finding.unresolved) delete finding.reason;
    }
    for (const reference of finding.references) if (reference.coordinate) reference.shiftedTo = locked || creates ? null : moved.get(`${reference.coordinate.group},${reference.coordinate.number}`) || null;
  }
  return { findings, affected: findings.filter((finding) => finding.references.some((reference) => reference.shiftedTo)), unresolved: findings.filter((finding) => finding.unresolved), incomplete, findingCount:findings.length, occurrenceCount };
}

function referenceFiles(root, limit = 2000, options = {}) {
  const output = [], queue = [path.resolve(root)], ignored = new Set(['.git', '.ikemen-tools', 'node_modules']), maxFileBytes=Math.max(1,Number(options.maxFileBytes)||2*1024*1024),maxTotalBytes=Math.max(maxFileBytes,Number(options.maxTotalBytes)||32*1024*1024);let totalBytes=0,skippedLarge=0,skippedUnsafe=0,limitReached=false;
  while (queue.length && output.length < limit) {
    const folder = queue.shift(); let entries; try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch (_) { skippedUnsafe++; continue; }
    for (const entry of entries) { if (ignored.has(entry.name)) continue; const filename = path.join(folder, entry.name); if(entry.isSymbolicLink()){skippedUnsafe++;continue}if (entry.isDirectory()) queue.push(filename); else if (/\.(?:zss|cns|st|cmd|def|lua)$/i.test(entry.name)) { try { const before=fs.lstatSync(filename);if(!before.isFile()||before.isSymbolicLink()){skippedUnsafe++;continue}if(before.size>maxFileBytes||totalBytes+before.size>maxTotalBytes){skippedLarge++;continue}const bytes=fs.readFileSync(filename),after=fs.lstatSync(filename);if(!after.isFile()||after.isSymbolicLink()||before.size!==after.size||before.mtimeMs!==after.mtimeMs){skippedUnsafe++;continue}totalBytes+=bytes.length;output.push({ filename, text: bytes.toString('utf8') }); } catch (_) { skippedUnsafe++; } if (output.length >= limit) {limitReached=true;break;} } }
  }
  Object.defineProperty(output,'summary',{value:{scannedFileCount:output.length,totalBytes,maxFileBytes,maxTotalBytes,limit,limitReached:limitReached||queue.length>0,skippedLarge,skippedUnsafe,incomplete:limitReached||queue.length>0||skippedLarge>0||skippedUnsafe>0},enumerable:false});
  return output;
}

module.exports = { coordinate, scanPaletteReferenceText, auditPaletteReferences, referenceFiles };
