'use strict';

const COMMIT = 'f39d863d725229e803cf52daa84a8250d4ac3700';
const BASE = 'https://github.com/ikemen-engine/Ikemen-GO/blob/' + COMMIT + '/src/';
function eligible(capabilities) {
  return require('./released_string_catalog').eligible(capabilities) || require('./air_guard_source_targets').previewChannel(capabilities?.target) === 'nightly';
}

function guardDefController() {
  return {
    name: 'GuardDef',
    description: 'Define guard parameters for a state.',
    params: [
      { name: 'redirectid', type: 'int', placeholder: 'integer', required: false },
      { name: 'guardflag', type: 'hit flag expression', placeholder: 'hitflag', required: false },
      { name: 'stateno', type: 'int', placeholder: 'integer', required: false }
    ],
    status: 'new',
    availability: 'nightly',
    url: BASE + 'compiler_functions.go#L820'
  };
}

function customBoundSetController() {
  return {
    name: 'CustomBoundSet',
    description: 'Set custom bounds and camera bound flags.',
    params: [
      { name: 'redirectid', type: 'int', placeholder: 'integer', required: false },
      { name: 'left', type: 'float', placeholder: 'float', required: false },
      { name: 'right', type: 'float', placeholder: 'float', required: false },
      { name: 'ztop', type: 'float', placeholder: 'float', required: false },
      { name: 'zbottom', type: 'float', placeholder: 'float', required: false },
      { name: 'time', type: 'int', placeholder: 'integer', required: false },
      { name: 'camerabound', type: 'bool', placeholder: 'boolean', required: false },
      { name: 'postype', type: 'postype', placeholder: 'none | stage', required: false }
    ],
    status: 'new',
    availability: 'nightly',
    url: BASE + 'compiler_functions.go#L7287'
  };
}

function customBoundZTopTrigger() {
  return {
    name: 'CustomBoundZTop',
    signature: 'CustomBoundZTop',
    description: 'Read effective top custom Z bound.',
    arguments: 'none',
    returnType: 'float',
    kind: 'trigger',
    status: 'new',
    availability: 'nightly',
    source: 'src/bytecode.go',
    url: BASE + 'bytecode.go#L4891'
  };
}

function customBoundZBottomTrigger() {
  return {
    name: 'CustomBoundZBottom',
    signature: 'CustomBoundZBottom',
    description: 'Read effective bottom custom Z bound.',
    arguments: 'none',
    returnType: 'float',
    kind: 'trigger',
    status: 'new',
    availability: 'nightly',
    source: 'src/bytecode.go',
    url: BASE + 'bytecode.go#L4894'
  };
}

function catalogRows() {
  const verified = entry => ({ ...entry, verifiedGuardBounds: true });
  return {
    controllers: [guardDefController(), customBoundSetController()].map(verified),
    triggers: [customBoundZTopTrigger(), customBoundZBottomTrigger()].map(verified)
  };
}

module.exports = { catalogRows, eligible };
