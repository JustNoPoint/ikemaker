'use strict';

// Developer-only Quick Add tools: the dev panel (sff_quick_add_dev_panel) and the scoped SFF 2.0 Arm bridge
// (sff_scoped_v20_dev_host_bridge). The release package physically omits both files. This gate is the only
// production-side path that loads them, and it never throws for an absent file:
//   - they load only when the extension host was started in Development mode (captured once in register(context)),
//   - the dev panel additionally needs its environment opt-in, so the variable alone never exposes it in a release,
//   - otherwise the accessors return null and ordinary Quick Add, pickers and Create New are unaffected.
// It grants nothing: the SFF 2.0 write gate, the authorization module and the reviewed Write route are unchanged.

const DEVELOPMENT_MODE = 2; // vscode.ExtensionMode.Development
let extensionMode;

function setExtensionMode(value) { extensionMode = typeof value === 'number' ? value : undefined; }
function developmentHost() { return extensionMode === DEVELOPMENT_MODE; }

function optional(file) {
  if (!developmentHost()) return null;
  // Resolve only the requested path inside the narrow catch: resolution fails only when this module itself is absent.
  // The module is then loaded OUTSIDE the catch, so a missing nested dependency (whose error text can also name the
  // dev file in its require stack) is never mistaken for an absent dev module and always propagates.
  let resolved;
  try { resolved = require.resolve(file); }
  catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
  return require(resolved);
}

// The dev panel module when this is a Development host that opted in with its environment variable, else null.
function panel() {
  const loaded = optional('./sff_quick_add_dev_panel');
  return loaded && loaded.enabled() ? loaded : null;
}
// The Arm bridge module in a Development host, else null.
function bridge() { return optional('./sff_scoped_v20_dev_host_bridge'); }

module.exports = { DEVELOPMENT_MODE, setExtensionMode, developmentHost, panel, bridge };
