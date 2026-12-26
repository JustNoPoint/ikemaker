'use strict';

const VARIABLE_KINDS = new Set(['var', 'fvar', 'sysvar']);
const clean = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

exports.related = function related(rows, languageId, collectRecords) {
  const filename = languageId === 'zss' ? 'section.zss' : 'section.cns';
  const result = new Map();

  for (const row of rows || []) {
    for (const section of (row && row.sections) || []) {
      if (!section || !section.available) continue;
      if (typeof section.text !== 'string' || !section.text.trim()) continue;

      // Only the analysis input needs an owner for standalone ZSS controller snippets.
      const source = languageId === 'zss' ? '[StateDef 0;]\n' + section.text : section.text;
      const lines = source.split(/\r?\n/);
      const records = collectRecords(source, filename, { languageId }) || {};
      const descriptor = {
        id: section.id,
        parentId: row.id,
        label: section.label,
        parentLabel: row.label
      };

      const seen = new Set();
      const add = (key) => {
        if (seen.has(key)) return;
        seen.add(key);
        if (!result.has(key)) result.set(key, []);
        result.get(key).push(descriptor);
      };

      for (const controller of records.controllers || []) {
        const name = clean(controller && controller.name);
        if (name) add('controller:' + name);
      }
      for (const trigger of records.triggers || []) {
        const name = clean(trigger && trigger.name);
        const line=lines[trigger.line] || '';
        // The shared analyzer also indexes header words, controller names and parameter labels.
        if (/^\s*\[/.test(line)) continue;
        const prefix=line.slice(0,trigger.start);
        const suffix=line.slice(trigger.start+name.length);
        if (languageId==='zss' ? /^\s*(?:\{|:(?!=))/.test(suffix) :
            (!prefix.trim() || /^\s*type\s*=\s*$/i.test(prefix))) continue;
        if (name) add('trigger:' + name);
      }
      if ((records.maps || []).length > 0) add('trigger:map');
      for (const variable of records.variables || []) {
        const kind = clean(variable && variable.kind);
        if (VARIABLE_KINDS.has(kind)) add('trigger:' + kind);
      }
    }
  }

  return result;
};