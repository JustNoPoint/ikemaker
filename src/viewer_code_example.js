'use strict';
const luaApi = require('../data/lua-api.json');
const intelligence = require('./language_intelligence');
const viewerSnippet = require('./viewer_snippet');
const visualDef = require('./visual_def_authoring_tree');
const str = (v) => (v == null ? '' : String(v));
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const list = (label, value) => value ? label + ': ' + value : '';
exports.preview = function preview(node) {
  if (!node || typeof node !== 'object') throw new Error('preview: missing tree node');
  const cmd = node.command;
  if (node.nodeType === 'luaApi') {
    if (!cmd || cmd.command !== 'ikemen.lua.insertApi') throw new Error('preview: stale Lua API row "' + str(node.entry) + '"');
    if (!Array.isArray(cmd.arguments) || cmd.arguments.length !== 1 || cmd.arguments[0] !== node.entry) throw new Error('preview: Lua API arguments do not match entry');
    if (!luaApi.includes(node.entry)) throw new Error('preview: unsupported Lua API entry "' + str(node.entry) + '"');
    const insert = node.entry;
    const snippet = intelligence.luaAuthoringInsert(insert);
    if (!snippet) throw new Error('preview: no authoring snippet for "' + str(node.entry) + '"');
    const text = str(viewerSnippet.expand(snippet).text);
    const detail = [str(insert.description), list('Parameters', insert.parameters), list('Returns', insert.returns)].filter(nonEmpty).join('\n');
    const category = str(insert.category || node.category);
    return { title: category ? 'Lua: ' + category : 'Lua', text, detail };
  }
  if (node.nodeType === 'visualDefReference') {
    const expected = typeof visualDef.command === 'string' ? visualDef.command : visualDef.command && visualDef.command.command;
    if (!cmd || !expected || cmd.command !== expected) throw new Error('preview: stale visual definition row');
    const args = cmd.arguments;
    if (!Array.isArray(args) || args.length !== 3 || !args.every(nonEmpty)) throw new Error('preview: visual definition row requires domain, group, key strings');
    const entry = visualDef.example(args[0], args[1], args[2]);
    if (!entry || typeof entry.text !== 'string') throw new Error('preview: no visual definition example for ' + args.join('/'));
    const scope = str(entry.scope || node.scope);
    return { title: scope ? args[0] + ' [' + scope + ']' : args[0], text: entry.text, detail: str(entry.description) };
  }
  throw new Error('preview: unsupported node type "' + str(node.nodeType) + '"');
};
