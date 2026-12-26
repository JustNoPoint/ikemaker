'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readSff, spriteDataUri } = require('./sff_reader');
const { createTransferSession, createTransferRequest, stageTransferReview } = require('./asset_transfer_session');
const { createSffTransferAssemblySeed } = require('./sff_transfer_assembly_adapter');
const { analyzeSffTransferConflicts } = require('./sff_transfer_conflict_model');
const { planSffTransferResolution } = require('./sff_transfer_resolution_model');

async function pickSprites(source, destination, options = {}) {
  // A 2.0 destination is append-only, so Skip and Replace are not offered for it.
  const appendOnly = require('./sff_quick_transfer_v20').isV20Destination(destination);
  const rows = source.sprites.map(sprite => ({
    label: sprite.group + ',' + sprite.number,
    description: sprite.width + ' × ' + sprite.height + ' · physical ' + sprite.index,
    physicalIndex: sprite.index, group: sprite.group, number: sprite.number
  }));
  return require('./quick_transfer_picker').pickTransferRows({
    kind: 'sff', source: source.filename, destination: destination.filename, rows, queued: options.queued, maxSelection:512, allowTargetId:true, allowConflictPolicy:true, ...(appendOnly ? { policyChoices: ['ask', 'next-free'] } : {}),
    getPreview: row => spriteDataUri(source, source.sprites[row.physicalIndex])
  });
}

function standaloneReview(source, destination, selection) {
  const session = createTransferSession({kind:'sff', source, destination, sourceSelection:selection});
  const request = createTransferRequest(session, {method:'copy-selected'});
  return stageTransferReview(session, request, {status:'ready', reviewFingerprint:request.requestIdentity, summary:'Quick Transfer'});
}

// Reads both archives and collects the decisions. Writes nothing.
async function reviewQuickSprites(vscode, session, isCurrent, rows) {
  const { assemblyReference, validReference } = require('./sff_assembly_workspace');
  const sourceFile = session.source.fileIdentity, targetFile = session.destination.fileIdentity;
  const reference = assemblyReference(targetFile, sourceFile);
  const sourceArchive = readSff(sourceFile), destinationArchive = readSff(targetFile);
  const v20 = require('./sff_quick_transfer_v20'), quickV20 = v20.isV20Destination(destinationArchive);
  require('./sff_transfer_version_gate').assertTransferAllowed(sourceArchive, destinationArchive, rows, { quickV20 });
  if (quickV20) v20.assertWritable(targetFile);
  const seed = createSffTransferAssemblySeed({reference, session, sourceArchive, destinationArchive});
  const analysis = analyzeSffTransferConflicts({seed, sourceArchive, destinationArchive});
  const decisions = await require('./sff_transfer_decision_ui').collectSffTransferDecisions(vscode, analysis, destinationArchive, {append:true,appendOnly:quickV20,rows:new Map(rows.map(row=>[row.physicalIndex,row]))});
  if (!decisions) return;
  const current = () => isCurrent() && Boolean(validReference(reference));
  if (!current()) throw Error('The source or destination changed. Reopen Quick Transfer to review the current sprites.');
  const resolution = planSffTransferResolution({analysis, decisions, destinationArchive});
  if (!resolution.readyForApply) throw Error('The selected sprites still have unresolved transfer decisions.');
  require('./sff_transfer_version_gate').assertTransferAllowed(sourceArchive, destinationArchive, resolution.items, { quickV20 });
  const reviewed = { seed, analysis, resolution, sourceArchive, destinationArchive, current };
  // Refuse now, not after a confirmation, anything 2.0 cannot hold exactly.
  if (quickV20) v20.prepare(reviewed);
  return reviewed;
}

async function applyQuickSprites(vscode, session, isCurrent, completed, rows) {
  const reviewed = await reviewQuickSprites(vscode, session, isCurrent, rows);
  if (!reviewed) return;
  return applyReviewedQuickSprites(vscode, session, reviewed, completed);
}

// Builds and adopts decisions already taken. `options.confirm` replaces the default confirmation, is given the
// prepared build and must itself verify that nothing changed; `options.quiet` leaves every notification to the caller.
async function applyReviewedQuickSprites(vscode, session, reviewed, completed, options = {}) {
  const { seed, analysis, resolution, sourceArchive, destinationArchive, current } = reviewed;
  const targetFile = session.destination.fileIdentity;
  const count = resolution.items.filter(item=>item.action==='copy').length;
  if (!count) return vscode.window.showInformationMessage('All queued sprites were skipped.');
  // Decided by the destination as reviewed, so a file that turns into 2.0 later is still refused below.
  const v20 = require('./sff_quick_transfer_v20');
  if (v20.isV20Destination(destinationArchive)) return v20.applyV20(vscode, session, reviewed, completed, options);
  const allowed = () => require('./sff_transfer_version_gate').assertTransferFiles(session.source.fileIdentity, targetFile, resolution.items);
  allowed();
  const packageRoot = fs.mkdtempSync(path.join(os.tmpdir(),'ikemaker-quick-sff-'));
  const prepared = await require('./sff_transfer_apply').prepareSffTransferBuild({packageRoot,seed,analysis,resolution,sourceArchive,destinationArchive});
  if (!current()) throw Error('Transfer endpoints changed before building the sprites.');
  const result = await require('./sff_commands').executeGeneratedBuild(prepared.generated, {
    confirmAdoption: async ({ candidateBytes }) => {
      allowed();
      const rows = require('./sff_transfer_color_check').describeTransferRows(reviewed, prepared.generated.specification, candidateBytes);
      const accepted = await (options.confirm ? () => options.confirm({ prepared, rows }) : () => ask(rows))();
      if (accepted) allowed();
      return accepted;
    }
  });
  async function ask(rows) {
      if (!current()) return false;
      // Changed rows come first, so that a long batch cannot push one out of sight.
      const ordered = [...rows.filter(row=>row.changed), ...rows.filter(row=>!row.changed)], listed = ordered.slice(0,12).map(row=>row.text);
      if (rows.length > 12) {
        const items = ordered.map(row=>{const [label,...detail]=row.text.split('\n');return {label,detail:detail.join(' ·').trim()};});
        if (!await vscode.window.showQuickPick(items,{title:'All '+rows.length+' reviewed sprites — Enter continues to the confirmation, Esc cancels',ignoreFocusOut:true,matchOnDetail:true})) return false;
        listed.push('… and '+(rows.length-12)+' more, listed in the previous step');
      }
      const warning = require('./sff_transfer_color_check').colorWarning(rows);
      const reply = await vscode.window.showWarningMessage('Apply Quick Transfer to '+path.basename(targetFile)+'?', {
        modal:true,detail:[...(warning?[warning,'']:[]),count+' copied or replaced sprite(s) · '+(resolution.items.length-count)+' skipped.','',...listed,'',
          'Source SFF:',session.source.fileIdentity,'Destination SFF:',targetFile,'Only the destination SFF is written.'].join('\n')
      },'Apply verified sprites');
      return reply==='Apply verified sprites' && current();
  }
  if (result.cancelled) return { applied: false };
  await completed({seed,resolution,prepared,result});
  // Not awaited: the message stays until dismissed, and Quick Transfer has already finished.
  if (!options.quiet) void vscode.window.showInformationMessage('Quick Transfer applied '+count+' verified sprite(s) to '+path.basename(targetFile)+'.');
  return { applied: true, count, result };
}

module.exports={pickSprites, standaloneReview, reviewQuickSprites, applyQuickSprites, applyReviewedQuickSprites};
