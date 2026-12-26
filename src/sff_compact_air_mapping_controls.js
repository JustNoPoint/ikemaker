'use strict';

function html() {
  return `<dialog id="sffAddAirMapping" class="sff-quick-air" aria-labelledby="sffQuickAirTitle">
    <h2 id="sffQuickAirTitle">Review AIR mapping</h2>
    <div class="sff-quick-air-body">
      <label>AIR file <select id="sffQuickAirTarget"></select></label>
      <p id="sffQuickAirPath" class="muted"></p>
      <div class="sff-quick-air-fields">
        <label>AIR action <select id="sffQuickAirMode"><option value="new">New Action</option><option value="append">Append to Action</option></select></label>
        <label id="sffQuickAirNewField">New Action number <input id="sffQuickAirAction" type="number" step="1"></label>
        <label id="sffQuickAirAppendField" hidden>Existing Action <select id="sffQuickAirAppend"></select></label>
        <label id="sffQuickAirNameField">Action name <input id="sffQuickAirName" type="text" maxlength="200"></label>
        <label>Playback <select id="sffQuickAirPlayback"></select></label>
        <label id="sffQuickAirTimingField" hidden>GIF timing <select id="sffQuickAirTiming"></select></label>
        <label id="sffQuickAirLoopField" hidden>First imported frame in loop <input id="sffQuickAirLoop" type="number" min="1" step="1" value="1"></label>
        <label id="sffQuickAirLoopFrameField" hidden>First imported frame in loop <select id="sffQuickAirLoopFrame"></select></label>
      </div>
      <p id="sffQuickAirTimingStatus" class="muted" role="status" hidden></p>
      <button id="sffQuickAirClearOmitted" type="button" hidden>Clear edits on omitted frames</button>
      <details id="sffQuickAirDefaults" class="sff-quick-air-defaults"><summary id="sffQuickAirDefaultsTitle">Set all frame values</summary>
        <div class="sff-quick-air-fields">
          <label>Ticks for all frames <input id="sffQuickAirDefaultTicks" type="number" min="1" max="2147483647" required step="1"></label>
          <label>X for all frames <input id="sffQuickAirDefaultX" type="number" min="-2147483648" max="2147483647" required step="1"></label>
          <label>Y for all frames <input id="sffQuickAirDefaultY" type="number" min="-2147483648" max="2147483647" required step="1"></label>
        </div>
        <button id="sffQuickAirApplyDefaults" type="button">Apply values to all frames</button>
      </details>
      <table aria-label="Resolved AIR frames"><thead><tr><th scope="col">Source</th><th scope="col">Sprite ID</th><th scope="col">Ticks</th><th scope="col">X</th><th scope="col">Y</th></tr></thead><tbody id="sffQuickAirRows"></tbody></table>
      <div id="sffQuickAirPages" hidden class="sff-quick-air-pages"><button id="sffQuickAirPrevious" type="button">Previous rows</button><output id="sffQuickAirPage"></output><button id="sffQuickAirNext" type="button">Next rows</button></div>
      <p id="sffQuickAirUnavailable" class="muted" hidden></p>
      <p id="sffQuickAirError" role="alert" tabindex="-1" hidden></p>
    </div>
    <div class="sff-quick-air-footer">
      <p class="muted">Cancel keeps the selected images and leaves both files unchanged.</p>
      <div><button id="sffQuickAirCancel" type="button">Cancel mapping</button><button id="sffQuickAirKeep" type="button">Use this AIR mapping</button></div>
    </div>
  </dialog>`;
}

function styles() {
  return `.sff-quick-air{box-sizing:border-box;width:min(620px,calc(100vw - 28px));max-height:calc(100dvh - 30px);padding:0;overflow:hidden;color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder)}
.sff-quick-air[open]{display:flex;flex-direction:column}.sff-quick-air::backdrop{background:rgba(0,0,0,.5)}
.sff-quick-air h2{font-size:16px;margin:0;padding:10px 13px 5px}
.sff-quick-air-body{min-height:0;overflow:auto;padding:2px 13px 7px}
.sff-quick-air label{display:grid;gap:2px;font-size:12px;min-width:0}
.sff-quick-air :is(input,select){box-sizing:border-box;min-height:25px;width:100%;min-width:0;max-width:100%;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}
.sff-quick-air-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px 6px;align-items:end;margin-bottom:7px}
.sff-quick-air-body p{font-size:12px;overflow-wrap:anywhere;margin:4px 0;white-space:pre-line}
.sff-quick-air-defaults{margin:3px 0 6px}.sff-quick-air-defaults summary{cursor:pointer;font-size:12px}
.sff-quick-air table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:12px}
.sff-quick-air :is(th,td){text-align:left;padding:4px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere}
.sff-quick-air th:first-child{width:38%}
.sff-quick-air-footer{border-top:1px solid var(--vscode-panel-border);padding:6px 13px}
.sff-quick-air-footer p{font-size:11px;margin:0 0 5px}
.sff-quick-air-footer div,.sff-quick-air-pages{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.sff-quick-air-footer div{justify-content:flex-end}
@media(max-width:480px){.sff-quick-air-fields{grid-template-columns:repeat(2,minmax(0,1fr))}.sff-quick-air th:first-child{width:31%}}
.sff-quick-air-summary{margin-top:.5rem}.sff-quick-air-summary summary{overflow-wrap:anywhere}
`;
}

function installCompactAirMapping({ send, cancel }) {
  const dialog=document.getElementById('sffAddAirMapping'), get=name=>document.getElementById('sffQuickAir'+name);
  if (!dialog) return null;
  const target=get('Target'), mode=get('Mode'), playback=get('Playback'), append=get('Append');
  const pageSize=24;
  let model, frames, page=0, pending=false, loopSource='';
  const timing=get('Timing'), loopFrame=get('LoopFrame');
  const sample=()=>model.timings[timing.value];
  const newFrame=()=>({ticks:null,x:null,y:null});
  const edited=frame=>Object.values(frame).some(value=>value!==null);
  const omittedEdits=()=>frames.filter((frame,index)=>sample()[index]===null&&edited(frame)).length;
  const selected=()=>model?.targets.find(item=>item.id===target.value);
  function options(control, choices, current) {
    control.replaceChildren(...choices.map(([id,label])=>new Option(label,id)));
    control.value=current;
  }
  function syncTimingStatus() {
    const omissionCount=sample().filter(ticks=>ticks===null).length;
    const editedCount=omittedEdits(), lostLoop=playback.value==='loop'&&model.hasGif&&Boolean(loopSource)&&!loopFrame.value;
    const messages=[
      omissionCount===1?'One frame is omitted from AIR by resampling. It remains in the SFF.':
        omissionCount?omissionCount+' frames are omitted from AIR by resampling. They remain in the SFF.':'',
      editedCount===1?'An omitted frame has edits. Keep the frame or clear its edits before approval.':
        editedCount?editedCount+' omitted frames have edits. Keep those frames or clear their edits before approval.':'',
      timing.value==='gif'?'Use the verified delays as the 60 Hz baseline. Every admitted frame stays in AIR.':'',
      lostLoop?'The chosen loop frame is omitted. Select a retained frame for the loop.':'',
      model.timingUnavailable?model.timingUnavailable:''
    ].filter(Boolean);
    get('TimingStatus').textContent=messages.join(' ');
    get('TimingStatus').hidden=!messages.length;
    get('ClearOmitted').hidden=!editedCount;
    get('DefaultsTitle').textContent=omissionCount?'Set retained frame values':'Set all frame values';
    get('ApplyDefaults').textContent=omissionCount?'Apply values to retained frames':'Apply values to all frames';
    get('Keep').disabled=!selected() || mode.value==='append'&&!append.value || Boolean(editedCount) ||
      playback.value==='loop'&&model.hasGif&&!loopFrame.value;
  }
  function drawRows() {
    const ticksBySource=sample(), lastIncluded=ticksBySource.findLastIndex(ticks=>ticks!==null);
    get('Rows').replaceChildren(...model.rows.slice(page*pageSize,(page+1)*pageSize).map((row,index)=>{
      const position=index+page*pageSize, tr=document.createElement('tr'), omitted=ticksBySource[position]===null;
      const name=row.label+(row.delayMs!=null?' · '+row.delayMs+' ms':'');
      for(const label of [name+(omitted?' · Omitted from AIR':''),row.identity]){
        const td=document.createElement('td'); td.textContent=label; tr.append(td);
      }
      for(const [key,label] of [['ticks','Ticks'],['x','X offset'],['y','Y offset']]){
        const td=document.createElement('td'), input=document.createElement('input');
        const held=key==='ticks'&&playback.value==='hold'&&position===lastIncluded;
        const fallback=key==='ticks'?ticksBySource[position]:0;
        if (omitted) {
          td.textContent=frames[position][key]??'—';
          tr.append(td);
          continue;
        }
        input.type='number'; input.step='1'; input.value=held?-1:(frames[position][key]??fallback); input.disabled=held;
        if(key==='ticks'&&!held)input.min='1';
        input.setAttribute('aria-label',label+' for sprite '+row.identity);
        input.oninput=()=>{
          frames[position][key]=input.value===''&&!input.validity.badInput?null:input.value;
          syncTimingStatus();
        };
        input.onblur=()=>{if(frames[position][key]===null&&!held)input.value=fallback;};
        td.append(input); tr.append(td);
      }
      return tr;
    }));
    get('Pages').hidden=model.rows.length<=pageSize;
    get('Previous').disabled=page===0;
    get('Next').disabled=(page+1)*pageSize>=model.rows.length;
    get('Page').textContent=(page*pageSize+1)+'–'+Math.min((page+1)*pageSize,model.rows.length)+' of '+model.rows.length;
  }
  function syncTiming() {
    const looping=playback.value==='loop';
    get('LoopField').hidden=!looping||model.hasGif;
    get('LoopFrameField').hidden=!looping||!model.hasGif;
    if (model.hasGif&&looping) {
      const included=model.rows.flatMap((row,index)=>sample()[index]===null?[]:[[String(index),row.identity]]);
      options(loopFrame,[['','Choose a retained frame'],...included.map(([index,identity],i)=>[index,(i+1)+'. Sprite '+identity])],
        included.some(([index])=>index===loopSource)?loopSource:'');
    }
    drawRows();
    syncTimingStatus();
  }
  function syncPlayback() {
    const existing=mode.value==='append'&&selected()?.append.find(item=>String(item.number)===append.value);
    const previous=playback.value;
    options(playback,[['default',existing?.loop?'Keep existing loop point':'Loop from first action frame'],
      ...(!existing?.loop?[['loop','Loop from imported frame']]:[]),['hold','Hold the final frame']],
      existing?.loop&&previous==='loop'?'default':previous||'default');
    syncTiming();
  }
  function syncMode() {
    const appending=mode.value==='append';
    get('NewField').hidden=get('NameField').hidden=appending;
    get('AppendField').hidden=!appending;
    syncPlayback();
  }
  function selectTarget() {
    const chosen=selected(), choices=chosen?.append||[];
    get('Path').textContent=chosen
      ? (chosen.ownerDef?'Character DEF: '+chosen.ownerDef:'Unassigned nearby AIR. Confirm the exact file.')+'\nAIR: '+chosen.filename : '';
    mode.value='new'; mode.options[1].disabled=!choices.length;
    get('Action').value=chosen?.next??'';
    options(append,[['','Choose one Action'],...choices.map(item=>[String(item.number),'Action '+item.number+' · '+item.frames+' existing frames'])],'');
    syncMode();
  }
  function reset() {
    if (dialog.open) dialog.close();
    model=null; pending=false;
  }
  function close() {
    if(pending)return;
    reset(); cancel();
  }
  function show(modelToShow) {
    model=modelToShow;
    pending=false; page=0; frames=model.rows.map(newFrame); loopSource='';
    get('Name').value=''; get('Loop').value='1'; get('Loop').max=String(model.rows.length);
    get('Defaults').open=false;
    get('DefaultTicks').value='1'; get('DefaultX').value=get('DefaultY').value='0';
    get('Error').textContent=''; get('Error').hidden=true;
    get('Unavailable').hidden=!model.unavailable?.length;
    get('Unavailable').textContent=(model.unavailable||[]).join(' ');
    for(const control of dialog.querySelectorAll('button,input,select'))control.disabled=false;
    options(target,[['','Choose AIR file'],...model.targets.map(item=>[item.id,item.label])],'');
    options(playback,[],'');
    const nativeTimings=Boolean(model.timings.gif);
    get('TimingField').hidden=!nativeTimings;
    options(timing,[...(nativeTimings?[
      ['gif','Preserve GIF delays'],['gif-resample','Resample at 60 Hz']
    ]:[]),['uniform','Uniform duration']],nativeTimings?'gif':'uniform');
    selectTarget();
    dialog.showModal(); target.focus();
  }
  function error(message) {
    pending=false;
    for(const control of dialog.querySelectorAll('button,input,select'))control.disabled=false;
    mode.options[1].disabled=!selected()?.append.length;
    syncMode();
    get('Error').textContent=message; get('Error').hidden=false; get('Error').focus();
  }
  target.onchange=selectTarget;
  mode.onchange=append.onchange=syncMode;
  playback.onchange=syncTiming;
  timing.onchange=syncTiming;
  loopFrame.onchange=()=>{loopSource=loopFrame.value;syncTimingStatus();};
  get('ClearOmitted').onclick=()=>{
    for(const [index,value] of sample().entries()) if(value===null)frames[index]=newFrame();
    syncTiming();
    timing.focus();
  };
  get('Previous').onclick=()=>{page--;drawRows(); if(get('Previous').disabled)get('Next').focus();};
  get('Next').onclick=()=>{page++;drawRows(); if(get('Next').disabled)get('Previous').focus();};
  get('ApplyDefaults').onclick=()=>{
    if(!model||pending)return;
    const ticks=get('DefaultTicks'), x=get('DefaultX'), y=get('DefaultY');
    if ([ticks,x,y].some(input=>!input.reportValidity()))return;
    for(const [index,frame] of frames.entries()) {
      if (sample()[index]!==null) Object.assign(frame,{ticks:ticks.value,x:x.value,y:y.value});
    }
    drawRows();
  };
  get('Cancel').onclick=close;
  dialog.oncancel=event=>{ event.preventDefault();event.stopPropagation();close(); };
  get('Keep').onclick=()=>{
    if(!model||pending||get('Keep').disabled)return;
    pending=true;
    const loopAt=model.hasGif?String(sample().slice(0,Number(loopFrame.value)).filter(value=>value!==null).length+1):get('Loop').value;
    const proposal={target:target.value,mode:mode.value,action:mode.value==='append'?append.value:get('Action').value,
      name:get('Name').value,playback:playback.value,loopAt,timing:timing.value,frames};
    for(const control of dialog.querySelectorAll('button,input,select'))control.disabled=true;
    send(model.token,proposal);
  };
  return { show,error,reset,open:()=>dialog.open };
}

function clientScript() { return `const installCompactAirMapping=${installCompactAirMapping.toString()};`; }
module.exports={html,styles,clientScript};
