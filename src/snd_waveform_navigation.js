'use strict';

const STYLE=[
'.snd-wave-gestures { display:flex;gap:4px;flex-wrap:wrap;margin:3px 0;min-width:0 }',
'.snd-wave-gestures button { min-width:0;padding:2px 6px;min-height:24px;max-width:100% }',
'.snd-wave-gestures button[aria-pressed="true"] { outline:1px solid var(--vscode-focusBorder);outline-offset:-1px;background:var(--vscode-list-activeSelectionBackground,var(--vscode-editor-selectionBackground)) }',
'#wave[data-snd-gesture="select"] { cursor:crosshair }',
'#wave[data-snd-gesture="pan"] { cursor:grab }',
'#wave[data-snd-gesture="pan"][data-snd-dragging] { cursor:grabbing }',
'#wave[data-snd-gesture="zoom"] { cursor:zoom-in }',
'#wave[data-snd-gesture] { touch-action:none }',
'#wave[data-snd-middle-pan] { cursor:grabbing }',
'.snd-wave-hint { justify-self:center;position:relative;pointer-events:none;box-sizing:border-box;height:22px;margin:-32px 0 6px;padding:2px 5px;font-size:12px;line-height:16px;background:var(--vscode-editorHoverWidget-background,var(--vscode-editor-background));color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder) }',
'.snd-wave-hint[hidden] { display:none }',
'.snd-wave-ruler { position:relative;min-width:0;height:20px;color:var(--vscode-descriptionForeground);font:11px/1.1 var(--vscode-editor-font-family,monospace);font-variant-numeric:tabular-nums;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border) }',
'.snd-wave-ruler span { position:absolute;top:0;transform:translateX(-50%);white-space:nowrap }',
'.snd-wave-ruler span:first-child { transform:none }',
'.snd-wave-ruler span:last-child { transform:translateX(-100%) }',
'.snd-wave-ruler span::after { content:"";position:absolute;top:12px;left:50%;height:5px;border-left:1px solid var(--vscode-panel-border) }',
'.snd-wave-ruler span:first-child::after { left:0 }',
'.snd-wave-ruler span:last-child::after { left:auto;right:0 }'
].join('\n');

function mount(doc, transport) {
    const wave=doc.getElementById('wave'), sidebar=doc.querySelector('.snd-sample-selection');
    const modes=doc.createElement('div'), ruler=doc.createElement('div');
    const buttons=new Map();
    let mode='select', gesture=null, rulerKey='', hintTimer=null;
    const hint=doc.createElement('div');
    hint.className='snd-wave-hint';
    hint.hidden=true;
    hint.setAttribute('role','status');
    modes.className='snd-wave-gestures';
    modes.setAttribute('role','group');
    modes.setAttribute('aria-label','Waveform pointer mode');
    ruler.className='snd-wave-ruler';
    ruler.setAttribute('role','img');
    wave.before(ruler);
    sidebar?.querySelector('summary').after(modes);
    wave.after(hint);
    wave.setAttribute('aria-label','Sound waveform. Select, pan or zoom with the chosen mode. Scroll to zoom, or drag with the middle mouse button to pan.');
    wave.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End + - Escape');

    const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
    const timeAt=(event,base)=>{
        const left=wave.getBoundingClientRect().left+wave.clientLeft;
        const fraction=clamp((event.clientX-left)/Math.max(1,wave.clientWidth),0,1);
        return base.duration*clamp(base.start+fraction/base.zoom,0,1);
    };
    function changeMode(next){
        if(gesture) cancel();
        mode=next;
        wave.dataset.sndGesture=mode;
        for(const [name,button] of buttons)button.setAttribute('aria-pressed',String(name===mode));
    }

    for(const [name,label,icon,title] of [
        ['select','Select','↖','Click to seek or drag to select a range'],
        ['pan','Pan','↔','Drag the visible waveform left or right. Middle-button drag pans in any mode.'],
        ['zoom','Zoom','⊕','Click to zoom at that time. Shift-click to zoom out.']
    ]){
        const button=doc.createElement('button'), text=doc.createElement('span');
        button.type='button';
        button.setAttribute('aria-label',label+' waveform');
        button.title=title;
        button.dataset.ikmActionIcon=icon;
        text.dataset.ikmActionLabel='';
        text.textContent=label;
        button.append(text);
        button.onclick=()=>changeMode(name);
        buttons.set(name,button);
        modes.append(button);
    }
    changeMode(mode);

    function sync(){
        const {duration,start,zoom}=transport.state();
        const width=ruler.clientWidth;
        const key=[duration,start,zoom,width].join(':');
        if(!hint.hidden && (!duration||zoom>1)){clearTimeout(hintTimer);hint.hidden=true;}
        if(rulerKey===key)return;
        rulerKey=key;
        ruler.replaceChildren();
        if(!duration){ruler.setAttribute('aria-label','Waveform time ruler. No sound loaded.');return;}
        const first=duration*start, span=duration/zoom;
        const segments=width<240?2:width<400?4:width<580?6:8;
        const digits=clamp(Math.ceil(-Math.log10(span/segments))+1,2,6);
        for(let tick=0;tick<=segments;tick++){
            const label=doc.createElement('span');
            label.style.left=(tick*100/segments)+'%';
            label.textContent=(first+span*tick/segments).toFixed(digits)+' s';
            ruler.append(label);
        }
        ruler.setAttribute('aria-label','Waveform time ruler from '+first.toFixed(digits)+' to '+(first+span).toFixed(digits)+' seconds');
    }

    function setZoom(factor,anchor){
        const {zoom}=transport.state(), next=clamp(zoom*factor,1,32);
        transport.view(anchor-1/(2*next),next);
    }

    function hintZoomFirst(){
        hint.hidden=false;
        hint.textContent='Zoom in to pan the waveform';
        clearTimeout(hintTimer);
        hintTimer=setTimeout(()=>{hint.hidden=true;hint.textContent='';hintTimer=null;},2500);
    }

    function tryPan(start,zoom){
        if(zoom<=1){hintZoomFirst();return;}
        transport.view(start,zoom);
    }

    function endGesture(){
        const pending=gesture;
        gesture=null;
        delete wave.dataset.sndDragging;
        delete wave.dataset.sndMiddlePan;
        if(pending && wave.hasPointerCapture(pending.id))wave.releasePointerCapture(pending.id);
        return pending;
    }

    function cancel(){
        const pending=endGesture();
        if(!pending || pending.request!==transport.state().request)return;
        if(pending.mode==='pan') transport.view(pending.start,pending.zoom);
        if(pending.mode==='select' && pending.dragged) transport.range(pending.rangeStart,pending.rangeEnd);
    }

    wave.addEventListener('pointerdown',event=>{
        const middle=event.button===1;
        if(event.button!==0 && !middle)return;
        if(middle)event.preventDefault();
        const base=transport.state();
        if(!event.isPrimary || gesture || !base.duration)return;
        if(middle && (event.ctrlKey || event.metaKey || event.altKey))return;
        wave.focus();
        wave.setPointerCapture(event.pointerId);
        gesture={...base,id:event.pointerId,mode:middle?'pan':mode,button:event.button,x:event.clientX,time:timeAt(event,base),dragged:false};
        wave.dataset.sndDragging='';
        if(middle)wave.dataset.sndMiddlePan='';
    });
    wave.addEventListener('mousedown',event=>{
        if(event.button===1)event.preventDefault();
    });
    wave.addEventListener('pointermove',event=>{
        const base=gesture;
        if(!base || event.pointerId!==base.id || base.request!==transport.state().request)return;
        if(!(event.buttons&(base.button===1?4:1))){cancel();return;}
        const dx=event.clientX-base.x;
        if(!base.dragged && Math.abs(dx)<4)return;
        base.dragged=true;
        if(base.mode==='pan') tryPan(base.start-dx/Math.max(1,wave.clientWidth)/base.zoom,base.zoom);
        if(base.mode==='select'){
            const time=timeAt(event,base);
            transport.range(Math.min(base.time,time),Math.max(base.time,time));
        }
    });
    wave.addEventListener('pointerup',event=>{
        if(event.pointerId!==gesture?.id)return;
        if(event.button!==gesture.button){cancel();return;}
        const base=endGesture();
        if(base.request!==transport.state().request)return;
        if(base.mode==='zoom')setZoom(event.shiftKey?.5:2,base.time/base.duration);
        if(base.mode==='pan'){
            const dx=event.clientX-base.x;
            if(base.dragged || Math.abs(dx)>=4)tryPan(base.start-dx/Math.max(1,wave.clientWidth)/base.zoom,base.zoom);
        }
        if(base.mode==='select'){
            if(base.dragged || Math.abs(event.clientX-base.x)>=4){
                const time=timeAt(event,base);
                if(time!==base.time)transport.range(Math.min(base.time,time),Math.max(base.time,time));
                else transport.range(base.rangeStart,base.rangeEnd);
            }
            transport.seek(base.time);
        }
    });
    for(const eventName of ['pointercancel','lostpointercapture'])wave.addEventListener(eventName,event=>{
        if(event.pointerId===gesture?.id)cancel();
    });
    doc.defaultView?.addEventListener('blur',()=>{if(gesture)cancel();});
    wave.addEventListener('wheel',event=>{
        const base=transport.state();
        if(event.ctrlKey || event.metaKey || event.altKey || gesture || !base.duration || !event.deltaY)return;
        event.preventDefault();
        const next=clamp(base.zoom*(event.deltaY<0?2:.5),1,32);
        if(next===base.zoom)return;
        const anchor=timeAt(event,base)/base.duration;
        const fraction=(anchor-base.start)*base.zoom;
        transport.view(anchor-fraction/next,next);
    },{passive:false});
    wave.addEventListener('keydown',event=>{
        if(event.altKey || event.metaKey || event.ctrlKey)return;
        const state=transport.state(), direction={ArrowLeft:-1,ArrowRight:1}[event.key];
        if(event.key==='Escape' && gesture){event.preventDefault();cancel();return;}
        if(!state.duration)return;
        const sign=['+','='].includes(event.key)?1:['-','_'].includes(event.key)?-1:0;
        const seconds={j:state.position-1,l:state.position+1,Home:0,End:state.duration}[event.key];
        if(!direction && !sign && seconds===undefined && !['a','b'].includes(event.key.toLowerCase()))return;
        event.preventDefault();
        event.stopPropagation();
        if(gesture)return;
        if(sign){setZoom(sign>0?2:.5,state.start+1/(2*state.zoom));return;}
        if(seconds!==undefined){transport.seek(seconds);return;}
        if(direction && mode==='pan'){
            tryPan(state.start+direction*(event.shiftKey?1:.25)/state.zoom,state.zoom);return;
        }
        if(direction){transport.seek(state.position+direction*(event.shiftKey?.5:.05));return;}
        transport.mark(event.key.toLowerCase());
    });
    new ResizeObserver(sync).observe(ruler);
    sync();
    return {sync,reset:()=>{endGesture();clearTimeout(hintTimer);hint.hidden=true;}};
}

const script=()=>'\n; sndWaveNavigation=('+mount.toString()+')(document,{\n'+
    'state:()=>({duration:soundDuration(),start:waveStart,zoom:waveZoom,position:audio.currentTime||0,'+
    'request:soundRequestId,rangeStart:sndRangeStart,rangeEnd:sndRangeEnd}),\n'+
    'view:(start,zoom)=>{waveZoom=zoom;waveStart=clampWaveStart(start);draw();},\n'+
    'seek:time=>{suppressPausedRangeRestart=audio.paused;seekSound(time,false);},\n'+
    'mark:edge=>{suppressPausedRangeRestart=audio.paused;document.getElementById(edge==="a"?"sndRangeA":"sndRangeB").click();},\n'+
    'range:(start,end)=>{suppressPausedRangeRestart=audio.paused;sndRangeStart=start;sndRangeEnd=end;'+
    'updateSoundTransport(false);refreshSndControlAvailability();}\n'+
    '});\n';

module.exports={STYLE,script};
