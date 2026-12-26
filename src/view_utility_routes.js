'use strict';

// Shared View > utility routes: one reviewed definition per VS Code view the viewers can open. Rows, the scoped command
// allowlists and the upcoming bottom strip read this one list, so a command is never typed in two places. Every command is a
// built-in VS Code focus/open command with no arguments: nothing here starts debugging, evaluates an expression, runs a
// search or reads/writes a file. Verified against the installed VS Code 1.151.0 (workbench.desktop.main.js).
//   problems  workbench.actions.view.problems        Problems panel (Keith's "Issues")
//   search    workbench.action.findInFiles           Find in Files: workspace search with include/exclude (no args)
//   output    workbench.action.output.toggleOutput   Output panel, whichever channel is selected (generic)
//   debugger  workbench.view.debug                   Run and Debug view (opens it; does not start a session)
//   watch     workbench.debug.action.focusWatchView  focus command of the Watch view; reveals it, adds/evaluates nothing
// Engine output has no route: the engine is spawned detached with stdio ignored (ikemen_runtime_session.js) and the extension's
// only output channel is "IKEMEN Upstream Updates" (updater), so no engine-specific channel exists to open. It stays defined,
// unavailable and unrendered, with the reason, for the bottom strip.
const ROUTES = Object.freeze([
  Object.freeze({ id: 'problems', label: 'Problems', strip: 'Issues', command: 'workbench.actions.view.problems', available: true, row: true, tooltip: 'Open the VS Code Problems panel' }),
  Object.freeze({ id: 'search', label: 'Advanced Search', command: 'workbench.action.findInFiles', available: true, row: true, tooltip: 'Open VS Code workspace search (Find in Files)' }),
  Object.freeze({ id: 'output', label: 'Output', command: 'workbench.action.output.toggleOutput', available: true, row: true, tooltip: 'Open the VS Code Output panel (the channel last selected there)' }),
  Object.freeze({ id: 'engine-output', label: 'Engine Output', command: null, available: false, row: false,
    reason: 'The IKEMEN engine is launched detached with its output ignored, and the extension has no engine output channel to open.' }),
  Object.freeze({ id: 'debugger', label: 'Debugger', command: 'workbench.view.debug', available: true, row: true, tooltip: 'Open the VS Code Run and Debug view (does not start debugging)' }),
  Object.freeze({ id: 'watch', label: 'Watch', command: 'workbench.debug.action.focusWatchView', available: true, row: true, tooltip: 'Focus the VS Code Watch view. Needs an active debug session (you are told if there is none); never starts one or evaluates expressions.', requires: 'debug-session' })
]);
const COMMANDS = Object.freeze(ROUTES.filter(route => route.available && route.command).map(route => route.command));
// VS Code registers the Watch view only in its default debug layout (view `when` debugUx == "default"); with no session it can be
// absent and its focus command then does nothing, silently (real host receipt, FFS14a native.md). The row stays enabled and its
// tooltip says a session is needed; on activation this host guard runs the focus command only while a debug session is active
// (vscode.debug.activeDebugSession) and otherwise tells the user why. It never starts a session or evaluates anything.
// (A disabled-row design was tried first and withdrawn: the shared menu swallows clicks on aria-disabled rows, so the user would
// still get no explanation.)
const DEBUG_REQUIRED = 'Watch needs an active debug session. Start one from VS Code Run and Debug first; this menu never starts debugging or evaluates expressions.';
const NO_DEBUG_API = 'This VS Code host does not report debug sessions, so the Watch view cannot be focused from here.';
const isRoute = command => typeof command === 'string' && ROUTES.some(route => route.command === command);
function guard(command, vscode) {
  const route = ROUTES.find(item => item.command === command && typeof command === 'string');
  if (!route || route.requires !== 'debug-session') return { enabled: true, reason: '' };
  const debug = vscode && vscode.debug;
  if (!debug || !('activeDebugSession' in debug)) return { enabled: false, reason: NO_DEBUG_API };
  return debug.activeDebugSession ? { enabled: true, reason: '' } : { enabled: false, reason: DEBUG_REQUIRED };
}
const byId = id => ROUTES.find(route => route.id === id) || null;
// View rows in menu order; engine output is never rendered (no dead row).
const viewItems = () => ROUTES.filter(route => route.available && route.row).map(route => ({ label: route.label, command: route.command, tooltip: route.tooltip }));

module.exports = { ROUTES, COMMANDS, byId, viewItems, isRoute, guard, DEBUG_REQUIRED, NO_DEBUG_API };
