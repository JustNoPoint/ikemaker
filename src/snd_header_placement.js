'use strict';
const { decide } = require('./viewer_header_placement');

async function planSoundHeader(intent, env) {
  const snap = () => env.all().map(o => ({
    column: o.panel.viewColumn, ownerMatches: env.matches(o),
    dirty: env.reviewing(o), busy: Boolean(o.disposed || o.unavailable || Number(o.busy) > 0), transfer: !!o.transferPinned,
  }));
  const plan = () => decide({ origin: intent.origin, beside: intent.beside, besideColumn: env.besideColumn, targets: snap() });
  if (!env.current()) throw Error('The originating viewer changed.');
  const first = plan();
  const owner = first.reuse ? env.all()[0] : null;
  const panel = owner?.panel, generation = owner?.generation;
  if (panel && await env.capture(panel) !== true)
    throw Error('Finish or discard pending sound edits before switching.');
  function verify() {
    if (!env.current()) throw Error('The source or sound assignment changed. Reopen the destination.');
    const again = plan();
    if (again.reuse !== first.reuse || again.column !== first.column ||
        (owner && (env.all()[0] !== owner || owner.panel !== panel || owner.generation !== generation)))
      throw Error('The Sound Viewer changed while opening. Choose its tab again.');
  }
  return {column:first.column,existing:panel || null,verify};
}
module.exports={planSoundHeader};
