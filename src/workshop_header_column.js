'use strict';
const { decide } = require('./viewer_header_placement');

module.exports = function workshopHeaderColumn(intent, panel, sameOwner, draft, besideColumn) {
  const targets = panel
    ? [{
        column: panel.viewColumn,
        ownerMatches: sameOwner() === true,
        dirty: draft() !== false,
        busy: Boolean(panel.busy),
        transfer: false,
      }]
    : [];
  const decided = decide({ origin: intent.origin, beside: intent.beside, targets, besideColumn });
  return decided.column;
};
