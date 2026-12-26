'use strict';
const { randomUUID } = require('crypto');

function createTree(provider, binding, root) {
  const scope = () => ({ root, fsPath: binding.filename, files: [binding.filename], identity: binding.defPath });
  const facade = Object.create(provider);
  facade.filter = '';
  facade.reviewContext = () => provider.reviewContext(scope());
  facade.luaProjectFunctions = () => [];
  let handles = new Map();
  const reviews = require('./viewer_code_review').createReview(provider, scope, resolve);
  const library=require('./authoring_library');
  const project=caps=>require('./viewer_code_quick_library').project(require('./authoring_catalog'),library,caps);
  const shortcuts=new Map([
    ['ikemen.authoring.openRecipes','recipes'],['ikemen.authoring.openSymbols','usage'],
    ['ikemen.authoring.openExamples','examples'],['ikemen.authoring.openFavorites','favorites']
  ]);
  function snapshot() {
    handles = new Map();
    binding.assertCurrent();
    const capabilities = provider.getCapabilities(scope());
    facade.getCapabilities = () => capabilities;
    const projection = provider.reviewProjectionFor(capabilities, facade.reviewContext());
    facade.reviewProjection = () => projection;
    reviews.reset(projection);
    const quick=facade.viewerLibrary=project(capabilities);
    const prefix = randomUUID();
    const rows = [];
    const next = new Map();
    let ordinal = 0;
    const visit = (items, parentKey, depth) => {
      if (depth > 20) throw new Error('Tree traversal exceeded maximum depth of 20');
      for (const node of items || []) {
        const key = prefix + ':' + ordinal++;
        const rawLabel = node && node.label;
        const label = typeof rawLabel === 'string' ? rawLabel : String((rawLabel && rawLabel.label) || '');
        const branch = Boolean(node && node.collapsibleState > 0);
        rows.push({
          key,
          parent: parentKey,
          review: reviews.register(key, node, facade.decorateReadOnlyTreeRecord(node)),
          label,
          description: node && typeof node.description === 'string' ? node.description : '',
          kind: (node && node.nodeType) || '',
          shortcut: node.nodeType==='authoringShortcut' ? shortcuts.get(node.command?.command) : undefined,
          entryId: node.nodeType==='authoringCatalogItem' ? node.entry.id : undefined,
          branch
        });
        next.set(key, node);
        if (branch) visit(facade.getChildren(node), key, depth + 1);
      }
    };
    visit(facade.getChildren(undefined), null, 0);
    const structures=new Map();
    for(const [key,n] of next) if(n.nodeType==='structure')structures.set(n.structure.id,key);
    for(const entry of quick.all) {
      entry.key=prefix+':library:'+ordinal++;
      if(entry.kind==='structure')entry.insertKey=structures.get(entry.structureId);
      next.set(entry.key,{nodeType:'viewerLibrary',entry});
    }
    handles = next;
    return { target: String(capabilities.target?.buildId || capabilities.target?.channel || 'Unknown'), rows, quick };
  }
  function resolve(key) {
    binding.assertCurrent();
    if (!handles.has(key)) throw new Error('Stale or unknown tree handle: ' + String(key));
    return handles.get(key);
  }
  async function favorite(key,live) {
    const node=resolve(key);
    if(node.nodeType!=='viewerLibrary')throw Error('Select a current library item.');
    const current=()=>{
      live();
      binding.assertCurrent();
      if(handles.get(key)!==node)return false;
      return project(provider.getCapabilities(scope())).all.some(item=>item.id===node.entry.id && item.favorite===node.entry.favorite);
    };
    if(!await library.toggleFavorite(node.entry.id,current))throw Error('The library changed. Choose the entry again.');
  }
  function recipes(personal=false){
    binding.assertCurrent();
    const capabilities=provider.getCapabilities(scope());
    const language=/\.zss$/i.test(binding.filename)?'zss':'ikemen-cns';
    const rows=personal ? require('./viewer_code_personal').personalRows(
      require('./authoring_workspace').browserPersonalExamples({
        ownerDef:binding.defPath,
        files:binding.files.filter(row=>!row.problem && row.real).map(row=>row.filename)
      }), language) : require('./viewer_code_recipes').browse(capabilities,language);
    return {engine:capabilities.target.buildId,target:capabilities.target,rows};
  }
  let related;
  function relatedRecipes(){
    if(!related) {
      const language=/\.zss$/i.test(binding.filename)?'zss':'ikemen-cns';
      related=require('./viewer_code_related_recipes').related(recipes().rows,language,require('./analyzer').collectRecords);
    }
    return related;
  }
  return { snapshot, review: reviews.run, resolve, recipes, favorite, relatedRecipes, usageCapabilities:()=>provider.getCapabilities(scope()), invalidate() { related=null; reviews.reset(null); handles.clear(); } };
}

module.exports = { createTree };
