'use strict';

const { spriteTools }=require('./sff_action_icons');
const reusable=new Map(spriteTools);
const svg=shape=>'<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" fill="none" stroke="#182630" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">'+shape+'</svg>';
const sound='<path d="M3 12h6l7-6v20l-7-6H3z" fill="#f4bb69"/><path d="M20 11q6 5 0 10" stroke="#dbefff" stroke-width="2"/>';
const art={
    sndPlay:svg('<path d="M8 4v24l19-12z" fill="#59b9ff"/><path d="M10 9v13" stroke="#b9e7ff"/>'),
    sndPause:svg('<path d="M6 5h7v22H6zm13 0h7v22h-7z" fill="#ffcc69"/><path d="M8 8v15m13-15v15" stroke="#ffedbf"/>'),
    sndStop:svg('<rect x="5" y="5" width="22" height="22" rx="2" fill="#f15655"/><path d="M8 22V8h15" stroke="#ffada3"/>'),
    sndAdd:svg(sound+'<circle cx="24" cy="23" r="7" fill="#55d5b4"/><path d="M24 20v6m-3-3h6"/>'),
    sndDelete:reusable.get('deleteSprite'),
    duplicateSounds:reusable.get('duplicateSprite'),
    sndReplace:svg(sound+'<path d="M18 23h12l-3-3m3 7H18l3 3" stroke="#f4bb69" stroke-width="2.3"/>'),
    sndExport:svg('<path d="M5 3h13l5 5v21H5z" fill="#a9d8fa"/><path d="M17 21h8v-5l6 7-6 7v-5h-8z" fill="#ffcf73"/><path d="M8 16h4l4-4v10l-4-4H8z" fill="#54a7f6"/>'),
    nameEvent:reusable.get('renameGroup'),
    copyCall:svg('<rect x="4" y="4" width="19" height="23" rx="2" fill="#b2d1fa"/><path d="M11 9h17v20H11z" fill="#dfe9ff"/><path d="m17 15-3 4 3 4m5-8 3 4-3 4" stroke="#6355a8" stroke-width="2"/>')
};

const STYLE=[
'.snd-left-sound { margin:0 0 6px;min-width:0;border-bottom:1px solid var(--vscode-panel-border);padding-bottom:5px }',
'.snd-left-sound>summary { cursor:pointer;min-height:23px;padding:2px 0;font-weight:600 }',
'.snd-left-sound #sndPrimaryActions { padding:2px 0;margin:0;border:0;gap:3px }',
'.snd-left-sound #sndPrimaryActions [hidden] { display:none!important }',
'.snd-left-sound #sndPrimaryActions button { padding:2px 5px;min-height:24px;font-size:11px;line-height:1.15 }',
'html[data-ikm-action-labels="icons"] .snd-left-sound #sndPrimaryActions button { width:24px!important;min-width:24px!important;max-width:24px!important;height:24px!important }',
'.snd-left-sound button.snd-kit-art>svg { display:none;width:17px;height:17px;pointer-events:none }',
'html[data-ikm-action-labels="icons"] .snd-left-sound button.snd-kit-art>svg { display:block }',
'html[data-ikm-action-labels="icons"] .snd-left-sound button.snd-kit-art::before { content:none!important }',
'.snd-left-sound .snd-quick-nav { border:0;padding:2px 0;margin:0 }',
'.snd-left-sound .snd-position-row { display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:4px }',
'.snd-left-sound .snd-quick-status { margin:0;white-space:nowrap }',
'.snd-left-sound :is(.snd-position-row,.snd-quick-grid) button { min-height:24px;padding:1px 5px;font-size:11px }',
'.snd-left-sound .snd-quick-grid { grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;align-items:end;gap:4px }',
'.snd-left-sound .snd-quick-grid input { padding:2px 5px;min-height:24px }',
'.snd-left-sound #soundExactJump { width:auto!important;margin:0!important }',
'.snd-left-sound .snd-sound-specs,.snd-left-sound .snd-left-volume { display:flex;flex-wrap:wrap;gap:3px 7px;align-items:center;color:var(--vscode-descriptionForeground);font-size:11px;min-width:0 }',
'.snd-left-sound .snd-left-volume { margin-top:4px }',
'.snd-left-sound .snd-left-volume input { flex:1 1 54px;width:100%;max-width:140px;padding:0 }',
'.snd-left-sound #sndQuickNavStatus { margin:3px 0 0;font-size:11px;color:var(--vscode-descriptionForeground);overflow-wrap:anywhere }',
"\n.snd-left-sound #sndPrimaryActions .snd-left-transport { flex:1 0 100%;display:flex;flex-direction:column;gap:2px;margin:0;min-width:0 }\n.snd-left-sound .snd-left-play-row { display:flex;flex-wrap:wrap;align-items:center;gap:2px 7px;min-width:0 }\n.snd-left-sound .snd-left-transport label { display:inline-flex;align-items:center;gap:4px;margin:0;padding:1px 0;font-size:11px;line-height:1.2;cursor:pointer;min-width:0;overflow-wrap:anywhere }\n.snd-left-sound .snd-left-transport input[type=\"checkbox\"] { width:13px;height:13px;margin:0;flex:0 0 auto }\n.snd-left-sound #sndPrimaryActions .snd-left-transport button { flex:0 0 auto }\n.snd-left-sound .snd-left-transport :is(input[type=\"checkbox\"],button):focus-visible { outline:2px solid var(--vscode-focusBorder);outline-offset:1px }"
].join('\n');

function mount(doc, navigation, icons) {
    const list=doc.getElementById('soundsPane'), kit=doc.getElementById('sndPrimaryActions');
    const nav=doc.querySelector('#organizePane .snd-quick-nav'), grid=nav.querySelector('.snd-quick-grid');
    const go=doc.getElementById('soundExactJump'), group=doc.getElementById('soundGroupJump'), index=doc.getElementById('soundIndexJump');
    const position=doc.getElementById('soundPosition');
    const fold=doc.createElement('details'), summary=doc.createElement('summary');
    const specs=doc.createElement('div'), status=doc.createElement('p');
    fold.className='snd-left-sound';
    fold.open=true;
    summary.textContent='Sound';
    specs.className='snd-sound-specs';
    specs.setAttribute('aria-label','Selected sound format');
    status.id='sndQuickNavStatus';
    status.hidden=true;
    status.setAttribute('role','status');
    status.setAttribute('aria-live','polite');
    const volume=doc.getElementById('volume').closest('label');
    volume.classList.add('snd-left-volume');
    fold.append(summary,kit,nav,specs,volume,status);
    list.before(fold);

    for(const [id,label,accessible] of [
        ['sndAdd','Add…','Add sounds'],['sndDelete','Delete…','Delete sounds'],
        ['duplicateSounds','Duplicate…','Duplicate Sounds…'],['sndReplace','Replace…','Replace sound'],
        ['sndExport','Save WAV…','Save WAV'],['nameEvent','Name event…','Name Shared Profile Event…'],
        ['copyCall','Copy PlaySnd','Copy native PlaySnd call'],
        ['sndPlay','Play','Play'],['sndLoopPlay','Loop','Loop and play'],['sndPause','Pause','Pause'],['sndStop','Stop','Stop']
    ]){
        const button=doc.getElementById(id);
        if(!button)continue;
        button.setAttribute('aria-label',accessible);
        const text=doc.createElement('span');
        text.dataset.ikmActionLabel='';
        text.textContent=label;
        if(icons[id]){
            button.dataset.ikmActionIcon='•';
            button.classList.add('snd-kit-art');
            button.innerHTML=icons[id];
        } else button.replaceChildren();
        button.append(text);
        kit.append(button);
    }
    const autoPlayLabel=doc.getElementById('sndAutoPlay')?.closest('label');
    const loopLabel=doc.getElementById('loop')?.closest('label');
    const loopPlayBtn=doc.getElementById('sndLoopPlay');
    if(loopPlayBtn&&autoPlayLabel?.parentNode)autoPlayLabel.replaceWith(loopPlayBtn);
    if(loopPlayBtn){
        const text=loopPlayBtn.querySelector('[data-ikm-action-label]');
        if(text)text.textContent='Loop + Play';
        loopPlayBtn.title='Loop and play';
        loopPlayBtn.querySelector('svg')?.remove();
        loopPlayBtn.removeAttribute('data-ikm-action-icon');
        loopPlayBtn.classList.remove('snd-kit-art');
        if(text)text.removeAttribute('data-ikm-action-label');
    }
    const transport=doc.createElement('div');
    transport.className='snd-left-transport';
    transport.setAttribute('role','group');
    transport.setAttribute('aria-label','Auto-play and loop');
    const autoRow=doc.createElement('div'),loopRow=doc.createElement('div');
    autoRow.className=loopRow.className='snd-left-play-row';
    if(autoPlayLabel)autoRow.append(autoPlayLabel);
    if(loopLabel)loopRow.append(loopLabel);
    for(const id of ['sndPlay','sndPause','sndStop']){
        const button=doc.getElementById(id);
        if(button)loopRow.append(button);
    }
    transport.append(autoRow,loopRow);
    kit.append(transport);
    for(const [id,label] of [['sndPrevious','Prev'],['sndNext','Next']]){
        doc.getElementById(id).querySelector('[data-ikm-action-label]').textContent=label;
    }
    const positionStatus=nav.querySelector('.snd-quick-status');
    positionStatus.lastElementChild.remove();
    nav.querySelector('.snd-position-row').append(positionStatus);
    go.textContent='Go';
    go.setAttribute('aria-label','Go to Group, Index');
    go.title='Go to an exact sound ID in the current archive';
    grid.append(go);
    for(const field of [group,index]){
        field.min='-2147483648';
        field.max='2147483647';
        field.setAttribute('aria-describedby',status.id);
    }
    const component=field=>/^-?\d+$/.test(field.value) && field.validity.valid ? Number(field.value) : null;
    const speak=text=>{
        status.hidden=!text;
        status.textContent=text;
    };
    const reject=text=>{navigation.resetInputs();speak(text);};

    function jump(){
        if(!navigation.currentFile())return reject('Choose Current archive in the sound file filter first.');
        const groupNumber=component(group), indexNumber=component(index);
        if(groupNumber===null || indexNumber===null) return reject('Enter a whole Group and Index within the SND numeric range.');
        const id=groupNumber+','+indexNumber, matches=navigation.entries.filter(row=>row.identity===id), active=navigation.active();
        if(!matches.length)return reject('Sound '+id+' was not found. The current sound stays selected.');
        if(matches.length>1){
            if(matches.some(row=>row.archiveIndex===active?.archiveIndex)){
                navigation.resetInputs();
                speak('Sound '+id+' has '+matches.length+' occurrences. Keeping archive row '+(active.archiveIndex+1)+
                    '. Use the archive position slider or sound list to choose another row.');
            } else reject('Sound '+id+' has '+matches.length+' occurrences. Use the archive position slider or sound list to choose the exact row.');
            return;
        }
        const target=matches[0];
        if(target.archiveIndex!==active?.archiveIndex)navigation.go(target);
        else navigation.restoreHeading(active);
        navigation.resetInputs();
        speak(navigation.isVisible(target.archiveIndex)?'':
            'Selected '+id+' in the waveform. The current sound filters hide its list row.');
    }
    go.onclick=jump;
    group.onkeydown=index.onkeydown=event=>{
        if(event.key==='Enter'){event.preventDefault();jump();}
    };
    const positionChange=position.onchange;
    position.onchange=event=>{
        if(!navigation.currentFile())return reject('Choose Current archive before selecting a physical position.');
        speak('');
        positionChange?.call(position,event);
    };

    let last=null;
    function sync(){
        const active=navigation.active();
        go.disabled=!navigation.currentFile() || !navigation.entries.length;
        go.title=!navigation.currentFile()?'Choose Current archive in the sound file filter first.':
            !navigation.entries.length?'There are no sound entries in this SND.':'Go to an exact sound ID in the current archive';
        position.disabled=go.disabled;
        for (const field of [group,index])field.disabled=go.disabled;
        if(last===active)return;
        last=active;
        speak('');
        specs.replaceChildren();
        if(!active?.valid){specs.textContent=active?'Unreadable WAV':'No sound selected';return;}
        const {channels,sampleRate,bitsPerSample,blockAlign,dataSize}=active;
        const frames=dataSize/blockAlign;
        for(const text of [channels===1?'Mono':channels===2?'Stereo':channels+' channels',
            sampleRate.toLocaleString()+' Hz',bitsPerSample+' bit',
            Number.isSafeInteger(frames)?frames.toLocaleString()+' samples':'Sample count unavailable']){
            const value=doc.createElement('span');
            value.textContent=text;
            specs.append(value);
        }
    }
    sync();
    return {sync};
}

const script=()=>'\n; sndSoundAccordion=('+mount.toString()+')(document,{\n'+
    'entries:model.entries,active:()=>selected,currentFile:()=>soundFileFilter.value==="current",resetInputs:syncQuickNav,\n'+
    'go:item=>{activateOrganizerSound(item);sndAuditionAllowed=false;},restoreHeading:renderSoundHeading,\n'+
    'isVisible:index=>visibleFilteredEntries().some(item=>item.archiveIndex===index)\n'+
    '},'+JSON.stringify(art)+');\n';

module.exports={STYLE,script};
