'use strict';

function enabledCapabilityIds(snapshot = {}) {
  if (snapshot.enabledCapabilities instanceof Set) return snapshot.enabledCapabilities;
  if (Array.isArray(snapshot.enabledCapabilities)) return new Set(snapshot.enabledCapabilities.map((value) => String(value).toLowerCase()));
  const decisions = snapshot.capabilities && typeof snapshot.capabilities === 'object' ? snapshot.capabilities : {};
  return new Set(Object.entries(decisions).filter(([, value]) => value === true || value?.enabled === true).map(([id]) => id.toLowerCase()));
}

function entryAvailable(entry, snapshot = {}) {
  const exact = require('./engine_names').available(entry, snapshot);
  if (exact !== undefined) return exact;
  const verified = require('./released_compiler_entries').available(entry, snapshot);
  if (verified !== undefined) return verified;
  if (entry?.releasedStrings) return require('./released_string_catalog').eligible(snapshot);
  if (entry?.verifiedGuardBounds === true) return require('./guard_bounds_catalog').eligible(snapshot);
  const capabilityId = String(entry?.capabilityId || '').trim().toLowerCase();
  if (capabilityId) return enabledCapabilityIds(snapshot).has(capabilityId);
  const discovered = require('./coding_knowledge').available(entry, snapshot);
  if (discovered !== undefined) return discovered;
  if (entry?.availability === 'nightly' && snapshot.target?.channel === 'stable') return false;
  return true;
}

function filterEntry(entry, snapshot = {}) {
  if (!entryAvailable(entry, snapshot)) return null;
  if (entry?.params && /^camera$/i.test(entry.name)) return require('./camera_catalog').projectCamera(entry, snapshot);
  if (entry?.params && /^(?:dialogue|victoryquote)$/i.test(entry.name)) {
    const projected = require('./speech_text_assistance').projectController(entry, snapshot);
    if (projected !== entry) return projected;
  }
  let result = require('./coding_knowledge').describe(entry, snapshot);
  const augmentations = (Array.isArray(entry?.capabilityAugmentations) ? entry.capabilityAugmentations : []).filter((item) => entryAvailable(item, snapshot));
  if (augmentations.length) {
    result = { ...entry };
    for (const augmentation of augmentations) {
      if (augmentation.descriptionAppend) result.description = `${result.description || ''}${result.description ? ' ' : ''}${augmentation.descriptionAppend}`;
      if (augmentation.detailAppend) result.detail = `${result.detail || ''}${result.detail ? ' ' : ''}${augmentation.detailAppend}`;
      if (augmentation.signature) result.signature = augmentation.signature;
      if (augmentation.arguments) result.arguments = augmentation.arguments;
      if (augmentation.returnType) result.returnType = augmentation.returnType;
      if (augmentation.placeholder) result.placeholder = augmentation.placeholder;
    }
  }
  if (Array.isArray(entry?.params)) {
    const params = entry.params.map((parameter) => filterEntry(parameter, snapshot)).filter(Boolean);
    result = params.length === entry.params.length && params.every((parameter,index)=>parameter===entry.params[index]) ? result : { ...result, params };
  }
  // Names a supporting build no longer accepts, including rows from cached documentation.
  if (entry?.removedParams && Array.isArray(result.params)) {
    const enabled = enabledCapabilityIds(snapshot);
    const params = result.params.filter((parameter) => !enabled.has(entry.removedParams[String(parameter.name || parameter).toLowerCase()]));
    if (params.length !== result.params.length) result = { ...result, params };
  }
  if (Array.isArray(entry?.argumentSlots)) {
    const argumentSlots=entry.argumentSlots.map(slot=>{
      if(!entryAvailable(slot,snapshot))return null;
      if(!Array.isArray(slot?.choices))return slot;
      const choices=slot.choices.map(choice=>filterEntry(choice,snapshot)).filter(Boolean);
      return choices.length===slot.choices.length&&choices.every((choice,index)=>choice===slot.choices[index])?slot:{...slot,choices};
    }).filter(Boolean);
    if(argumentSlots.length!==entry.argumentSlots.length||argumentSlots.some((slot,index)=>slot!==entry.argumentSlots[index]))result={...result,argumentSlots};
  }
  return require('./released_string_catalog').augment(result, snapshot);
}

function filterAvailable(entries, snapshot = {}) {
  return (Array.isArray(entries) ? entries : []).map((entry) => filterEntry(entry, snapshot)).filter(Boolean);
}

module.exports = { enabledCapabilityIds, entryAvailable, filterEntry, filterAvailable };
