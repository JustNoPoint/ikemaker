'use strict';

const fs = require('node:fs');
const { ownerDefRoute } = require('./air_destination_strip');

// The Sound Viewer routes and the placement each asks for. An ordinary click replaces the origin tab.
const PLACEMENT = Object.freeze({ soundViewer: 'here', soundBeside: 'beside', soundTab: 'tab', soundWindow: 'window' });
const options = Object.freeze([...Object.keys(PLACEMENT), 'soundBrowser']);
const changed = 'The originating AIR, saved character DEF, or assigned SND changed. Reopen the sound destination.';

function inspect(session, deps) {
  const owner = ownerDefRoute(session, deps);
  if (!owner.available) return { reason: owner.reason };
  if (owner.dirty) return { reason: 'Save or revert the selected character DEF before opening its sound archive.' };
  if (!owner.sndPath) return { reason: 'The selected character DEF has no assigned SND.' };
  try {
    const stat = fs.statSync(owner.sndPath, { bigint: true });
    if (stat.isFile()) return {
      owner, filename: owner.sndPath, identity: deps.identity(owner.sndPath), stamp: [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
    };
  } catch (_) { /* A missing or unreadable assignment cannot be opened. */ }
  return { reason: 'The assigned SND is not available.' };
}

function state(session, deps) {
  return inspect(session, deps).reason || '';
}

async function open(session, option, deps, isCurrent, header = false) {
  const origin = session.panel.viewColumn;
  const first = inspect(session, deps);
  if (first.reason) throw Error(first.reason);
  const current = () => {
    if (!isCurrent() || (header && session.panel.viewColumn !== origin)) return false;
    const next = inspect(session, deps);
    return !next.reason && next.owner.defHash === first.owner.defHash && next.owner.defPath === first.owner.defPath &&
      next.identity === first.identity && next.filename === first.filename && next.stamp === first.stamp;
  };
  if (!current()) throw Error(changed);
  const { api } = deps, uri = api.Uri.file(first.filename);
  const target = { ownerDef: first.owner.defPath, airDestination: { current } };
  const mode = PLACEMENT[option];
  if (header) Object.assign(target,{keepTextHeader:true,preserveFocus:false,assetOpenMode:'new',
    headerPlacement:{origin,beside:mode==='beside'}});
  if (mode) {
    // Tab and window placements exist only as header routes; without one they are not offered.
    if (!header && mode !== 'here' && mode !== 'beside') return false;
    const open=()=>api.commands.executeCommand('snd.openViewer', uri, session.panel.viewColumn, undefined, undefined, target);
    return header?require('./viewer_navigation').switchAsset(session.panel,mode,open):open();
  }
  if (option === 'soundBrowser') return require('./snd_browser').open(uri, target);
  return false;
}

module.exports = { options, state, open, changed };
