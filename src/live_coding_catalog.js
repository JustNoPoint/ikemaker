'use strict';

const bundledControllers = require('../data/sctrl.json');
const bundledTriggers = require('../data/triggers.json');
const {normalizeTriggerCatalog} = require('./trigger_catalog_normalization');
const {zssControllerName} = require('./sctrl');

// Keep stable references for providers registered before the scheduled update.
const controllers = [], triggers = [];
const controllerByName = new Map(), triggerByName = new Map();

function withBundled(bundled, cached) {
  const saved = Array.isArray(cached) ? cached.filter(entry => typeof entry?.name === 'string' && entry.name.trim()) : [];
  return require('./engine_names').complete(require('./coding_knowledge').markDiscovered(require('./upstream_catalog_discovery').merge(saved, [], bundled).catalog, bundled));
}

function apply(controllerRows, triggerRows) {
  const official = require('./guard_bounds_catalog').catalogRows();
  const extras = require('./released_compiler_entries').catalogRows();
  official.controllers.push(...extras.controllers);
  official.triggers.push(...extras.triggers);
  official.triggers.push(...require('./released_string_catalog').triggers, require('./engine_names').STATE_TIME);
  const officialCtrlNames = new Set(official.controllers.map(e => e.name.trim().toLowerCase()));
  const officialTrigNames = new Set(official.triggers.map(e => e.name.trim().toLowerCase()));

  const nextControllers = withBundled(bundledControllers, controllerRows)
    .filter(e => !officialCtrlNames.has(e.name.trim().toLowerCase()));
  nextControllers.push(...official.controllers);

  const nextTriggers = normalizeTriggerCatalog(withBundled(bundledTriggers, triggerRows))
    .filter(e => !officialTrigNames.has(e.name.trim().toLowerCase()));
  nextTriggers.push(...official.triggers);

  controllers.splice(0, controllers.length, ...nextControllers);
  triggers.splice(0, triggers.length, ...nextTriggers);
  controllerByName.clear();
  triggerByName.clear();
  for (const entry of controllers) {
    controllerByName.set(entry.name.toLowerCase(), entry);
    controllerByName.set(zssControllerName(entry.name).toLowerCase(), entry);
  }
  for (const entry of triggers) triggerByName.set(entry.name.toLowerCase(), entry);
}

apply();
module.exports = {controllers, triggers, controllerByName, triggerByName, apply};
