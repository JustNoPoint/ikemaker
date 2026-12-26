'use strict';

// New in the Text Editor Viewer: the language and the character are chosen first, then the normal Save As dialog names
// the file. The new file opens on the shared live text like any other. It is never added to the DEF from here.
const fs = require('node:fs');
const path = require('node:path');

const COMMAND = 'ikemen.viewerCode.new', KEY = 'ikemen.viewerCode.unlisted.v1', LIMIT = 200;
const same = (a, b) => process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
const LANGUAGES = {
  zss: { name: 'ZSS', suggested: 'New_States.zss', start: '# New ZSS states' },
  cns: { name: 'CNS', suggested: 'New_States.cns', start: '; New CNS states' }
};

// Files made here that their DEF does not list yet, so the Viewer can offer them again.
function createList(state) {
  const rows = () => { const value = state?.get(KEY, []); return Array.isArray(value) ? value.filter(row => Array.isArray(row) && row.length === 2 && row.every(item => typeof item === 'string')) : []; };
  return {
    files: defPath => rows().filter(row => same(row[0], defPath) && fs.existsSync(row[1])).map(row => row[1]),
    add: (defPath, filename) => state?.update(KEY, [[path.resolve(defPath), path.resolve(filename)], ...rows().filter(row => !same(row[1], filename))].slice(0, LIMIT))
  };
}

// `owner` is the character of the Viewer that asked; Home has none.
async function create({ vscode, owner, chooseOwner, inspect, list, open, live = () => {} }) {
  let choice;
  if (owner) {
    const name = path.basename(owner);
    choice = await vscode.window.showQuickPick([
      { label: `ZSS for ${name}`, description: owner, kind2: 'zss', owner },
      { label: `CNS for ${name}`, description: owner, kind2: 'cns', owner },
      { label: 'ZSS for another character…', kind2: 'zss' }, { label: 'CNS for another character…', kind2: 'cns' },
      { label: 'Custom file name…', detail: 'Any name and extension, created empty. It belongs to no character.', kind2: 'custom' },
      { label: 'Plain text in VS Code', detail: 'An unsaved document in a normal VS Code editor. It belongs to no character.', kind2: 'text' }
    ], { title: 'New document — language and character', matchOnDescription: true });
  } else {
    choice = await vscode.window.showQuickPick([{ label: 'ZSS', detail: 'IKEMEN GO state code', kind2: 'zss' }, { label: 'CNS', detail: 'M.U.G.E.N and IKEMEN GO state code', kind2: 'cns' },
      { label: 'Custom file name…', detail: 'Any name and extension, created empty.', kind2: 'custom' }],
      { title: 'New document — language' });
  }
  if (!choice) return;
  live();
  if (choice.kind2 === 'text') return vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'plaintext', content: '' }));
  if (choice.kind2 === 'custom') return createCustom({ vscode, owner, open, live });
  const language = LANGUAGES[choice.kind2], defPath = choice.owner || await chooseOwner();
  if (!defPath) return;
  inspect(defPath);
  let suggested = path.join(path.dirname(defPath), language.suggested);
  for (let n = 2; fs.existsSync(suggested) && n < 1000; n += 1) suggested = path.join(path.dirname(defPath), language.suggested.replace('.', `_${n}.`));
  const target = await vscode.window.showSaveDialog({ title: `New ${language.name} file for ${path.basename(defPath)}`, saveLabel: 'Create', defaultUri: vscode.Uri.file(suggested),
    filters: { [`IKEMEN ${language.name}`]: [choice.kind2] } });
  if (!target) return;
  live();
  if (target.scheme !== 'file') throw Error('Choose a place on this computer.');
  if (path.extname(target.fsPath).toLowerCase() !== '.' + choice.kind2) throw Error(`Use a name that ends in .${choice.kind2}. Nothing was created.`);
  const def = inspect(defPath), eol = /\r\n/.test(def.text) ? '\r\n' : '\n', filename = target.fsPath;
  // New never replaces: an existing name is refused even when the dialog offered to overwrite it.
  try { fs.writeFileSync(filename, language.start + eol, { flag: 'wx' }); }
  catch (error) { throw Error(error.code === 'EEXIST' ? path.basename(filename) + ' already exists and was not changed. Open it instead, or choose a new name.' : 'The file could not be created. ' + error.message); }
  await list.add(defPath, filename);
  await open({ defPath, filename, unlisted: true, range: { start: 0, end: language.start.length }, line: 0 });
  void vscode.window.showInformationMessage(`${path.basename(filename)} was created. ${path.basename(defPath)} does not list it yet; add it under [Files] when it is ready.`);
}

// Custom name: Save As with no filter list, any extension. Created empty and exclusively (never overwrites), then opened
// through the existing full-text path as ordinary ownerless text; no character or DEF is involved.
async function createCustom({ vscode, owner, open, live }) {
  const options = { title: 'New file — choose any name and extension', saveLabel: 'Create' };
  if (owner) options.defaultUri = vscode.Uri.file(path.join(path.dirname(owner), 'New_File.txt'));
  const target = await vscode.window.showSaveDialog(options);
  if (!target) return;
  live();
  if (target.scheme !== 'file') throw Error('Choose a place on this computer.');
  const filename = target.fsPath;
  if (!path.basename(filename).trim()) throw Error('Enter a file name. Nothing was created.');
  try { fs.writeFileSync(filename, '', { flag: 'wx' }); }
  catch (error) { throw Error(error.code === 'EEXIST' ? path.basename(filename) + ' already exists and was not changed. Open it instead, or choose a new name.' : 'The file could not be created. ' + error.message); }
  await open({ full: true, filename });
  void vscode.window.showInformationMessage(`${path.basename(filename)} was created empty and belongs to no character.`);
}

// The character chosen for a file that no DEF lists yet. As soon as any DEF lists it, the normal ownership rules decide.
const chosenOwner = (vscode, defPath) => async filename => {
  const found = await require('./viewer_code_live_bridge').exactOwner(vscode, filename);
  return found?.owner || found?.candidates?.length ? found : { owner: defPath, complete: true, candidates: [defPath] };
};

module.exports = { chosenOwner, COMMAND, create, createList };
