'use strict';

const { soundPeaks, wavDataUri, wavInfo } = require('./snd_reader');
const { samplePosition, sampleRange } = require('./audio_sample_range');

const MAX_AUDIO_BYTES = 64 * 1024 * 1024;

function clip(bytes) {
    const info = wavInfo(bytes);
    if (!info.valid || !info.blockAlign) return null;
    return {
        sampleRate: info.sampleRate,
        durationSeconds: info.durationSeconds,
        frames: info.dataSize / info.blockAlign,
        channels: info.channels,
        bitsPerSample: info.bitsPerSample,
        peaks: soundPeaks({ buffer: bytes }, { dataOffset:0, dataSize:bytes.length, wav:info }, 144, 8192),
        uri: bytes.length<=MAX_AUDIO_BYTES ? wavDataUri(bytes) : '',
        audioUnavailable: bytes.length>MAX_AUDIO_BYTES ? 'This clip exceeds the 64 MB audition limit.' : ''
    };
}

function draw(canvas, clip, range, position, processed) {
    const ctx=canvas.getContext('2d'), width=canvas.width, height=canvas.height, center=height/2;
    const color=getComputedStyle(canvas);
    const theme=(name,fallback)=>color.getPropertyValue(name).trim() || fallback;
    ctx.clearRect(0,0,width,height);
    if (!clip) return;
    if (range && clip.frames) {
        const a=range.start*width/clip.frames, b=range.end*width/clip.frames;
        ctx.fillStyle=theme('--vscode-editor-selectionBackground','#30475f');
        ctx.fillRect(a,0,b-a,height);
        ctx.strokeStyle=theme('--vscode-focusBorder','#80bde7');
        ctx.beginPath();
        ctx.moveTo(a,0); ctx.lineTo(a,height);
        ctx.moveTo(b,0); ctx.lineTo(b,height);
        ctx.stroke();
    }
    ctx.strokeStyle=theme('--vscode-descriptionForeground','#a0adc0');
    ctx.beginPath();
    ctx.moveTo(0,center); ctx.lineTo(width,center);
    ctx.stroke();
    ctx.strokeStyle=processed?theme('--vscode-charts-green','#65bb94'):theme('--vscode-charts-blue','#78bafa');
    ctx.beginPath();
    for (const [index,peak] of clip.peaks.entries()) {
        const x=(index+.5)*width/clip.peaks.length, extent=Math.min(1,peak)*(center-3);
        ctx.moveTo(x,center-extent);
        ctx.lineTo(x,center+extent);
    }
    ctx.stroke();
    if (Number.isFinite(position) && position>0 && clip.durationSeconds>0) {
        const x=Math.min(width,position*width/clip.durationSeconds);
        ctx.strokeStyle=theme('--vscode-charts-yellow','#edc166');
        ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,height); ctx.stroke();
    }
}

function clientScript() {
    return 'const paintAuditionWave=' + draw.toString() + ',samplePosition=' + samplePosition.toString() +
        ',auditionSampleRange=' + sampleRange.toString() + ';';
}

module.exports = { clip, clientScript };
