'use strict';

const { LIMITS } = require('./gif_video_metadata');

const PRESETS = Object.freeze({
  'engine-webm-vp9':Object.freeze({ extension:'.webm', format:'webm', encoder:'libvpx-vp9', codec:'vp9',
    quality:Object.freeze({ compact:34, balanced:24, high:16 }), options:['-row-mt','1','-b:v','0','-deadline','good','-cpu-used','4'] }),
  'share-mp4-h264':Object.freeze({ extension:'.mp4', format:'mp4', encoder:'libx264', codec:'h264',
    quality:Object.freeze({ compact:28, balanced:18, high:13 }), options:['-profile:v','high','-preset','fast','-movflags','+faststart'] })
});

function normalizeSettings(settings = {}) {
  const { preset = 'engine-webm-vp9', timing = 'preserve', fps = 100, matte = '#000000',
    scalePercent = 100, scaleFilter = 'nearest', quality = 'balanced' } = settings;
  const uniformMs = timing === 'uniform' ? settings.uniformMs : null;
  if (!Object.hasOwn(PRESETS,preset) || !['preserve','browser','uniform'].includes(timing) ||
      ![100,60].includes(fps) || typeof matte !== 'string' || !/^#[a-f0-9]{6}$/i.test(matte) ||
      !Number.isInteger(scalePercent) || scalePercent < 25 || scalePercent > 200 ||
      !['nearest','smooth'].includes(scaleFilter) || !['compact','balanced','high'].includes(quality) ||
      (timing === 'uniform' && (!Number.isInteger(uniformMs) || uniformMs < 10 || uniformMs > 10_000))) {
    throw Error('Choose a supported preset, frame rate, quality and six-digit matte color. Scale must be 25–200% and uniform delay 10–10,000 ms.');
  }
  return Object.freeze({ preset,timing,uniformMs,fps,matte:matte.toLowerCase(),scalePercent,scaleFilter,quality });
}

function planTimeline(metadata, settings) {
  const normalized = normalizeSettings(settings);
  const { preset,timing,uniformMs,fps,scalePercent } = normalized;
  const { width,height,loopCount } = metadata;
  const scaledWidth = Math.max(1,Math.round(width*scalePercent/100)), scaledHeight = Math.max(1,Math.round(height*scalePercent/100));
  const padRight = scaledWidth % 2, padBottom = scaledHeight % 2;
  const outputWidth = scaledWidth + padRight, outputHeight = scaledHeight + padBottom;
  if (outputWidth > LIMITS.width || outputHeight > LIMITS.height) throw Error('Scaled and padded video must fit 1920 × 1080 pixels.');
  let effectiveMs = 0, declaredKnownMs = 0, missingDelayFrames = 0, outputFrames = 0, maxTimingErrorMs = 0, timingAdjustedFrames = 0, oneTickMinimumFrames = 0;
  const frames = metadata.frames.map(({ delayCs },index) => {
    const declaredMs = delayCs === null ? null : delayCs * 10;
    if (declaredMs === null) missingDelayFrames++;
    else declaredKnownMs += declaredMs;
    const duration = timing === 'uniform' ? uniformMs : (delayCs === null || delayCs === 0 || (timing === 'browser' && delayCs === 1)) ? 100 : declaredMs;
    if (declaredMs !== duration) timingAdjustedFrames++;
    const startMs = effectiveMs, outputIndex = outputFrames;
    effectiveMs += duration;
    // Keep each authored frame visible even when its delay is shorter than a video tick.
    const roundedEnd = Math.round(effectiveMs*fps/1000);
    if (roundedEnd <= outputIndex) oneTickMinimumFrames++;
    outputFrames = Math.max(outputIndex+1,roundedEnd);
    const encodedStartMs = outputIndex * 1000 / fps;
    const encodedMs = (outputFrames - outputIndex) * 1000 / fps;
    maxTimingErrorMs = Math.max(maxTimingErrorMs, Math.abs(outputFrames*1000/fps - effectiveMs));
    return Object.freeze({ index,declaredMs,effectiveMs:duration,encodedMs,startMs,encodedStartMs,outputIndex,repeat:outputFrames-outputIndex });
  });
  if (effectiveMs > LIMITS.durationMs || outputFrames * 1000 / fps > LIMITS.durationMs ||
      outputWidth * outputHeight * outputFrames > LIMITS.outputPixels) throw Error('One converted cycle exceeds the 60-second or encoded-pixel budget.');
  if (outputWidth * outputHeight * frames.length > LIMITS.previewPixels) throw Error('Scaled artwork exceeds the decoded preview budget. Choose a smaller scale.');
  return Object.freeze({ ...normalized,width,height,scaledWidth,scaledHeight,outputWidth,outputHeight,padRight,padBottom,
    loopCount,declaredMs:missingDelayFrames ? null : declaredKnownMs, declaredKnownMs,missingDelayFrames,
    effectiveMs,encodedMs:outputFrames*1000/fps,inputFrames:frames.length,outputFrames,maxTimingErrorMs,timingAdjustedFrames,oneTickMinimumFrames,
    opaqueDisposal2Frames:metadata.frames.filter(frame=>frame.disposal===2 && frame.transparentIndex===null).length,
    alpha:'flattened',format:PRESETS[preset].format,codec:PRESETS[preset].codec,frames:Object.freeze(frames) });
}

function compositeMatte(rgba, plan) {
  const { width,height,outputWidth,outputHeight,matte } = plan;
  if (rgba.length !== width * height * 4) throw Error('Decoded GIF frame has an unexpected size.');
  const rgb = Buffer.from(matte.slice(1),'hex'), out = Buffer.allocUnsafe(outputWidth * outputHeight * 3);
  for (let y=0;y<outputHeight;y++) for (let x=0;x<outputWidth;x++) {
    const target = (y*outputWidth+x)*3, at = (y*width+x)*4;
    const alpha = x<width && y<height ? rgba[at+3] : 0;
    for (let channel=0;channel<3;channel++) out[target+channel] = alpha === 0 ? rgb[channel] :
      alpha === 255 ? rgba[at+channel] : Math.round((rgba[at+channel]*alpha + rgb[channel]*(255-alpha))/255);
  }
  return out;
}

module.exports = { PRESETS, normalizeSettings, planTimeline, compositeMatte };
