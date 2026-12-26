'use strict';

const fs = require('node:fs');
const io = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { inspectGifBytes, LIMITS } = require('./gif_video_metadata');
const { PRESETS, normalizeSettings, planTimeline, compositeMatte } = require('./gif_video_model');
const { rgbaPng } = require('./sff_reader');
const { transactionalWrite } = require('./mutation_safety');

const PROCESS_TIMEOUT = 180_000;
const TOOL_LIMIT = 512 * 1024 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const pngUri = bytes => 'data:image/png;base64,' + bytes.toString('base64');
const startup = ['-hide_banner','-v','error','-nostdin','-xerror'];
const statSeal = stat => [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');

async function readSealed(filename, maxBytes, keepBytes, signal) {
  signal?.throwIfAborted();
  const location = path.resolve(filename);
  const discovered = await io.lstat(location,{ bigint:true });
  if (!discovered.isFile() || discovered.isSymbolicLink() || path.relative(location,await io.realpath(location))) {
    throw Error('Choose a direct file for video conversion.');
  }
  const file = await io.open(location,'r');
  try {
    const first = await file.stat({ bigint:true });
    if (!first.isFile() || statSeal(first) !== statSeal(discovered) || first.size <= 0n || first.size > BigInt(maxBytes)) {
      throw Error('The file is unavailable, changed or exceeds its conversion byte limit.');
    }
    const hash = createHash('sha256'), chunks = keepBytes ? [] : null;
    let length = 0;
    for await (const chunk of file.createReadStream({ autoClose:false, highWaterMark:512*1024, signal })) {
      length += chunk.length;
      if (length > maxBytes) throw Error('The file exceeded its conversion byte limit while being read.');
      hash.update(chunk);
      chunks?.push(chunk);
    }
    const last = await file.stat({ bigint:true });
    const live = await io.lstat(location,{ bigint:true });
    if (length !== Number(first.size) || statSeal(first) !== statSeal(last) || statSeal(first) !== statSeal(live)) {
      throw Error('The file changed while being read. Choose it again.');
    }
    return { filename:location, identity:statSeal(first), byteHash:hash.digest('hex'), byteLength:length,
      ...(chunks ? { bytes:Buffer.concat(chunks,length) } : {}) };
  } finally { await file.close(); }
}

function run(executable, args, { signal, timeout = PROCESS_TIMEOUT, maxStdout = 1_048_576, input } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject) => {
    const child = spawn(executable,args,{ windowsHide:true, shell:false, stdio:[input?'pipe':'ignore','pipe','pipe'] });
    let stdout = [], size = 0, stderr = Buffer.alloc(0), failure;
    const stop = error => { if (!failure) failure = error; child.kill(); };
    const abort = () => stop(signal.reason || Error('Video conversion was cancelled.'));
    const timer = setTimeout(() => stop(Error('The video tool exceeded its time budget.')),timeout);
    signal?.addEventListener('abort',abort,{ once:true });
    if (signal?.aborted) abort();
    child.on('error',error=>{ failure ||= Error('The configured video tool could not run: '+error.message); });
    child.stdout.on('data',chunk=>{
      size += chunk.length;
      if (size > maxStdout) { stop(Error('The video tool exceeded its output budget.')); return; }
      stdout.push(chunk);
    });
    child.stderr.on('data',chunk=>{ stderr = Buffer.concat([stderr,chunk]).subarray(-8192); });
    const feeding = input ? pipeline(Readable.from(input),child.stdin).catch(error=>{
      if (!['EPIPE','ERR_STREAM_PREMATURE_CLOSE','ERR_STREAM_DESTROYED'].includes(error.code)) stop(error);
    }) : Promise.resolve();
    child.once('close',async code=>{
      clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      await feeding;
      if (failure || code !== 0) reject(failure || Error('Video tool failed: '+(stderr.toString().trim() || String(code))));
      else resolve(Buffer.concat(stdout));
    });
  });
}

async function resolveFfmpeg(configured) {
  const command = configured || 'ffmpeg';
  const executable = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  if (path.isAbsolute(command)) return io.realpath(command);
  if (!/^ffmpeg(?:\.exe)?$/i.test(command)) throw Error('Set ikemenZss.ffmpegPath to an absolute FFmpeg executable.');
  for (const directory of String(process.env.PATH || '').split(path.delimiter).map(value=>value.replace(/^"(.*)"$/,'$1'))) {
    if (!path.isAbsolute(directory)) continue;
    try { return await io.realpath(path.join(directory,executable)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw Error('FFmpeg was not found. Set ikemenZss.ffmpegPath to an absolute FFmpeg executable.');
}

async function probeTools(configured, { signal } = {}) {
  const ffmpeg = await resolveFfmpeg(configured);
  const probeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const ffprobe = await io.realpath(path.join(path.dirname(ffmpeg),probeName)).catch(error=>{
    if (error.code === 'ENOENT') throw Error('A matching ffprobe executable is required beside FFmpeg.');
    throw error;
  });
  const files = await Promise.all([ffmpeg,ffprobe].map(filename=>readSealed(filename,TOOL_LIMIT,false,signal)));
  const version = async (filename, tool) => {
    const line = (await run(filename,['-version'],{ signal, timeout:10_000 })).toString().split(/\r?\n/,1)[0];
    const match = new RegExp('^'+tool+' version (\\S+)').exec(line);
    if (!match) throw Error('Configured tool did not identify itself as '+tool+'.');
    return { line, release:match[1] };
  };
  const identities = await Promise.all([version(ffmpeg,'ffmpeg'),version(ffprobe,'ffprobe')]);
  if (identities[0].release !== identities[1].release) throw Error('FFmpeg and ffprobe must be from the same release.');
  const [encoders,decoders] = await Promise.all(['-encoders','-decoders'].map(flag=>run(ffmpeg,['-hide_banner',flag],{ signal, timeout:10_000 })));
  const available = (inventory,key) => new RegExp('^\\s*V[^\\s]*\\s+'+key+'\\s','m').test(inventory.toString());
  const presets = Object.fromEntries(Object.entries(PRESETS).map(([key,value])=>{
    const supported = available(encoders,value.encoder) && available(decoders,value.codec) && available(decoders,'gif');
    return [key,Object.freeze({ available:supported,reason:supported?'':'FFmpeg must provide GIF decoding and '+value.encoder+' encoding with '+value.codec+' decoding.' })];
  }));
  await assertToolFiles(files,signal);
  return Object.freeze({ ffmpeg,ffprobe,presets:Object.freeze(presets),versions:Object.freeze(identities.map(value=>value.line)),
    files:Object.freeze(files.map(Object.freeze)) });
}

async function assertToolFiles(files, signal) {
  await Promise.all(files.map(async proof=>{
    const current = await readSealed(proof.filename,TOOL_LIMIT,false,signal);
    if (current.identity !== proof.identity || current.byteHash !== proof.byteHash) throw Error('The configured FFmpeg or ffprobe changed. Review conversion again.');
  }));
}

async function inspectGif(filename, { signal } = {}) {
  const sealed = await readSealed(filename,LIMITS.sourceBytes,true,signal);
  const metadata = inspectGifBytes(sealed.bytes);
  return Object.freeze({ filename:sealed.filename, identity:sealed.identity, metadata });
}

async function sourceBytes(source, signal, keepBytes = false) {
  const current = await readSealed(source.filename,LIMITS.sourceBytes,keepBytes,signal);
  if (current.identity !== source.identity || current.byteHash !== source.metadata.byteHash) throw Error('The original GIF changed. Choose it again.');
  return current.bytes;
}

async function rgbaFrame(file, index, bytesPerFrame) {
  const buffer = Buffer.allocUnsafe(bytesPerFrame);
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesRead } = await file.read(buffer,offset,buffer.length-offset,index*bytesPerFrame+offset);
    if (!bytesRead) throw Error('A staged GIF frame is incomplete.');
    offset += bytesRead;
  }
  return buffer;
}

async function storedFrame(filename,index,width,height) {
  const file = await io.open(filename,'r');
  try { return await rgbaFrame(file,index,width*height*4); }
  finally { await file.close(); }
}

async function* repeatFrames(raw, plan, signal) {
  const file = await io.open(raw,'r');
  const originalCanvas = { ...plan, outputWidth:plan.width, outputHeight:plan.height };
  try {
    for (const { index,repeat } of plan.frames) {
      signal?.throwIfAborted();
      const rgb = compositeMatte(await rgbaFrame(file,index,plan.width*plan.height*4),originalCanvas);
      for (let tick=0;tick<repeat;tick++) yield rgb;
    }
  } finally { await file.close(); }
}

function formatFilter(plan) {
  const filters = [];
  if (plan.scalePercent !== 100) filters.push(`scale=${plan.scaledWidth}:${plan.scaledHeight}:flags=${plan.scaleFilter==='nearest'?'neighbor':'bilinear'}`,'format=rgb24');
  if (plan.padRight || plan.padBottom) filters.push(`pad=${plan.outputWidth}:${plan.outputHeight}:0:0:color=0x${plan.matte.slice(1)}`,'format=rgb24');
  filters.push('scale=flags=neighbor:out_color_matrix=bt709:out_range=tv','format=yuv420p');
  return filters.join(',');
}

async function verifyOutput(filename, sampled, plan, tools, signal) {
  const entries = 'format=format_name,duration:stream=width,height,codec_type,codec_name,pix_fmt,nb_read_frames,color_space,color_range,color_transfer,color_primaries:frame=best_effort_timestamp_time,pkt_duration_time,duration_time';
  const text = await run(tools.ffprobe,['-v','error','-count_frames','-show_entries',entries,'-of','json',filename],{ signal,maxStdout:4*1024*1024 });
  const probe = JSON.parse(text), stream = probe.streams?.[0], frames = probe.frames || [];
  const bt709Tag = value => !value || value === 'unknown' || value === 'bt709';
  if (probe.streams?.length !== 1 || stream.codec_type !== 'video' || stream.codec_name !== plan.codec || stream.pix_fmt !== 'yuv420p' ||
      stream.width !== plan.outputWidth || stream.height !== plan.outputHeight || Number(stream.nb_read_frames) !== plan.outputFrames ||
      !probe.format?.format_name?.split(',').includes(plan.format) || frames.length !== plan.outputFrames ||
      stream.color_space !== 'bt709' || stream.color_range !== 'tv' || !bt709Tag(stream.color_transfer) || !bt709Tag(stream.color_primaries)) {
    throw Error('Encoded video did not match its reviewed container, codec, color tags, frame count or dimensions.');
  }
  const timestamps = frames.map(frame=>Number(frame.best_effort_timestamp_time)*1000), durationMs = Number(probe.format.duration)*1000;
  const last = frames.at(-1);
  const lastDuration = Number(last.duration_time ?? last.pkt_duration_time) * 1000;
  const finalHoldMs = durationMs - timestamps.at(-1);
  if (!Number.isFinite(durationMs) || Math.abs(durationMs-plan.encodedMs)>1.1 || timestamps.some((value,index)=>
    !Number.isFinite(value) || Math.abs(value-index*1000/plan.fps)>1.1 || (index>0 && value<=timestamps[index-1])) ||
      finalHoldMs <= 0 || (Number.isFinite(lastDuration) && (lastDuration <= 0 || Math.abs(lastDuration-finalHoldMs)>1.1))) {
    throw Error('Encoded video timestamps or final-frame duration did not match the reviewed timing.');
  }
  const sampleBytes = plan.outputWidth * plan.outputHeight * plan.inputFrames * 4;
  const selected = plan.frames.map(row=>'eq(n\\,'+row.outputIndex+')').join('+');
  await run(tools.ffmpeg,[...startup,'-n','-err_detect','explode','-i',filename,'-map','0:v:0','-vf','select='+selected,
    '-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','-fs',String(sampleBytes+1),sampled],{ signal });
  if ((await io.stat(sampled)).size !== sampleBytes) throw Error('The full decoded video did not provide every reviewed preview frame.');
  return { durationMs, timestamps };
}

async function encodeCandidate(source, settings, tools, { signal } = {}) {
  const normalized = normalizeSettings(settings), format = PRESETS[normalized.preset];
  if (!tools?.presets?.[normalized.preset]?.available) throw Error(tools?.presets?.[normalized.preset]?.reason || 'Review the configured FFmpeg and ffprobe first.');
  const plan = planTimeline(source.metadata,normalized);
  const originalBytes = await sourceBytes(source,signal,true);
  await assertToolFiles(tools.files,signal);
  const directory = await io.mkdtemp(path.join(os.tmpdir(),'ikemaker-gif-video-'));
  const original = path.join(directory,'original.gif'), raw = path.join(directory,'source.rgba'), sampled = path.join(directory,'sampled.rgba');
  const filename = path.join(directory,'candidate'+format.extension);
  let disposed = false, retained = false;
  const dispose = async () => { disposed = true; await io.rm(directory,{ recursive:true,force:true,maxRetries:4,retryDelay:100 }); };
  try {
    await io.writeFile(original,originalBytes,{ flag:'wx' });
    await run(tools.ffmpeg,[...startup,'-n','-ignore_loop','1','-min_delay','0','-i',original,'-map','0:v:0',
      '-fps_mode','passthrough','-pix_fmt','rgba','-f','rawvideo','-fs',String(plan.width*plan.height*plan.inputFrames*4+1),raw],{ signal });
    if ((await io.stat(raw)).size !== plan.width*plan.height*plan.inputFrames*4) throw Error('GIF metadata and decoder disagree on the authored frame count.');
    await run(tools.ffmpeg,[...startup,'-n','-f','rawvideo','-pixel_format','rgb24','-video_size',plan.width+'x'+plan.height,
      '-framerate',String(plan.fps),'-i','pipe:0','-map','0:v:0','-an','-map_metadata','-1','-vf',
      formatFilter(plan),'-c:v',format.encoder,'-crf',String(format.quality[plan.quality]),...format.options,
      '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv',
      '-fs',String(LIMITS.outputBytes),'-f',format.format,filename],{ signal,input:repeatFrames(raw,plan,signal) });
    if ((await io.stat(filename)).size >= LIMITS.outputBytes) throw Error('The encoded video reached the 128 MiB output limit. Choose a smaller scale or lower quality.');
    const { durationMs,timestamps } = await verifyOutput(filename,sampled,plan,tools,signal);
    const output = await readSealed(filename,LIMITS.outputBytes,false,signal);
    await sourceBytes(source,signal);
    await assertToolFiles(tools.files,signal);
    const outputHash = output.byteHash;
    const token = digest(JSON.stringify([source.metadata.byteHash,normalized,tools.files,tools.versions,outputHash]));
    const frames = plan.frames.map(frame => Object.freeze({ ...frame, encodedStartMs:timestamps[frame.outputIndex],
      encodedMs:(timestamps[frame.outputIndex+frame.repeat] ?? durationMs)-timestamps[frame.outputIndex] }));
    const maxTimingErrorMs = Math.max(...frames.map(frame=>Math.abs(frame.encodedStartMs+frame.encodedMs-frame.startMs-frame.effectiveMs)));
    const report = Object.freeze({ ...plan,frames:Object.freeze(frames),encodedMs:durationMs,maxTimingErrorMs,byteLength:output.byteLength });
    const assertOutputIdentity = async () => {
      if (disposed) throw Error('This staged conversion has closed.');
      if (statSeal(await io.lstat(filename,{ bigint:true })) !== output.identity) throw Error('The staged video changed. Review conversion again.');
    };
    const verifyCurrent = async (approval,currentSettings,{ signal:checkSignal } = {},keepBytes = false) => {
      if (approval !== token || JSON.stringify(normalizeSettings(currentSettings)) !== JSON.stringify(normalized)) throw Error('Review the current conversion settings before saving or attaching.');
      await assertOutputIdentity();
      await Promise.all([sourceBytes(source,checkSignal),assertToolFiles(tools.files,checkSignal)]);
      const fresh = await readSealed(filename,LIMITS.outputBytes,keepBytes,checkSignal);
      if (fresh.identity !== output.identity || fresh.byteHash !== outputHash) throw Error('The staged video changed. Review conversion again.');
      return fresh.bytes;
    };
    retained = true;
    return Object.freeze({ token,filename,outputHash,report,dispose,
      async frame(index,{ signal:frameSignal } = {}) {
        if (!Number.isInteger(index) || !frames[index]) throw Error('Choose a frame in the staged conversion.');
        frameSignal?.throwIfAborted();
        await assertOutputIdentity();
        const [left,right] = await Promise.all([storedFrame(raw,index,plan.width,plan.height),storedFrame(sampled,index,plan.outputWidth,plan.outputHeight)]);
        frameSignal?.throwIfAborted();
        await assertOutputIdentity();
        return { index, original:pngUri(rgbaPng(plan.width,plan.height,left)),encoded:pngUri(rgbaPng(plan.outputWidth,plan.outputHeight,right)) };
      },
      async assertCurrent(approval,currentSettings,options) { await verifyCurrent(approval,currentSettings,options); },
      verifiedBytes(approval,currentSettings,options) { return verifyCurrent(approval,currentSettings,options,true); }
    });
  } finally { if (!retained) await dispose(); }
}

async function saveCandidate(candidate,token,settings,destination,{ expectedHash,signal } = {}) {
  const filename = path.resolve(destination), format = PRESETS[candidate.report.preset];
  if (path.extname(filename).toLowerCase() !== format.extension) throw Error('Choose a '+format.extension+' destination for this reviewed video.');
  const bytes = await candidate.verifiedBytes(token,settings,{ signal });
  let physical;
  try { physical = await io.lstat(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (physical && (!physical.isFile() || physical.isSymbolicLink() || physical.nlink !== 1)) throw Error('Choose a direct regular video output file.');
  if (expectedHash !== undefined && (!physical || !/^[a-f0-9]{64}$/i.test(expectedHash))) throw Error('The reviewed output destination is no longer current.');
  const parent = path.dirname(filename);
  if (path.relative(parent,await io.realpath(parent))) throw Error('Choose a direct output folder.');
  signal?.throwIfAborted();
  transactionalWrite(fs,filename,bytes,{ allowExisting:expectedHash!==undefined, expectedHash:expectedHash?.toLowerCase(), backup:expectedHash!==undefined,
    label:'save-verified-gif-video',journal:false });
  if (digest(fs.readFileSync(filename)) !== candidate.outputHash) throw Error('The video was saved but its exact bytes could not be verified.');
  return { filename,outputHash:candidate.outputHash,byteLength:bytes.length };
}

module.exports = { inspectGif, probeTools, encodeCandidate, saveCandidate };
