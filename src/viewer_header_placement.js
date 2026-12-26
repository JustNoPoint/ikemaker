'use strict';
// viewer_header_placement.js — pure placement helper. No VS Code imports.
// Host supplies: origin = exact active panel.viewColumn (positive int),
// beside = boolean from allowlisted header option, besideColumn = negative
// ViewColumn.Beside, targets = snapshots of ALL same-file editor panels:
// {column, ownerMatches, dirty, busy, transfer}. Returns {column, reuse}.
// Never assumes group 1 or a global last-used column.

const fail = (m) => { throw new Error(m); };
const posInt = (n) => Number.isInteger(n) && n > 0;
const negInt = (n) => Number.isInteger(n) && n < 0;

function checkSnapshot(t, i) {
  if (!t || typeof t !== 'object') fail(`targets[${i}] is not a snapshot object; refusing to place on unverified data.`);
  for (const k of ['ownerMatches', 'dirty', 'busy', 'transfer'])
    if (typeof t[k] !== 'boolean') fail(`targets[${i}].${k} must be a verified boolean; refusing to place on unverified data.`);
  if (!posInt(t.column)) fail(`targets[${i}].column must be a positive integer viewColumn; got ${String(t.column)}.`);
}

function decide({ origin, beside, besideColumn, targets } = {}) {
  if (!posInt(origin)) fail(`origin must be the exact positive-integer viewColumn of the active panel; got ${String(origin)}. Do not assume group 1 or a last-used column.`);
  if (typeof beside !== 'boolean') fail(`beside must be a boolean from the allowlisted header option; got ${String(beside)}.`);
  if (beside && !negInt(besideColumn)) fail(`beside must come with the host-supplied negative ViewColumn.Beside; got ${String(besideColumn)}.`);
  if (!Array.isArray(targets)) fail('targets must be an array of same-file panel snapshots.');

  const list = targets;
  // No same-file panels: place fresh.
  if (list.length === 0) return { column: beside ? besideColumn : origin, reuse: false };

  for (let i = 0; i < list.length; i++) checkSnapshot(list[i], i);

  if (list.length > 1)
    fail(`${list.length} panels already show this file (groups ${list.map((t) => t.column).join(', ')}). Choose the intended tab directly.`);

  const t = list[0];
  if (!t.ownerMatches) fail('The existing panel does not exactly own this file/version; refusing to switch its owner. Close it or let it reload, then retry.');
  if (t.dirty) fail('The existing panel has unsaved changes; refusing to reuse or replace it. Save or revert it, then retry.');
  if (t.transfer) fail('The existing panel is mid-transfer, so its placement is unverified; wait for the transfer to settle, then retry.');
  if (t.busy) fail('The existing panel is busy; wait for it to settle, then retry.');

  if (!beside) {
    // Primary may reuse only the same group; never relocate the other group's panel.
    if (t.column === origin) return { column: origin, reuse: true };
    fail('This file is already open in group '+t.column+'. Use Open Beside to focus it there.');
  }
  if (t.column !== origin) return {column:t.column, reuse:true};
  fail('The file is already in this group. Use its tab or drag the tab to another group.');
}

module.exports = { decide };
