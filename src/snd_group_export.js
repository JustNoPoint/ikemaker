'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { soundBuffer } = require('./snd_reader');

const fileId=stat=>stat.dev+':'+stat.ino;

function folderBinding(filename) {
    const resolved=fs.realpathSync(filename), info=fs.statSync(resolved,{bigint:true});
    if(!info.isDirectory()) throw Error('Choose a local directory for the group export.');
    return {resolved,id:fileId(info)};
}

function requireUnused(output) {
    try { fs.lstatSync(output); }
    catch(error) { if(error.code==='ENOENT') return; throw error; }
    throw Error('The group export folder already exists. Choose a different parent folder. Nothing was overwritten.');
}

async function exportGroup(api, archive, group, rows, verifySource) {
    if(archive.entries.length!==archive.declaredCount || archive.issues.some(issue=>!/^(?:Duplicate sound |Sound .+ is not a readable RIFF\/WAVE entry\.$)/.test(issue))) {
        throw Error('Resolve structural SND issues before exporting the whole group.');
    }
    const unreadable=rows.find(row=>!row.wav.valid);
    if(unreadable) throw Error('Sound '+unreadable.identity+' (row '+(unreadable.archiveIndex+1)+') is not a readable WAV. The group was not exported.');
    const files=rows.map(row=>({
        row,name:row.group+'_'+row.index+'-row-'+(row.archiveIndex+1)+'.wav'
    }));
    const picked=await api.window.showOpenDialog({title:'Choose a parent folder for exported group '+group,
        canSelectFiles:false,canSelectFolders:true,canSelectMany:false,openLabel:'Choose Export Parent'});
    if(!picked?.length) return;
    verifySource();
    if(picked.length!==1 || picked[0].scheme!=='file' || !path.isAbsolute(picked[0].fsPath)) throw Error('Choose one local directory for the group export.');
    const parent=folderBinding(picked[0].fsPath), output=path.join(parent.resolved,'SND group '+group);
    requireUnused(output);
    const detail=[archive.filename,'New folder: '+output,
        'Export all '+rows.length+' stored WAVs in group '+group+', including hidden, unmarked and duplicate rows. Pending audio edits are excluded.',
        ...files.slice(0,40).map(({row,name})=>row.identity+' (row '+(row.archiveIndex+1)+') → '+name),
        ...(files.length>40?['… and '+(files.length-40)+' more WAVs. Every filename includes its archive row.']:[])].join('\n');
    const answer=await api.window.showWarningMessage('Export sound group '+group+'?',{modal:true,detail},'Export Group WAVs');
    if(answer!=='Export Group WAVs') return;
    verifySource();
    const current=folderBinding(picked[0].fsPath);
    if(current.resolved!==parent.resolved || current.id!==parent.id) throw Error('The selected output folder changed during review. Choose it again.');
    requireUnused(output);
    fs.mkdirSync(output);
    const directoryId=fileId(fs.lstatSync(output,{bigint:true})), created=[];
    try {
        for(const {row,name} of files) {
            if(fileId(fs.lstatSync(output,{bigint:true}))!==directoryId) throw Error('The new export directory changed.');
            const target=path.join(output,name), handle=fs.openSync(target,'wx');
            try {
                created.push({target,id:fileId(fs.fstatSync(handle,{bigint:true}))});
                fs.writeFileSync(handle,soundBuffer(archive,row));
            } finally {
                fs.closeSync(handle);
            }
        }
    } catch(error) {
        try {
            if(fileId(fs.lstatSync(output,{bigint:true}))!==directoryId) throw Error('the new folder changed externally');
            for(const {target,id} of created){
                if(fileId(fs.lstatSync(target,{bigint:true}))===id) fs.unlinkSync(target);
            }
            fs.rmdirSync(output);
        } catch(_) {
            throw Error('Group export stopped. Check the partial export folder '+output+'. Existing WAVs were protected.',{cause:error});
        }
        throw Error('Group export stopped and the incomplete output was removed: '+error.message,{cause:error});
    }
    // The export is complete. An actionless notice must not hold the Viewer queue.
    void Promise.resolve().then(() => api.window.showInformationMessage(
        'Exported '+rows.length+' WAVs to '+output+'.')).catch(() => {});
}

module.exports={exportGroup};
