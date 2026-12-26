'use strict';

const path = require('path');

// Session-only navigation history. A failed/cancelled visit never advances the
// cursor or rewrites a saved entry; a new successful handoff after Back discards
// the old forward branch.
//
// A point is {filename, kind, reference?, line?, text?, panel?, ownerDef?,
// archiveContext?:{ownerDef, prefix, ...}, route?, routeId?, instanceId?}.

const file = value => value ? path.resolve(value).toLowerCase() : '';
const isPlain = value => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  // Plain objects from any realm; class instances (Uri, panel, Map) are kept as they are.
  return proto === null || Object.getPrototypeOf(proto) === null;
};
const copy = value => Array.isArray(value) ? value.map(copy)
  : isPlain(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]))
  : value;
const stable = value => JSON.stringify(value, (key, item) => isPlain(item)
  ? Object.fromEntries(Object.keys(item).sort().map(name => [name, item[name]]))
  : item);
// The panel is a live object, never part of the saved data.
const snapshot = point => {
  const {panel, ...data} = point;
  const saved = copy(data);
  if ('panel' in point) saved.panel = panel;
  return saved;
};
// Who is being looked at: resource, owner and any supplied route or instance.
const holder = point => [
  point.kind, file(point.filename), file(point.ownerDef), file(point.archiveContext?.ownerDef),
  point.archiveContext?.prefix || '', point.route ?? null, point.routeId ?? null, point.instanceId ?? null
];
// sameHolder: the same viewer target. same: also the same selection inside it.
const sameHolder = (a, b) => Boolean(a && b) && stable(holder(a)) === stable(holder(b));
const same = (a, b) => sameHolder(a, b) && stable([a.reference || null, a.line, a.text]) === stable([b.reference || null, b.line, b.text]);

const ownerOf = point => file(point.ownerDef) || file(point.archiveContext?.ownerDef);

// Ids are unique for the session, so an id from another group's history is never found.
let serial = 0;

// limit bounds all visits. screens bounds viewer visits; source-line visits do not count towards it.
function createHistory(open, changed = () => {}, limit = 100, screens = Infinity) {
  let entries = [], cursor = -1, busy = false;
  const visit = point => ({id: 'visit-' + (++serial), point: snapshot(point)});
  // An unchanged selection keeps its id; a changed one gets a new id, so an old menu cannot reach it.
  // replaceTab marks how this entry was reached (its tab replaced the previous entry's tab). It belongs
  // to the saved entry, never to the live point that refreshes it, so Back and Forward keep it.
  const refreshed = (entry, point) => {
    const next = same(entry.point, point) ? {id: entry.id, point: snapshot(point)} : visit(point);
    // A different tab with the same target did not replace anything, so it does not inherit the mark.
    const otherTab = Boolean(point.panel && entry.point.panel && point.panel !== entry.point.panel);
    if (entry.point.replaceTab === true && !otherTab) next.point.replaceTab = true; else delete next.point.replaceTab;
    next.linked = entry.linked === true && !otherTab;
    return next;
  };
  // The tab that really shows this entry now. Its id and selection stay the same.
  const showIn = (entry, panel, replacedTab) => {
    if (!panel || entry.point.panel === panel) return;
    entry.point.panel = panel;
    if (!replacedTab) delete entry.point.replaceTab;
  };
  // True only when every step between the two entries replaced one tab with the next.
  const replaced = (from, to) => {
    if (from < 0 || from === to) return false;
    const low = Math.min(from, to) + 1, high = Math.max(from, to);
    return entries.slice(low, high + 1).every(entry => entry.point.replaceTab === true);
  };
  const state = () => ({back:cursor>0,forward:cursor>=0&&cursor<entries.length-1,busy});
  const drop = count => {entries.splice(0,count);cursor-=count;};
  const isScreen = entry => entry.point.kind!=='source';
  // Where each remembered screen starts. Coming back from a source line to the same viewer is still one screen.
  const firsts = () => entries.flatMap((entry,index) => {
    const before=entries[index-1];
    if(!isScreen(entry) || before&&!isScreen(before)&&sameHolder(entries.slice(0,index).findLast(isScreen)?.point,entry.point))return [];
    return [index];
  });
  function transition(from,to) {
    if(busy||!to)return;
    entries=entries.slice(0,cursor+1);
    if(from) {
      // Only the same resource, owner and route may update the current entry. Anything
      // less certain (owner or instance absent on one side) is kept as its own visit.
      if(cursor>=0 && sameHolder(entries[cursor].point,from)) entries[cursor]=refreshed(entries[cursor],from);
      else {
        // linked: this entry was really reached from the one before it. Another viewer of the group that starts a
        // route here was not; the same tab whose owner is no longer certain was.
        const before=entries[cursor]?.point,linked=Boolean(before&&from.panel&&before.panel===from.panel&&before.kind===from.kind&&file(before.filename)===file(from.filename));
        entries.push({...visit(from),linked});cursor++;
      }
    }
    if(!same(entries[cursor]?.point,to)){entries.push({...visit(to),linked:Boolean(from)&&cursor>=0});cursor++;}
    else showIn(entries[cursor],to.panel,to.replaceTab===true);
    if(entries.length>limit)drop(entries.length-limit);
    for(let first=firsts();first.length>screens;first=firsts())drop(entries.slice(0,first[1]).findLastIndex(isScreen)+1);
    changed(state());
  }
  // One open of one saved visit. Nothing is written unless it succeeds.
  async function visitAt(next,current) {
    const leaving=cursor;
    const update=current && sameHolder(entries[leaving]?.point,current) ? refreshed(entries[leaving],current) : null;
    const edge={replaceTab:replaced(leaving,next)};
    busy=true;changed(state());
    try {
      if(await open(snapshot(entries[next].point),edge)===false)return false;
      if(update)entries[leaving]=update;
      // The tab being left was kept, so the step next to it no longer describes one tab in place of another.
      if(edge.keptTab===true)delete entries[Math.max(leaving,Math.min(next,leaving+1))].point.replaceTab;
      // Back and Forward may open a new tab for a saved visit. The visit must name that tab, not the closed one.
      showIn(entries[next],edge.panel,true);
      cursor=next;return true;
    } finally {busy=false;changed(state());}
  }
  async function travel(delta,current) {
    if(busy || ![-1,1].includes(delta))return false;
    const next=cursor+delta;if(next<0||next>=entries.length)return false;
    return visitAt(next,current);
  }
  // Newest first by position in this same stack, without the entry being viewed.
  function recent(count=10) {
    const size=Math.max(0,Math.min(10,Math.trunc(Number(count))||0)),list=[];
    for(let index=entries.length-1;index>=0&&list.length<size;index--){
      if(index===cursor)continue;
      const {id,point}=entries[index],{panel,...data}=point;
      list.push(Object.freeze({...freeze(copy(data)),id,offset:index-cursor}));
    }
    return Object.freeze(list);
  }
  function freeze(value) {
    if(Array.isArray(value)||isPlain(value)){Object.values(value).forEach(freeze);Object.freeze(value);}
    return value;
  }
  // Direct jump to a listed visit. False when busy, when the id has been
  // truncated, evicted or changed, when it is already current, or when open refuses.
  async function jump(id,current) {
    if(busy)return false;
    const next=entries.findIndex(entry=>entry.id===id);
    if(next<0||next===cursor)return false;
    return visitAt(next,current);
  }
  const current = () => entries[cursor] ? snapshot(entries[cursor].point) : null;
  // The viewer of a neighbouring visit was shown by another group's history: move there without opening anything.
  function align(point) {
    if(busy||sameHolder(entries[cursor]?.point,point))return false;
    const next=[cursor-1,cursor+1].find(index=>sameHolder(entries[index]?.point,point));
    if(next===undefined)return false;
    showIn(entries[next],point.panel,false);
    cursor=next;changed(state());return true;
  }
  // The visits really travelled before and after the current one, for one character only. It stops at a step that was
  // not travelled and at another or an uncertain owner. null when nothing precedes the current visit.
  function trail(move=false) {
    const uncertain=point=>point.route==='owner-ambiguous';
    if(busy||cursor<1||uncertain(entries[cursor].point))return null;
    let owner=ownerOf(entries[cursor].point),first=cursor,last=cursor;
    const joins=({point})=>{
      const other=ownerOf(point);
      if(uncertain(point)||owner&&other&&owner!==other)return false;
      owner=owner||other;return true;
    };
    while(first>0&&entries[first].linked===true&&joins(entries[first-1]))first--;
    while(last<entries.length-1&&entries[last+1].linked===true&&joins(entries[last+1]))last++;
    if(first>=cursor)return null;
    const segment=entries.slice(first,last+1),position=cursor;
    const path={points:segment.map(entry=>snapshot(entry.point)),cursor:cursor-first};
    if(move) {
      // A delayed arrival must still name the same visits, including any refreshed selection.
      const original=entries.slice();
      path.take=()=>{
        if(busy||cursor!==position||entries.length!==original.length||
           entries.some((entry,index)=>entry!==original[index]))return false;
        entries.splice(first,segment.length);
        if(entries[first]){
          entries[first].linked=false;
          delete entries[first].point.replaceTab;
        }
        cursor=first>0?first-1:entries.length?0:-1;
        return true;
      };
    }
    return path;
  }
  // A destination with its own visits never absorbs a returning viewer's history.
  function adopt(path) {
    if(busy||entries.length||!path)return false;
    const incoming=path.points.map((point,index)=>({...visit(point),linked:index>0}));
    delete incoming[0].point.replaceTab;
    if(path.take&&!path.take())return false;
    entries=incoming;
    cursor=path.cursor;changed(state());return true;
  }
  return {transition,travel,recent,jump,state,current,align,trail,adopt};
}

// One session authority. It keeps one history per editor group, because VS Code
// gives every group its own identity in every workbench window but publishes no
// window identity. A viewer uses the history of the group it is in now; a closed
// viewer keeps the one it last used. Nothing falls back to another group's history.
//
// open(point, visit) returns false to refuse and sets visit.panel to the panel it showed.
// window() is vscode.window. changed() is called after any state change.
function createHistoryAuthority({open,window=()=>undefined,changed=()=>{}}) {
  const scopes=new Set(),live=new Set(),watched=new WeakSet(),last=new WeakMap(),starts=new WeakMap(),arrivals=new WeakMap(),columns=new Map();
  const valid=value=>Number.isInteger(value)&&value>0;
  const read=(panel,name)=>{try{return panel[name];}catch(_){return undefined;}};
  const viewType=value=>String(value||'').replace(/^mainThreadWebview-/,'');
  const groups=()=>{const all=window()?.tabGroups?.all;return Array.isArray(all)&&all.length?all:null;};
  // Hosts without tab groups are divided by editor column.
  const columnGroup=column=>{if(!columns.has(column))columns.set(column,{viewColumn:column,byColumn:true});return columns.get(column);};
  const exists=group=>Boolean(group)&&(groups()?.includes(group)??group.byColumn===true);
  // The group showing this panel, or null while VS Code has not reported it yet.
  function groupOf(panel) {
    const column=live.has(panel)?read(panel,'viewColumn'):undefined;
    if(!valid(column))return null;
    const all=groups();if(!all)return columnGroup(column);
    const type=viewType(read(panel,'viewType'));
    const shows=group=>!type||!group.tabs?.length||group.tabs.some(tab=>viewType(tab?.input?.viewType)===type);
    const found=all.filter(group=>group?.viewColumn===column&&shows(group));
    return found.length===1?found[0]:null;
  }
  const boundTo=group=>[...scopes].find(scope=>scope.group===group);
  // All its viewers are closed, as when a viewer gives way to a text editor. Its group may remain.
  const orphan=scope=>![...live].some(panel=>last.get(panel)===scope);
  function createScope() {
    for(const scope of scopes)if(orphan(scope)&&!scope.history.current())scopes.delete(scope);
    const old=[...scopes].filter(orphan);if(old.length>9)scopes.delete(old[0]);
    const scope={group:null};
    // The step's placement is told to open on the visit itself; a step that did not replace a tab never does.
    scope.history=createHistory(async(point,edge)=>{
      const visit=Object.assign(scope.visit||{scope},{replaceTab:edge?.replaceTab===true}),ok=await open(point,visit);
      if(edge&&visit.panel)edge.panel=visit.panel;
      if(edge&&visit.keptTab===true)edge.keptTab=true;
      return ok;
    },()=>changed(),100,10);
    scopes.add(scope);return scope;
  }
  function watch(panel) {
    if(!panel||watched.has(panel))return;
    watched.add(panel);live.add(panel);
    panel.onDidDispose?.(()=>{live.delete(panel);arrivals.delete(panel);});
  }
  // Follows closed, joined and moved groups. A history is never in two groups.
  function settle() {
    const placed=new Map();
    for(const panel of live){const group=groupOf(panel);if(group)placed.set(group,[...(placed.get(group)||[]),panel]);}
    const claims=[];
    for(const [group,panels] of placed) {
      if(boundTo(group))continue;
      for(const scope of new Set(panels.map(panel=>last.get(panel)))) {
        if(!scope||exists(scope.group))continue;
        const own=panels.filter(panel=>last.get(panel)===scope);
        claims.push({group,scope,count:own.length,settled:own.some(panel=>!read(panel,'active'))});
      }
    }
    claims.sort((a,b)=>b.count-a.count||b.settled-a.settled||a.group.viewColumn-b.group.viewColumn);
    for(const {group,scope} of claims)if(!boundTo(group)&&!exists(scope.group))scope.group=group;
    for(const [group,panels] of placed){const scope=boundTo(group);if(scope)for(const panel of panels){last.set(panel,scope);arrive(panel,scope);}}
  }
  // An explicit route into another group is recorded there too, so its own Back returns.
  function arrive(panel,scope) {
    const arrival=arrivals.get(panel);if(!arrival||scope.history.state().busy)return;
    arrivals.delete(panel);
    if(arrival.scope!==scope&&!scope.history.adopt(arrival.path))scope.history.transition(arrival.from,arrival.to);
  }
  function scopeOf(panel,create=false) {
    if(!panel)return null;
    watch(panel);settle();
    const group=groupOf(panel);
    if(!group&&last.has(panel))return last.get(panel);
    let scope=group&&boundTo(group);
    if(!scope&&(create||arrivals.has(panel))) {
      const only=scopes.size===1?[...scopes][0]:null;
      scope=only&&orphan(only)?only:createScope();
      if(group)scope.group=group;
    }
    if(scope){last.set(panel,scope);arrive(panel,scope);}
    return scope||null;
  }
  // Called while the initiating panel is still open: the route may close it.
  function begin(point,panel=point?.panel) {
    if(point&&panel){starts.set(point,panel);scopeOf(panel,true);}
    return point;
  }
  const starter=point=>point&&(starts.get(point)||point.panel);
  const used=()=>[...scopes].filter(scope=>scope.history.current());
  // Histories whose current visit is this source file.
  const atSource=filename=>filename?used().filter(scope=>{const point=scope.history.current();return point.kind==='source'&&file(point.filename)===file(filename);}):[];
  const activeFile=()=>window()?.activeTextEditor?.document?.fileName;
  // For commands, which name no panel. null: the active viewer has no history. undefined: more than one could be meant.
  function commandScope() {
    const active=new Set([...live].filter(panel=>read(panel,'active')===true).map(panel=>scopeOf(panel)));
    if(active.size===1)return [...active][0];
    const source=atSource(activeFile());if(source.length===1)return source[0];
    if(source.length)return undefined;
    settle();
    const group=window()?.tabGroups?.activeTabGroup,bound=group&&boundTo(groups()?group:columnGroup(group.viewColumn));
    if(bound)return bound;
    return used().length===1?used()[0]:undefined;
  }
  // Where a route starts. Ask before opening anything; pass the answer to transition.
  function origin(point,sourceFile) {
    const panel=starter(point);if(panel)return scopeOf(panel,true);
    const source=atSource(point?.filename||sourceFile||activeFile());
    return source.length===1?source[0]:null;
  }
  function transition(from,to,scope=origin(from)) {
    if(!to)return;
    if(!to.panel){(scope||createScope()).history.transition(from,to);return;}
    let target=scopeOf(to.panel,!scope);
    const before=scope?.history.current(),group=groupOf(to.panel);
    // The initiating group is gone (closed for a text editor): its history continues where the viewer opens.
    if(scope&&group&&orphan(scope)&&(!target||!target.history.current())) {
      if(target)target.group=null;
      scope.group=group;last.set(to.panel,scope);target=scope;
    }
    if(scope)scope.history.transition(from,to);else target.history.transition(from,to);
    if(!scope||target===scope)return;
    if(!target&&group)target=scopeOf(to.panel,true);
    if(!target)last.set(to.panel,scope);
    arrivals.set(to.panel,{from:from||before,to,scope});
    if(target)arrive(to.panel,target);
    changed();
  }
  // A native source companion acts on the unique history currently at that exact
  // file, even when its own panel belongs to a different group.
  function visitScope(point) {
    const panel=starter(point);
    if(panel)return scopeOf(panel);
    if(point?.kind==='source')return point.filename?origin(point):null;
    return commandScope();
  }
  async function visit(point,run) {
    const scope=visitScope(point);
    if(!scope||scope.history.state().busy)return false;
    const left=scope.history.current();
    scope.visit={scope,from:point||left};
    if(!await run(scope.history))return false;
    const shown=scope.visit.panel;if(!shown)return true;
    // Register the reopened panel before asking which group contains it.
    let target=scopeOf(shown);
    const now={...scope.history.current(),panel:shown},group=groupOf(shown);
    if(group&&orphan(scope)&&(!target||!target.history.current())) {
      if(target)target.group=null;
      scope.group=group;last.set(shown,scope);target=scope;
    }
    // The viewer is in another group. That group's position follows only if this visit is next to its own.
    // A returning owned Navigator may reopen in an empty group while an independent tab keeps
    // its old group alive. Transfer the linked visits once so that tab cannot reopen the route.
    const move=now.kind==='code'&&Boolean(now.ownerDef&&(now.commandBinding||now.retainedNavigator));
    const path=target!==scope&&left?.kind==='source'?scope.history.trail(move):null;
    if(target&&target!==scope&&!target.history.adopt(path))target.history.align(now);
    if(!target) {
      arrivals.set(shown,{from:left,to:now,scope,path});
      if(group)scopeOf(shown,true);else last.set(shown,scope);
    }
    changed();return true;
  }
  return {
    begin,origin,transition,
    travel:(delta,point)=>visit(point,history=>history.travel(delta,point)),
    jump:(id,point)=>visit(point,history=>history.jump(id,point)),
    recent:(point,count)=>visitScope(point)?.history.recent(count)||Object.freeze([]),
    state:panel=>scopeOf(panel)?.history.state()||{back:false,forward:false,busy:false},
    undecided:()=>used().length>1&&commandScope()===undefined,
    owns:(scope,panel)=>!scope||scopeOf(panel)===scope,
    column:scope=>[...scopes].filter(item=>exists(item.group)).length>1&&exists(scope?.group)?scope.group.viewColumn:undefined
  };
}
module.exports={createHistory,createHistoryAuthority};
