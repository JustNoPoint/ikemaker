'use strict';
const path=require('path');
const mapping=require('../data/workspace-setup-map.json');
const KEY='ikemaker.workspaceSetup.v1',DEFAULT_KEY='ikemaker.workspaceSetup.default.v2',SCOPES=['full-game','character','stage','screenpack','storyboard'],COLLABORATION=['solo','team'];
const FOCUS_NAMES={'full-game':'Full Game',character:'Character',stage:'Stage',screenpack:'Screenpack',storyboard:'Storyboard'};
const clone=value=>JSON.parse(JSON.stringify(value));
function normalize(value={}){value=value||{};const configured=value.configured===true;let focuses=Array.isArray(value.focuses)?value.focuses.filter(scope=>SCOPES.includes(scope)):null;if(!focuses){const legacy=String(value.scope||'full-game');focuses=legacy==='ui'?['screenpack','storyboard']:legacy==='full-game'?[...SCOPES]:SCOPES.includes(legacy)?[legacy]:[...SCOPES]}return{configured,focuses:[...new Set(focuses)],collaboration:COLLABORATION.includes(value.collaboration)?value.collaboration:'solo',pins:[...new Set((value.pins||[]).map(String).filter(Boolean))]};}
function classify(command){if(mapping.sharedCommands.includes(command)||mapping.sharedPrefixes?.some(prefix=>command.startsWith(prefix))||String(command).startsWith('ikemen.workspaceSetup.'))return'shared';for(const rule of mapping.scopeRules)if(rule.prefixes.some(prefix=>command.startsWith(prefix)))return rule.scope;return'full-game';}
class WorkspaceSetups{
 constructor(storage){this.storage=storage;this.entries=clone(storage?.get(KEY,{}))||{};this.writing=Promise.resolve();}
 read(projectId,defaultProfile){const id=String(projectId||'').toLowerCase();return normalize(Object.prototype.hasOwnProperty.call(this.entries,id)?this.entries[id]:defaultProfile);}
 async set(projectId,value){const id=String(projectId||'').trim().toLowerCase();if(!id)throw Error('A project identity is required.');this.entries={...this.entries,[id]:normalize({...value,configured:true})};await this.flush();return this.read(id);}
 flush(){const snapshot=clone(this.entries);this.writing=this.writing.catch(()=>{}).then(()=>this.storage?.update(KEY,snapshot));return this.writing;}
}

let api,context,setups,lastIdentity,listeners=new Set(),changing;
function fileUri(uri){return uri?.scheme==='file'?uri:null;}
function uriFromTab(tab){return fileUri(tab?.input?.uri||tab?.input?.modified||tab?.input?.notebookUri);}
function activeUri(){
 const editor=api?.window?.activeTextEditor;if(fileUri(editor?.document?.uri))return editor.document.uri;
 const active=uriFromTab(api?.window?.tabGroups?.activeTabGroup?.activeTab);if(active)return active;
 for(const group of api?.window?.tabGroups?.all||[]){const uri=uriFromTab(group.activeTab);if(uri)return uri;}
 for(const visible of api?.window?.visibleTextEditors||[]){const uri=fileUri(visible?.document?.uri);if(uri)return uri;}
 return null;
}
function projectIdentity(){
 if(!api)return{id:'unconfigured',projectId:'universal',name:'Current project',root:''};
 const uri=activeUri(),folders=(api.workspace.workspaceFolders||[]).filter(folder=>folder.uri.scheme==='file');
 const workspace=(uri&&api.workspace.getWorkspaceFolder?.(uri)?.uri?.fsPath)||(folders.length===1?folders[0].uri.fsPath:'');
 const seed=uri?.fsPath||workspace;
 if(!seed)return lastIdentity={id:'unconfigured',projectId:'universal',name:'Current project',root:''};
 const gameRoot=require('./character_context').gameRoot(seed)||workspace||path.dirname(seed);
 let project={id:'universal',name:path.basename(gameRoot)||'Current project'},registry='';
 try{
  const metadata=require('./metadata_registry'),filename=metadata.find(seed)||metadata.find(gameRoot);
  if(filename){const loaded=metadata.read(filename);registry=filename;project=require('./project_context_model').contextFor(seed,gameRoot,loaded.registry).project||project;}
  else project=require('./project_context_model').inferredProject(seed)||project;
 }catch(_){/* Presentation setup must never block authoring when metadata is incomplete. */}
 const boundary=path.resolve(registry||gameRoot||workspace).replace(/\\/g,'/').toLowerCase();
 lastIdentity={id:`${boundary}::${project.id||'universal'}`,projectId:project.id||'universal',name:project.name||project.id||'Current project',root:gameRoot||workspace};return lastIdentity;
}
function defaultProfile(){return context?.globalState?.get(DEFAULT_KEY)||null;}
function current(){const identity=projectIdentity();return setups?setups.read(identity.id,defaultProfile()):normalize();}

function summary(value = current()) {
  if (!value.configured) return 'Focus and team preferences are optional.';
  return [value.focuses.map(scope => FOCUS_NAMES[scope]).join(', ') || 'No focus selected', value.collaboration === 'team' ? 'Team' : 'Single user'].join(' · ');
}
function onDidChange(listener) {
  listeners.add(listener);
  return { dispose: () => listeners.delete(listener) };
}
function publish() {
  const identity = projectIdentity();
  const setup = current();
  for (const listener of listeners) listener({ identity, setup });
}
async function save(identity, value) {
  if (projectIdentity().id !== identity.id) {
    await api.window.showInformationMessage('The workspace changed. Reopen the preferences for the intended project.');
    return false;
  }
  const normalized = normalize({ ...value, configured: true });
  if (identity.root) await setups.set(identity.id, normalized);
  else await context.globalState.update(DEFAULT_KEY, normalized);
  publish();
  return true;
}
function choose() {
  if (changing) return changing;
  changing = (async () => {
    const identity = projectIdentity(), value = current();
    const location = identity.root || 'Defaults for new projects';
    const choices = SCOPES.map(scope => ({ label: FOCUS_NAMES[scope], scope, picked: value.focuses.includes(scope) }));
    const picked = await api.window.showQuickPick(choices, {
      title: 'Preferred focus areas',
      placeHolder: location,
      canPickMany: true,
      ignoreFocusOut: true
    });
    if (!picked) return false;
    const team = await api.window.showQuickPick(COLLABORATION.map(value => ({
      label: value === 'team' ? 'Team' : 'Single user', value
    })), { title: 'How are you working?', placeHolder: location, ignoreFocusOut: true });
    if (!team) return false;
    return save(identity, { ...value, focuses: picked.map(item => item.scope), collaboration: team.value });
  })().finally(() => { changing = null; });
  return changing;
}
function pinnableTools() {
  const actions = require('./viewer_action_registry').publicCommandCatalog().actions;
  return [...new Map(actions.filter(action => action.command && !action.command.startsWith('ikemen.workspaceSetup.'))
    .map(action => [action.command, { label: action.label, command: action.command }])).values()];
}
async function pinTool() {
  const identity = projectIdentity(), value = current();
  const available = pinnableTools();
  const selected = await api.window.showQuickPick(available.map(tool => ({ ...tool, picked: value.pins.includes(tool.command) })), {
    title: 'Pin tools to IKEMaker Home', placeHolder: identity.root || 'Defaults for new projects', canPickMany: true
  });
  if (!selected) return false;
  const known = new Set(available.map(tool => tool.command));
  return save(identity, { ...value, pins: [...value.pins.filter(command => !known.has(command)), ...selected.map(tool => tool.command)] });
}
function configure(vscode, extensionContext) {
  api = vscode;
  context = extensionContext;
  setups = new WorkspaceSetups(context.workspaceState);
}
function register(vscode, extensionContext) {
  configure(vscode, extensionContext);
  const changed = () => {
    const before = lastIdentity?.id;
    if (before !== projectIdentity().id) publish();
  };
  extensionContext.subscriptions.push(
    vscode.commands.registerCommand('ikemen.workspaceSetup.change', choose),
    vscode.commands.registerCommand('ikemen.workspaceSetup.pin', pinTool),
    vscode.window.onDidChangeActiveTextEditor(changed),
    vscode.window.tabGroups?.onDidChangeTabs?.(changed) || { dispose() {} },
    { dispose() { listeners.clear(); } }
  );
  publish();
}
module.exports = { KEY, DEFAULT_KEY, SCOPES, COLLABORATION, normalize, classify, WorkspaceSetups, configure, register, projectIdentity, current, summary, onDidChange, pinnableTools };
