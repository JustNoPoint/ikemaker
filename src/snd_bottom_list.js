'use strict';

const STYLE=[
'#soundsPane[data-snd-bottom-list] { min-width:0;margin:6px 0;padding:0;border:1px solid var(--vscode-panel-border) }',
'.snd-sound-bottom { display:flex;align-items:center;gap:4px;row-gap:3px;flex-wrap:wrap;padding:4px;min-width:0;background:var(--vscode-sideBarSectionHeader-background,var(--vscode-editor-background)) }',
'.snd-sound-bottom button { min-height:24px;max-width:100%;padding:2px 6px;font-size:11px;line-height:1.2;overflow-wrap:anywhere }',
'.snd-sound-bottom button:focus-visible { outline:1px solid var(--vscode-focusBorder);outline-offset:-1px }',
'#sndSoundListToggle { display:inline-flex;align-items:center;gap:4px }',
'#sndSoundListToggle::before { content:"▾" }',
'#sndSoundListToggle[aria-expanded="false"]::before { content:"▸" }',
'#sndSoundListShown { color:var(--vscode-descriptionForeground);margin-inline-end:auto;font-size:11px }',
'#sndSoundListContent { padding:4px;min-width:0 }',
'#sndSoundListContent[hidden],.snd-sound-bottom [hidden] { display:none!important }',
'#sndSoundListContent #entries { max-height:clamp(116px,27vh,280px);overflow:auto;scroll-padding-block:4px;min-width:0 }',
'#sndSoundListContent #soundSearch { margin-bottom:3px }',
'#sndSoundListContent #sndActivateSound { margin-block:2px }',
'#sndSoundListContent .entry { padding:3px 6px }'
].join('\n');

function mount(doc,bridge,selection){
    const pane=doc.getElementById('soundsPane'), entries=doc.getElementById('entries');
    const transport=doc.querySelector('#previewPane .snd-transport');
    const organizer=doc.getElementById('organizePane'), find=organizer.querySelector('.snd-organizer-extra');
    if(!pane || !entries || !transport || !find)return;
    const findNext=find.nextSibling, mark=doc.getElementById('mark'), process=doc.getElementById('processAudio'),
        voice=doc.getElementById('splitVoiceWav');
    const bar=doc.createElement('div'), content=doc.createElement('div'), toggle=doc.createElement('button'),
        shown=doc.createElement('span');
    const markLabel=doc.createElement('span');
    pane.dataset.sndBottomList='';
    content.id='sndSoundListContent';
    bar.className='snd-sound-bottom';
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','Sound list actions');
    toggle.id='sndSoundListToggle';
    toggle.type='button';
    toggle.textContent='Sound list';
    toggle.setAttribute('aria-label','Sound list');
    toggle.setAttribute('aria-controls',content.id);
    toggle.setAttribute('aria-describedby','sndSoundListShown');
    shown.id='sndSoundListShown';
    const heading=pane.querySelector(':scope > b');
    heading?.remove();
    content.append(...pane.childNodes);
    bar.append(toggle,shown,mark,process,voice);
    pane.append(bar,content);
    transport.after(pane);

    for(const [node,label,icon] of [[mark,'Mark','✓'],[process,'Process Audio…','≋'],[voice,'Voice split…','✂']]){
        const text=node===mark?markLabel:doc.createElement('span');
        text.textContent=label;
        text.dataset.ikmActionLabel='';
        node.dataset.ikmActionIcon=icon;
        node.setAttribute('aria-label',label);
        node.replaceChildren(text);
    }
    let hidden=bridge.getState()?.sndSoundListHidden===true, inDrawer=false, returnFocus=null, openingFocus=null;
    voice.addEventListener('click',()=>{openingFocus=doc.activeElement===doc.body?null:doc.activeElement;},true);
    doc.addEventListener('focusin',event=>{
        if(openingFocus && event.target!==openingFocus && !doc.body.classList.contains('voiceDrawerOpen'))openingFocus=null;
    });
    function project(){
        const collapsed=hidden&&!inDrawer;
        if(collapsed && content.contains(doc.activeElement))toggle.focus();
        content.hidden=collapsed;
        toggle.disabled=inDrawer;
        toggle.title=inDrawer?'The sound list stays open next to Voice Cuts.':(collapsed?'Show the sound list':'Hide the sound list');
        toggle.setAttribute('aria-expanded',String(!collapsed));
        process.hidden=voice.hidden=inDrawer;
    }

    function update(){
        const total=entries.querySelectorAll('button.entry').length, label=total+' shown';
        if(shown.textContent!==label)shown.textContent=label;
        const marked=selection.marked();
        markLabel.textContent=marked?'Unmark':'Mark';
        mark.setAttribute('aria-label',marked?'Unmark current sound':'Mark current sound');
        mark.setAttribute('aria-pressed',String(marked));
    }
    toggle.onclick=()=>{
        if(inDrawer)return;
        hidden=!hidden;
        bridge.setState({...bridge.getState(),sndSoundListHidden:hidden});
        project();
    };
    mark.addEventListener('click',()=>{selection.refresh();update();});
    new MutationObserver(()=>{
        if(doc.getElementById('soundFileFilter').value==='current')selection.refresh();
        update();
    }).observe(entries,{childList:true});
    new MutationObserver(()=>{
        const opened=doc.body.classList.contains('voiceDrawerOpen');
        if(opened===inDrawer)return;
        inDrawer=opened;
        if(opened){
            returnFocus=openingFocus || (doc.activeElement===doc.body?null:doc.activeElement);
            openingFocus=null;
            content.prepend(find);
        } else {
            organizer.insertBefore(find,findNext?.parentNode===organizer?findNext:null);
        }
        project();
        if(!opened && doc.activeElement===doc.body && returnFocus){
            const target=returnFocus.isConnected && returnFocus.getClientRects().length ? returnFocus : toggle;
            target.focus();
        }
        if(!opened)returnFocus=null;
    }).observe(doc.body,{attributes:true,attributeFilter:['class']});
    project();
    update();
}

const script=()=>'\n;('+mount.toString()+')(document,vscode,{'+
    'marked:()=>Boolean(selected&&marked.has(selected.archiveIndex)),refresh:()=>soundSelectionStatus()});\n';
module.exports={STYLE,script};
