'use strict';

const { parseAir } = require('./air_preview_model');
const path = require('node:path');

function frameUses(sources, identities) {
  return scanFrameUses(parseAirSources(sources), identities).uses;
}

function parseAirSources(sources) {
  return (sources || []).map(source => ({ source, actions: parseAir(source.text || '') }));
}

function scanFrameUses(parsedSources, identities) {
  const wanted = new Set((identities || []).map(item => `${item.group},${item.number}`));
  const uses = [];
  let unresolvedActions = 0;
  for (const { source, actions } of parsedSources) {
    for (const action of actions) {
      if (action.copyError) unresolvedActions += 1;
      action.frames.forEach((frame, frameIndex) => {
        if (wanted.has(`${frame.group},${frame.index}`)) uses.push({filename:source.filename,ownerDef:source.ownerDef||'',action:action.number,actionLine:action.line,frameIndex,frameLine:frame.line,group:frame.group,number:frame.index});
      });
    }
  }
  return { uses, unresolvedActions };
}

function reviewFrameUses(context, identities, parsedSources = parseAirSources(context.files)) {
  const files = context.files || [], unreadableFiles = Array.isArray(context.unreadableNearby) ? context.unreadableNearby : [];
  const { uses, unresolvedActions } = scanFrameUses(parsedSources, identities);
  const complete = files.length > 0 && context.assigned && !unreadableFiles.length && !unresolvedActions;
  return { uses, coverage: complete ? 'assigned' : files.length ? 'partial' : 'unknown',
    readableFiles: files.length, unreadableFiles, unresolvedActions,
    unsavedFiles: files.filter(file => file.dirty === true).map(file => file.filename) };
}

function deleteReviewAirUses(context, selected, archiveSprites) {
  const { uses, coverage, readableFiles, unreadableFiles: unreadable, unresolvedActions, unsavedFiles } = reviewFrameUses(context, selected);
  const actions = new Set(uses.map(use => `${use.filename}\u0000${use.actionLine}`));
  const complete = coverage === 'assigned';
  const duplicate = selected.some(item => (archiveSprites || [])
    .filter(sprite => sprite.group === item.group && sprite.number === item.number).length > 1);
  const lines = [
    coverage === 'assigned' ? 'Assigned character AIR coverage' : `AIR reference coverage: ${coverage === 'partial' ? 'Partial' : 'Unknown'}`,
    context.reason,
    readableFiles ? `Scanned ${readableFiles} readable AIR file(s).` : 'No readable AIR source was available to scan.',
    unsavedFiles.length && `Scanned unsaved AIR editor text for ${unsavedFiles.slice(0,5).map(filename=>path.basename(filename)).join(', ')}${unsavedFiles.length>5?', …':''}.`,
    unreadable.length && `Skipped ${unreadable.length} unreadable nearby AIR file(s): ${unreadable.slice(0, 5).join(', ')}${unreadable.length > 5 ? ', …' : ''}.`,
    unresolvedActions && `${unresolvedActions} Copy Action reference(s) could not be resolved in the scanned AIR.`,
    (complete || uses.length) && `${actions.size} distinct Action(s), ${uses.length} matching frame occurrence(s) in scanned files${complete ? '' : ' only'}.`,
    !complete && 'Usage may exist outside the verified scan.',
    'AIR frames reference group,index and cannot distinguish physical SFF occurrences.',
    duplicate && 'Another physical sprite shares a selected group,index. Deleting one occurrence may leave that AIR identity present.'
  ];
  if (uses.length) lines.push(...uses.slice(0, 12).map(use =>
    `${path.basename(use.filename)} · Action ${use.action} · frame ${use.frameIndex + 1} · ${use.group},${use.number}`));
  if (uses.length > 12) lines.push(`…plus ${uses.length - 12} more frame occurrence(s).`);
  return { uses, coverage, detail: lines.filter(Boolean).join('\n') };
}

module.exports = { parseAirSources, frameUses, reviewFrameUses, deleteReviewAirUses };
