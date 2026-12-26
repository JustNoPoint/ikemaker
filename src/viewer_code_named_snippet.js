'use strict';
const fail = (reason) => ({ ok: false, reason: String(reason) });
exports.namedSnippet = function namedSnippet(source, kind, name, mode = 'required') {
  if (source == null) return fail('source is required');
  if (kind !== 'trigger' && kind !== 'controller') return fail('kind must be "trigger" or "controller"');
  if (typeof name !== 'string' || !name || name.length > 200 || /[\r\n\u2028\u2029]/.test(name)) return fail('name must be a nonempty single-line string of at most 200 characters');
  try {
    if (kind === 'trigger') {
      const present = Array.isArray(source.triggers) && source.triggers.some((t) => t && t.name === name);
      if (!present) return fail('This trigger is unavailable for the current project.');
      const result = require('./viewer_code_catalog').insertion(source, 'trigger', name, 'required');
      return result.ok && mode === 'parentheses' ? {...result, insert:'(' + result.insert + ')'} : result;
    }
    const zss = String(source.languageId).toLowerCase() === 'zss';
    const display = (e) => { try { return zss ? require('./sctrl').zssControllerName(e.name) : e.name; } catch (_) { return null; } };
    const matches = (Array.isArray(source.controllers) ? source.controllers : []).filter((e) => e && display(e) === name);
    if (matches.length !== 1) return fail('This controller is unavailable or ambiguous. Refresh the catalog.');
    return require('./viewer_code_authoring_insert').controllerSnippet(source, { controller: matches[0], nodeType: 'controller', dialect: source.languageId }, mode);
  } catch (err) { return fail((err && err.message) || 'snippet generation failed'); }
};
