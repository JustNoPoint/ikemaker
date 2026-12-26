'use strict';

function attachBankDraftTools(api) {
  const tray = document.createElement('details');
  tray.id = 'bankScratchTray';
  tray.innerHTML = '<summary>Bank B scratch tray and saved selections</summary>' +
    '<div class="bank-actions"><label>Scratch palette <select id="bankScratchList"></select></label>' +
    '<button type="button" id="bankScratchRefresh">Refresh tray</button><button type="button" id="bankScratchOpen">Open in Bank B</button>' +
    '<button type="button" id="bankScratchCopy">Copy selected indexes from scratch here</button><label><input type="checkbox" id="bankScratchReplace"> Replace local Bank B when opening</label></div>' +
    '<div class="bank-actions"><label>Scratch name <input id="bankScratchName" maxlength="80"></label>' +
    '<button type="button" id="bankScratchSave">Save Bank B to tray</button><button type="button" id="bankScratchSaveNew">Save as new scratch</button><button type="button" id="bankScratchReconcile">Restore identity positions</button></div>' +
    '<div id="bankScratchRecovery" hidden class="bank-actions"><span id="bankScratchRecoveryHint"></span><button type="button" id="bankScratchRecover">Recover as new scratch</button></div>' +
    '<p id="bankScratchStatus" class="muted" aria-live="polite"></p><p class="muted">Scratch palettes store index 0 as transparent RGBA 0,0,0,0. Bank B Undo edits the working colors. Use the scratch palette editor for its own revision history.</p>' +
    '<div class="bank-actions"><label>Selection name <input id="bankSelectionName" maxlength="80"></label>' +
    '<button type="button" id="bankSelectionSave">Save exact selection</button><label>Saved selection <select id="bankSelectionList"></select></label>' +
    '<button type="button" id="bankSelectionRestore">Recall selection</button><button type="button" id="bankSelectionRebind">Review and rebind</button><button type="button" id="bankSelectionDelete">Delete selection</button></div>';
  api.after.after(tray);
  const get = id => tray.querySelector('#' + id);
  const scratchMenu = get('bankScratchList'), selections = get('bankSelectionList');
  let scratchItems = [], selectionItems = [], shownSelections = [];
  const selectionKey = item => JSON.stringify([api.selectionIdentity(item),item.name]);
  const pending = new Map();
  let requested = false;

  function request(action, data, purpose, context) {
    const requestId = Date.now() + '-' + Math.random().toString(16).slice(2);
    pending.set(purpose, { requestId, context });
    api.post(action, { requestId, ...data });
  }
  function fillMenu(menu, rows, emptyLabel) {
    const previous = menu.value;
    menu.replaceChildren();
    for (const [value, label] of [['', emptyLabel], ...rows]) {
      const option = document.createElement('option');
      option.value = value; option.textContent = label; menu.append(option);
    }
    menu.value = [...menu.options].some(option => option.value === previous) ? previous : '';
  }
  function refresh() {
    request('paletteBankBScratchList', {}, 'scratch-list');
    request('paletteBankBSelectionList', {}, 'selection-list');
  }
  function update() {
    const state = api.currentScratch(), recovery = api.recoveryDraft(), overflow = api.recoveryOverflow();
    get('bankScratchRecovery').hidden = !recovery && !overflow;
    get('bankScratchRecover').disabled = !recovery;
    get('bankScratchRecoveryHint').textContent = (recovery ? 'Unsaved Bank B colors from earlier archive ' + recovery.archiveHash.slice(0,12) +
      (recovery.reconciled ? ' · saved as colors in their original connected positions.' : '.') : '') +
      (overflow ? ' Recover an older draft to make room for more working-bank recovery.' : '');
    get('bankScratchStatus').textContent = state ?
      state.name + ' · ' + (api.scratchChanged() ? 'local changes · save to retain' : state.destination && !state.dirty ? 'saved file' : 'retained in scratch tray · preview only in Bank B') :
      'Bank B has no open scratch document.';
    const value = api.selectionRecord(), loaded = state?.draftId || '';
    shownSelections = selectionItems.filter(item => {
      const authority = api.selectionRecord(item.bank);
      return item.stale || api.selectionIdentity(authority) === api.selectionIdentity(item);
    });
    fillMenu(selections, shownSelections.map(item => [selectionKey(item), 'Bank ' + item.bank + ' · ' + item.name + (item.stale ? ' · archive changed; review needed' : '')]), 'No selection chosen');
    updateSelectionButtons();
    get('bankSelectionSave').disabled = !value.indexes.some(index => index > 0) || !value.archiveHash;
    get('bankScratchReconcile').hidden = !api.hasRetainedLayout();
    get('bankScratchSave').textContent = loaded ? 'Update open scratch' : 'Save Bank B to tray';
  }
  function on(id, handler) {
    get(id).onclick = () => { try { handler(); } catch (error) { api.status(error.message); } };
  }
  tray.addEventListener('toggle', () => {
    if (tray.open && !requested) { requested = true; refresh(); }
  });
  on('bankScratchRefresh', refresh);
  on('bankScratchOpen', () => {
    if (!scratchMenu.value) throw Error('Choose a scratch palette first.');
    if (api.following()) throw Error('Turn off Follow A before opening a Bank B scratch palette.');
    request('paletteBankBScratchOpen', { draftId: scratchMenu.value }, 'scratch-document', { mode: 'open', baseline: api.bankStamp() });
  });
  on('bankScratchCopy', () => {
    if (!scratchMenu.value) throw Error('Choose a scratch palette first.');
    if (api.following()) throw Error('Turn off Follow A before editing Bank B.');
    const indexes = api.selectionRecord().indexes;
    if (!indexes.length || indexes.includes(0)) throw Error('Select nonzero source indexes to copy from the scratch palette.');
    const context = { mode: 'copy', baseline: api.bankStamp(), indexes, ...api.placement() };
    request('paletteBankBScratchOpen', { draftId: scratchMenu.value }, 'scratch-document', context);
  });
  function saveScratch(asNew) {
    const current = asNew ? null : api.currentScratch();
    const name = get('bankScratchName').value.trim();
    if (!name) throw Error('Enter a name for the Bank B scratch palette.');
    const colors = api.scratchColors();
    request('paletteBankBScratchSave', { draftId: current?.draftId, expectedRevision: current?.revision, name, colors },
      'scratch-document', { mode: 'save', baseline: api.bankStamp() });
  }
  on('bankScratchRecover', () => {
    const draft = api.recoveryDraft();
    if (!draft) throw Error('No earlier Bank B working draft is available.');
    const name = get('bankScratchName').value.trim() || 'Recovered Bank B ' + draft.archiveHash.slice(0,8);
    request('paletteBankBScratchSave', { name, colors: draft.colors }, 'scratch-document', { mode: 'recover', identity: draft.identity, colors: draft.colors });
  });
  on('bankScratchReconcile', api.reconcile);
  on('bankScratchSave', () => saveScratch(false));
  on('bankScratchSaveNew', () => saveScratch(true));
  on('bankSelectionSave', () => {
    const name = get('bankSelectionName').value.trim();
    if (!name) throw Error('Enter a name for the selection.');
    const item = { ...api.selectionRecord(), name };
    item.indexes = item.indexes.filter(index => index > 0);
    request('paletteBankBSelectionSave', { item }, 'selection-list');
  });
  function chosenSelection() {
    return shownSelections.find(item => selectionKey(item) === selections.value);
  }
  function reboundSelection(item) {
    if (!item?.stale) return null;
    const target = { ...api.selectionRecord(item.bank), name: item.name, indexes: item.indexes };
    return api.selectionIdentity({ ...item, archiveHash: target.archiveHash }) === api.selectionIdentity(target) ? target : null;
  }
  function updateSelectionButtons() {
    const item = chosenSelection(), canRebind = Boolean(reboundSelection(item));
    get('bankSelectionRestore').disabled = !item || Boolean(item.stale);
    get('bankSelectionDelete').disabled = !item;
    get('bankSelectionRebind').disabled = !canRebind;
    get('bankSelectionRebind').title = item?.stale && !canRebind ? 'Open the same physical palette and exact index layout to rebind this selection.' : '';
  }
  selections.onchange = updateSelectionButtons;
  on('bankSelectionRestore', () => {
    const item = chosenSelection();
    if (!item || item.stale || api.selectionIdentity(api.selectionRecord(item.bank)) !== api.selectionIdentity(item)) throw Error('Choose a selection for the current palette and layout.');
    api.select(item.bank, item.indexes, 'Recalled ' + item.name);
  });
  on('bankSelectionRebind', () => {
    const item = chosenSelection(), target = reboundSelection(item);
    if (!target) throw Error('Open the same physical palette and exact index layout to rebind this selection.');
    request('paletteBankBSelectionRebind', { item, target }, 'selection-list');
  });
  on('bankSelectionDelete', () => {
    const item = chosenSelection();
    if (!item) throw Error('Choose the saved selection to delete.');
    request('paletteBankBSelectionDelete', { item }, 'selection-list');
  });

  function receive(event) {
    if (!tray.isConnected) { removeEventListener('message', receive); return; }
    const message = event.data;
    if (!message?.requestId) return;
    const entry = [...pending.entries()].find(([, value]) => value.requestId === message.requestId);
    if (!entry) return;
    const [purpose, { context }] = entry;
    const types = { 'scratch-list': 'paletteBankBScratchList', 'selection-list': 'paletteBankBSelectionList', 'scratch-document': 'paletteBankBScratchDocument' };
    if (message.type !== types[purpose] && message.type !== 'paletteBankBOperationCancelled') return;
    pending.delete(purpose);
    try {
      if (message.type === 'paletteBankBOperationCancelled') {
        if (message.reason) api.status(message.reason);
        return;
      }
      if (purpose === 'scratch-list') {
        scratchItems = message.items || [];
        fillMenu(scratchMenu, scratchItems.map(item => [item.draftId, item.name + (item.dirty ? ' · retained changes' : item.destination ? ' · saved file' : ' · retained')]), 'Choose a scratch palette');
      } else if (purpose === 'selection-list') {
        selectionItems = message.items || [];
        update();
      } else {
        const document = message.document;
        if (context.mode === 'recover') {
          if (!document?.draftId || JSON.stringify(document.colors) !== JSON.stringify(context.colors)) throw Error('The recovered scratch did not match the retained Bank B colors.');
          api.completeRecovery(context.identity);
          update();
          request('paletteBankBScratchList', {}, 'scratch-list');
          api.status('Recovered ' + document.name + ' into the scratch tray. The current Bank B is unchanged.');
          return;
        }
        if (api.bankStamp() !== context.baseline || api.following()) throw Error('Bank B changed during the scratch request. The current working bank was preserved.');
        if (context.mode === 'copy') api.copyScratch(document, context);
        else {
          api.bindScratch(document, context.mode);
          get('bankScratchName').value = document.name;
          update();
          request('paletteBankBScratchList', {}, 'scratch-list');
        }
      }
    } catch (error) { api.status(error.message); }
  }
  addEventListener('message', receive);
  update();
  return { update };
}

module.exports = { attachBankDraftTools };
