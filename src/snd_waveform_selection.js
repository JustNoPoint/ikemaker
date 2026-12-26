'use strict';

const { samplePosition }=require('./audio_sample_range');

const STYLE=[
'.snd-sample-selection { margin:4px 0;min-width:0 }',
'.snd-sample-selection summary { cursor:pointer;min-height:22px;padding:3px 0 }',
'.snd-sample-selection .snd-sample-fields { display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;padding:4px 0 }',
'.snd-sample-selection label { min-width:0;display:grid;align-content:start;gap:2px;font-size:11px }',
'.snd-sample-selection input { min-width:0;width:100%;box-sizing:border-box;font:inherit }',
'.snd-sample-selection :is(output,p) { margin:0;min-width:0;overflow-wrap:anywhere;font-size:11px }'
].join('\n');

function mount(doc, transport, framePosition) {
    const anchor=doc.querySelector('#organizePane .snd-organizer-extra');
    if(!anchor)return null;
    const details=doc.createElement('details');
    details.className='snd-sample-selection';
    details.innerHTML='<summary>Waveform &amp; selection</summary><div class="snd-sample-fields">'+
      '<label>Current sample<input id="sndCurrentSample" type="number" step="1" min="0" title="Seek to a zero-based sample position" aria-describedby="sndSampleStatus"></label>'+
      '<output id="sndSampleCount">0 samples selected</output>'+
      '<label>Start (s)<input id="sndStartSeconds" type="number" step="any" min="0" aria-describedby="sndSampleStatus"></label>'+
      '<label>End (s)<input id="sndEndSeconds" type="number" step="any" min="0" aria-describedby="sndSampleStatus"></label>'+
      '</div><p id="sndSampleStatus" role="status" aria-live="polite"></p>';
    anchor.before(details);
    const [now,start,end]=details.querySelectorAll('input');
    const inputs=[now,start,end], count=doc.getElementById('sndSampleCount'), status=doc.getElementById('sndSampleStatus');
    const edited=new Set();
    let revision=null;
    const seconds=value=>value===null?'':String(Number(value.toFixed(6)));
    const boundary=(value,kind,rate,frames)=>Math.min(frames,Math.max(0,framePosition(value,rate,kind)));

    function sync(){
        const {ready,request,rate,frames,position,rangeStart,rangeEnd}=transport.state();
        if (revision!==request) {
            revision=request;
            edited.clear();
            status.textContent='';
        }
        now.max=ready?String(frames):'0';
        start.max=end.max=ready?String(frames/rate):'0';
        for(const input of inputs) input.disabled=!ready;
        if(!edited.has(now)) now.value=ready?String(Math.min(frames,Math.round(position*rate))):'';
        if(!edited.has(start)) start.value=ready?seconds(rangeStart):'';
        if(!edited.has(end)) end.value=ready?seconds(rangeEnd):'';
        const selected=ready && rangeStart!==null && rangeEnd!==null && rangeEnd>rangeStart ?
            boundary(rangeEnd,'end',rate,frames)-boundary(rangeStart,'start',rate,frames) : 0;
        const text=selected.toLocaleString()+' '+(selected===1?'sample':'samples')+' selected';
        if(count.textContent!==text)count.textContent=text;
    }

    function complete(input){
        if(!edited.delete(input))return;
        const {ready,request,rate,frames,rangeStart,rangeEnd}=transport.state();
        if(!ready || request!==revision){sync();return;}
        const reject=message=>{sync();status.textContent=message;};
        const raw=input.value, value=raw===''?null:Number(raw);
        if(input.validity.badInput) return reject('Enter a valid number.');
        status.textContent='';
        if(input===now){
            if(!Number.isSafeInteger(value) || value<0 || value>frames) return reject('Enter a whole sample position from 0 through '+frames+'.');
            transport.seek(value/rate);
        } else {
            if(raw===seconds(input===start?rangeStart:rangeEnd)){sync();return;}
            if(value!==null && (!Number.isFinite(value) || value<0 || value>frames/rate)) {
                return reject('Enter a time within the sound, in seconds.');
            }
            const kind=input===start?'start':'end';
            const aligned=value===null?null:boundary(value,kind,rate,frames)/rate;
            const nextStart=input===start?aligned:rangeStart, nextEnd=input===end?aligned:rangeEnd;
            if(nextStart!==null && nextEnd!==null && nextEnd<=nextStart) return reject('End must follow Start. The previous range is still selected.');
            transport.range(nextStart,nextEnd);
        }
        sync();
    }

    for(const input of inputs){
        input.addEventListener('input',()=>{edited.add(input);status.textContent='';});
        input.addEventListener('change',()=>complete(input));
        input.addEventListener('keydown',event=>{
            if(event.key==='Enter'){event.preventDefault();complete(input);}
            if(event.key==='Escape' && edited.delete(input)){event.preventDefault();status.textContent='';sync();}
        });
    }
    sync();
    return {sync};
}

const script=()=>'\n; sndSampleControls=('+mount.toString()+')(document,{\n'+
    'state:()=>{const rate=selected?.sampleRate,frames=selected?.dataSize/selected?.blockAlign;'+
    'return {ready:Boolean(soundDuration()&&Number.isSafeInteger(rate)&&rate>0&&Number.isSafeInteger(frames)&&frames>0),'+
    'request:soundRequestId,rate,frames,position:audio.currentTime||0,rangeStart:sndRangeStart,rangeEnd:sndRangeEnd};},\n'+
    'seek:time=>{suppressPausedRangeRestart=audio.paused;seekSound(time,false);},\n'+
    'range:(start,end)=>{suppressPausedRangeRestart=audio.paused;sndRangeStart=start;sndRangeEnd=end;'+
    'updateSoundTransport(false);refreshSndControlAvailability();}\n'+
    '},'+samplePosition.toString()+');\n';

module.exports={STYLE,script};
