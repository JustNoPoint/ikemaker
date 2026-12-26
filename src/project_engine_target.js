'use strict';

const fs = require('node:fs');
const path = require('node:path');
const engine = require('./engine_registry_model');
const catalogAccess = require('./engine_catalog_access');
const projectContext = require('./project_context_ui');
const projectRegistry = require('./project_registry');
const { contextFor, matchedProject, within } = require('./project_context_model');
const { gameRoot } = require('./character_context');
const { INSTALLED_ENGINE_KEY } = require('./engine_runtime');
const { hash } = require('./mutation_safety');
const { notifyEngineCapabilitiesChanged } = require('./engine_capability_events');
const { onDidChangeProjectRegistry, notifyProjectRegistryChanged } = require('./project_registry_events');

const COMMAND = 'ikemen.engineTarget.choose';
const LABELS = { stable: 'IKEMEN GO 1.0 (Stable)', nightly: 'IKEMEN GO Nightly' };

function pinned(project) {
  return typeof project?.engineTarget?.buildId === 'string' && Boolean(project.engineTarget.buildId.trim());
}

function samePath(left, right) {
  const key = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
  return key(left) === key(right);
}

function localFolders(vscode) {
  return (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file');
}

function resolveRoot(folder, uri) {
  // A nested game is separate from its parent workspace or game registry.
  const focused = uri?.fsPath;
  const nested = focused && gameRoot(focused);
  if (nested && within(nested, folder.uri.fsPath)) return nested;
  return fs.realpathSync(folder.uri.fsPath);
}

function catalogState(context) {
  return {
    catalog: catalogAccess.readEngineCatalog(context),
    installed: engine.normalizeInstalledRegistry(context.globalState.get(INSTALLED_ENGINE_KEY, {}))
  };
}

function targetChoices(state, channel) {
  const { catalog, installed } = state;
  return catalog.builds.flatMap(build => {
    if (channel === 'stable' && (build.id !== engine.STABLE_BUILD_ID || build.commit !== engine.STABLE_TARGET.commit)) return [];
    if (channel === 'nightly' && (build.channel !== 'nightly' || !/^[a-f0-9]{40}$/.test(build.commit))) return [];
    const locals = installed.builds.filter(item => item.buildId === build.id);
    const candidates = locals.length ? locals : build.id === engine.STABLE_BUILD_ID ? [null] : [];
    return candidates.map(local => {
      const choice = catalogAccess.buildChoice(build);
      return {
        ...choice,
        description: choice.description + (local ? ` · ${local.identityStatus}` : ' · unbound compatibility target'),
        detail: local?.executable || 'Uses the existing Stable launch resolution.',
        target: engine.targetFromBuild(build, local)
      };
    });
  });
}

function reviewedTarget(project, target, state, allowUserAsserted) {
  return engine.adoptionReview(project, target, state.catalog, state.installed, { allowUserAsserted });
}

// A notification stays open until it is dismissed, which can be never. Nothing may wait for it.
function tell(vscode, kind, message) {
  Promise.resolve(vscode.window[kind](message)).catch(() => {});
}

async function pickTarget(vscode, context, location, initial, token) {
  const { root, loaded, project } = location;
  const projectLabel = `${project.name} (${project.id})`;
  const channelChoices = [
    { label: LABELS.stable, description: 'Compatibility target for IKEMEN GO 1.0.0', value: 'stable' },
    { label: LABELS.nightly, description: 'Compatibility depends on the exact registered build', value: 'nightly' }
  ];
  if (!initial) channelChoices.push({ label: 'All registered builds…', description: 'Includes custom targets and exact patches', value: 'all' });
  const choose = await vscode.window.showQuickPick(channelChoices, {
    title: `Engine target for ${projectLabel}`,
    placeHolder: root,
    ignoreFocusOut: true
  }, token);
  if (!choose) return null;
  const state = catalogState(context);
  const choices = targetChoices(state, choose.value);
  if (choose.value === 'nightly' || choose.value === 'all') {
    choices.push({ label: 'Open Engine Targets…', description: 'Register an existing local build in Project & Team Manager', register: true });
  }
  if (!choices.length) {
    tell(vscode, 'showWarningMessage', 'The validated Stable IKEMEN GO 1.0 target is unavailable.');
    return null;
  }
  const title = `${LABELS[choose.value] || 'Registered engine builds'} for ${projectLabel}`;
  const selected = choices.length === 1 && choices[0].target ? choices[0] : await vscode.window.showQuickPick(choices, {
    title,
    placeHolder: choose.value === 'nightly' && choices.length === 1 ? 'No exact Nightly is registered. Open Engine Targets to register a local build.' : root,
    matchOnDescription: true,
    matchOnDetail: true,
    ignoreFocusOut: true
  }, token);
  if (!selected) return null;
  if (selected.register) {
    void Promise.resolve(vscode.commands.executeCommand('ikemen.engineRegistry.open', vscode.Uri.file(root))).catch(() => {});
    return null;
  }
  return selected;
}

async function reviewChoice(vscode, context, location, initial, { buildId = '', token } = {}) {
  const { root, loaded, project } = location;
  const projectLabel = `${project.name} (${project.id})`;
  const state = catalogState(context);
  const named = buildId && targetChoices(state, 'all').find(choice => choice.target.buildId === buildId);
  if (buildId && !named) {
    tell(vscode, 'showWarningMessage', 'That engine build is not registered on this computer. Register it in Engine Targets first.');
    return null;
  }
  const selected = named || await pickTarget(vscode, context, location, initial, token);
  if (!selected) return null;
  let allowUserAsserted = false;
  let review = reviewedTarget(project, selected.target, state, allowUserAsserted);
  if (review.blockers.length === 1 && review.installed?.identityStatus === 'user-asserted' && /user-asserted/.test(review.blockers[0])) {
    const approval = await vscode.window.showWarningMessage('This installed executable has a pinned hash but lacks authenticated artifact evidence.', {
      modal: true,
      detail: `Project: ${projectLabel}\nExecutable: ${review.installed.executable}`
    }, 'Use User-Asserted Build');
    if (approval !== 'Use User-Asserted Build') return null;
    allowUserAsserted = true;
    review = reviewedTarget(project, selected.target, state, allowUserAsserted);
  }
  if (review.blockers.length) {
    tell(vscode, 'showWarningMessage', `Cannot assign this engine target: ${review.blockers.join(' ')}`);
    return null;
  }
  const target = review.newTarget;
  const current = pinned(project) ? `${review.oldTarget.version} · ${review.oldTarget.channel} · ${review.oldTarget.commit || 'commit unknown'}` : 'Unassigned';
  const action = loaded.exists ? 'Save Engine Target' : 'Create Profile & Save Engine Target';
  const approval = await vscode.window.showWarningMessage(`Use ${target.version} · ${target.channel} for ${projectLabel}?`, {
    modal: true,
    detail: [
      `Project folder: ${root}`,
      `Registry: ${loaded.filename}`,
      `Current target: ${current}`,
      `Target commit: ${target.commit || 'unknown'}`,
      review.installed ? `Executable: ${review.installed.executable}\nIdentity: ${review.installed.identityStatus}` : 'Executable: unbound Stable compatibility target',
      loaded.exists && !location.newProject ? 'This records the project engine target.' : 'This creates a project profile and records its engine target.',
      'Engine binaries and project assets stay in place.'
    ].join('\n')
  }, action);
  if (approval !== action) return null;
  return { review, allowUserAsserted };
}

function writeApproved(vscode, context, location, approved) {
  const { root, loaded, project, newProject } = location;
  if (!vscode.workspace.isTrusted) throw Error('Trust the project workspace before saving its engine target.');
  if (location.folder && !localFolders(vscode).some(folder => samePath(folder.uri.fsPath, location.folder))) throw Error('The project workspace closed during review.');
  const fresh = projectContext.readRegistry(root);
  if (!samePath(fresh.filename, loaded.filename) || fresh.exists !== loaded.exists || fresh.sourceHash !== loaded.sourceHash)
    throw Error('The project registry changed during review. Choose the engine target again.');
  // Refuse redirected metadata and native unsaved edits before using the shared writer.
  for (const entry of [path.dirname(loaded.filename), loaded.filename]) {
    if (fs.existsSync(entry) && !samePath(entry, fs.realpathSync(entry))) throw Error('The registry path is redirected. Choose its actual workspace folder.');
  }
  if (vscode.workspace.textDocuments?.some(doc => doc.isDirty && doc.uri.scheme === 'file' && samePath(doc.uri.fsPath, loaded.filename)))
    throw Error('Save or revert the open project registry before assigning an engine target.');
  const state = catalogState(context);
  const review = reviewedTarget(project, approved.review.newTarget, state, approved.allowUserAsserted);
  if (review.blockers.length || JSON.stringify(review.newTarget) !== JSON.stringify(approved.review.newTarget) ||
      review.installed?.executable !== approved.review.installed?.executable)
    throw Error('The installed engine or catalog changed during review. Choose the engine target again.');
  if (review.installed && hash(fs.readFileSync(review.installed.executable)) !== review.installed.executableSha256)
    throw Error('The installed executable no longer matches its registered hash.');
  const adopted = engine.adoptProject(project, review, {
    catalogRevision: state.catalog.catalogRevision,
    verificationSummary: review.installed ? 'Registered executable hash checked. Gameplay and rollback require project evidence.' : 'Unbound Stable compatibility target. Executable identity was not verified.'
  });
  if (!pinned(project)) adopted.engineAdoptionHistory.at(-1).previousTarget = null;
  // Preserve unrelated registry fields and project pins. Normalize only the
  // selected target and its history through the established adoption model.
  const raw = fresh.exists ? fresh.raw : projectRegistry.createStarter();
  const sourceProjects = Array.isArray(raw.projects) ? raw.projects : (raw.projects = []);
  // The exact game root precedes broad shared defaults on an equal path.
  if (newProject) sourceProjects.unshift(adopted);
  else {
    const source = sourceProjects.find(row => String(row.id || '').trim().toLowerCase() === project.id);
    if (!source) throw Error('The reviewed project is no longer in its registry.');
    source.engineTarget = adopted.engineTarget;
    source.engineAdoptionHistory = adopted.engineAdoptionHistory;
  }
  raw.registryVersion = (Number(raw.registryVersion) || 1) + 1;
  projectContext.writeRegistry(loaded.filename, raw, 'adopt-project-engine-target', loaded.sourceHash || hash(Buffer.alloc(0)));
}

function readLocation(root) {
  const loaded = projectContext.readRegistry(root);
  if (loaded.exists && (loaded.migrationNeeded || loaded.issues.some(item => item.level === 'error'))) return { root, loaded, needsReview: true };
  return { root, loaded };
}

function profileForSource(filename, root, registry, projects) {
  const registryRoot = registry.__root || root;
  const lengths = projects.filter(project => project.id !== 'universal').map(project => matchedProject(filename, registryRoot, { projects: [project] })?.length || 0);
  const longest = Math.max(0, ...lengths);
  // A broad shared root can contain multiple configured profiles. Their
  // stable IDs need explicit selection when the source matches them equally.
  if (longest && lengths.filter(length => length === longest).length > 1) return null;
  const inferred = contextFor(filename, root, registry).project;
  return projects.find(project => project.id === inferred?.id);
}

function initialProject(root, registryFile) {
  const name = path.basename(root) || root;
  const id = name.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  const registryRoot = path.dirname(path.dirname(registryFile));
  const relative = path.relative(registryRoot, root).replace(/\\/g, '/') || '.';
  return projectRegistry.normalizeProject({ id: !id || id === 'universal' ? 'game' : id, name, roots: [relative] });
}

// For Home: the project of the open folder and its chosen engine, without asking anything.
function describe(vscode) {
  const folders = localFolders(vscode), uri = projectContext.activeUri();
  const owner = uri?.scheme === 'file' && vscode.workspace.getWorkspaceFolder(uri);
  const folder = owner && owner.uri.scheme === 'file' ? owner : folders.length === 1 ? folders[0] : null;
  if (!folder) return { project: '', target: '', several: folders.length > 1 };
  const owned = uri?.scheme === 'file' && within(uri.fsPath, folder.uri.fsPath) ? uri : null;
  const { root, loaded, needsReview } = readLocation(resolveRoot(folder, owned)), name = path.basename(root);
  if (needsReview) return { project: name, target: 'Project registry needs review' };
  const projects = loaded.exists ? loaded.registry.projects : [], selectable = projects.filter(item => item.id !== 'universal' || pinned(item));
  const project = (owned && loaded.exists && profileForSource(owned.fsPath, root, loaded.registry, projects)) || (!owned && selectable.length === 1 ? selectable[0] : null);
  if (!project) return { project: name, target: '' };
  const target = project.engineTarget, channel = String(target?.channel || '');
  return { project: project.name || name, target: pinned(project) ? (channel ? channel[0].toUpperCase() + channel.slice(1) : 'Build ' + target.version) + (target.commit ? ' · ' + target.commit.slice(0, 7) : '') : '' };
}

// The build shown in the headers: the one saved for the project that owns this file, and the builds that can be chosen.
function selectorState(vscode, context, source) {
  const other = { value: 'choose', label: 'Choose…' }, none = detail => ({ value: '', available: false, detail, choices: [{ value: '', label: 'No project' }] });
  if (!vscode.workspace.isTrusted) return none('Trust this workspace to choose an engine build.');
  try {
    const folders = localFolders(vscode), uri = source ? vscode.Uri.file(source) : null;
    const owner = uri && vscode.workspace.getWorkspaceFolder(uri), folder = uri ? owner?.uri.scheme === 'file' && owner : folders.length === 1 && folders[0];
    if (!folder) {
      if (uri || !folders.length) return none('Open the project folder of this file to choose its engine build.');
      return { value: '', available: true, detail: 'Several folders are open. Choose one to set its engine build.', choices: [{ value: '', label: 'Several projects' }, other] };
    }
    const { root, loaded, needsReview } = readLocation(resolveRoot(folder, uri));
    if (needsReview) return none(`Review the project registry first: ${loaded.filename}`);
    const projects = loaded.exists ? loaded.registry.projects : [], selectable = projects.filter(item => item.id !== 'universal' || pinned(item));
    const project = uri ? loaded.exists && profileForSource(uri.fsPath, root, loaded.registry, projects) : selectable.length === 1 && selectable[0];
    if (!project && selectable.length) return { value: '', available: true, detail: 'More than one project uses this folder. Choose one to set its engine build.', choices: [{ value: '', label: 'Several projects' }, other] };
    const name = project?.name || path.basename(root), target = pinned(project) ? project.engineTarget : null;
    const label = row => row.channel === 'stable' ? `Stable ${row.version}` : row.channel === 'nightly' ? `Nightly ${String(row.commit || '').slice(0, 7)}` : `${row.version}`;
    const seen = new Set(), choices = [];
    for (const choice of targetChoices(catalogState(context), 'all')) {
      if (seen.has(choice.target.buildId)) continue;
      seen.add(choice.target.buildId);
      choices.push({ value: choice.target.buildId, label: label(choice.target), detail: choice.detail });
    }
    if (target && !seen.has(target.buildId)) choices.unshift({ value: target.buildId, label: label(target), detail: 'This build is not registered on this computer.' });
    if (!target) choices.unshift({ value: '', label: 'Stable (not chosen)', detail: 'No build is saved for this project, so Stable rules apply.' });
    return { value: target?.buildId || '', available: true, detail: `IKEMEN build of ${name}. It applies to every page of this project.`, choices: [...choices, { value: 'choose', label: 'Other builds…' }] };
  } catch (error) { return none(`The project registry could not be read: ${error.message}`); }
}

function register(vscode, context) {
  let pending, closePicker;
  const startupOffered = new Set();
  const explain = message => { tell(vscode, 'showInformationMessage', message); return false; };
  async function run(options) {
    const { automatic = false, uri: explicitUri, manager, buildId, token } = options;
    if (!vscode.workspace.isTrusted) {
      return automatic ? false : explain('Trust a local project workspace to save its engine target.');
    }
    const folders = localFolders(vscode);
    const focusedUri = vscode.window.activeTextEditor?.document?.uri;
    const uri = explicitUri?.scheme === 'file' ? explicitUri : (folders.length > 1 ? focusedUri : projectContext.activeUri());
    let location;
    if (manager) {
      location = readLocation(manager.root);
      if (!samePath(location.loaded.filename, manager.filename) || (location.loaded.sourceHash || undefined) !== manager.hash)
        throw Error('Refresh Project & Team Manager before changing its engine target.');
    } else {
      if (!folders.length) {
        return automatic ? false : explain('Open a local IKEMEN project folder before choosing its engine target.');
      }
      let folder = uri?.scheme === 'file' && vscode.workspace.getWorkspaceFolder(uri);
      if (!folder || folder.uri.scheme !== 'file') {
        if (folders.length === 1 && !explicitUri) [folder] = folders;
        else if (!automatic && !explicitUri) {
          const pick = await vscode.window.showQuickPick(folders.map(item => ({ label: item.name, description: item.uri.fsPath, folder: item })), { title: 'Select an IKEMEN project folder' }, token);
          folder = pick?.folder;
        } else return automatic ? false : explain('This file is outside the open project folders. Open its project folder to choose an engine target.');
      }
      if (!folder) return false;
      const ownedUri = uri?.scheme === 'file' && within(uri.fsPath, folder.uri.fsPath) ? uri : null;
      const root = resolveRoot(folder, ownedUri);
      location = { ...readLocation(root), folder: folder.uri.fsPath, uri: ownedUri };
      // Activation also occurs in unrelated VS Code workspaces. Only offer
      // onboarding for an IKEMEN folder, registry, or a project-owned asset.
      if (automatic && !location.loaded.exists && !gameRoot(root) &&
        !fs.existsSync(path.join(root, 'chars')) &&
        !/\.(air|sff|snd|zss|cns)$/i.test(ownedUri?.fsPath || '')) return false;
    }
    if (location.needsReview) {
      if (!automatic) tell(vscode, 'showWarningMessage', `Review the existing project registry before choosing an engine target: ${location.loaded.filename}`);
      return false;
    }
    const { loaded, root } = location;
    const projects = loaded.exists ? loaded.registry.projects : [];
    const selectable = projects.filter(item => item.id !== 'universal' || pinned(item));
    let project = manager ? loaded.registry.projects.find(item => item.id === manager.projectId) : null;
    if (!manager && location.uri && loaded.exists) {
      project = profileForSource(location.uri.fsPath, root, loaded.registry, projects);
    }
    // An explicit viewer source can belong to a different profile than the
    // first game in the registry. Without exact ownership, require selection.
    if (!manager && !project && !location.uri && selectable.length === 1) [project] = selectable;
    if (!manager && !project && !automatic && selectable.length) {
      const pick = await vscode.window.showQuickPick(selectable.map(item => ({
        label: item.name, description: item.id, detail: (item.roots || []).join(', '), project: item
      })), { title: 'Choose the project whose engine target should change', placeHolder: loaded.filename }, token);
      if (!pick) return false;
      project = pick.project;
    }
    if ((manager || selectable.length) && !project) return automatic ? false : explain('That project is no longer in the project registry.');
    if (automatic && pinned(project)) return false;
    const newProject = !project;
    project ||= initialProject(root, loaded.filename);
    const startupKey = `${loaded.filename}\0${project.id}`;
    if (automatic) {
      if (startupOffered.has(startupKey)) return false;
      startupOffered.add(startupKey);
    }
    const resolved = { ...location, project, newProject };
    const approved = await reviewChoice(vscode, context, resolved, !pinned(project), { buildId, token });
    if (!approved) return false;
    writeApproved(vscode, context, resolved, approved);
    // Everything that asked for the build of this project asks again: checks, suggestions, open Viewers and headers.
    notifyEngineCapabilitiesChanged('project-engine-target');
    tell(vscode, 'showInformationMessage', `Saved ${approved.review.newTarget.version} · ${approved.review.newTarget.channel} for ${project.name}.`);
    return true;
  }
  function start(options) {
    // The offer at startup waits for nobody. A request replaces an open list; a review that is on screen is finished first.
    if (pending && options.automatic) return Promise.resolve(false);
    closePicker?.cancel();
    const cancel = typeof vscode.CancellationTokenSource === 'function' ? new vscode.CancellationTokenSource() : null;
    closePicker = cancel;
    const work = (pending || Promise.resolve()).then(() => cancel?.token.isCancellationRequested ? false : run({ ...options, token: cancel?.token })).catch(error => {
      tell(vscode, 'showWarningMessage', `Project engine target: ${error.message}`);
      return false;
    }).finally(() => { if (pending === work) pending = null; if (closePicker === cancel) closePicker = null; cancel?.dispose(); });
    pending = work;
    return work;
  }
  const selectProject = manager => start({ manager });
  context.subscriptions.push(vscode.commands.registerCommand(COMMAND, (uri, options) => start({ uri, buildId: typeof options?.buildId === 'string' ? options.buildId : '' })));
  // The registry can also change on disk, for example from another window.
  const watcher = vscode.workspace.createFileSystemWatcher?.('**/.ikemen/project-registry.json');
  if (watcher) {
    const targets = new Map(), read = filename => { try { return JSON.stringify((JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '')).projects || []).map(row => [row.id, row.roots, row.engineTarget])); } catch (_) { return ''; } };
    const changed = (filename, own) => {
      const now = read(filename), before = targets.get(filename);
      targets.set(filename, now);
      if (own || now === before) return;
      notifyProjectRegistryChanged(filename, 'changed-on-disk');
      notifyEngineCapabilitiesChanged('project-engine-target');
    };
    context.subscriptions.push(watcher, onDidChangeProjectRegistry(event => { if (event.reason !== 'changed-on-disk') changed(event.filename, true); }));
    for (const name of ['onDidCreate', 'onDidChange', 'onDidDelete']) watcher[name]?.(uri => changed(path.resolve(uri.fsPath), false));
  }
  require('./engine_selector').register(vscode, context);
  const onboard = () => start({ automatic: true });
  for (const subscription of [vscode.workspace.onDidChangeWorkspaceFolders?.(onboard), vscode.workspace.onDidGrantWorkspaceTrust?.(onboard)]) {
    if (subscription) context.subscriptions.push(subscription);
  }
  return { onboard, selectProject };
}

module.exports = { COMMAND, pinned, describe, selectorState, register };
