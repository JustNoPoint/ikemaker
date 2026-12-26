'use strict';

const row = require('./viewer_status_row');
const { samplePosition } = require('./audio_sample_range');

function waveformPosition(canvas, point, state) {
  if (!point || !state.duration || !(state.zoom > 0)) return null;
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width / canvas.offsetWidth, scaleY = rect.height / canvas.offsetHeight;
  if (!scaleX || !scaleY || !canvas.clientWidth || !canvas.clientHeight) return null;
  const x = (point.x - rect.left) / scaleX - canvas.clientLeft;
  const y = (point.y - rect.top) / scaleY - canvas.clientTop;
  if (x < 0 || x >= canvas.clientWidth || y < 0 || y >= canvas.clientHeight) return null;
  return state.duration * Math.min(1, Math.max(0, state.start + x / canvas.clientWidth / state.zoom));
}

function mount(install, positionFor, framePosition) {
  const boundary = (time, direction, rate, frames) =>
    Math.max(0, Math.min(frames, framePosition(time, rate, direction)));
  const status = install(canvas, () => {
    const duration = soundDuration(), rate = selected?.sampleRate, frames = selected?.dataSize / selected?.blockAlign;
    const sampleReady = duration && selected?.valid && [1, 3].includes(selected.effectiveFormat ?? selected.format) && Number.isSafeInteger(rate) && rate > 0 &&
      Number.isSafeInteger(frames) && frames > 0 && Math.abs(frames / rate - duration) <= 1 / rate;
    const validRange = duration && sndRangeStart !== null && sndRangeEnd !== null &&
      sndRangeStart >= 0 && sndRangeEnd > sndRangeStart && sndRangeEnd <= duration;
    const range = validRange ? (sampleReady ?
      ' · ' + (boundary(sndRangeEnd, 'end', rate, frames) - boundary(sndRangeStart, 'start', rate, frames)) + ' samples selected' :
      ' · ' + (sndRangeEnd - sndRangeStart).toFixed(3) + ' s selected') : '';
    const owner = globalThis.ikemakerAirDefRoute;
    const exactOwner = owner?.available ? owner.label : '';
    return {
      camera: { duration, start: waveStart, zoom: waveZoom, rate, frames, sampleReady },
      positionTitle: 'Waveform pointer time and zero-based sample frame',
      version: model.version ? 'SND ' + model.version : '',
      versionTitle: model.version ? 'SND archive version ' + model.version : '',
      identity: selected ? 'Sound ' + selected.identity + ' · #' + selected.archiveIndex + range : 'No sound selected',
      context: exactOwner || '',
      contextTitle: exactOwner ? 'Character DEF: ' + exactOwner : ''
    };
  }, positionFor, (time, data) => {
    if (time === null) return { text: 'Position: —', title: data.positionTitle };
    const { rate, frames, sampleReady } = data.camera;
    const sample = sampleReady ? boundary(time, 'start', rate, frames) : null;
    return { text: time.toFixed(3) + ' s' + (sample === null ? '' : ' · sample ' + sample),
      title: 'Waveform pointer: ' + time.toFixed(6) + ' s' + (sample === null ? '' : ', zero-based sample frame ' + sample) };
  });
  let request = soundRequestId;
  const refresh = () => {
    if (request !== soundRequestId) { request = soundRequestId; status.clear(); }
    else status.update();
  };
  const drawBeforeStatus = draw;
  draw = function (...args) {
    const result = drawBeforeStatus.apply(this, args);
    refresh();
    return result;
  };
  new ResizeObserver(refresh).observe(canvas);
  document.addEventListener('ikemakerSndSelectionChanged', refresh);
  document.addEventListener('ikemaker-snd-destination-change', refresh);
}

const styles = () => row.styles() + '\nhtml:has(>body[data-snd-docked-tools]:not(.voiceDrawerOpen)){scroll-padding-bottom:20px}body[data-snd-docked-tools]:not(.voiceDrawerOpen){padding-bottom:20px}#ikmViewerStatus{position:fixed;inset:auto 0 0;z-index:9}body.voiceDrawerOpen>#ikmViewerStatus{display:none}#ikmViewerStatus>[data-status=position]{flex-basis:25ch}';
const script = () => '\n;(' + mount.toString() + ')(' + row.install.toString() + ',' +
  waveformPosition.toString() + ',' + samplePosition.toString() + ');\n';
module.exports = { html: row.html, styles, script };
