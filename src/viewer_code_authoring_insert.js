'use strict';
const sctrl = require('./sctrl');

exports.controllerSnippet = function (source, node, mode = 'required') {
  if (!node || node.nodeType !== 'controller') return { ok: false, reason: 'Not a controller node.' };
  const lang = source && source.languageId;
  if (lang !== 'zss' && lang !== 'ikemen-cns') return { ok: false, reason: 'Unsupported dialect.' };
  if (node.dialect !== lang) return { ok:false, reason:'Choose the ' + (lang === 'zss' ? 'ZSS' : 'CNS') + ' controller group for this file.' };
  const name = node.controller && node.controller.name;
  if (typeof name !== 'string' || name.length === 0) return { ok: false, reason: 'Missing controller name.' };
  if (/[\r\n]/.test(name)) return { ok: false, reason: 'Name contains line breaks.' };
  const line = typeof source.lineText === 'string' ? source.lineText : '';
  const ch = source.character;
  if (!Number.isInteger(ch) || ch < 0 || ch > line.length) return { ok: false, reason: 'Invalid character index.' };
  const catalog = Array.isArray(source.controllers) ? source.controllers : [];
  const controller = catalog.find(function (c) { return c && c.name === name; });
  if (!controller) return { ok: false, reason: 'Controller not in catalog: ' + name };
  const blank = line.trim() === '';
  if (lang === 'zss') {
    if (!blank) return { ok: false, reason: 'ZSS: insert on a blank line.' };
    return { ok: true, insert: sctrl.formatControllerSnippet(controller, source.experience, mode) };
  }
  const snippet = sctrl.formatCnsControllerSnippet(controller, mode);
  if (blank) return { ok: true, insert: '[State IKEMEN Tools, ' + name + ']\ntype = ' + snippet };
  const before = line.slice(0, ch);
  const after = line.slice(ch);
  if (/^\s*type\s*=\s*$/i.test(before) && after.trim() === '') return { ok: true, insert: snippet };
  return { ok: false, reason: 'CNS: insert on empty line or after "type = ".' };
};
