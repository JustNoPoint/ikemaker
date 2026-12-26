'use strict';
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const catalog=require('./project_symbol_catalog');
const {page}=require('./viewer_code_usage_rows');

exports.create = function create(vscode,binding,tree,live,openNative,exactPath){
  let snapshot, handles=new Map();
  const changed=()=>{ throw Error('The source or project changed. Refresh Usage.'); };
  function read(row) {
    if(row.problem || !row.real || row.real!==fs.realpathSync(row.filename) ||
        fs.statSync(row.filename).size>catalog.CATALOG_LIMITS.perSourceBytes) changed();
    const docs=vscode.workspace.textDocuments.filter(d=>!d.isClosed && d.fileName && exactPath(d.fileName)===exactPath(row.filename));
    if(docs.length>1) changed();
    const doc=docs[0];
    const text=doc?doc.getText():fs.readFileSync(row.filename,'utf8');
    if(Buffer.byteLength(text)>catalog.CATALOG_LIMITS.perSourceBytes) changed();
    return {filename:row.filename,text,row,doc,version:doc?.version};
  }
  function refresh(inspect){
    const sources=[];
    const files=[],byFile=new Map();
    let bytes=0, skipped=0, missingFunctions=false;
    for(const row of binding.files){
      const owner=inspect && binding.defPath && exactPath(binding.defPath)===exactPath(row.filename);
      if(!owner && !/\.(?:zss|cns|st|cmd)$/i.test(row.filename)) continue;
      try{
        if(files.length>=catalog.CATALOG_LIMITS.files) changed();
        const f=read(row);
        bytes+=Buffer.byteLength(f.text);
        if(bytes>catalog.CATALOG_LIMITS.sourceBytes) changed();
        files.push(f);byFile.set(f.filename,f);
      }catch{
        skipped++;
        // Only ZSS files can introduce a competing ZSS function definition.
        if (/\.zss$/i.test(row.filename)) missingFunctions=true;
      }
    }
    const model=catalog.buildProjectSymbolCatalog(files,{assignedFiles:files.map(f=>f.filename),currentFile:binding.filename,resolved:true,
      onInspectorSource:inspect ? source=>sources.push(source) : undefined});
    if(inspect && !sources.some(s=>exactPath(s.filename)===exactPath(binding.defPath))) changed();
    const inspector=inspect ? require('./viewer_code_map_inspector').project(sources,missingFunctions || model.failures.length>0) : null;
    return {byFile,model,inspector,skipped:skipped+model.failures.length};
  }
  return {
    affects(name){return snapshot && name && [...snapshot.byFile.keys()].some(file=>exactPath(file)===exactPath(name));},
    clear(){snapshot=null;handles.clear();},
    list(m){
      live();
      handles.clear();
      const inspect=m.category==='mapInspector';
      if(!snapshot||m.refresh===true||!!snapshot.inspector!==inspect) snapshot=refresh(inspect);
      const caps=tree.usageCapabilities();
      const siteKey=site=>{
        const key=randomUUID();
        handles.set(key,snapshot.byFile.get(site.filename)?{file:snapshot.byFile.get(site.filename),line:site.line,column:inspect?site.start:0}:null);
        return key;
      };
      const data=inspect ? require('./viewer_code_map_inspector').page(snapshot.inspector,m,siteKey,binding.defPath)
                         : page(snapshot.model,caps,m,siteKey);
      data.groups.unshift({id:'mapInspector',label:'Map Inspector'});
      return {...data,skipped:snapshot.skipped};
    },
    jump(key){
      const target=handles.get(key);
      if(!target) changed();
      const {file,line}=target;
      return openNative(vscode,file.filename,line,()=>{
        live();
        if(handles.get(key)!==target) changed();
        const current=read(file.row);
        if(file.text!==current.text || (file.doc && (file.doc!==current.doc||file.version!==current.version))) changed();
      },false,target.column);
    }
  };
};
