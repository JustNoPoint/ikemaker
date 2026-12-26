'use strict';

const FREQUENCIES = Object.freeze([
  Object.freeze({ id: 'off', label: 'Off', detail: 'Do not check automatically. The header icon still checks manually.', enabled: false }),
  Object.freeze({ id: 'daily', label: 'Daily', detail: 'Check when IKEMaker opens after at least 1 day.', enabled: true, days: 1, hours: 24 }),
  Object.freeze({ id: 'weekly', label: 'Weekly', detail: 'Check when IKEMaker opens after at least 7 days.', enabled: true, days: 7, hours: 168 }),
  Object.freeze({ id: 'monthly', label: 'Monthly', detail: 'Check when IKEMaker opens after at least 30 days.', enabled: true, days: 30, hours: 720 })
]);

function configuredFrequency(vscode) {
  const upstream = vscode.workspace.getConfiguration('ikemenZss.updates');
  const ikemaker = vscode.workspace.getConfiguration('ikemenZss.extensionUpdates');
  const upstreamEnabled = upstream.get('enabled', true), ikemakerEnabled = ikemaker.get('enabled', true);
  if (!upstreamEnabled && !ikemakerEnabled) return 'off';
  if (!upstreamEnabled || !ikemakerEnabled) return 'custom';
  const days = Math.max(1, Number(upstream.get('intervalDays', 7)) || 7);
  const hours = Math.max(1, Number(ikemaker.get('intervalHours', 24)) || 24);
  return FREQUENCIES.find((item) => item.enabled && item.days === days && item.hours === hours)?.id || 'custom';
}

async function applyFrequency(vscode, frequency) {
  if (!frequency || !FREQUENCIES.includes(frequency)) throw new TypeError('A supported update frequency is required.');
  const target = vscode.ConfigurationTarget.Global;
  const upstream = vscode.workspace.getConfiguration('ikemenZss.updates');
  const ikemaker = vscode.workspace.getConfiguration('ikemenZss.extensionUpdates');
  await upstream.update('enabled', frequency.enabled, target);
  await ikemaker.update('enabled', frequency.enabled, target);
  if (frequency.enabled) {
    await upstream.update('intervalDays', frequency.days, target);
    await ikemaker.update('intervalHours', frequency.hours, target);
  }
  return frequency;
}

async function configureFrequency(vscode) {
  const current = configuredFrequency(vscode);
  const choices = FREQUENCIES.map((frequency) => ({
    label: `${frequency.id === current ? '$(check) ' : ''}${frequency.label}`,
    description: frequency.id === current ? 'Current' : '',
    detail: frequency.detail,
    frequency
  }));
  const chosen = await vscode.window.showQuickPick(choices, {
    title: 'Automatic Update Checks',
    placeHolder: current === 'custom' ? 'The two update checkers currently use different schedules.' : 'Choose how often both update sources are checked.'
  });
  if (!chosen) return;
  await applyFrequency(vscode, chosen.frequency);
  await vscode.window.showInformationMessage(chosen.frequency.enabled
    ? `Automatic Elecbyte / IKEMEN and IKEMaker update checks: ${chosen.frequency.label}.`
    : 'Automatic update checks are off. The header icon still performs a manual check.');
}

const INSTALL_MODES = Object.freeze([
  Object.freeze({ id: 'backup-and-update', label: 'Make a backup, then update', detail: 'Copy the installed IKEMaker build to protected update storage before installing the verified update.' }),
  Object.freeze({ id: 'update-without-backup', label: 'Update without a backup', detail: 'Install the verified update over the active IKEMaker build.' }),
  Object.freeze({ id: 'keep-as-new-build', label: 'Keep as a new build', detail: 'Download and verify a versioned VSIX beside other saved builds. The active build is not replaced.' })
]);

function installSettings(vscode) {
  const config = vscode.workspace.getConfiguration('ikemenZss.extensionUpdates');
  const mode = String(config.get('installMode', 'backup-and-update') || 'backup-and-update');
  return {
    allowed: config.get('downloadInstallEnabled', true) === true,
    automatic: config.get('autoUpdateEnabled', false) === true,
    mode: INSTALL_MODES.some((item) => item.id === mode) ? mode : 'backup-and-update'
  };
}

async function configureInstallPermission(vscode) {
  const current = installSettings(vscode);
  const choice = await vscode.window.showQuickPick([
    { label: `${current.allowed ? '$(check) ' : ''}Allow reviewed downloads and installs`, value: true, detail: 'IKEMaker still asks for final approval and verifies identity, size, and SHA-256 before doing anything.' },
    { label: `${current.allowed ? '' : '$(check) '}Turn off downloading and installation`, value: false, detail: 'Checks remain available, but IKEMaker can only report that an update exists.' }
  ], { title: 'IKEMaker Update Permission', placeHolder: 'Choose whether IKEMaker may download or install its own updates.' });
  if (!choice) return;
  await vscode.workspace.getConfiguration('ikemenZss.extensionUpdates').update('downloadInstallEnabled', choice.value, vscode.ConfigurationTarget.Global);
  if (!choice.value) await vscode.workspace.getConfiguration('ikemenZss.extensionUpdates').update('autoUpdateEnabled', false, vscode.ConfigurationTarget.Global);
  await vscode.window.showInformationMessage(choice.value ? 'Reviewed IKEMaker update downloads and installs are allowed.' : 'IKEMaker update downloading and installation are off.');
}

async function configureAutoUpdate(vscode) {
  const current = installSettings(vscode);
  const choice = await vscode.window.showQuickPick([
    { label: `${current.automatic ? '$(check) ' : ''}Update IKEMaker automatically`, value: true, detail: `Use the selected update method after an automatic check. ${current.allowed ? '' : 'This also turns reviewed download/install permission on.'}` },
    { label: `${current.automatic ? '' : '$(check) '}Notify me only`, value: false, detail: 'Report available updates and wait for me to review them.' }
  ], { title: 'Automatic IKEMaker Updates', placeHolder: 'Automatic updating never reloads the app for you.' });
  if (!choice) return;
  const config = vscode.workspace.getConfiguration('ikemenZss.extensionUpdates');
  if (choice.value && !current.allowed) await config.update('downloadInstallEnabled', true, vscode.ConfigurationTarget.Global);
  await config.update('autoUpdateEnabled', choice.value, vscode.ConfigurationTarget.Global);
  await vscode.window.showInformationMessage(choice.value ? 'Automatic IKEMaker updates are on. The selected update method will be used; app reload remains manual.' : 'Automatic IKEMaker updates are off. Available updates will only be reported.');
}

async function configureInstallMode(vscode) {
  const current = installSettings(vscode);
  const choice = await vscode.window.showQuickPick(INSTALL_MODES.map((mode) => ({
    label: `${mode.id === current.mode ? '$(check) ' : ''}${mode.label}`,
    detail: mode.detail,
    mode
  })), { title: 'IKEMaker Update Method', placeHolder: 'Manual updates ask again; automatic updating uses this selected method.' });
  if (!choice) return;
  await vscode.workspace.getConfiguration('ikemenZss.extensionUpdates').update('installMode', choice.mode.id, vscode.ConfigurationTarget.Global);
  await vscode.window.showInformationMessage(`IKEMaker update method: ${choice.mode.label}.`);
}

async function configureUpdates(vscode) {
  const automatic = configuredFrequency(vscode), install = installSettings(vscode);
  const automaticLabel = automatic === 'custom' ? 'Custom' : FREQUENCIES.find((item) => item.id === automatic)?.label || 'Custom';
  const modeLabel = INSTALL_MODES.find((item) => item.id === install.mode)?.label || INSTALL_MODES[0].label;
  const choice = await vscode.window.showQuickPick([
    { label: 'Automatic checks', description: automaticLabel, detail: 'Change the shared Elecbyte / IKEMEN and IKEMaker check frequency, or turn automatic checks off.', action: 'frequency' },
    { label: 'Download and install permission', description: install.allowed ? 'Allowed after review' : 'Off', detail: 'Turn IKEMaker update downloading and installation on or off.', action: 'permission' },
    { label: 'Automatic IKEMaker updating', description: install.automatic ? 'On' : 'Off', detail: 'Choose whether automatic checks may apply the selected update method without another install prompt.', action: 'automatic' },
    { label: 'Update method', description: modeLabel, detail: 'Choose backup-and-update, update without backup, or keep a separate new build package.', action: 'mode' },
    { label: 'Restore a previous IKEMaker build', detail: 'Choose from exact verified rollback packages retained by backup-and-update.', action: 'restore' },
    { label: 'Advanced update settings', detail: 'Open all update source, channel, storage, and interval settings.', action: 'advanced' }
  ], { title: 'Update Settings', placeHolder: 'Choose what to configure.' });
  if (choice?.action === 'frequency') return configureFrequency(vscode);
  if (choice?.action === 'permission') return configureInstallPermission(vscode);
  if (choice?.action === 'automatic') return configureAutoUpdate(vscode);
  if (choice?.action === 'mode') return configureInstallMode(vscode);
  if (choice?.action === 'restore') return vscode.commands.executeCommand('ikemen.extensionUpdates.restoreBackup');
  if (choice?.action === 'advanced') return vscode.commands.executeCommand('workbench.action.openSettings', '@ext:justnopoint.ikemen-zss-tools update');
}

const NAMES = { coding: 'Coding knowledge', docs: 'Offline documentation', app: 'IKEMaker' };
const plural = (count, one, many = one + 's') => `${count} ${count === 1 ? one : many}`;
const settled = async work => { try { return await work(); } catch (error) { return { status: 'failed', error: error?.message || String(error) }; } };

// One place that starts the three existing updaters and reports each result on its own. It holds no updater of its own.
function createUpdateCenter({ vscode, context, coding, docs, app }) {
  const running = new Map(), results = {}, checked = new Set();
  let panel, message = '', all = false;

  const push = () => { if (panel) void Promise.resolve(panel.webview.postMessage({ type: 'updateCenterState', state: state() })).catch(() => {}); };

  function run(item, action, options = {}) {
    if (running.has(item)) return running.get(item).done;
    const signal = { cancelled: false }, job = { action, signal, saving: false };
    const saving = () => { job.saving = true; push(); };
    const work = {
      coding: { check: () => coding.checkCoding({ signal }), update: () => coding.updateCoding({ signal, saving }) },
      docs: { check: () => docs.check({ signal }), update: () => docs.update({ confirm: !automaticDocs(), open: false, notify: false, signal, saving, ...options }) },
      app: { check: () => app.look(), update: () => app.check(true).then(() => app.last) }
    }[item][action];
    job.done = settled(work).then(result => {
      running.delete(item);
      results[item] = { ...result, action };
      if (result?.status !== 'cancelled') checked.add(item);
      push();
      return results[item];
    });
    running.set(item, job);
    push();
    return job.done;
  }

  const setting = (section, name, fallback) => vscode.workspace.getConfiguration(section).get(name, fallback) === true;
  const docsAllowed = () => setting('ikemenZss.docs', 'offlineUpdatesEnabled', true);
  const automaticDocs = () => docsAllowed() && setting('ikemenZss.docs', 'autoUpdateOffline', false);

  function applicable() {
    const code = coding.codingState(), library = docs.state();
    return [code.pendingCount || code.unread.length ? 'coding' : '', library.enabled && library.changed.length ? 'docs' : '', app.last?.status === 'available' ? 'app' : ''].filter(Boolean);
  }

  async function together(name, work) {
    if (all) return undefined;
    all = true; message = name; push();
    try { return await work(); } finally { all = false; push(); }
  }
  const report = done => Object.freeze(Object.entries(done).map(([item, value]) => Object.freeze({ item, ...value })));

  const checkAll = () => together('Checking all three…', async () => {
    const items = ['coding', 'docs', 'app'], values = await Promise.all(items.map(item => run(item, 'check')));
    const failed = items.filter((item, at) => values[at]?.status === 'failed');
    message = failed.length ? `Finished. Not checked: ${failed.map(item => NAMES[item]).join(', ')}.` : 'Finished checking.';
    return report(Object.fromEntries(items.map((item, at) => [item, values[at]])));
  });

  // Each item keeps its own review and result. One that fails or is cancelled does not stop the next.
  const updateAll = () => together('Updating…', async () => {
    const done = {};
    for (const item of applicable()) done[item] = await run(item, 'update');
    const words = { updated: 'updated', installed: 'installed', saved: 'saved as a separate build', partial: 'partly updated', failed: 'failed', cancelled: 'cancelled', current: 'already up to date', available: 'not installed' };
    message = Object.keys(done).length ? Object.entries(done).map(([item, value]) => `${NAMES[item]}: ${words[value?.status] || 'finished'}`).join('. ') + '.' : 'Nothing was ready to update.';
    return report(done);
  });

  function cancel(item) {
    const job = running.get(item);
    if (!job || job.saving || item === 'app') return false;
    job.signal.cancelled = true; message = `Stopping ${NAMES[item].toLowerCase()}…`; push();
    return true;
  }

  function look(item, chip, tone) {
    const job = running.get(item), result = results[item];
    if (job) return [job.signal.cancelled ? 'Stopping…' : job.saving ? 'Saving…' : job.action === 'check' ? 'Checking…' : 'Updating…', 'ready'];
    if (result?.status === 'failed') return [result.action === 'check' ? 'Check failed' : 'Update failed', 'warn'];
    return [chip, tone];
  }
  function actions(item, label, blocked) {
    const job = running.get(item), busy = Boolean(job) || all, reason = 'A check or update is running.';
    return [
      { label: 'Check', action: 'check', disabled: busy, reason },
      { label, action: 'update', main: true, disabled: busy || Boolean(blocked), reason: busy ? reason : blocked },
      ...job && item !== 'app' ? [{ label: 'Cancel', action: 'cancel', disabled: job.saving || job.signal.cancelled, reason: 'The new data is being saved.' }] : []
    ];
  }
  const sourceRows = sources => sources.map(source => ({ text: source.label, bad: Boolean(source.error), date: source.lastGood, note: source.error ? 'Last attempt failed: ' + source.error : '' }));

  function codingCard() {
    const data = coding.codingState(), changes = data.pending, count = data.pendingCount, stale = [...data.sources, ...data.builds].filter(source => source.error);
    const [chip, tone] = look('coding', count ? plural(count, 'change') + ' ready' : !data.lastCheck ? 'Not checked yet' : data.unread.length ? 'Update ready' : stale.length ? 'Some sources old' : 'Up to date', count || !data.lastCheck || data.unread.length ? 'ready' : stale.length ? 'warn' : 'good');
    const rows = value => [
      ...value.controllers.map(name => ({ text: `New controller: ${name}` })), ...value.triggers.map(name => ({ text: `New trigger: ${name}` })),
      ...value.parameters.map(name => ({ text: `New parameters in ${name}` })), ...value.updated.map(name => ({ text: `Details updated: ${name}` }))];
    const shown = changes || data.lastChanges, details = [];
    if (shown) details.push({ id: 'changes', title: changes ? 'Ready to add' : `Last changes (${new Date(data.lastChanges.at).toLocaleDateString()})`, rows: rows(shown) });
    details.push({ id: 'sources', title: 'Sources', rows: [...sourceRows(data.sources), ...data.builds.map(build => ({ text: `Exact source of ${build.label}`, bad: !build.read, note: build.read ? 'Read' : build.error || 'Not read yet' }))] });
    const notes = [];
    if (data.unread.length) notes.push(`Names found online are not offered for ${data.unread.join(', ')} until you update coding knowledge.`);
    const waiting = data.support.filter(row => row.state !== 'supported').length;
    if (waiting) notes.push(`${plural(waiting, 'item')} not fully supported by IKEMaker yet. See New & Pending Support below.`);
    if (results.coding?.error) notes.push(results.coding.error);
    return { id: 'coding', title: NAMES.coding, chip, tone, about: 'Suggestions, hover help, and the controller and trigger lists in the editors, Text Viewer and MoveLab. New syntax and error checks come with IKEMaker itself.',
      summary: `${data.controllers} controllers and ${data.triggers} triggers`, facts: [['Last checked', data.lastCheck, true], ['Last updated', data.lastUpdate, true]], notes, details,
      actions: [...actions('coding', 'Update coding knowledge'), { label: 'Show report', action: 'report' }] };
  }
  function docsCard() {
    const data = docs.state(), saved = data.sources.filter(source => source.saved).length, stale = data.sources.filter(source => source.error), names = new Map(data.sources.map(source => [source.id, source.label]));
    const [chip, tone] = look('docs', data.changed.length ? plural(data.changed.length, 'page') + ' ready' : !data.lastCheck ? 'Not checked yet' : stale.length ? 'Some pages old' : 'Up to date', data.changed.length || !data.lastCheck ? 'ready' : stale.length ? 'warn' : 'good');
    const pages = data.changed.length ? data.changed : data.lastChanges?.pages || [], details = [];
    if (pages.length) details.push({ id: 'changes', title: data.changed.length ? 'New or changed online' : `Last changes (${new Date(data.lastChanges.at).toLocaleDateString()})`, rows: pages.map(id => ({ text: names.get(id) || id })) });
    details.push({ id: 'sources', title: 'Sources', rows: sourceRows(data.sources) });
    return { id: 'docs', title: NAMES.docs, chip, tone, about: 'Current IKEMEN wiki and IKEMEN 1.0 reference pages, saved on this computer. The library built into IKEMaker is always available.',
      summary: saved ? `${saved} of ${plural(data.sources.length, 'page')} saved` : 'Built-in library only', facts: [['Last checked', data.lastCheck, true], ['Last updated', data.lastUpdate, true]],
      notes: [data.enabled ? '' : 'Offline documentation updates are turned off in Settings.', results.docs?.error, results.docs?.codingError && `The coding suggestions were not updated: ${results.docs.codingError}`].filter(Boolean), details,
      actions: [...actions('docs', 'Update documentation', data.enabled ? '' : 'Offline documentation updates are turned off in Settings.'), { label: 'Open library', action: 'openDocs' }] };
  }
  function appCard() {
    const data = app.last || {}, install = installSettings(vscode), version = context.extension?.packageJSON?.version || '';
    const [chip, tone] = look('app', { available: `${data.available} available`, current: 'Up to date', installed: 'Reload to finish', saved: 'Saved separately', failed: 'Check failed', unavailable: 'No update address' }[data.status] || 'Not checked yet', { current: 'good', failed: 'warn', unavailable: 'warn' }[data.status] || 'ready');
    const method = INSTALL_MODES.find(mode => mode.id === install.mode)?.label || INSTALL_MODES[0].label;
    return { id: 'app', title: NAMES.app, chip, tone, about: 'New features, syntax support and error checks. You review each update before it is installed, unless you turned on automatic updates.',
      summary: `Version ${version}${data.status === 'available' ? `, ${data.available} is available` : ''}`, facts: [['Last checked', app.lastCheck(), true], ['Channel', data.channel || vscode.workspace.getConfiguration('ikemenZss.extensionUpdates').get('channel', 'beta')], ['Update method', install.allowed ? method : 'Downloads are off']],
      notes: [data.status === 'installed' ? 'The new version starts after you reload VS Code. Nothing reloads by itself.' : '', data.error || data.reason].filter(Boolean),
      details: [...data.notes?.length ? [{ id: 'changes', title: `What’s new in ${data.available}`, rows: data.notes.map(text => ({ text })) }] : [], { id: 'sources', title: 'Sources', rows: [{ text: vscode.workspace.getConfiguration('ikemenZss.extensionUpdates').get('feedUrl', '') || 'No update address is set', bad: data.status === 'failed' }] }],
      actions: [...actions('app', data.status === 'available' ? 'Review update…' : 'Check and review…'), { label: 'Restore previous…', action: 'restore' }] };
  }
  function state() {
    const targets = coding.codingState().builds;
    return { target: targets.length ? `Your engine ${targets.length === 1 ? 'build' : 'builds'}: ${targets.map(item => item.label).join(', ')}` : 'No engine build is selected.', busy: all || running.size > 0, applicable: applicable().length, message,
      items: [codingCard(), docsCard(), appCard()], support: coding.codingState().support,
      settings: { frequency: configuredFrequency(vscode), autoCoding: setting('ikemenZss.updates', 'autoUpdateCoding', true), autoDocs: automaticDocs(), docsAllowed: docsAllowed(), autoApp: installSettings(vscode).automatic } };
  }

  const execute = (command, ...args) => vscode.commands.executeCommand(command, ...args);
  async function act(data) {
    const { action, item, value } = data;
    if (action === 'ready') return push();
    if (action === 'checkAll') return checkAll();
    if (action === 'updateAll') return updateAll();
    if (action === 'check' || action === 'update') return Object.hasOwn(NAMES, item) && !all ? run(item, action) : undefined;
    if (action === 'cancel') return cancel(item);
    if (action === 'report') return execute('zss.updates.showLastReport');
    if (action === 'openDocs') return execute('ikemen.docs.openOffline');
    if (action === 'restore') return execute('ikemen.extensionUpdates.restoreBackup');
    if (action === 'supportCopy' || action === 'supportSource') {
      message = typeof item === 'string' ? await settled(() => coding.supportAction(action === 'supportCopy' ? 'copy' : 'source', item)).then(value => typeof value === 'string' ? value : value.error) : message;
      return push();
    }
    if (action === 'settings') await configureUpdates(vscode);
    if (action === 'autoApp') await configureAutoUpdate(vscode);
    const frequency = action === 'frequency' && FREQUENCIES.find(entry => entry.id === value);
    if (frequency) await applyFrequency(vscode, frequency);
    const target = vscode.ConfigurationTarget.Global;
    if (action === 'autoCoding' && typeof value === 'boolean') await vscode.workspace.getConfiguration('ikemenZss.updates').update('autoUpdateCoding', value, target);
    if (action === 'autoDocs' && typeof value === 'boolean') await vscode.workspace.getConfiguration('ikemenZss.docs').update('autoUpdateOffline', value, target);
    push();
  }

  function open() {
    if (panel) { panel.reveal(); push(); return panel; }
    const own = panel = require('./viewer_group').trackViewerPanel(vscode.window.createWebviewPanel('ikemenUpdateCenter', 'Update Center', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }));
    const help = require('./help_workspace'), shared = require('./shared_workspace_header'), universal = require('./universal_toolbar_webview'), surfaceId = 'updates.center';
    const handlers = { close: () => own.dispose(), help: () => execute('ikemen.help.open') };
    for (const [slot, command] of Object.entries(help.HELP_TOOLBAR_COMMANDS)) handlers[slot] = () => execute(command);
    const dispatcher = universal.createUniversalToolbarDispatcher({ handlersBySurface: { [surfaceId]: handlers }, getToolbar: () => ({ ...help.helpToolbarModel(), surfaceId }) });
    shared.attachObserver(own, surfaceId);
    own.webview.onDidReceiveMessage(async data => {
      if (panel !== own) return undefined;
      if (data?.type === 'updateCenter') return act(data);
      if (data?.type === universal.MESSAGE_TYPE && Object.hasOwn(handlers, data.slotId)) { try { return await dispatcher.dispatch(surfaceId, data); } catch { return false; } }
      if (shared.isSharedMessage(data)) return shared.handle(data, { panel: own, filename: '', disposed: false }, 'help');
      return require('./launch_controls').handleLaunchMessage(data, undefined, 'help', own);
    });
    own.onDidDispose(() => { if (panel === own) panel = undefined; });
    own.webview.html = require('./webview_policy').protect(require('./update_center_page').html(shared.html('help', help.helpToolbarModel()), FREQUENCIES), own.webview.cspSource);
    return own;
  }

  // Runs only when the person chose automatic documentation updates, on the shared frequency.
  async function automatic() {
    const config = vscode.workspace.getConfiguration('ikemenZss.updates'), library = docs.state();
    if (config.get('enabled', true) !== true || !automaticDocs()) return undefined;
    const last = Date.parse(library.lastCheck || library.lastUpdate || 0) || 0;
    if (Date.now() - last < Math.max(1, config.get('intervalDays', 7)) * 86400000) return undefined;
    return run('docs', 'update', { confirm: false });
  }
  coding.onDidChange(push);
  context.subscriptions.push(require('./engine_capability_events').onDidChangeEngineCapabilities(push));
  return Object.freeze({ open, state, run, cancel, checkAll, updateAll, applicable, automatic });
}

function registerUpdateCenter(vscode, context, services) {
  const center = createUpdateCenter({ vscode, context, ...services });
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.updates.openCenter', () => { center.open(); }),
    vscode.commands.registerCommand('ikemen.updates.checkAll', () => { center.open(); return center.checkAll(); }),
    vscode.commands.registerCommand('ikemen.updates.configureFrequency', () => configureUpdates(vscode))
  );
  const timer = setTimeout(() => { void center.automatic(); }, 20000);
  context.subscriptions.push({ dispose: () => clearTimeout(timer) });
  return Object.freeze({ ...center, configure: () => configureUpdates(vscode) });
}

module.exports = { FREQUENCIES, INSTALL_MODES, configuredFrequency, installSettings, applyFrequency, configureFrequency, configureInstallPermission, configureAutoUpdate, configureInstallMode, configureUpdates, createUpdateCenter, registerUpdateCenter };
