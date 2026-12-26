'use strict';

const fs=require('node:fs');
const path=require('node:path');
const { parseDef,sections,unquote }=require('./def_model');
const { assignedPath }=require('./character_dependency_model');
const { readBoundedStableFile }=require('./air_action_sequence_export');
const { parseSndBuffer }=require('./snd_reader');
const { hash }=require('./mutation_safety');
const { MAX_SELECTION }=require('./snd_transfer_model');

const MAX_DEF_BYTES=4*1024*1024, MAX_SND_BYTES=64*1024*1024;
const key=filename=>process.platform==='win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
const reserved=/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

function sourceStamp(filename, max) {
    const stat=fs.lstatSync(filename,{bigint:true});
    if (!stat.isFile() || stat.nlink!==1n || stat.size>BigInt(max) || key(fs.realpathSync(filename))!==key(filename)) {
        throw Error('Use a bounded, regular project file without links: '+filename);
    }
    return {id:stat.dev+':'+stat.ino,stamp:[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')};
}

function readSource(api, filename, max, expected) {
    if(api.workspace.textDocuments?.some(doc=>!doc.isClosed && doc.isDirty && doc.fileName && key(doc.fileName)===key(filename))) {
        throw Error('Save or revert this source project file before importing: '+filename);
    }
    const before=sourceStamp(filename,max);
    const bytes=readBoundedStableFile(fs,filename,max,'Source project file'), digest=hash(bytes);
    if(before.stamp!==sourceStamp(filename,max).stamp || expected && (before.stamp!==expected.stamp || expected.digest && digest!==expected.digest)) {
        throw Error('The source project file changed during transfer review: '+filename);
    }
    return {filename,...before,digest,bytes};
}

async function pickProjectSoundGroup(api, destination, ownerDefs, assertDestination) {
    const picked=await api.window.showOpenDialog({title:'Choose the source project DEF',canSelectFiles:true,
        canSelectMany:false,filters:{'Character DEF':['def']}});
    if(!picked?.length) return null;
    assertDestination();
    const file=picked[0];
    if(picked.length!==1 || file.scheme!=='file' || typeof file.fsPath!=='string' || !path.isAbsolute(file.fsPath) ||
        /^[\\/]{2}/.test(file.fsPath) || path.extname(file.fsPath).toLowerCase()!=='.def') throw Error('Choose one local source project DEF.');
    if(ownerDefs.some(owner=>key(owner)===key(file.fsPath))) throw Error('Choose a different source project DEF.');
    const owner=readSource(api,file.fsPath,MAX_DEF_BYTES), root=path.dirname(owner.filename);
    let text;
    try { text=new TextDecoder('utf-8',{fatal:true}).decode(owner.bytes); }
    catch(_) { throw Error('The source project DEF must be saved as UTF-8 text.'); }
    if(text.includes('\0')) throw Error('The source project DEF contains binary data.');
    const entries=sections(parseDef(text),'files').flatMap(section=>section.entries).filter(entry=>['sound','snd'].includes(entry.normalized));
    if(entries.length>256) throw Error('The source DEF has too many sound assignments to review.');
    const destinationId=sourceStamp(destination,MAX_SND_BYTES).id, candidates=new Map();
    for(const entry of entries) {
        const raw=unquote(entry.value).trim();
        if(!raw || path.win32.isAbsolute(raw) || path.posix.isAbsolute(raw) ||
           raw.split(/[\\/]/).some(part=>part!=='.' && (!part || part==='..' || /[<>:"|?*\x00-\x1f\x7f]|[. ]$/.test(part) || reserved.test(part)))) continue;
        const filename=assignedPath(owner.filename,entry.value,entry.normalized);
        if(!filename) continue;
        const relative=path.relative(root,filename);
        if(!relative || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) continue;
        try {
            const binding=sourceStamp(filename,MAX_SND_BYTES);
            if(binding.id===destinationId || binding.id===owner.id) continue;
            const prior=candidates.get(key(filename));
            if(prior) prior.roles.add(entry.normalized);
            else candidates.set(key(filename),{filename,binding,roles:new Set([entry.normalized])});
        } catch(_) { /* Missing or unsafe assignments cannot be selected. */ }
    }
    if(!candidates.size) throw Error('No usable SND assignment inside the chosen DEF folder differs from the Destination SND.');
    const options=[...candidates.values()].map(item=>({label:path.relative(root,item.filename),
        description:'[Files] '+[...item.roles].join(', '),detail:item.filename,item}));
    const choice=await api.window.showQuickPick(options,{title:'Choose the exact source SND assigned by '+path.basename(owner.filename)});
    if(!choice) return null;
    if(!options.includes(choice)) throw Error('Choose an SND assigned by the selected source project DEF.');
    assertDestination();
    readSource(api,owner.filename,MAX_DEF_BYTES,owner);
    const snd=readSource(api,choice.item.filename,MAX_SND_BYTES,choice.item.binding);
    const archive=parseSndBuffer(snd.bytes,snd.filename);
    if(archive.entries.length!==archive.declaredCount ||
        archive.issues.some(issue=>!issue.startsWith('Duplicate sound '))) throw Error('The assigned SND contains incomplete or unreadable entries.');
    const groups=new Map();
    for(const row of archive.entries) {
        if(!groups.has(row.group)) groups.set(row.group,[]);
        groups.get(row.group).push(row);
    }
    const groupOptions=[...groups].sort(([a],[b])=>a-b).map(([group,rows])=>({label:'Group '+group,
        description:rows.length+' physical sound(s)',group,rows}));
    if(!groupOptions.length) throw Error('The assigned source SND has no groups to import.');
    const selected=await api.window.showQuickPick(groupOptions,{title:'Choose the source numeric group from '+path.basename(snd.filename)});
    if(!selected) return null;
    if(!groupOptions.includes(selected)) throw Error('Choose an existing source numeric group.');
    if(selected.rows.length>MAX_SELECTION) throw Error('This group exceeds the reviewed Transfer limit of '+MAX_SELECTION+' physical sounds.');
    const assertCurrent=()=>{
        assertDestination();
        readSource(api,owner.filename,MAX_DEF_BYTES,owner);
        readSource(api,snd.filename,MAX_SND_BYTES,snd);
    };
    assertCurrent();
    return { defPath:owner.filename,archive,sourceGroup:selected.group,rows:selected.rows,assertCurrent };
}

module.exports={pickProjectSoundGroup};
