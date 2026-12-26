'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { identity, readOwner } = require('./viewer_character_owner_choice');
const { parseDef } = require('./def_model');
const { selectRosterReference } = require('./screenpack_flow');
const { gameRoot } = require('./select_roster_preview');

const MESSAGE = 'ikemaker.viewer.openRoster';
const LABEL = 'Open Roster Manager';
const ICON = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor"><rect x="1" y="1" width="6" height="6" rx=".6"/><rect x="9" y="1" width="6" height="6" rx=".6"/><rect x="1" y="9" width="6" height="6" rx=".6"/><rect x="9" y="9" width="6" height="6" rx=".6"/></g><circle cx="4" cy="3.4" r="1" fill="currentColor"/><path d="M2.2 6c0-1.1.7-1.7 1.8-1.7s1.8.6 1.8 1.7Z" fill="currentColor"/></svg>';

function buttonHtml() {
  return '<button type="button" class="viewer-destination" data-destination="roster" data-viewer-roster data-ikm-action-icon="" aria-label="' + LABEL + '" title="' + LABEL + '">' +
    ICON + '<span class="viewer-destination-name" data-ikm-action-label>Roster</span></button>';
}

function clientScript() {
  return `document.querySelector('[data-viewer-roster]')?.addEventListener('click',()=>vscode.postMessage({type:${JSON.stringify(MESSAGE)}}));`;
}

function inside(root, filename) {
  const relative = path.relative(root, filename);
  return Boolean(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

function stamp(filename) {
  try {
    const stat = fs.statSync(filename, { bigint: true });
    return stat.isFile() ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : '';
  } catch (_) { return ''; }
}

function safeProjectFile(root, filename) {
  return Boolean(filename && inside(root, identity(filename)) && stamp(filename));
}

function dirty(api, filename) {
  const key = identity(filename);
  return api.workspace.textDocuments?.some(doc => !doc.isClosed && doc.isDirty && identity(doc.fileName) === key);
}

function readDefinition(api, filename) {
  if (dirty(api, filename)) throw Error('Save or revert the project file before opening its Roster Manager: ' + filename);
  if (fs.statSync(filename).size > 2 * 1024 * 1024) throw Error('The project file is too large to verify: ' + filename);
  return fs.readFileSync(filename, 'utf8');
}

function selectedMotif(api, root, config) {
  const candidates = ['data/system.def', 'data/ikemen1/system.def', 'data/system.base.def'];
  if (fs.existsSync(config)) {
    if (!safeProjectFile(root, config)) throw Error('The project motif configuration could not be verified: ' + config);
    const entries = [...readDefinition(api, config).matchAll(/^[ \t]*Motif[ \t]*=[ \t]*([^;\r\n]*)/gim)];
    if (entries.length > 1) throw Error('The project configuration names several motifs. Check Motif in ' + config);
    if (entries.length) {
      const name = entries[0][1].trim().replace(/^["']|["']$/g, '');
      const selected = path.resolve(root, name.replace(/[\\/]/g, path.sep));
      if (!safeProjectFile(root, selected)) throw Error('The configured motif could not be verified: ' + selected);
      return selected;
    }
  }
  const valid = candidates.map(name => path.join(root, name)).filter(filename => safeProjectFile(root, filename));
  if (valid.length > 1) throw Error('Several project motifs are available. Set Motif in the project configuration before opening its roster.');
  return valid[0] || '';
}

function resolve(api, seed, kind, context) {
  if (!seed || !path.isAbsolute(seed) || !stamp(seed)) return null;
  const preferred = context?.owner?.();
  const candidates = preferred ? [preferred.defPath] : context?.owners?.() || [];
  if (context?.unresolved?.() || candidates.length > 1) return null;
  const defFile = candidates[0];
  if (defFile) {
    const owner = readOwner(seed, kind === 'palette' ? 'sff' : kind, defFile, { openDocuments: api.workspace.textDocuments });
    if (!owner || preferred && owner.defHash !== preferred.defHash || context?.closing?.(defFile))
      throw Error('The current character DEF assignment changed. Verify the owner before opening its roster.');
    if (owner.dirty) throw Error('Save or revert the selected Character DEF before opening its roster.');
  }
  // A source-only asset with no owner can prove its project by an engine asset
  // directory in the nearest actual game, never by the VS Code active editor.
  const anchor = fs.realpathSync(defFile || seed), root = gameRoot(anchor);
  if (!root || !inside(root, anchor) || !/^(chars|data|stages)[\\/]/i.test(path.relative(root, anchor))) return null;
  const config = path.join(root, 'save', 'config.ini'), motif = selectedMotif(api, root, config);
  let roster = path.join(root, 'data', 'select.def');
  if (motif) {
    const reference = selectRosterReference(motif, parseDef(readDefinition(api, motif), motif));
    if (!reference.file) throw Error('The motif roster assignment could not be verified. Check [Files] select in ' + motif);
    roster = reference.file;
  }
  if (path.basename(roster).toLowerCase() !== 'select.def')
    throw Error('Roster Manager supports select.def. Open the motif’s exact roster as source: ' + roster);
  if (!safeProjectFile(root, roster)) throw Error('The project’s assigned select.def could not be verified: ' + roster);
  return { roster, motif, evidence: [seed, defFile, config, motif, roster].map(filename => filename ? [identity(filename), stamp(filename)] : null) };
}

async function handle(api, message, seed, kind, panel, context) {
  if (message?.type !== MESSAGE) return false;
  if (Object.keys(message).length !== 1 || !panel?.active || panel.visible === false ||
      api.workspace.isTrusted === false || context?.current?.() === false) return true;
  try {
    const route = resolve(api, seed, kind, context);
    const startOwners = JSON.stringify(context?.owner?.() || context?.owners?.() || null);
    const sourceGuard = () => {
      try {
        return panel.active && panel.visible !== false && api.workspace.isTrusted !== false &&
          context?.current?.() !== false && startOwners === JSON.stringify(context?.owner?.() || context?.owners?.() || null) &&
          JSON.stringify(route) === JSON.stringify(resolve(api, seed, kind, context));
      } catch (_) { return false; }
    };
    const args = route ? [api.Uri.file(route.roster), { requireExactRoster: true, exactMotif: true, sourceGuard,
      ...(route.motif ? { reference: { file: route.motif } } : {}) }] :
      [undefined, { forcePicker: true, requireExactRoster: true, sourceGuard }];
    await api.commands.executeCommand('ikemen.selectDef.openWorkspace', ...args);
  } catch (error) {
    await api.window.showWarningMessage(error.message);
  }
  return true;
}

function style() {
  return [
    '.launch-controls button[data-viewer-roster]{display:inline-flex;align-self:flex-start;align-items:center;justify-content:center;min-width:26px;min-height:26px}',
    '.launch-controls button[data-viewer-roster] svg{width:16px;height:16px;flex:0 0 16px}',
    'html:not([data-ikm-action-labels="icons"]) button[data-viewer-roster] svg{display:none}',
    'html[data-ikm-action-labels="icons"] button[data-viewer-roster]::before{content:none!important}',
    '@media(forced-colors:active){.launch-controls button[data-viewer-roster]{color:ButtonText;border-color:ButtonText}}'
  ].join('');
}

module.exports = { MESSAGE, LABEL, buttonHtml, clientScript, handle, style };