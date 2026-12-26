'use strict';
const {parseSndBuffer,soundBuffer}=require('./snd_reader');
function rebuildSnd(archive,entries){const parts=entries.map(entry=>soundBuffer(archive,entry)),total=24+parts.reduce((sum,part)=>sum+16+part.length,0),output=Buffer.alloc(total);archive.buffer.copy(output,0,0,24);output.writeUInt32LE(entries.length,16);output.writeUInt32LE(entries.length?24:0,20);let at=24;entries.forEach((entry,index)=>{const next=at+16+parts[index].length;output.writeUInt32LE(next,at);output.writeUInt32LE(parts[index].length,at+4);output.writeInt32LE(entry.group,at+8);output.writeInt32LE(entry.index,at+12);parts[index].copy(output,at+16);at=next});return parseSndBuffer(output,archive.filename).entries.length===entries.length?output:(()=>{throw new Error('The edited SND did not validate.')})()}
function deleteSoundsFromSnd(archive,physicalIndices){const deleted=new Set((physicalIndices||[]).map(Number).filter(Number.isInteger));if(!deleted.size)throw new Error('Select at least one sound.');for(const index of deleted)if(!archive.entries[index])throw new Error(`Physical sound ${index} no longer exists.`);return rebuildSnd(archive,archive.entries.filter(entry=>!deleted.has(entry.archiveIndex)))}
function deleteSoundsFromPackedSnd(archive, physicalIndices) {
    if (archive.entries.length!==archive.declaredCount ||
        archive.issues.some(issue=>!issue.startsWith('Duplicate sound '))) {
        throw Error('Resolve structural SND issues before deleting a whole sound group.');
    }
    let offset=24;
    for (const row of archive.entries) {
        if (row.subheaderOffset!==offset) throw Error('The SND contains nonstandard data between sound records. Group deletion was refused.');
        offset=row.dataOffset+row.dataSize;
    }
    if (offset!==archive.buffer.length) throw Error('The SND contains data after its final sound record. Group deletion was refused.');
    const bytes=deleteSoundsFromSnd(archive,physicalIndices);
    if (archive.entries.at(-1)?.nextOffset===0 && bytes.length>24) {
        const last=parseSndBuffer(bytes).entries.at(-1);
        bytes.writeUInt32LE(0,last.subheaderOffset);
    }
    return bytes;
}

function renumberSoundsInSnd(archive, physicalIndices, group, indexes) {
    const selected = new Set((physicalIndices||[]).map(Number));
    if (!selected.size || archive.entries.length!==archive.declaredCount ||
        [...selected].some(index=>!Number.isSafeInteger(index) || !archive.entries[index])) {
        throw Error('Renumbering requires a complete SND and existing physical sound rows.');
    }
    if (archive.issues.some(issue=>!/^(?:Duplicate sound |Sound .+ is not a readable RIFF\/WAVE entry\.$)/.test(issue))) {
        throw Error('Resolve structural SND issues before renumbering sound IDs.');
    }
    const ordered = [...archive.entries].sort((a,b)=>a.subheaderOffset-b.subheaderOffset);
    let previousEnd = 24;
    for (const row of ordered) {
        if (row.subheaderOffset<previousEnd) throw Error('SND sound records overlap. Renumbering was refused.');
        previousEnd=row.dataOffset+row.dataSize;
    }
    // Preserve chain offsets, padding, duplicate row order and every original WAV byte.
    const bytes = Buffer.from(archive.buffer);
    for (const index of selected) {
        const row = archive.entries[index];
        if (Number.isInteger(group)) bytes.writeInt32LE(group,row.subheaderOffset+8);
        const newIndex = indexes?.get?.(index);
        if (Number.isInteger(newIndex)) bytes.writeInt32LE(newIndex,row.subheaderOffset+12);
    }
    return bytes;
}
module.exports={rebuildSnd,deleteSoundsFromSnd,deleteSoundsFromPackedSnd,renumberSoundsInSnd};
