'use strict';

async function planAirHeader(options, env) {
  const {decide} = require('./viewer_header_placement');
  const {origin,beside} = options.headerPlacement;
  function collect() {
    if (!env.owner || options.ownerDef !== env.owner || options.sourceReturnGuard?.() !== true)
      throw Error('The selected character or source changed. Reopen the destination.');
    if (env.dirty()) throw Error('Save or revert the current AIR text before switching.');
    const sessions = env.sameFile();
    const rows = sessions.map((s) => {
      const session = s || {};
      const panel = session.panel;
      return {
        session,
        target: {
          column: panel ? panel.viewColumn : undefined,
          ownerMatches: !!env.matches(session),
          busy: Boolean(
            session.unavailable ||
            session.disposed ||
            session.sourceMutationBusy ||
            session.sourceSaveBusy ||
            session.runtimeBusy ||
            session.activeMessageCount > 0
          ),
          dirty: false,
          transfer: !!session.transferPinned,
        },
      };
    });
    return {
      rows,
      targets: rows.map((r) => r.target),
    };
  }


  function resolve() {
    const {rows,targets}=collect();
    const {column,reuse}=decide({origin,beside,besideColumn:env.besideColumn,targets});
    // decide only permits reuse of a single unambiguous panel.
    const existing = reuse ? rows[0].session : null;
    return {column,existing,generation:existing?.bindingGeneration};
  }
  const planned = resolve();
  function verify() {
    const next = resolve();
    if (next.existing !== planned.existing || next.column !== planned.column || next.generation !== planned.generation)
      throw Error('The AIR tab changed while opening. Choose the intended tab again.');
  }
  if (planned.existing && !await env.capture(planned.existing.panel))
    throw Error('Finish or revert the AIR draft before switching.');
  verify();
  return {...planned,verify};
}
module.exports={planAirHeader};
