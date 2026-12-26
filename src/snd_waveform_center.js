'use strict';

const STYLE=[
'body[data-snd-waveform-center] #previewPane { min-width:0 }',
'body[data-snd-waveform-center] #title { margin:0 0 4px;font-size:17px;overflow-wrap:anywhere }',
'body[data-snd-waveform-center] #soundFormatStatus { font-size:11px }',
'body[data-snd-waveform-center] .snd-transport { display:grid;gap:4px;min-width:0;margin:6px 0;padding:5px }',
'body[data-snd-waveform-center] :is(.snd-wave-tools,.snd-transport-row,.snd-transport-options,.snd-wave-more) { display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-width:0 }',
'body[data-snd-waveform-center] .snd-wave-tools { border:0;margin:0;padding:0 }',
'body[data-snd-waveform-center] .snd-transport button { min-width:0;padding:2px 6px;min-height:24px;line-height:1.2;max-width:100%;overflow-wrap:anywhere }',
'html[data-ikm-action-labels="icons"] body[data-snd-waveform-center] .snd-transport button[data-ikm-action-icon] { box-sizing:border-box;min-width:27px;padding-inline:4px }',
'body[data-snd-waveform-center] .snd-transport #stop { display:inline-block!important }',
'body[data-snd-waveform-center] #sndPlayPause:not(:disabled) { color:var(--vscode-button-foreground);background:var(--vscode-button-background,var(--vscode-list-activeSelectionBackground)) }',
'body[data-snd-waveform-center] .snd-transport #wave { display:block;box-sizing:border-box;width:100%;min-width:0;margin:0;height:clamp(118px,24vh,240px);background-color:var(--vscode-editor-background);background-image:linear-gradient(to right,var(--vscode-panel-border) 1px,transparent 1px),linear-gradient(to bottom,var(--vscode-panel-border) 1px,transparent 1px);background-size:12.5% 100%,100% 25% }',
'body[data-snd-waveform-center] .snd-transport #sndSeek { min-width:74px;flex:1 1 90px;margin-inline:2px }',
'body[data-snd-waveform-center] .snd-transport-readout { min-width:0;white-space:nowrap;font-size:11px }',
'body[data-snd-waveform-center] .snd-range-readout { min-width:0;overflow-wrap:anywhere }',
'body[data-snd-waveform-center] :is(.snd-transport-options,.snd-range-tools) label { display:inline-flex;align-items:center;gap:4px;max-width:100%;font-size:11px }',
'body[data-snd-waveform-center] .snd-transport #volume { flex:none;width:72px;min-width:0 }',
'body[data-snd-waveform-center] .snd-transport select { max-width:100% }',
'body[data-snd-waveform-center] .snd-wave-more { align-items:start }',
'body[data-snd-waveform-center] .snd-wave-more details[open] { flex-basis:100% }',
'body[data-snd-waveform-center] :is(.snd-wave-more,.snd-sound-names) summary { cursor:pointer;min-height:22px;padding:3px 4px;font-size:11px;line-height:1.3 }',
'body[data-snd-waveform-center] :is(.snd-wave-more,.snd-sound-names) summary:focus-visible { outline:1px solid var(--vscode-focusBorder) }',
'body[data-snd-waveform-center] .snd-sound-names { margin:4px 0 }',
'body[data-snd-waveform-center] .snd-sound-names .toolbar { flex-wrap:wrap;gap:4px }'
].join('\n');

function mount(doc) {
    const transport=doc.querySelector('.snd-transport'), wave=doc.getElementById('wave');
    const [playback,range]=transport.querySelectorAll('.snd-transport-row');
    const options=doc.getElementById('sndTransportOptions');
    const fold=(label,contents,className)=>{
        const details=doc.createElement('details'), summary=doc.createElement('summary');
        summary.textContent=label;
        if(className) details.className=className;
        details.append(summary,contents);
        return details;
    };

    playback.before(wave);
    playback.setAttribute('role','toolbar');
    playback.setAttribute('aria-label','Transport');
    range.classList.add('snd-range-tools');
    range.setAttribute('role','group');
    range.setAttribute('aria-label','A–B range');

    for(const [id,icon,accessible,short] of [
        ['sndWaveFit','↔','Fit waveform','Fit'],
        ['sndWaveZoomOut','−','Zoom waveform out','Zoom −'],
        ['sndWaveZoomIn','+','Zoom waveform in','Zoom +'],
        ['sndWavePanLeft','←','Pan waveform left','Pan ←'],
        ['sndWavePanRight','→','Pan waveform right','Pan →'],
        ['sndWaveAmplitudeDown','↕−','Decrease waveform height','Height −'],
        ['sndWaveAmplitudeUp','↕+','Increase waveform height','Height +'],
        ['sndWaveFitSelection','A↔B','Fit A–B','Fit A–B'],
        ['sndSeekBack','−1s','Back 1 second','−1 s'],
        ['sndSeekForward','+1s','Forward 1 second','+1 s'],
        ['sndRangeA','A','Set A','Set A'],
        ['sndRangeB','B','Set B','Set B'],
        ['sndRangeClear','×','Clear Range','Clear'],
        ['sndExportRange','⇩','Save A–B WAV…','Save A–B…']
    ]) {
        const button=doc.getElementById(id), label=doc.createElement('span');
        button.setAttribute('aria-label',accessible);
        button.dataset.ikmActionIcon=icon;
        label.dataset.ikmActionLabel='';
        label.textContent=short;
        button.replaceChildren(label);
    }

    doc.getElementById('sndSeekForward').before(doc.getElementById('stop'));
    options.prepend(doc.getElementById('sndAutoPlay').closest('label'));
    options.append(doc.getElementById('freqAudition').closest('label'));
    const advanced=doc.createElement('div');
    advanced.className='snd-wave-more';
    advanced.append(fold('Playback options',options),transport.querySelector('.snd-waveform-actions'));
    transport.append(advanced);
    const names=doc.querySelector('[aria-label="Sound names"].toolbar');
    if(names) transport.after(fold('Sound names and group actions',names,'snd-sound-names'));
}

const script=()=>'\n;('+mount.toString()+')(document);\n';
module.exports={STYLE,script};
