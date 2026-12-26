'use strict';

const actions = [
    { id:'sndSelectAllSamples', label:'Select all samples' },
    { id:'sndWaveDeselect', label:'Deselect' },
    { id:'sndWaveRemoveSelected', label:'Remove selected…', operation:'removeSelection', range:true },
    { id:'sndWaveFillSilence', label:'Fill silence…', operation:'fillSilence', range:true },
    { id:'sndWaveFadeIn', label:'Fade in…', operation:'fadeIn', range:true },
    { id:'sndWaveFadeOut', label:'Fade out…', operation:'fadeOut', range:true },
    { id:'sndWaveResample', label:'Resample…', operation:'resample', title:'Review resampling each target’s entire clip' },
    { id:'sndWaveSaveChanges', label:'Save changes…', draft:'save' },
    { id:'sndWaveDiscardChanges', label:'Discard changes…', draft:'discard' }
];

function rangeValid(range, duration) {
    const start=range?.start, end=range?.end;
    return Number.isFinite(start) && Number.isFinite(end) && start>=0 && end>start && end<=duration;
}

function html() {
    return '<details class="snd-waveform-actions"><summary>Waveform actions</summary><div class="toolbar">' +
        actions.map(({id,label,title})=>`<button type="button" id="${id}" aria-label="${label}" title="${title || label}">${label}</button>`).join('') +
        '</div></details>';
}

module.exports = { actions, rangeValid, html };
