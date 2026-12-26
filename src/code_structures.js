'use strict';

// Structure & Logic for the Text Editor Viewer: the shared ZSS structures and their CNS counterparts, in one list.
// CNS has no blocks, loops or functions: a condition there is a set of triggers on one State section.
const Z = require('./zss_structures');

const CNS = [
  { id: 'cnsIf', group: 'conditions', label: 'State with one condition', detail: 'Run one controller when a trigger is true. This is what CNS uses instead of an if block.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntrigger1 = ${4:condition}\n${0}' },
  { id: 'cnsAnd', group: 'conditions', label: 'Every condition (AND)', detail: 'Lines with the same trigger number must all be true.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntrigger1 = ${4:firstCondition}\ntrigger1 = ${5:secondCondition}\n${0}' },
  { id: 'cnsOr', group: 'conditions', label: 'Any condition (OR)', detail: 'A new trigger number starts an alternative. Numbers must follow each other: 1, 2, 3.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntrigger1 = ${4:firstCondition}\ntrigger2 = ${5:secondCondition}\n${0}' },
  { id: 'cnsAll', group: 'conditions', label: 'One shared condition, then alternatives', detail: 'triggerall must be true before any numbered trigger counts.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntriggerall = ${4:sharedCondition}\ntrigger1 = ${5:firstCondition}\ntrigger2 = ${6:secondCondition}\n${0}' },
  { id: 'cnsIfElse', group: 'conditions', label: 'Two states for if / else', detail: 'The second State repeats the condition with !, because CNS has no else.', snippet: '[State ${1:200}, ${2:when true}]\ntype = ${3:Null}\ntrigger1 = ${4:condition}\n\n[State ${1:200}, ${5:otherwise}]\ntype = ${6:Null}\ntrigger1 = !(${4:condition})\n${0}' },
  { id: 'cnsOnce', group: 'conditions', label: 'Run once per state', detail: 'persistent = 0 allows one run until the state changes.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntrigger1 = ${4:condition}\npersistent = 0\n${0}' },
  { id: 'cnsHitPause', group: 'conditions', label: 'Also during hit pause', detail: 'ignorehitpause = 1 keeps this controller running while the player is paused by a hit.', snippet: '[State ${1:200}, ${2:name}]\ntype = ${3:Null}\ntrigger1 = ${4:condition}\nignorehitpause = 1\n${0}' },
  { id: 'cnsIfElseValue', group: 'values', label: 'Inline ifElse value', detail: 'Choose one of two values inside an expression or parameter.', snippet: 'ifElse(${1:condition}, ${2:trueValue}, ${3:falseValue})${0}' },
  { id: 'cnsBooleanAnd', group: 'values', label: 'AND condition', detail: 'Require both expressions to be true.', snippet: '(${1:firstCondition}) && (${2:secondCondition})${0}' },
  { id: 'cnsBooleanOr', group: 'values', label: 'OR condition', detail: 'Accept either expression as true.', snippet: '(${1:firstCondition}) || (${2:secondCondition})${0}' },
  { id: 'cnsBooleanNot', group: 'values', label: 'NOT condition', detail: 'Invert the truth of one expression.', snippet: '!(${1:condition})${0}' },
  { id: 'cnsStateDef', group: 'states', label: 'Statedef', detail: 'Declare a numbered state and its common attributes.', snippet: '; ${2:State name}\n[Statedef ${1:200}]\ntype = ${3:S}\nmovetype = ${4:I}\nphysics = ${5:S}\n\n${0}' },
  { id: 'cnsNegativeState', group: 'states', label: 'Negative Statedef', detail: 'Declare a state the engine runs every tick, such as -2.', snippet: '[Statedef -${1:2}]\n\n${0}' }
].map(row => Object.freeze(row));
const LANGUAGES = { zss: Z.STRUCTURES, 'ikemen-cns': CNS };
const NAMES = { zss: 'ZSS', 'ikemen-cns': 'CNS' };

const inline = structure => !structure.snippet.includes('\n') && structure.group === 'values' && !structure.snippet.includes(';');
const example = snippet => require('./viewer_snippet').expand(snippet, { eol: '\n' }).text.replace(/\n+$/, '');
const find = id => { for (const [languageId, rows] of Object.entries(LANGUAGES)) { const structure = rows.find(row => row.id === id); if (structure) return { languageId, structure }; } return null; };

function list() {
  const groups = new Map(Z.GROUPS.map(group => [group.id, group.label]));
  return Object.entries(LANGUAGES).flatMap(([languageId, rows]) => rows.map(row => ({ name: row.id, label: row.label, group: groups.get(row.group),
    languageId, description: row.detail, example: example(row.snippet), wrap: row.wrap === true })));
}
// Why this structure cannot go into this text at this place, or ''. Nothing is ever replaced by an insert.
function refusal(id, languageId, lineText, character) {
  const found = find(id);
  if (!found) return 'Choose an entry from Structure & Logic.';
  if (found.languageId !== languageId) return `This is ${NAMES[found.languageId]} code and the open file is ${NAMES[languageId] || 'another language'}. Open a ${NAMES[found.languageId]} file to insert it.`;
  if (inline(found.structure)) {
    const before = lineText.slice(0, character);
    return /(?:\b(?:if|while|else\s+if|switch)\s+|\btrigger\w*\s*=|[=:(,!]|&&|\|\|)\s*$/i.test(before) ? '' : 'Put the caret where an expression goes (after if, =, ( or a comma), then insert.';
  }
  return lineText.trim() ? 'Put the caret on an empty line, then insert the structure.' : '';
}
// The change for one entry in the linked text. A selection is wrapped only by the ZSS entries that can.
function plan({ id, languageId, text, start, end, indentUnit }) {
  const fail = reason => ({ ok: false, reason });
  const found = find(id);
  if (!found || found.languageId !== languageId) return fail(refusal(id, languageId, '', 0));
  if (typeof text !== 'string' || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length) return fail('Place the caret in this file first.');
  if (start !== end) return found.structure.wrap ? require('./viewer_code_structure_insert').plan({ node: { nodeType: 'structure', structure: found.structure }, languageId, text, start, end, indentUnit })
    : fail('This entry cannot surround a selection. Clear the selection, then insert it.');
  const from = text.lastIndexOf('\n', start - 1) + 1, next = text.indexOf('\n', start), line = text.slice(from, next < 0 ? text.length : next);
  const reason = refusal(id, languageId, line, start - from);
  return reason ? fail(reason) : { ok: true, insert: found.structure.snippet, start, end };
}

module.exports = { list, find, refusal, plan, NAMES };
