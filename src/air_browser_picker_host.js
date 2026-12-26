'use strict';

// PROVISIONAL: depends on the unaccepted R4 connected-AIR Browser binding.

const crypto = require('crypto');
const path = require('path');
const { listPickerFiles, requestPickerSwitch } = require('./air_browser_file_picker');

const MESSAGES = ['airPickerReady', 'pickConnectedAir', 'airPickerDraftStatus'];
const REFUSALS = {
  unavailable: 'This Browser is not available.',
  'pending-work': 'Finish or discard the pending AIR edit before switching files.',
  'switch-in-progress': 'An AIR file switch is already in progress.',
  draft: 'Apply, discard or revert the unapplied Browser edit before switching files.',
  'unverified-draft': 'Browser edits could not be checked, so the AIR file was not switched.',
  stale: 'The Browser changed while switching. Try again.',
  'invalid-target': 'That connected AIR no longer has an exact saved DEF and SFF.'
};

function services() {
  const viewer = require('./air_viewer');
  return { inventory: viewer.connectedAirInventory, binding: viewer.makeConnectedAirBinding, resolve: viewer.resolveAirCharacterFiles };
}

function pickerSource(data) {
  if (!data?.airPath || data.uiOwner) return null;
  const ownerDefs = data.connectedAirBinding ? data.ownerDefs : data.ownerDef ? [data.ownerDef] : [];
  if (!ownerDefs?.length) return null;
  const parent = data.connectedAirBinding?.ownerDef || data.ownerDef;
  return { airPath: data.airPath, ownerDefs, connectedAirBinding: data.connectedAirBinding, activeOwner: parent ? { defPath: parent } : null };
}

function pickerFiles(data) {
  const source = pickerSource(data);
  return source ? listPickerFiles(source, services()).map(({ id, label, current }) => ({ id, label, current })) : [];
}

// adapter: { post(message), load(airPath, options), rebind(record, loaded, retained), capture(record), blocked(record) }
async function handlePickerMessage(record, message, adapter) {
  if (message.type === 'airPickerReady') {
    await adapter.post({ type: 'airPickerFiles', files: pickerFiles(record.data) });
    return;
  }
  if (message.type === 'airPickerDraftStatus') {
    const pending = record.pickerDraftQuery;
    if (pending && pending.requestId === message.requestId) pending.finish(message.clean);
    return;
  }
  const source = pickerSource(record.data);
  if (!source || typeof message.id !== 'string') return;
  const token = record.browserRenderToken;
  const readDraftStatus = () => new Promise(resolve => {
    const requestId = crypto.randomBytes(16).toString('hex');
    record.pickerDraftQuery = { requestId, finish: clean => { record.pickerDraftQuery = null; resolve({ token, clean }); } };
    Promise.resolve(adapter.post({ type: 'airPickerDraftQuery', requestId })).then(sent => { if (sent === false) resolve(undefined); }, () => resolve(undefined));
  });
  const apply = async proved => {
    const previous = path.resolve(record.data.airPath).toLowerCase(), generation = record.bindingGeneration;
    const loaded = await adapter.load(proved.airPath, { connectedAirBinding: proved.binding, ownerDefs: source.ownerDefs,
      ownerDef: proved.ownerDef, sffPath: proved.sffPath });
    const kept = await adapter.capture(record);
    if (adapter.blocked(record) || record.bindingGeneration !== generation || record.browserRenderToken !== token) {
      throw new Error(REFUSALS.stale);
    }
    record.retainedStates?.set(previous, kept);
    // Never carry the previous file's view state into another file.
    await adapter.rebind(record, loaded, record.retainedStates?.get(path.resolve(proved.airPath).toLowerCase()) || {});
  };
  let text;
  try {
    const result = await requestPickerSwitch({ record, source, targetId: message.id, services: services(), readDraftStatus, apply });
    if (result.switched) return;
    text = REFUSALS[result.reason] || '';
  } catch (error) { text = error.message; }
  // The old document is still shown; release its lock and say why.
  if (record.browserRenderToken === token) await adapter.post({ type: 'airPickerResult', message: text });
}

module.exports = { MESSAGES, pickerFiles, pickerSource, handlePickerMessage };
