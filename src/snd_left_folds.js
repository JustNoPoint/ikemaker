'use strict';

const STYLE=[
'.snd-left-fold > summary { cursor:pointer;min-height:23px;padding:2px 0;font-weight:600 }',
'.snd-left-fold { min-width:0;margin:0 0 5px;padding:2px 0;border-bottom:1px solid var(--vscode-panel-border) }',
'.snd-left-fold .toolbar { gap:4px;flex-wrap:wrap;min-width:0 }',
'.snd-left-fold :is(.toolbar button,.snd-processing-buttons button) { padding:2px 6px;min-height:24px;font-size:11px;max-width:100% }',
'.snd-processing-buttons { display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:4px 0 }',
'#soundsPane #soundSelectionStatus { margin-bottom:3px }'
].join('\n');

function mount(doc,bridge,refreshMarks){
    const list=doc.getElementById('soundsPane'), sound=doc.querySelector('.snd-left-sound'),
        waveform=doc.querySelector('.snd-sample-selection'), find=doc.querySelector('.snd-organizer-extra');
    if(!list || !sound || !waveform || !find)return;

    const processing=doc.createElement('details'), summary=doc.createElement('summary'), actions=doc.createElement('div');
    processing.className='snd-left-fold snd-left-processing';
    summary.textContent='Processing & voice';
    actions.className='snd-processing-buttons';
    processing.append(summary,actions);
    waveform.classList.add('snd-left-fold');
    find.classList.add('snd-left-fold');
    find.querySelector('summary').textContent='Find & mark';
    list.before(waveform,find,processing);

    function alternate(ownerId,label,icon,afterClick){
        const owner=doc.getElementById(ownerId);
        if(!owner)return null;
        const button=doc.createElement('button'), text=doc.createElement('span');
        button.type='button';
        button.dataset.ikmActionIcon=icon;
        button.setAttribute('aria-label',label);
        text.dataset.ikmActionLabel='';
        text.textContent=label;
        button.append(text);
        button.onclick=()=>{if(!owner.disabled){owner.click();afterClick?.();}};
        const sync=()=>{
            button.disabled=owner.disabled;
            button.title=owner.title;
            const pressed=owner.getAttribute('aria-pressed');
            if(pressed!==null)button.setAttribute('aria-pressed',pressed);
            const reason=owner.getAttribute('aria-description');
            if(reason)button.setAttribute('aria-description',reason);
            else button.removeAttribute('aria-description');
        };
        new MutationObserver(sync).observe(owner,{attributes:true,attributeFilter:['disabled','title','aria-description','aria-pressed']});
        sync();
        return button;
    }

    const mark=alternate('mark','Mark current sound','✓',refreshMarks);
    if(mark)doc.getElementById('markVisibleSounds').before(mark);
    const process=alternate('processAudio','Process Audio…','≋');
    const voice=alternate('splitVoiceWav','Voice Cut Drawer…','✂');
    for(const control of [process,voice])if(control)actions.append(control);

    const saved=bridge.getState()?.sndLeftFolds || {};
    const folds={sound,waveform,find,processing};
    const defaults={sound:true,waveform:innerWidth>=1000&&innerHeight>=800,find:false,processing:false};
    for(const [name,fold] of Object.entries(folds)){
        fold.open=typeof saved[name]==='boolean'?saved[name]:defaults[name];
        let shown=fold.open;
        fold.addEventListener('toggle',()=>{
            if(shown===fold.open)return;
            shown=fold.open;
            const state=bridge.getState() || {};
            bridge.setState({...state,sndLeftFolds:{...state.sndLeftFolds,[name]:shown}});
        });
    }
}

const script=()=>'\n;('+mount.toString()+')(document,vscode,()=>soundSelectionStatus());\n';
module.exports={STYLE,script};
