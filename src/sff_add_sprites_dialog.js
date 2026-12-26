'use strict';

function styles() {
  return `${require('./sff_quick_sheet_review').styles()}${require('./sff_quick_index_controls').styles()}${require('./sff_conversion_preview_controls').styles()}${require('./sff_layer_intake_controls').styles()}${require('./sff_compact_air_mapping_controls').styles()}${require('./sff_add_batch_preview').styles()}
#sffAddSpritesDialog{box-sizing:border-box;width:min(860px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);padding:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder);overflow:hidden}
#sffAddSpritesDialog[open]{display:flex;flex-direction:column}
#sffAddSpritesDialog::backdrop{background:rgba(0,0,0,.55)}
#sffAddSpritesDialog [hidden]{display:none!important}
.sff-add-head,.sff-add-footer{flex:none;padding:7px 10px;background:var(--vscode-editor-background)}
.sff-add-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;border-bottom:1px solid var(--vscode-panel-border)}
.sff-add-destination-band{grid-column:1/-1;display:flex;gap:4px 8px;align-items:center;flex-wrap:wrap}
.sff-add-target{flex:1 1 310px;overflow-wrap:anywhere;font-size:12px}
.sff-add-destination .muted{font-size:11px}
.sff-add-destination label{font-size:12px}
.sff-add-body{min-height:0;max-height:none;overflow:auto;padding:7px 10px;scroll-padding:6px 0}
.sff-add-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:7px}
.sff-add-layout.empty{grid-template-columns:minmax(0,1fr)}
.sff-add-intake,.sff-add-card,.sff-add-disclosure{border:1px solid var(--vscode-panel-border);padding:6px 8px;min-width:0}
.sff-add-source{min-width:0}.sff-add-card{margin:0}
.sff-add-card legend{font-size:12px;font-weight:600;padding:0 3px}
.sff-add-settings,.sff-add-aux{display:grid;align-content:start;gap:5px;min-width:0}
.sff-add-aux{margin-block-start:6px}
.sff-add-basic-pair,.sff-add-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 7px}
.sff-add-fields{display:flex;align-items:end;flex-wrap:wrap;gap:4px 6px}
.sff-add-field{display:grid;gap:2px;max-width:100%;min-width:0;font-size:12px}
.sff-add-field input,.sff-add-field select{box-sizing:border-box;width:100%;margin:0;min-width:0}
.sff-add-field input[type=number]{width:64px}
.sff-add-field select{color:var(--vscode-dropdown-foreground,var(--vscode-input-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background));border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border));min-height:25px}
.sff-add-palette{flex:1 1 190px}
.sff-add-palette select{max-width:100%;width:100%}
.sff-add-check{display:inline-flex;gap:4px;align-items:center;min-height:24px;font-size:12px}
.sff-add-check input{margin:0;min-height:0;width:auto}
.sff-add-section{border-top:1px solid var(--vscode-panel-border);padding-top:7px;margin-top:5px}
.sff-add-section h3{font-size:13px;margin:0 0 5px}
.sff-add-row,.sff-add-actions{display:flex;gap:5px;align-items:center;flex-wrap:wrap}
.sff-add-direct{flex:1 1 100%;max-height:30vh;overflow:auto;border:1px solid var(--vscode-focusBorder,Highlight);padding:4px 8px}.sff-add-direct p{margin:2px 0 4px;white-space:pre-line;overflow-wrap:anywhere}.sff-add-direct[hidden]{display:none}
.sff-add-actions{justify-content:flex-end}
.sff-add-files{max-height:100px;overflow:auto;margin:4px 0;padding-left:18px;font-size:12px}
.sff-add-files li,.sff-add-body p,.sff-add-footer p{overflow-wrap:anywhere}
.sff-add-files:has([data-sff-add-assignment]){max-height:158px}
.sff-add-files label{display:block;margin:2px 0 5px}
.sff-add-files .sff-add-bulk-check{display:flex;align-items:flex-start;gap:5px;margin:2px 0 1px}
#sffAddSpritesDialog .sff-add-bulk-check input{flex:none;min-height:0;width:auto;margin:2px 0 0}
.sff-add-files .sff-add-bulk-check + label{margin-inline-start:18px}
.sff-add-bulk-assignment{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:2px 5px;margin-top:5px}
.sff-add-bulk-assignment select{width:100%;min-width:0}
.sff-add-bulk-assignment output{grid-column:1/-1;font-size:11px}
@media(max-width:340px){.sff-add-bulk-assignment{grid-template-columns:minmax(0,1fr)}}
.sff-add-picked{padding:0;margin:4px 0;list-style:none;max-height:120px;overflow:auto}
.sff-add-picked li{padding:4px 0;border-bottom:1px solid var(--vscode-panel-border);font-size:12px}
.sff-add-picked .sff-add-row{margin-top:3px}
.sff-add-files select{max-width:100%;min-height:23px;color:var(--vscode-dropdown-foreground,var(--vscode-input-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background));border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border))}
.sff-add-plan-destination{font-weight:bold;background:var(--vscode-sideBar-background)}
.sff-add-output-palette{display:flex;align-items:start;gap:8px;padding:3px 0}
.sff-add-output-palette img{width:74px;height:56px;object-fit:contain;flex:none;image-rendering:pixelated;background:repeating-conic-gradient(#484848 0% 25%,#363636 0% 50%) 0 0/12px 12px}
.sff-add-destination-palette input[type=text]{width:104px}
.sff-add-destination-palette legend{overflow-wrap:anywhere}
.sff-add-body p,.sff-add-footer p{font-size:12px;margin:4px 0}
.sff-add-anchor-fields{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.sff-add-anchor{display:grid;grid-template-columns:repeat(3,21px);gap:2px;width:max-content}
.sff-add-anchor label{display:grid;place-items:center;box-sizing:border-box;height:21px;border:1px solid var(--vscode-panel-border);cursor:pointer}
.sff-add-anchor label:has(input:checked){background:var(--vscode-list-activeSelectionBackground,var(--vscode-editor-background));border-color:var(--vscode-focusBorder)}
.sff-add-anchor label:has(input:focus-visible){outline:2px solid var(--vscode-focusBorder);outline-offset:1px}
.sff-add-anchor input{margin:0;width:auto;min-height:0}
.sff-add-disclosure>summary{cursor:pointer;font-weight:600;font-size:12px}
.sff-add-disclosure>summary:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
.sff-add-disclosure>.sff-add-row{margin-top:5px}
.sff-add-conversion:not(:has(#sffAddConversionRoot:not([hidden]))) {display:none}
.sff-add-footer{border-top:1px solid var(--vscode-panel-border)}
.sff-add-review-info{max-height:23vh;overflow:auto}
.sff-add-review-info h2{font-size:12px;margin:0}
#sffAddNearestRows{display:grid;gap:6px;list-style:none;padding:0}
#sffAddNearestRows li{display:flex;flex-wrap:wrap;gap:4px 16px}
.sff-add-swatch{display:inline-block;width:14px;height:14px;border:1px solid var(--vscode-panel-border);margin-right:4px;vertical-align:middle}
#sffAddDestinationStatus,#sffAddAxisSuggestion{font-size:11px;margin:3px 0 0}
#sffAddBaseLegend{position:relative}
#sffAddSpritesDialog #sffAddBaseToggle{position:absolute;inset-inline-start:calc(100% + 4px);inset-block-start:0;min-height:0;padding:0 2px;border:0;background:var(--vscode-editor-background);color:var(--vscode-textLink-foreground,var(--vscode-foreground));font:inherit;white-space:nowrap;text-decoration:underline}
#sffAddBaseTools{margin-top:6px;padding-top:5px;border-top:1px solid var(--vscode-panel-border)}
.sff-add-run-axes{max-height:min(210px,34vh);overflow:auto}
.sff-add-run-body{display:flex;gap:4px 8px;align-items:center;flex-wrap:wrap}
.sff-add-run-copy{flex:1 1 155px;min-width:0}
.sff-add-run-copy p{margin:1px 0}
.sff-add-reviewed-runs{margin:7px 0;padding-inline-start:18px}
.sff-add-axis-run{padding:3px 0;border-top:1px solid var(--vscode-panel-border)}
.sff-add-axis-run:first-child{border-top:0}
.sff-add-axis-run input{width:64px}
.sff-add-axis-run .sff-add-row{align-items:end}
#sffAddReviewedPlan h2{font-size:15px;margin:0 0 8px}
.sff-add-plan-meta{overflow-wrap:anywhere;margin:0 0 8px}
.sff-add-plan-table{width:100%;border-collapse:collapse;table-layout:fixed}
.sff-add-plan-table th,.sff-add-plan-table td{text-align:left;padding:5px;border-bottom:1px solid var(--vscode-panel-border);overflow-wrap:anywhere;vertical-align:top}
.sff-add-plan-table th:nth-child(2){width:18%}
#sffAddReviewedActions{flex-wrap:wrap}
#sffAddBuild{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
@media(max-width:720px){
  .sff-add-layout{grid-template-columns:minmax(0,1fr)}
  .sff-add-files{max-height:65px}
}
@media(max-width:420px){
  .sff-add-basic-pair{grid-template-columns:minmax(0,1fr)}
  .sff-add-review-info{max-height:17vh}
  .sff-add-fields{align-items:start}
}
`;
}

function html({ standalone = false, newOnly = false } = {}) {
  const anchors = ['top-left','top-center','top-right','center-left','center','center-right','bottom-left','bottom-center','bottom-right'];
  const anchorLabels = anchors.map(value => `<label title="${value.replace('-', ' ')}"><input aria-label="${value.replace('-', ' ')} anchor" type="radio" name="sffAddAnchor" value="${value}" ${value==='bottom-center'?'checked':''}></label>`).join('');
  return `<dialog id="sffAddSpritesDialog" aria-labelledby="sffAddTitle">
    <div class="sff-add-head">
      <b id="sffAddTitle">Quick Add Sprites</b><button id="sffAddClose" type="button" aria-label="Close Add Sprites">×</button>
      <div class="sff-add-destination-band">
      <div class="sff-add-target"><b>Destination</b> <span id="sffAddTarget"></span></div>
      <div id="sffAddDestinationControls" class="sff-add-row sff-add-destination" hidden>
        <button type="button" id="sffAddExisting">Add Existing SFF…</button>
        <button type="button" id="sffAddNew" aria-expanded="false" aria-controls="sffAddNewSettings">Create New SFF…</button>
        <div id="sffAddNewSettings" class="sff-add-row" hidden>
          <label>SFF version <select id="sffAddNewVersion"><option value="2.1">2.1</option><option value="2.0">2.0</option></select></label>
          <button type="button" id="sffAddChooseNew">Choose new file…</button>
        </div>
        <button type="button" id="sffAddUseActive" title="Clear the picked destinations and assign all images to the current SFF" hidden>Use current SFF</button>
        <span id="sffAddDestinationHint" class="muted" hidden>Review palettes for each assigned archive.</span>
      </div>
      </div>
    </div>
    <div class="sff-add-body">
      <div id="sffAddEditView">
      <div id="sffAddLayout" class="sff-add-layout empty">
        <section class="sff-add-source" aria-label="Source images">
          <div class="sff-add-intake">
            <div class="sff-add-row">
              <button id="sffAddChoose" title="${newOnly?'Choose ordinary indexed PNG8 images':'Choose PNG, GIF or PSD images'}">Choose images…</button>
              <button id="sffAddSheet" title="Slice a PNG, PSD or PCX sheet into sprites"${newOnly?' hidden':''}>Sprite Sheet…</button>
              <button id="sffAddClear" hidden>Clear</button>
              ${standalone ? '<button id="sffAddFull" type="button" aria-description="Available before choosing images.">Full Quick Add tools…</button>' : ''}
            </div>
            ${newOnly?'<p class="muted">This view takes ordinary indexed PNG8. For other inputs or Sprite Sheet, open Full Quick Add before choosing images.</p>':''}
            <div id="sffAddBulkAssignment" class="sff-add-bulk-assignment" hidden>
              <label class="sff-add-field">Destination for checked images<select id="sffAddBulkTarget"></select></label>
              <button id="sffAddBulkApply" type="button" class="tool">Assign checked</button>
              <output id="sffAddBulkStatus" role="status"></output>
            </div>
            <ul id="sffAddFiles" class="sff-add-files" hidden></ul>
            <ul id="sffAddPickedDestinations" class="sff-add-picked" aria-label="Picked destinations" hidden></ul>
            <p id="sffAddFormat" class="muted" hidden></p>
            <p id="sffAddAxisSuggestion" class="muted" role="status" aria-label="Suggested axes" hidden></p>
            <details id="sffAddDestinationPalettes" class="sff-add-disclosure" hidden>
              <summary>Destination palettes</summary>
              <div id="sffAddDestinationPaletteRows" class="sff-add-aux"></div>
            </details>
            ${require('./sff_layer_intake_controls').compactSourceHtml('sffAdd')}
            <label id="sffAddDirectAirField" class="sff-add-check" hidden><input id="sffAddDirectAir" type="checkbox"> Also add sprites to AIR&hellip;</label>
          </div>
        </section>
        <section id="sffAddSettings" class="sff-add-settings" aria-label="Sprite import settings" hidden>
          <div class="sff-add-basic-pair">
            <fieldset class="sff-add-card"><legend>Numbering</legend>
              <div class="sff-add-grid">
                <label class="sff-add-field">Group<input id="sffAddGroup" type="number" min="0" max="65535" value="0"></label>
                <label class="sff-add-field">First index<input id="sffAddIndex" type="number" min="0" max="65535" value="0"></label>
                <label class="sff-add-field">Increment<select id="sffAddNumbering" aria-label="Increment"><option value="consecutive">+1</option><option value="stepped">+10</option></select></label>
                <label class="sff-add-check"><input id="sffAddDetect" type="checkbox" aria-label="Detect group/index from filenames" title="Detect group/index from filenames"> Detect group/index</label>
              </div>
            </fieldset>
            <fieldset class="sff-add-card"><legend>Axis</legend>
              <div class="sff-add-anchor-fields">
                <div class="sff-add-anchor" role="group" aria-label="Anchor">${anchorLabels}</div>
                <div id="sffAddAxisOffsets" class="sff-add-fields">
                  <label class="sff-add-field">X offset<input id="sffAddX" type="number" min="-32768" max="32767" value="0"></label>
                  <label class="sff-add-field">Y offset<input id="sffAddY" type="number" min="-32768" max="32767" value="0"></label>
                </div>
              </div>
            </fieldset>
          </div>
          <section id="sffAddRunAxes" class="sff-add-card sff-add-run-axes" aria-label="Numbered runs" hidden></section>
          <fieldset class="sff-add-card"><legend id="sffAddBaseLegend">Palette<button id="sffAddBaseToggle" type="button" aria-controls="sffAddBaseTools" aria-expanded="false" aria-label="Find a Base Palette" hidden>Find Base…</button></legend>
            <div class="sff-add-fields">
              <label class="sff-add-field sff-add-palette">Palette<select id="sffAddPalette" aria-label="Palette"></select></label>
              <label class="sff-add-check"><input id="sffAddReversed" type="checkbox"> Reversed (Photoshop order)</label>
            </div>
            <label id="sffAddTilingField" class="sff-add-field" hidden>Too many colors<select id="sffAddTiling"><option value="single-palette">Reduce deliberately to one 256-color palette</option><option value="automatic-tiles">Tile automatically to preserve colors</option><option value="reviewed-tiles">Choose and review tile boundaries</option></select></label>
            <button id="sffAddMasterReview" class="tool" hidden>Review master indexes…</button><p id="sffAddPaletteNote" class="muted"></p>
            <p id="sffAddPredecessorBase" class="muted" role="status" aria-label="Suggested Base palette" hidden></p>
            <section id="sffAddBaseTools" aria-label="Base Palette recommendations" hidden>
              <label class="sff-add-field">Base Palette (group,index)<input id="sffAddBaseTyped" type="text" maxlength="32" autocomplete="off" placeholder="for example 1,1"></label>
              <div class="sff-add-row"><button id="sffAddBaseUse" class="tool" type="button" disabled>Use recommendation</button>
                <button id="sffAddBaseBrowse" class="tool" type="button">Browse All Palettes</button></div>
              <p id="sffAddBaseStatus" class="muted" role="status"></p>
            </section>
          </fieldset>
          <fieldset class="sff-add-card"><legend>Image handling</legend><div class="sff-add-fields">
            <label class="sff-add-field">Crop<select id="sffAddCrop" aria-label="Crop"><option value="none">Do not crop</option><option value="before-axis">Crop before axis</option><option value="after-axis">Crop after axis</option></select></label>
            <label class="sff-add-check"><input id="sffAddShare" type="checkbox"> Share exact identical sprite data</label>
          </div></fieldset>
        </section>
      </div>
      <div id="sffAddOptions" class="sff-add-aux" hidden>
          <div id="sffAddSourceOptions" class="sff-add-aux" hidden>
            ${require('./sff_guided_controls').html('sffAddGuided')}
            ${require('./sff_layer_intake_controls').html('sffAdd',{compact:true})}
          </div>
        <details id="sffAddMore" class="sff-add-disclosure"><summary>More options</summary>
          <div class="sff-add-row">
            <label class="sff-add-field">Output <select id="sffAddWriter" aria-label="Add Sprites output writer"><option value="ikemaker">IKEMaker</option><option value="sprmake2">SprMake2</option><option value="both">Both</option></select></label>
            <button id="sffAddWriterRefresh" hidden>Review shared writer</button>
            <label class="sff-add-field">If an identity exists<select id="sffAddCollision"><option value="stop">Stop and show the conflict</option><option value="next-free">Use the next free index</option><option value="skip">Skip that image</option><option value="replace-staged">Replace only an explicitly staged entry</option></select></label>
            <button id="sffAddAdvanced" class="tool" disabled>Continue in Advanced…</button>
            <label id="sffAddOptimizeField" class="sff-add-check"><input id="sffAddOptimize" type="checkbox"> Try smaller-only lossless PNG8 compression (IKEMaker / Both)</label>
          </div>
        </details>
        <details id="sffAddPreviewOptions" class="sff-add-disclosure"><summary>Registration and palette preview</summary><section id="sffAddRegistrationHost"></section></details>
        ${require('./sff_quick_index_controls').html('sffAdd')}
        <details id="sffAddConversionOptions" class="sff-add-disclosure sff-add-conversion"><summary>Indexed conversion preview</summary>
          ${require('./sff_conversion_preview_controls').html('sffAdd')}
        </details>
        <section id="sffAddNearestReview" class="sff-add-section" aria-labelledby="sffAddNearestReviewTitle" hidden>
          <h3 id="sffAddNearestReviewTitle">Nearest-color replacements</h3><ul id="sffAddNearestRows"></ul>
          <div class="sff-add-row"><p id="sffAddNearestPage" role="status"></p><button type="button" id="sffAddNearestPrevious" class="tool">Previous replacements</button><button type="button" id="sffAddNearestNext" class="tool">Next replacements</button></div>
        </section>
        ${require('./sff_add_batch_preview').html('sffAdd')}
      </div>
    </div>
      <section id="sffAddReviewedPlan" aria-labelledby="sffAddReviewedTitle" hidden>
        <h2 id="sffAddReviewedTitle" tabindex="-1">Review import</h2>
        <p class="sff-add-plan-meta" id="sffAddReviewedSummary"></p>
        <p class="sff-add-plan-meta" id="sffAddReviewedSources"></p>
        <ul id="sffAddReviewedRuns" class="sff-add-reviewed-runs" aria-label="Reviewed run axes" hidden></ul>
        <table class="sff-add-plan-table" aria-label="Resolved sprite assignments">
          <thead><tr><th scope="col">Source</th><th scope="col">Sprite ID</th><th scope="col">Palette</th></tr></thead>
          <tbody id="sffAddReviewedRows"></tbody>
        </table>
        <ul id="sffAddReviewedSkipped" hidden></ul>
        <p id="sffAddReviewedNotes" hidden></p>
        <details id="sffAddReviewedAir" class="sff-quick-air-summary" hidden open>
          <summary id="sffAddReviewedAirTitle"></summary>
          <p id="sffAddReviewedAirPath" class="sff-add-plan-meta"></p>
          <p id="sffAddReviewedAirTiming" class="sff-add-plan-meta" hidden></p>
          <table class="sff-add-plan-table" aria-label="Reviewed AIR assignments">
            <thead><tr><th scope="col">Sprite ID</th><th id="sffAddReviewedAirDelay" scope="col" hidden>GIF delay</th><th scope="col">Ticks</th><th scope="col">X</th><th scope="col">Y</th></tr></thead>
            <tbody id="sffAddReviewedAirRows"></tbody>
          </table>
        </details>
      </section>
    </div>
    <div class="sff-add-footer" role="region" aria-label="Review and actions">
      <div class="sff-add-review-info">
        <h2 id="sffAddReviewTitle" hidden>Review import</h2><p id="sffAddReview" role="status">Choose at least one image.</p>
        <p id="sffAddWriteReason" role="status" hidden></p>
        <p id="sffAddSavedOutputs" role="status" hidden></p>
        <p id="sffAddStatus" role="status" aria-live="polite"></p>
      </div>
      <div class="sff-add-actions">
        <div id="sffAddColorChoices" class="sff-add-row" hidden><button type="button" id="sffAddNearest" class="tool">Use nearest colors</button><button type="button" id="sffAddToWorkshop" class="tool">Fix in Palette Workshop…</button></div>
        <div id="sffAddCommit" class="sff-add-row" hidden>
          <button id="sffAddDirect" type="button" class="tool" title="Check this import and confirm it here, then write" disabled>Write SFF…</button>
          <button id="sffAddReviewWrite" type="button" class="tool" disabled>Review…</button>
          <button id="sffAddStage" class="tool" disabled>Stage for Build Review</button>
          <button id="sffAddPaletteWorkshop" class="tool" disabled>Continue in Palette Workshop…</button>
        </div>
        <div id="sffAddDirectConfirm" class="sff-add-direct" role="group" aria-labelledby="sffAddDirectFacts" hidden><p id="sffAddDirectFacts" role="status"></p><div class="sff-add-row"><button id="sffAddDirectGo" class="tool" type="button">Write</button><button id="sffAddDirectCancel" class="tool" type="button">Cancel</button></div></div>
        <div id="sffAddReviewedActions" class="sff-add-row" hidden><button id="sffAddBack" class="tool" type="button">Back</button></div>
        <button id="sffAddAirReview" class="tool" hidden>Create/Review AIR from GIF…</button>
        <button id="sffAddCancel" class="tool">Cancel</button>
      </div>
    </div>${require('./sff_compact_air_mapping_controls').html()}</dialog>`;
}

function clientScript() { return `${require('./sff_quick_sheet_review').clientScript()}${require('./sff_intake_preview').clientScript()}${require('./sff_guided_controls').clientScript()}${require('./sff_layer_intake_controls').clientScript()}
${require('./sff_quick_index_controls').clientScript()}${require('./sff_conversion_preview_controls').clientScript()}
${require('./sff_add_batch_preview').clientScript()}
${require('./sff_compact_air_mapping_controls').clientScript()}
const sffAddDialog=document.getElementById('sffAddSpritesDialog'),sffAdd=id=>document.getElementById(id);let sffAddWritten=false,sffAddAirAvailable=false,sffAddSubmitting=false,sffAddAirPending=false,sffAddMasterRequest=0,sffAddMasterNearest='',sffAddBlocked='',sffAddMasterState={enabled:false,pending:false,needsReview:false};let sffAddModel=null,sffAddSources=[],sffAddUsed=false,sffAddWriterStale=false,sffAddWriterPending=false,sffAddDestinationStatus=null,sffAddBuildButton=null,sffAddLayerPlan=null;const sffAddEsc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
if(typeof document.createElement==='function'&&typeof sffAdd('sffAddFormat')?.insertAdjacentElement==='function'){
  sffAddDestinationStatus=document.createElement('p');
  sffAddDestinationStatus.id='sffAddDestinationStatus';
  sffAddDestinationStatus.className='muted';
  sffAddDestinationStatus.setAttribute('role','status');
  sffAddDestinationStatus.setAttribute('aria-live','polite');
  sffAdd('sffAddFormat').insertAdjacentElement('afterend',sffAddDestinationStatus);
}
let sffAddWriteProof = null, sffAddWritePending = false, sffAddWriteRequest = 0, sffAddCompactAir;
let sffAddPicked = [], sffAddManagingDestinations = false, sffAddPicking = false, sffAddDestinationTrigger = null;
const sffAddRunBaseEdits = new Map();
let sffAddPendingRunBaseFocus = '', sffAddRetryRunBases=false, sffAddExplicitPalette=false;
const sffAddAssignments = new Map(), sffAddDestinationPaletteChoices = new Map(), sffAddManualAxes = new Set();
const sffAddCheckedAssignments = new Set();
let sffAddBulkSourceKey='', sffAddBulkTargetKey='', sffAddBulkReceipt='';
let sffAddAxisState = null, sffAddAxisRequest = 0, sffAddDisplayedRuns = null;
let sffAddBaseRequest=0, sffAddBaseKey='', sffAddBaseTimer, sffAddBaseSelection=null, sffAddChosenBase='', sffAddBrowsingBase=false, sffAddBaseToolsOpen=false;
const sffAddRunManualAxes = new Map();
if(typeof document.createElement==='function'&&typeof sffAdd('sffAddBack')?.insertAdjacentElement==='function'){sffAddBuildButton=document.createElement('button');sffAddBuildButton.id='sffAddBuild';sffAddBuildButton.className='tool';sffAddBuildButton.textContent='Write SFF';sffAddBuildButton.title='Write this reviewed import to the displayed SFF';sffAdd('sffAddBack').insertAdjacentElement('afterend',sffAddBuildButton)}
const sffAddQuickIndex=installQuickIndexControls('sffAdd',{send:message=>vscode.postMessage({...sffAddContract(message.action),...message}),changed:sffAddSettingsChanged,workshop:sffAddSubmit,masterChanged:sffAddPreflightMaster});
const sffAddConversion=installConversionPreview('sffAdd',{send:message=>vscode.postMessage({...sffAddContract(message.action),...message}),changed:sffAddRender});
const sffAddBatch=installBatchPreview('sffAdd',{send:message=>vscode.postMessage({...sffAddContract(message.action),...message,previewPalettes:sffAddBatchPalettes(message.previewIds)})});
// The palette that each image really gets: its run's Base first, then the automatic Base, then the chosen palette.
function sffAddBatchPalettes(ids){
  const runs=sffAddRunPreviewPalettes(), base=sffAddAxisState?.suggestion?.base;
  return ids.map(id=>[id,runs.get(id) || (base?.paletteId ? 'predecessor:'+base.paletteId : sffAddRawPalette())]);
}
function sffAddUpdateBatch(){
  if(!sffAddBatch)return;
  const intent=sffAddQuickIndex?.intent()||{};
  sffAddBatch.update(sffAddSources,{crop:sffAdd('sffAddCrop').value!=='none',
    key:JSON.stringify([sffAddBatchPalettes(sffAddSources.map(item=>item.id)),sffAdd('sffAddReversed').checked,sffAddModel.writerMode,sffAddNearestApproved(),
      sffAddCurrentNearestReview()?.token||'',sffAddQuickIndex?.masterIntent()||null,intent.quickIndexApproval?.token||'',Boolean(sffAddLayerPlan?.active()),sffAddManagingDestinations]),
    blocked:sffAddLayerPlan?.active()?'Layer images show their result in the layer preview above.':
      sffAddManagingDestinations?'This batch uses the palettes of its output files. Use Review to see each result.':''});
}
function sffAddNearestKey(){return JSON.stringify([sffAdd('sffAddPalette').value,sffAddSources.map(item=>item.id),sffAddQuickIndex?.masterIntent().masterTransparency||null,sffAddLayerPlan?.active()?false:sffAdd('sffAddReversed').checked,sffAddModel?.writerMode])}function sffAddRunBaseScope(destinationId) {
  if (!destinationId || destinationId==='active') return 'active';
  const picked=sffAddPicked.find(destination=>destination.id===destinationId);
  return picked ? JSON.stringify([picked.path,picked.version,picked.expectedFingerprint]) : null;
}
function sffAddSyncAutomaticBase() {
  const palette=sffAdd('sffAddPalette');
  const enabled=sffAddModel.predecessorAxes && (sffAddModel.targetVersion==='2.1' ||
    sffAddPicked.some(destination=>destination.kind==='existing' && destination.version==='2.1'));
  const automatic=[...palette.options].find(item=>item.value==='auto-base');
  if (enabled && !automatic) {
    palette.prepend(new Option('Automatic Base','auto-base'));
    if (!sffAddExplicitPalette) palette.value='auto-base';
  } else if (!enabled && automatic) automatic.remove();
}
function sffAddBaseEligible() {
  const palette=sffAddRawPalette();
  return sffAddModel?.predecessorAxes && !sffAddModel.noActive && ['2.0','2.1'].includes(sffAddModel.targetVersion) &&
    sffAddSources.length && sffAddSources.every(source=>source.role==='image') &&
    !sffAddManagingDestinations && !sffAddPicking && !sffAddRetryRunBases && !Object.keys(sffAddPaletteIntent()).length &&
    !sffAdd('sffAddDirectAir').checked && !sffAdd('sffAddGuidedGifAir').checked && !sffAddConversion?.intent().previewConversion &&
    (palette==='image'||/^(target|master):/.test(palette));
}
function sffAddBaseContext() {
  return {
    sourceIds:sffAddSources.map(source=>source.id), typedBase:sffAdd('sffAddBaseTyped').value,
    palette:sffAddRawPalette(), reversed:sffAdd('sffAddReversed').checked
  };
}
function sffAddResetBaseCheck() {
  if (sffAddBaseKey) sffAddBaseRequest++;
  sffAddBaseKey='';
  sffAddBaseSelection=null;
  clearTimeout(sffAddBaseTimer);
  const use=sffAdd('sffAddBaseUse');
  if (use) use.disabled=true;
}
function sffAddRefreshCompactBase() {
  const tools=sffAdd('sffAddBaseTools'), toggle=sffAdd('sffAddBaseToggle');
  if (!tools || !toggle) return;
  toggle.hidden=!sffAddBaseEligible() || sffAddWritten;
  if (toggle.hidden) sffAddBaseToolsOpen=false;
  tools.hidden=!sffAddBaseToolsOpen;
  toggle.setAttribute('aria-expanded',String(!tools.hidden));
  if (tools.hidden || sffAddUsed || sffAddWriterPending || sffAddWriterStale) {
    sffAddResetBaseCheck();
    return;
  }
  const context=sffAddBaseContext(), key=JSON.stringify([sffAddModel.targetPath,sffAddModel.writerMode,context]);
  if (key===sffAddBaseKey) return;
  sffAddResetBaseCheck();
  sffAddBaseKey=key;
  const requestId=++sffAddBaseRequest;
  sffAdd('sffAddBaseStatus').textContent='Checking palettes in '+sffAddArchiveName(sffAddModel.targetPath)+'…';
  sffAddBaseTimer=setTimeout(()=>{
    if (requestId===sffAddBaseRequest && sffAddBaseEligible()) {
      vscode.postMessage({type:'sffAddSpritesDialog',action:'baseRecommendation',requestId,...context});
    }
  },160);
}
function sffAddReceiveBase(message) {
  if (message.requestId!==sffAddBaseRequest || !sffAddBaseKey || !sffAddBaseEligible() || !sffAddBaseToolsOpen) return;
  const result=message.recommendation, use=sffAdd('sffAddBaseUse'), status=sffAdd('sffAddBaseStatus');
  sffAddBaseSelection=result?.selection || null;
  use.disabled=!sffAddBaseSelection;
  use.textContent=result?.status==='typed-fits'?'Use typed Base':'Use recommendation';
  const mapped=result?.selection?.palette?.startsWith('master:');
  const id=result?.recommendedId || result?.typed?.id;
  status.textContent=message.error || (sffAddBaseSelection
    ? (result?.typed?'Base '+id:'Recommended Base '+id)+' · '+(result?.reason || result?.why?.[0] || '')+
      (mapped?' Choose Use to check exact master mapping.':' Choose Use to apply it.')
    : (result?.reason || 'No Base recommendation.')+' The current palette choice is unchanged.');
}
function sffAddCompactBaseIntent() {
  return sffAddModel?.targetVersion==='2.1' && sffAddModel.writerMode==='ikemaker' && sffAddBaseEligible() &&
    sffAddSources.every(source=>source.indexed) && !sffAdd('sffAddReversed').checked && sffAddRawPalette()==='target:'+sffAddChosenBase
    ? { compactBaseId:sffAddChosenBase } : {};
}
function sffAddChosenPaletteChanged() {
  const value=sffAddRawPalette();
  if (sffAddBrowsingBase && sffAddBaseEligible() && value.startsWith('target:')) sffAddChosenBase=value.slice(7);
  else if (value!=='target:'+sffAddChosenBase) sffAddChosenBase='';
  sffAddBrowsingBase=false;
  sffAddExplicitPalette=true;
  sffAddPreflightMaster();
}
function sffAddRawPalette() {
  const selected=sffAdd('sffAddPalette').value;
  return selected==='auto-base' ? 'image' : selected;
}
function sffAddPredecessorBaseStatus(base) {
  const origin=base?.predecessor ? 'From '+base.predecessor+' in '+sffAddArchiveName(sffAddModel.targetPath||sffAddModel.targetName)+'. ' : '';
  return base?.paletteId ? origin+'Base '+base.paletteId+' matches every used RGBA slot.' :
    origin+(base?.reason || 'No eligible predecessor Base for this intake.')+' Using the image palette.';
}
function sffAddPredecessorBaseIntent() {
  const settings=sffAddAxisSettings();
  const base=sffAddAxisState?.suggestion?.base;
  if (settings?.runBaseChoices) {
    const runs = sffAddAxisState?.suggestion?.runs || [];
    return { runBaseChoices:settings.runBaseChoices, runBaseKeys:runs.map(run=>[run.key,run.base?.key??null]), ...(settings.groupedRunBases?{ groupedRunBases:true }:{}) };
  }
  return settings?.suggestPredecessorBase && base ? { suggestPredecessorBase:true, predecessorBaseKey:base.key??null } : {};
}
function sffAddAxisSettings() {
  if (!sffAddModel?.predecessorAxes || !sffAddSources.length || sffAddConversion?.intent().previewConversion ||
      sffAddSources.some(source => !source.indexed || source.role!=='image')) return null;
  const palettes = sffAddPaletteIntent(), grouped = sffAddManagingDestinations || Object.keys(palettes).length > 0 || (sffAddRetryRunBases && sffAdd('sffAddPalette').value==='auto-base');
  const sourceDestinations = grouped ? (sffAddManagingDestinations ? sffAddSourceDestinations() : sffAddSources.map(()=>'active')) : [];
  if (grouped && (sourceDestinations.some(choice=>!choice) || sffAdd('sffAddDirectAir').checked || sffAdd('sffAddGuidedGifAir').checked)) return null;
  const palette=sffAddRawPalette();
  if (palette!=='image' && !/^target:\\d+,\\d+$/.test(palette)) return null;
  const group=sffAdd('sffAddGroup').value, first=sffAdd('sffAddIndex').value;
  if (![group,first].every(value=>/^\\d+$/.test(value) && Number(value)<=65535)) return null;
  const detect=sffAdd('sffAddDetect').checked, separateAxisRuns=grouped || sffAddSources.some(source=>sffAddRunManualAxes.get(source.id)?.has('active'));
  const reversed=sffAdd('sffAddReversed').checked;
  const autoBase=sffAdd('sffAddPalette').value==='auto-base' && !reversed &&
    (grouped || sffAddModel.targetVersion==='2.1') && sffAddModel.writerMode==='ikemaker' &&
    !sffAdd('sffAddDirectAir').checked && !sffAdd('sffAddGuidedGifAir').checked;
  return { sourceIds:sffAddSources.map(source=>source.id), group:Number(group), startIndex:Number(first),
    numberingMode:sffAdd('sffAddNumbering').value, collisionPolicy:sffAdd('sffAddCollision').value,
    anchor:document.querySelector('input[name=sffAddAnchor]:checked').value,
    cropMode:sffAdd('sffAddCrop').value, detect, palette, separateAxisRuns,
    ...(autoBase && (grouped || detect) ? {
      groupedRunBases:grouped,
      runBaseChoices:sffAddSources.map((source,index)=>{
        const destination=grouped ? sourceDestinations[index] : 'active';
        return palettes[destination] ? null : sffAddRunBaseEdits.get(source.id)?.get(sffAddRunBaseScope(destination))??null;
      })
    } : {}),
    ...(autoBase && !detect && !separateAxisRuns ? { suggestPredecessorBase:true, reversed } : {}),
    ...(grouped ? { sourceDestinations, destinationPalettes:palettes } : {}) };
}
function sffAddAxisStatus(suggested) {
  if (!suggested) return '';
  const inherited = ['X','Y'].filter(axis=>!sffAddManualAxes.has(axis) && suggested.offsets?.[axis]!==undefined);
  const manual = [...sffAddManualAxes];
  const notes = [
    suggested.first ? 'First resolved sprite '+suggested.first+'.' : '',
    inherited.length ? 'From '+suggested.predecessor+' in '+sffAddArchiveName(sffAddModel.targetPath||sffAddModel.targetName)+' for '+inherited.join(' and ')+'.' : '',
    manual.length ? manual.join(' and ')+' kept as entered.' : '',
    suggested.reason || '',
    suggested.unavailable?.length ? suggested.unavailable.join('; ')+'. Unavailable axes use the anchor offset.' : ''
  ];
  return notes.filter(Boolean).join(' ');
}
function sffAddRunCoordinate(run, axis) {
  const values=run.members.map(member=>sffAddRunManualAxes.get(member.sourceId)?.get(run.scope || 'active')?.[axis]);
  const manual=values.filter(value=>value!==undefined);
  if (!manual.length) return { value:run.offsets?.[axis]??0, automatic:true };
  if (manual.length!==values.length || manual.some(value=>value!==manual[0])) return { value:'', mixed:true };
  const value=manual[0], numeric=Number(value);
  const valid=/^-?[0-9]+$/.test(value) && Number.isInteger(numeric) && numeric>=-32768 && numeric<=32767;
  return { value, numeric:valid?numeric:value, invalid:!valid };
}
function sffAddRunDescription(run) {
  return (run.predecessor ? 'From '+run.predecessor+' in '+(run.destinationLabel || sffAddArchiveName(sffAddModel.targetPath||sffAddModel.targetName))+'. ' : '')+
    (run.reason||'')+(run.unavailable?.length ? ' Axis fallback: '+run.unavailable.join(', ')+'.' : '');
}
function sffAddRunBaseField(run) {
  const base=run.base;
  if (!base) return '';
  if (base.disabled) return '<p>'+sffAddEsc(base.disabled)+'</p>';
  const choice=base.choice||'auto';
  const ids=[...new Set(base.paletteIds || sffAddModel.palettes.map(palette=>palette.id))];
  const options=[['auto','Automatic Base'],['image','Use image palette'],...ids.map(id=>[id,'Exact embedded '+id])];
  if (choice==='mixed') options.unshift(['mixed','Resolve mixed choices…']);
  const optionsHtml=options.map(([id,label])=>'<option value="'+sffAddEsc(id)+'"'+(id===choice?' selected':'')+(id==='mixed'?' disabled':'')+'>'+sffAddEsc(label)+'</option>').join('');
  const origin=base.predecessor?'From '+base.predecessor+' in '+(run.destinationLabel || sffAddArchiveName(sffAddModel.targetPath))+'. ':'';
  const note=base.blocked ? base.reason : origin+(base.paletteId ? 'Base '+base.paletteId+' matches every used RGBA slot.' :
    base.reason+(choice==='image'?'':' Using the image palette.'));
  return '<label class="sff-add-field">Base palette<select data-run-base aria-label="Base palette for run '+sffAddEsc(run.first+(run.destinationLabel?' in '+run.destinationLabel:''))+'">'+optionsHtml+'</select></label><p>'+sffAddEsc(note)+'</p>';
}
function sffAddRunPreviewPalettes() {
  const palettes=new Map();
  for (const run of sffAddAxisState?.suggestion?.runs || []) {
    if (!run.base || run.base.disabled) continue;
    for (const member of run.members) palettes.set(member.sourceId,run.base.blocked?'unresolved-base':run.base.paletteId?'run-base:'+run.base.paletteId:'image');
  }
  return palettes;
}
function sffAddRenderRunAxes(detected, result) {
  const panel=sffAdd('sffAddRunAxes'), runs=result?.runs||[];
  sffAdd('sffAddAxisOffsets').hidden=detected;
  panel.hidden=!detected || !runs.length;
  if (sffAddDisplayedRuns===result) return;
  sffAddDisplayedRuns=result;
  panel.innerHTML=detected ? runs.map(run => '<div class="sff-add-axis-run" data-run="'+run.key+'"><div class="sff-add-run-body"><div class="sff-add-run-copy"><strong>'+sffAddEsc(run.first)+
    '</strong> · '+run.members.length+' image'+(run.members.length===1?'':'s')+
    (run.destinationLabel ? ' · '+sffAddEsc(run.destinationLabel) : '')+'<p>'+sffAddEsc(sffAddRunDescription(run))+
    '</p></div><div class="sff-add-row">'+['X','Y'].map(axis=>'<label class="sff-add-field">'+axis+' offset'+
    '<input type="number" min="-32768" max="32767" aria-label="'+axis+' offset for run '+sffAddEsc(run.first+(run.destinationLabel?' in '+run.destinationLabel:''))+'" data-axis="'+axis+'"></label>'+
    '<button type="button" class="tool" data-reset-axis="'+axis+'" aria-label="Use suggested '+axis+' for run '+sffAddEsc(run.first+(run.destinationLabel?' in '+run.destinationLabel:''))+'">Reset '+axis+'</button>').join('')+
    '</div></div>'+sffAddRunBaseField(run)+'<p role="status" data-run-status hidden></p></div>').join('') : '';
  const byKey=new Map(runs.map(run=>[run.key,run]));
  for (const row of panel.querySelectorAll('[data-run]')) {
    const run=byKey.get(row.dataset.run), base=row.querySelector('[data-run-base]');
    if (base) base.onchange=()=>{
      for (const member of run.members) {
        const scope=sffAddRunBaseScope(run.destinationId), edits=sffAddRunBaseEdits.get(member.sourceId)||new Map();
        if (base.value==='auto') edits.delete(scope);
        else edits.set(scope,base.value);
        if (edits.size) sffAddRunBaseEdits.set(member.sourceId,edits);
        else sffAddRunBaseEdits.delete(member.sourceId);
      }
      sffAddPendingRunBaseFocus=run.key;
      sffAddRender();
    };
    if (base && sffAddPendingRunBaseFocus===run.key && document.activeElement===document.body) base.focus();
    const update = () => {
      const issues=[];
      for (const axis of ['X','Y']) {
        const coordinate=sffAddRunCoordinate(run,axis), input=row.querySelector('[data-axis="'+axis+'"]');
        if (input!==document.activeElement) input.value=coordinate.value;
        row.querySelector('[data-reset-axis="'+axis+'"]').hidden=Boolean(coordinate.automatic);
        if (coordinate.mixed) issues.push(axis+' edits differ across this run. Enter one value or reset it.');
        else if (coordinate.invalid) issues.push('Enter a whole-number '+axis+' offset.');
      }
      const status=row.querySelector('[data-run-status]');
      status.textContent=issues.join(' ');
      status.hidden=!issues.length;
    };
    const change = (axis, value) => {
      const numeric=Number(value), valid=/^-?[0-9]+$/.test(value) && Number.isInteger(numeric) && numeric>=-32768 && numeric<=32767;
      if (valid) value=String(numeric);
      for (const member of run.members) {
        const scopes = sffAddRunManualAxes.get(member.sourceId) || new Map(), scope = run.scope || 'active';
        const draft={...scopes.get(scope)};
        if (value===undefined) delete draft[axis]; else draft[axis]=value;
        if (Object.keys(draft).length) scopes.set(scope,draft); else scopes.delete(scope);
        if (scopes.size) sffAddRunManualAxes.set(member.sourceId,scopes); else sffAddRunManualAxes.delete(member.sourceId);
      }
      update();
      sffAddRender();
    };
    for (const input of row.querySelectorAll('[data-axis]')) input.oninput=()=>change(input.dataset.axis,input.value);
    for (const button of row.querySelectorAll('[data-reset-axis]')) button.onclick=()=>{
      const axis=button.dataset.resetAxis;
      change(axis,undefined);
      row.querySelector('[data-axis="'+axis+'"]').focus();
    };
    update();
  }
  if (result) sffAddPendingRunBaseFocus='';
}
function sffAddRunAxesIntent() {
  return (sffAddAxisState?.suggestion?.runs || []).map(run => {
    const value=axis=>{
      const state=sffAddRunCoordinate(run,axis);
      return state.automatic ? null : state.numeric ?? state.value;
    };
    return { key:run.key, X:value('X'), Y:value('Y') };
  });
}
function sffAddRunPreviewOffsets() {
  const proposal=sffAddAxisSettings();
  if (!proposal?.detect && !proposal?.separateAxisRuns) return undefined;
  const offsets=new Map();
  for (const run of sffAddAxisState?.suggestion?.runs || []) {
    const x=sffAddRunCoordinate(run,'X'), y=sffAddRunCoordinate(run,'Y');
    if ([x,y].some(axis=>axis.mixed || axis.invalid)) continue;
    for (const member of run.members) offsets.set(member.sourceId,[Number(x.value),Number(y.value)]);
  }
  return offsets;
}
function sffAddCurrentAxisIntent() {
  const proposal=sffAddAxisSettings();
  if (!proposal) return {};
  return proposal.detect || proposal.separateAxisRuns ? { predecessorRunAxes:sffAddRunAxesIntent() } :
    { predecessorAxes:{ X:!sffAddManualAxes.has('X'), Y:!sffAddManualAxes.has('Y') } };
}
function sffAddRefreshAxisSuggestion() {
  if (!sffAddModel?.predecessorAxes) return;
  const field=sffAdd('sffAddAxisSuggestion'), proposal=sffAddAxisSettings();
  field.hidden=!sffAddSources.length;
  if (!proposal) {
    if (sffAddAxisState) { sffAddAxisState=null; sffAddAxisRequest++; }
    for (const axis of ['X','Y']) if (!sffAddManualAxes.has(axis)) sffAdd('sffAdd'+axis).value=0;
    sffAddRenderRunAxes(false,null);
    field.textContent=sffAddSources.length ? 'No predecessor suggestion for this intake. Unedited values use the anchor offset.'+
      (sffAddRunManualAxes.size?' Detected-run edits are retained. Review the axes for this intake.':'') : '';
    return;
  }
  const useRuns=proposal.detect || proposal.separateAxisRuns;
  const previous=sffAddAxisState;
  if (proposal.sourceDestinations && previous && !previous.useRuns && sffAddManualAxes.size) {
    const edits=Object.fromEntries([...sffAddManualAxes].map(axis=>[axis,sffAdd('sffAdd'+axis).value]));
    for (const id of previous.sources) {
      const scopes=sffAddRunManualAxes.get(id) || new Map();
      if (!scopes.has('active')) scopes.set('active',edits);
      sffAddRunManualAxes.set(id,scopes);
    }
  }
  const key=JSON.stringify([sffAddModel.writerMode,proposal]);
  if (!sffAddAxisState || sffAddAxisState.key!==key) {
    sffAddAxisState={key,suggestion:null,useRuns,sources:proposal.sourceIds};
    vscode.postMessage({type:'sffAddSpritesDialog',action:'axisSuggestion',axisRequest:++sffAddAxisRequest,...proposal});
  }
  const result=sffAddAxisState.suggestion;
  sffAddRenderRunAxes(useRuns,result);
  if (useRuns && result?.runs?.length) {
    const skipped=result.skippedSourceIds.filter(id=>sffAddRunManualAxes.has(id)||sffAddRunBaseEdits.has(id)).length;
    field.textContent=skipped ? skipped+(result.unresolved?.length?' skipped or unresolved image(s)':' skipped image(s)')+' have edits held for their archive.' :
      result.unresolved?.length ? 'Resolve the numbering for '+result.unresolved.map(sffAddArchiveName).join(', ')+'.' : '';
  } else field.textContent=result ? sffAddAxisStatus(result)+(sffAddRunManualAxes.size?' Detected-run edits are retained. Review the axes for this intake.':'')
    : 'Finding resolved sprite IDs and their predecessors…';
  if (sffAddRunBaseEdits.size && !proposal.runBaseChoices && proposal.sourceDestinations) {
    field.textContent+=' Current-SFF run Base edits are held. Set each assigned archive under Destination palettes.';
  }
  if (result && !useRuns) for (const axis of ['X','Y']) {
    if (!sffAddManualAxes.has(axis)) sffAdd('sffAdd'+axis).value=result.offsets?.[axis]??0;
  }
}
function sffAddLockPendingAxes() {
  if (!sffAddAxisState) return;
  const incomplete=sffAddRunAxesIntent().some(run=>typeof run.X==='string'||typeof run.Y==='string');
  const runs=sffAddAxisState.suggestion?.runs;
  const unresolved=Boolean(runs && !runs.length && sffAddRunManualAxes.size);
  const settings=sffAddAxisSettings(), runBases=settings?.runBaseChoices;
  const baseBlocked=Boolean(runBases && ((!settings.groupedRunBases && !runs?.length) ||
    runs?.some(run=>run.base?.blocked || !settings.groupedRunBases && !run.base)));
  const heldBase=sffAdd('sffAddPalette').value==='auto-base' && !sffAdd('sffAddDetect').checked &&
    sffAddSources.some(source=>sffAddRunBaseEdits.get(source.id)?.has('active')) && !settings?.groupedRunBases && !sffAddManagingDestinations && !Object.keys(sffAddPaletteIntent()).length;
  if (heldBase) sffAdd('sffAddAxisSuggestion').textContent+=' Detected-run Base edits are held. Turn Detect back on or choose an explicit batch palette.';
  if (sffAddAxisState.suggestion && !incomplete && !unresolved && !baseBlocked && !heldBase) return;
  if (incomplete) sffAdd('sffAddAxisSuggestion').textContent='Review the mixed or invalid offsets before continuing.';
  if (unresolved) sffAdd('sffAddAxisSuggestion').textContent='Resolve the numbering before applying the retained run edits.';
  if (sffAddBuildButton) sffAddBuildButton.disabled=true;
  sffAdd('sffAddStage').disabled=sffAdd('sffAddAdvanced').disabled=true;
}
function sffAddSettingsChanged(){const had=sffAddMasterNearest!=='';if(had&&!sffAddNearestApproved()&&sffAdd('sffAddPalette').value.startsWith('master:')&&sffAddSources.length&&!sffAddLayerPlan?.active())sffAddPreflightMaster();else sffAddRender()}function sffAddNearestApproved(){if(sffAddMasterNearest&&sffAddMasterNearest!==sffAddNearestKey())sffAddMasterNearest='';return sffAddMasterNearest!==''}function sffAddNearestNote(palette){if(!palette.startsWith('master:')||!sffAddNearestApproved())return'';if(sffAddMasterState.pending)return'Nearest-color approval is active; checking how many colors will be replaced.';return sffAddMasterState.enabled&&/replaced by the nearest/.test(String(sffAddMasterState.reason||''))?'Nearest-color approval: '+sffAddMasterState.reason:''}function sffAddContract(action){const nearestReview=sffAddCurrentNearestReview();return{...sffAddCurrentAxisIntent(),...sffAddPredecessorBaseIntent(),...sffAddCompactBaseIntent(),...(sffAddNearestApproved()?{masterNearest:true}:{}),...(nearestReview?.token?{masterReviewToken:nearestReview.token}:{}),...sffAddConversion?.intent(),...sffAddQuickIndex?.intent(),...sffAddQuickIndex?.masterIntent(),directAir:sffAdd('sffAddDirectAir')?.checked===true,...sffAddLayerPlan?.advanced?.intent(),...((action==='buildNow'||action==='conversionReview'||action.startsWith('layeredIntake')||sffAddLayerPlan?.advanced?.active())&&sffAddLayerPlan?.active()?{layerPlan:sffAddLayerPlan.plan()}:{}),...guidedIntakeOptions('sffAddGuided'),png8Optimization:sffAdd('sffAddOptimize').checked?'zlib9-smaller-only':'none',type:'sffAddSpritesDialog',action,sourceIds:sffAddSources.map(item=>item.id),group:Number(sffAdd('sffAddGroup').value),startIndex:Number(sffAdd('sffAddIndex').value),numberingMode:sffAdd('sffAddNumbering').value,collisionPolicy:sffAdd('sffAddCollision').value,anchor:document.querySelector('input[name=sffAddAnchor]:checked').value,offsetX:Number(sffAdd('sffAddX').value),offsetY:Number(sffAdd('sffAddY').value),cropMode:sffAdd('sffAddCrop').value,palette:sffAddRawPalette(),shareIdentical:sffAdd('sffAddShare').checked,reversed:sffAddLayerPlan?.active()?false:sffAdd('sffAddReversed').checked,detect:sffAdd('sffAddDetect').checked,tilingMethod:sffAdd('sffAddTiling').value}}
function sffAddDestinationText(){
  const group=Number(sffAdd('sffAddGroup').value),start=Number(sffAdd('sffAddIndex').value);
  if(!Number.isInteger(group)||group<0||group>65535||!Number.isInteger(start)||start<0||start>65535)return'Enter a whole-number group and first index from 0 to 65535.';
  const occupancy=sffAddModel.occupiedIndexesByGroup||{},occupied=Array.isArray(occupancy[String(group)])?occupancy[String(group)]:[],used=new Set(occupied);
  let firstOpen=0;while(firstOpen<=65535&&used.has(firstOpen))firstOpen++;
  let nextOpen=start;while(nextOpen<=65535&&used.has(nextOpen))nextOpen++;
  let nextGroup=group+1;while(nextGroup<=65535&&Array.isArray(occupancy[String(nextGroup)])&&occupancy[String(nextGroup)].length)nextGroup++;
  const nextGroupText=nextGroup<=65535?String(nextGroup):'none';
  let text=occupied.length?'Group '+group+' is already used ('+occupied.length+' occupied '+(occupied.length===1?'index':'indexes')+'). First open index: '+(firstOpen<=65535?firstOpen:'none')+'. Next open at or after '+start+': '+(nextOpen<=65535?nextOpen:'none')+'. Next unused group: '+nextGroupText+'.':'Group '+group+' is unused. First open index: 0. Next unused group after it: '+nextGroupText+'.';
  if(sffAdd('sffAddDetect').checked)return text+' Filename detection may override the manual group and index for each image.';
  if(sffAddSources.length){const increment=sffAdd('sffAddNumbering').value==='stepped'?10:1,conflicts=[];for(let index=0;index<sffAddSources.length;index++){const proposed=start+(index*increment);if(proposed>65535)break;if(used.has(proposed))conflicts.push(proposed)}if(conflicts.length)text+=' Current batch conflicts: '+conflicts.length+(conflicts.length?' ('+conflicts.slice(0,5).join(', ')+(conflicts.length>5?', …':'')+').':'.');else text+=' Current batch has no existing index conflicts.'}
  return text;
}
function sffAddCurrentNearestReview() {
  return !sffAddWriterStale && !sffAddWriterPending && !sffAddLayerPlan?.active() &&
    sffAddNearestApproved() && sffAddMasterState.enabled ? sffAddMasterState.nearestReview : null;
}
function sffAddRenderNearestReview() {
  const region = sffAdd('sffAddNearestReview');
  if (!region) return;
  const review = sffAddCurrentNearestReview();
  region.hidden = !review;
  if (!review) {
    sffAdd('sffAddNearestRows').textContent = '';
    return;
  }
  const valid = rgba => Array.isArray(rgba) && rgba.length === 4 && rgba.every(value => Number.isInteger(value) && value >= 0 && value <= 255);
  const swatch = rgba => '<span class="sff-add-swatch" aria-hidden="true" style="background-color:rgba(' +
    rgba.slice(0, 3).join(',') + ',' + (rgba[3] / 255) + ')"></span>';
  sffAdd('sffAddNearestRows').innerHTML = review.rows.filter(row => valid(row.source) && valid(row.destination) &&
    Number.isInteger(row.slot) && row.slot >= 0 && row.slot < 256).map(row =>
    '<li><span>' + swatch(row.source) + ' Source RGBA ' + row.source.join(', ') +
    '</span><span>' + swatch(row.destination) + ' Master slot ' + row.slot + ' · RGBA ' + row.destination.join(', ') + '</span></li>').join('');
  sffAdd('sffAddNearestPage').textContent = review.total
    ? review.total + ' replacement(s) · Page ' + (review.page + 1) + ' of ' + review.pages
    : 'No colors will be replaced.';
  sffAdd('sffAddNearestPrevious').hidden = sffAdd('sffAddNearestNext').hidden = review.pages < 2;
  sffAdd('sffAddNearestPrevious').disabled = review.page === 0 || sffAddUsed;
  sffAdd('sffAddNearestNext').disabled = review.page + 1 >= review.pages || sffAddUsed;
}
function sffAddNearestPageBy(offset) {
  const review = sffAddCurrentNearestReview();
  if (!review || sffAddUsed) return;
  const page = review.page + offset;
  if (page < 0 || page >= review.pages) return;
  vscode.postMessage({ ...sffAddContract('preflightMaster'), requestId: ++sffAddMasterRequest, masterReviewPage: page });
}
function sffAddRetireNearestReview() {
  const token = sffAddMasterState.nearestReview?.token;
  if (token) vscode.postMessage({ type: 'sffAddSpritesDialog', action: 'preflightMaster', retireMasterReview: token });
}
const nearestPrevious = sffAdd('sffAddNearestPrevious'), nearestNext = sffAdd('sffAddNearestNext');
if (nearestPrevious) nearestPrevious.onclick = () => sffAddNearestPageBy(-1);
if (nearestNext) nearestNext.onclick = () => sffAddNearestPageBy(1);
function sffAddCompactLayout() {
  const selected = sffAddSources.length > 0;
  for (const id of ['sffAddClear','sffAddFiles','sffAddFormat','sffAddSourceOptions','sffAddSettings','sffAddOptions']) sffAdd(id).hidden = !selected;
  for (const id of ['sffAddReviewTitle','sffAddCommit','sffAddColorChoices']) sffAdd(id).hidden = !selected || Boolean(sffAddWriteProof);
  if (sffAddDestinationStatus) sffAddDestinationStatus.hidden = !selected;
  sffAdd('sffAddLayout').classList.toggle('empty', !selected);
  sffAdd('sffAddOptimizeField').hidden = sffAddModel.targetVersion !== '2.1';
  sffAdd('sffAddPaletteWorkshop').hidden = sffAdd('sffAddPalette').value !== 'needs-palette';
}
function sffAddSourceType(item) {
  if (item.role==='composite') return 'Flattened PSD composite';
  if (item.role==='separate-layer') return (item.layerPolicy==='raw-ignore-visibility-opacity-blend'?'Isolated raw PSD layer':'Separate PSD layer')+
    (Number.isInteger(item.layerMetadata?.index)?' · page '+item.layerMetadata.index:'');
  return item.indexed?'indexed PNG8':'true-color PNG';
}
function sffAddRender(){guidedIntakeRefresh('sffAddGuided',sffAddSources,sffAdd('sffAddGroup').value);
  if(!sffAddModel)return;sffAddSyncAutomaticBase();sffAddCompactLayout();sffAddLayerPlan=installLayerIntakePlan('sffAdd',sffAddSources,sffAddModel.palettes,sffAddRender,{targetVersion:sffAddModel.targetVersion,layered:{settings:sffAddContract('layeredIntakeReview'),writerMode:sffAddModel.writerMode,airTargets:sffAddModel.airTargets,send:message=>vscode.postMessage({...sffAddContract(message.action),...message})}});sffAddRefreshAxisSuggestion();const base=sffAddAxisState?.suggestion?.base,paletteStatus=sffAdd('sffAddPredecessorBase');paletteStatus.hidden=Boolean(sffAddAxisSettings()?.runBaseChoices)||!sffAddSources.length||sffAdd('sffAddPalette').value!=='auto-base'||sffAddManagingDestinations||Object.keys(sffAddPaletteIntent()).length>0;paletteStatus.textContent=paletteStatus.hidden?'':sffAddAxisSettings()?.suggestPredecessorBase&&!sffAddAxisState?.suggestion?'Checking the preceding sprite palette…':sffAddPredecessorBaseStatus(base);installIntakePreview('sffAdd',sffAddSources,document.querySelector('input[name=sffAddAnchor]:checked').value,sffAdd('sffAddX').value,sffAdd('sffAddY').value,base?.paletteId?'predecessor:'+base.paletteId:sffAddRawPalette(),sffAddModel.palettes,sffAdd('sffAddCrop').value,Boolean(sffAddQuickIndex?.masterIntent(sffAdd('sffAddPalette').value.startsWith('master:')).masterTransparency),sffAddNearestApproved()&&!(sffAddMasterState.unmatched>0),sffAddRunPreviewOffsets(),sffAddRunPreviewPalettes());
  const palette=base?.paletteId?'target:'+base.paletteId:sffAddRawPalette(),exactImageEligible=palette==='image'&&sffAddSources.every(item=>(item.imagePalette?item.imagePalette.available:item.indexed))&&!(sffAddModel.writerMode!=='ikemaker'&&sffAddSources.some(item=>item.imagePalette?.partialAlpha)),quickIndex=palette==='quick-index',trueColor=sffAddSources.some(item=>!item.indexed),needs=palette==='needs-palette',isTrue=palette==='true-color';
  const files = sffAdd('sffAddFiles');
  const {sffAddAssignment:focusedAssignment,sffAddCheckAssignment:focusedCheck}=document.activeElement?.dataset||{};
  const scrollTop=files.scrollTop, destinations=sffAddAssignmentDestinations(), bulk=sffAddRenderBulkAssignments(destinations);
  files.innerHTML = sffAddSources.length ? sffAddSources.map(item => {
    const assigned = sffAddAssignment(item.id);
    const showAssignment = sffAddManagingDestinations && (sffAddSources.length > 1 || sffAddPicked.length !== 1 || assigned !== sffAddPicked[0].id);
    const options = destinations.map(destination => '<option value="'+sffAddEsc(destination.id)+'"'+(assigned===destination.id?' selected':'')+
      ' title="'+sffAddEsc(destination.path)+'">'+sffAddEsc(destination.label)+'</option>').join('');
    const picker = showAssignment ? '<label>Destination <select aria-label="Destination for '+sffAddEsc(item.name)+'" data-sff-add-assignment="'+sffAddEsc(item.id)+'">'+
      '<option value="" disabled'+(assigned?'':' selected')+'>Choose a destination</option>'+options+'</select></label>' : '';
    const description=sffAddEsc(item.name)+' · '+item.width+'×'+item.height+' · '+sffAddEsc(sffAddSourceType(item));
    const check=bulk?'<label class="sff-add-bulk-check"><input type="checkbox" data-sff-add-check-assignment="'+
      sffAddEsc(item.id)+'" aria-label="Check '+sffAddEsc(item.name)+' for assignment"'+
      (sffAddCheckedAssignments.has(item.id)?' checked':'')+'><span>'+description+'</span></label>':description;
    return '<li>'+check+picker+'</li>';
  }).join('') : '<li class="muted">No images chosen.</li>';
  const pickers=[...files.querySelectorAll('[data-sff-add-assignment]')];
  for (const select of pickers) select.onchange=()=>{
    if (sffAddUpdateAssignments([select.dataset.sffAddAssignment],select.value)) sffAddRender();
  };
  const checks=[...files.querySelectorAll('[data-sff-add-check-assignment]')];
  for (const check of checks) check.onchange=()=>{
    const id=check.dataset.sffAddCheckAssignment;
    if (check.checked) sffAddCheckedAssignments.add(id); else sffAddCheckedAssignments.delete(id);
    sffAddBulkReceipt='';
    sffAddBulkControls();
  };
  files.scrollTop=scrollTop;
  if (focusedAssignment) pickers.find(select=>select.dataset.sffAddAssignment===focusedAssignment)?.focus({preventScroll:true});
  if (focusedCheck) checks.find(check=>check.dataset.sffAddCheckAssignment===focusedCheck)?.focus({preventScroll:true});
  sffAddRenderPickedDestinations();
  sffAddRenderDestinationPalettes();
  sffAdd('sffAddTilingField').hidden=!needs;sffAdd('sffAddTiling').disabled=!needs;if(isTrue)sffAdd('sffAddCrop').value='none';sffAdd('sffAddCrop').disabled=isTrue;
  sffAdd('sffAddFormat').textContent=quickIndex?'Quick Index makes one shared palette from eligible conversion images.':palette.startsWith('master:')?'Exact master mapping selected; missing colors and used-index ambiguity are checked before Write SFF.':exactImageEligible?'Use image palette preserves exact visible RGBA and alpha; new indexed artwork reserves transparent index 0 (up to 255 visible colors).':trueColor?(sffAddModel.targetVersion==='2.1'?'True-color sources require True Color or Needs Palette.':'This SFF version requires Needs Palette for true-color sources.'):'Indexed PNG8 sources are ready for exact review.';
  let blocker=guidedIntakeProblem('sffAddGuided',sffAddSources,sffAdd('sffAddGroup').value);if(!guidedCoordinatesValid(['sffAddGroup','sffAddIndex','sffAddX','sffAddY'].map(id=>sffAdd(id).value)))blocker='Enter whole-number group, index, and axis values.';else if(!sffAddSources.length)blocker='Choose at least one image.';else if(trueColor&&!isTrue&&!needs&&!quickIndex&&!palette.startsWith('master:')&&!exactImageEligible)blocker='Choose True Color or Needs Palette for the selected true-color image.';else if(isTrue&&sffAddModel.targetVersion!=='2.1')blocker='SFF '+sffAddModel.targetVersion+' cannot store True Color. Choose Needs Palette.';else if(isTrue&&sffAddModel.writerMode==='both')blocker='Both writers comparison cannot yet validate True Color safely. Select IKEMaker or SprMake2 in Output above.';else if(sffAddWriterStale)blocker='The shared writer changed elsewhere. Review shared writer or choose Output above; your images and choices are retained.';
  const step=sffAdd('sffAddDetect').checked?'from filenames':sffAdd('sffAddNumbering').value==='stepped'?'+10':'+1',summary=sffAddSources.length+' image(s) · group '+sffAdd('sffAddGroup').value+' · first index '+sffAdd('sffAddIndex').value+' · numbering '+step+' · '+sffAdd('sffAddPalette').options[sffAdd('sffAddPalette').selectedIndex].text+' · '+sffAddModel.writerLabel;
  const destinationText=sffAddDestinationText();if(sffAddDestinationStatus){sffAddDestinationStatus.textContent=destinationText;sffAdd('sffAddReview').textContent=blocker||summary}else sffAdd('sffAddReview').textContent=destinationText+(blocker?' '+blocker:' '+summary);
  if(guidedRuntimeGroupWarning(sffAdd('sffAddGroup').value))sffAdd('sffAddReview').textContent+=' '+guidedRuntimeGroupWarning(sffAdd('sffAddGroup').value);
  sffAdd('sffAddPaletteNote').textContent=quickIndex?'Quick Index uses the reviewed order and reserves slot 0 for transparency.':needs?'Choose how images with too many colors should be reduced or tiled, then continue to Palette Workshop.':isTrue&&sffAddModel.writerMode==='both'?'Choose IKEMaker or SprMake2 in Output above. Both writers comparison does not yet support True Color.':isTrue&&sffAddModel.writerMode==='sprmake2'?'SprMake2 True Color is unavailable in Quick Write. Choose IKEMaker or exact indexed image palette; your selection is retained.':isTrue?'True Color uses the IKEMaker native SFF v2.1 PNG24/PNG32 writer and preserves source alpha.':palette.startsWith('master:')?'Map exact RGBA to the selected master. Used equal-color index choices require review; unmatched colors are never remapped automatically.':palette.startsWith('target:')?'The image indexes must already match this embedded palette; no silent remap occurs.':sffAdd('sffAddReversed').checked?'Image palette order: Reversed (Photoshop order).':'Image palette order: index order.';
  const unmatched=sffAdd('sffAddPalette').value.startsWith('master:')&&sffAddMasterState.unmatched>0;sffAdd('sffAddStage').disabled=sffAddUsed||Boolean(blocker)||needs||unmatched||(sffAdd('sffAddPalette').value.startsWith('master:')&&sffAddMasterState.pending===true);const output=sffAddModel.writeAvailability?.[sffAddModel.writerMode],writeReason=output?.enabled===false?output.reason:sffAdd('sffAddOptimize').checked&&sffAddModel.writerMode==='sprmake2'?'PNG8 optimization applies to IKEMaker or Both. Choose that writer or disable the option.':'';if(writeReason)sffAdd('sffAddReview').textContent+=' '+writeReason;else if(output?.label)sffAdd('sffAddReview').textContent+=' '+output.label;{const nearestNote=sffAddNearestNote(palette);if(nearestNote)sffAdd('sffAddReview').textContent+=' '+nearestNote}const batchBlocked=palette==='image'&&sffAddSources.some(item=>item.imagePalette?.available===false)?sffAddSources.find(item=>item.imagePalette?.available===false).imagePalette.reason:isTrue&&output?.trueColor===false?'This writer cannot preserve the selected True Color batch. Choose IKEMaker or exact indexed image palette.':sffAddSources.some(item=>item.imagePalette?.partialAlpha)&&output?.partialAlpha===false?'This writer cannot preserve partial alpha. Choose IKEMaker; alpha will not be discarded.':palette.startsWith('master:')&&!sffAddMasterState.enabled?(sffAddMasterState.reason||'Checking exact master mapping before Write SFF…'):'';sffAddBlocked=blocker||batchBlocked||writeReason||(needs?'Needs Palette is not written directly. Use Continue in Palette Workshop.':'');if(batchBlocked)sffAdd('sffAddReview').textContent+=' '+batchBlocked;sffAdd('sffAddMasterReview').hidden=!palette.startsWith('master:')||!sffAddMasterState.needsReview;sffAdd('sffAddMasterReview').disabled=sffAddWriterPending||sffAddUsed;if(sffAddBuildButton)sffAddBuildButton.disabled=Boolean(batchBlocked)||sffAddUsed||sffAddWriterPending||Boolean(blocker)||needs||Boolean(writeReason);sffAdd('sffAddPaletteWorkshop').disabled=sffAddUsed||Boolean(blocker)||!needs;sffAdd('sffAddAdvanced').disabled=sffAddUsed||Boolean(blocker)||unmatched;sffAdd('sffAddWriterRefresh').hidden=!sffAddWriterStale;sffAdd('sffAddWriter').disabled=sffAddUsed||sffAddWriterPending;sffAdd('sffAddWriterRefresh').disabled=sffAddUsed||sffAddWriterPending;sffAdd('sffAddAirReview').hidden=!sffAddWritten||!sffAddAirAvailable;sffAdd('sffAddAirReview').disabled=!sffAddWritten||!sffAddAirAvailable||sffAddWriterPending||sffAddAirPending;sffAdd('sffAddClose').disabled=sffAddSubmitting||sffAddAirPending;sffAdd('sffAddCancel').disabled=sffAddSubmitting||sffAddAirPending;if(sffAddLayerPlan?.active()){sffAdd('sffAddFormat').textContent='Named layer mode uses each row’s palette choice. The batch palette and reversed-order controls below do not apply.';sffAdd('sffAddPaletteNote').textContent=sffAddLayerPlan.advanced?.active()?'Review own and shared palettes, master mapping, or True Color in the layer settings above.':'Each named layer uses its reviewed palette choice above.';if(sffAddDestinationStatus)sffAddDestinationStatus.textContent='Destinations use Group + slot × 10000 and the document frame index. Conflicts are validated per exact sprite ID.';const advancedLayer=sffAddLayerPlan.advanced,advancedActive=advancedLayer?.active(),layerReason=(advancedActive&&!advancedLayer.ready()?'Review all layers, including selected indexed previews.':sffAddLayerPlan.problem())||(!guidedCoordinatesValid(['sffAddGroup','sffAddIndex','sffAddX','sffAddY'].map(id=>sffAdd(id).value))?'Enter whole-number group, index, and axis values.':sffAddWriterStale?'Review the changed writer before writing.':sffAddModel.writerMode!=='ikemaker'?'Per-layer Quick Write uses IKEMaker. Choose IKEMaker in Output.':'');if(sffAddBuildButton){sffAddBuildButton.disabled=sffAddUsed||sffAddWriterPending||Boolean(layerReason);sffAddBuildButton.title=layerReason||'Write the exact per-layer slot and palette plan.';}sffAdd('sffAddReview').textContent=layerReason||'Write '+sffAddLayerPlan.plan().filter(row=>typeof row.slot==='number').length+' artwork layer assignment(s). Review the palette and sprite destinations above.';for(const id of ['sffAddStage','sffAddAdvanced','sffAddPaletteWorkshop'])sffAdd(id).disabled=id==='sffAddPaletteWorkshop'||!advancedActive||Boolean(layerReason)||sffAddUsed||sffAddWriterPending;sffAdd('sffAddMasterReview').hidden=true;sffAdd('sffAddPalette').disabled=true;}else sffAdd('sffAddPalette').disabled=sffAddUsed||sffAddWriterPending;for(const id of ['sffAddReversed','sffAddDetect','sffAddGuidedPsdGroups','sffAddGuidedCosmeticGroup'])sffAdd(id).disabled=sffAddUsed||sffAddWriterPending||sffAddLayerPlan?.active();const directAir=sffAdd('sffAddDirectAir');if(directAir){sffAdd('sffAddDirectAirField').hidden=!sffAddSources.length||sffAddModel.directAir!==true;directAir.disabled=sffAddUsed||sffAddWriterPending||sffAddLayerPlan?.advanced?.active();if(sffAddLayerPlan?.advanced?.active())directAir.checked=false;sffAdd('sffAddGuidedGifAir').disabled=sffAddUsed||sffAddWriterPending||directAir.checked;}if(sffAddQuickIndex){const intake=sffAddContract('quickIndexReview');sffAddQuickIndex.update({active:quickIndex&&!sffAddLayerPlan?.active(),master:palette.startsWith('master:')&&!sffAddLayerPlan?.active(),sourceRows:sffAddSources,reviewDestinations:true,destinationKey:JSON.stringify([sffAddModel.writerMode,sffAddWriterStale,intake.group,intake.startIndex,intake.numberingMode,intake.collisionPolicy,intake.cropMode,intake.detect,intake.separatePsdGroups,intake.cosmeticGroup,intake.anchor,intake.offsetX,intake.offsetY,intake.shareIdentical,intake.png8Optimization])});if(quickIndex){sffAdd('sffAddReversed').checked=false;sffAdd('sffAddReversed').disabled=true;if(!sffAddQuickIndex.ready('stage')){sffAdd('sffAddStage').disabled=true;sffAdd('sffAddAdvanced').disabled=true;}if(sffAddBuildButton&&!sffAddQuickIndex.ready('buildNow'))sffAddBuildButton.disabled=true;}}if(sffAddConversion){const c=sffAddContract('conversionReview');sffAddConversion.update({active:sffAddLayerPlan?.active()?(!sffAddLayerPlan.advanced?.active()&&sffAddModel.writerMode==='ikemaker'):(palette==='image'||palette.startsWith('master:')),reviewDestinations:!sffAddLayerPlan?.active(),fixedDestination:sffAddLayerPlan?.active()?'write':undefined,required:Boolean(c.masterTransparency),bindingKey:JSON.stringify([c.masterTransparency,c.masterReviewToken,sffAddModel.writerMode,sffAddWriterStale,c.sourceIds,palette,c.group,c.startIndex,c.numberingMode,c.collisionPolicy,c.cropMode,c.anchor,c.offsetX,c.offsetY,c.reversed,c.detect,c.shareIdentical,c.png8Optimization,c.layerPlan,guidedIntakeOptions('sffAddGuided')])});if(!sffAddConversion.ready('stage'))sffAdd('sffAddStage').disabled=sffAdd('sffAddAdvanced').disabled=true;if(sffAddBuildButton&&!sffAddConversion.ready('buildNow'))sffAddBuildButton.disabled=true;}sffAddRenderNearestReview();if(palette.startsWith('master:')&&sffAddNearestApproved()&&!sffAddCurrentNearestReview()?.token){sffAdd('sffAddStage').disabled=true;sffAdd('sffAddAdvanced').disabled=true;if(sffAddBuildButton)sffAddBuildButton.disabled=true;}if(sffAddBuildButton&&!sffAddLayerPlan?.active()){
    sffAddBuildButton.title=sffAddBlocked||(sffAddBuildButton.disabled&&sffAddSources.length&&!sffAddUsed&&!sffAddWriterPending
      ? 'Finish the review steps before writing.' : 'Write this reviewed import to the displayed SFF');
  }
  sffAddUpdateBatch();
  sffAddRenderDestination();
  sffAddLockPendingAxes();
  sffAddRefreshCompactBase();
  if(sffAddUsed||sffAddWriterPending)for(const control of sffAddDialog.querySelectorAll('button,input,select'))if(!['sffAddClose','sffAddCancel','sffAddAirReview'].includes(control.id))control.disabled=true
}
function sffAddOpen(model){sffAddCompactAir?.reset();sffAddResetBaseCheck();sffAddChosenBase='';sffAddBrowsingBase=false;if(sffAdd('sffAddBaseTools')){sffAddBaseToolsOpen=false;sffAdd('sffAddBaseTyped').value='';}sffAddAxisRequest++;sffAddAxisState=null;sffAddManualAxes.clear();sffAddRunManualAxes.clear();sffAddRunBaseEdits.clear();sffAddPendingRunBaseFocus='';sffAddRetryRunBases=sffAddExplicitPalette=false;sffAddAssignments.clear();sffAddDestinationPaletteChoices.clear();sffAdd('sffAddDestinationPalettes').open=false;sffAdd('sffAddSavedOutputs').hidden=true;sffAdd('sffAddSavedOutputs').textContent='';sffAddPicked=[];sffAddManagingDestinations=Boolean(model.noActive);sffAddPicking=false;sffAddSetNewSettings(false);sffAdd('sffAddNewVersion').value='2.1';sffAddWriteRequest++;sffAddWritePending=false;sffAddShowWritePlan(null);sffAddConversion?.reset();sffAddQuickIndex?.reset();if(sffAdd('sffAddDirectAir'))sffAdd('sffAddDirectAir').checked=false;sffAddLayerPlan?.reset();sffAddModel=model;sffAddSources=[];sffAddMasterNearest='';sffAddUsed=false;sffAddWritten=false;sffAddAirAvailable=false;sffAddSubmitting=false;sffAddAirPending=false;sffAddMasterState={enabled:false,pending:false,needsReview:false};sffAddWriterStale=false;sffAddWriterPending=false;for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;const defaults=model.defaults||{};sffAdd('sffAddGroup').value=Number.isInteger(defaults.group)?defaults.group:0;sffAdd('sffAddIndex').value=Number.isInteger(defaults.startIndex)?defaults.startIndex:0;sffAdd('sffAddX').value=Number.isInteger(defaults.offsetX)?defaults.offsetX:0;sffAdd('sffAddY').value=Number.isInteger(defaults.offsetY)?defaults.offsetY:0;const anchor=document.querySelector('input[name=sffAddAnchor][value="'+(defaults.anchor||'bottom-center')+'"]');if(anchor)anchor.checked=true;sffAdd('sffAddTarget').textContent=model.noActive?'Choose a new SFF':(model.targetPath||model.targetName)+' · SFF '+model.targetVersion;sffAdd('sffAddWriter').value=model.writerMode;sffAdd('sffAddPalette').innerHTML=(model.predecessorAxes&&model.targetVersion==='2.1'?'<option value="auto-base">Automatic Base</option>':'')+'<option value="image">Use image palette</option>'+(model.quickIndex===true?'<option value="quick-index">Quick Index (shared palette)</option>':'')+model.palettes.map(item=>'<option value="target:'+sffAddEsc(item.id)+'">Use matching embedded '+sffAddEsc(item.id)+' (exact indexes)</option><option value="master:'+sffAddEsc(item.id)+'">Map exact source colors to master '+sffAddEsc(item.id)+'…</option>').join('')+(model.targetVersion==='2.1'?'<option value="true-color">True Color</option>':'')+'<option value="needs-palette">Needs Palette</option>';sffAdd('sffAddOptimize').checked=false;sffAdd('sffAddGuidedPsdGroups').checked=false;sffAdd('sffAddGuidedCosmeticGroup').value='';sffAdd('sffAddGuidedGifAir').checked=false;sffAdd('sffAddGuidedGifAction').guidedOverride=false;sffAdd('sffAddStatus').textContent='';for(const id of ['sffAddMore','sffAddPreviewOptions','sffAddConversionOptions'])sffAdd(id).open=false;sffAddRender();sffAddDialog.showModal();const body=sffAddDialog.querySelector('.sff-add-body');if(body)body.scrollTop=0;sffAdd('sffAddChoose').focus()}
function sffAddSetNewSettings(show) {
  sffAdd('sffAddNewSettings').hidden = !show;
  sffAdd('sffAddNew').setAttribute('aria-expanded', String(show));
}
function sffAddArchiveName(filename) { return filename.split(/[\\\\/]/).at(-1); }
function sffAddPickedLabel(destination) {
  const filename = sffAddArchiveName(destination.path);
  return sffAddPicked.filter(item => sffAddArchiveName(item.path) === filename).length > 1 ? destination.path : filename;
}
function sffAddRenderPickedDestinations() {
  const rows = sffAdd('sffAddPickedDestinations');
  rows.hidden = !sffAddPicked.length;
  rows.innerHTML = sffAddPicked.map(destination => {
    const id = sffAddEsc(destination.id), label=sffAddEsc(sffAddPickedLabel(destination));
    return '<li title="'+sffAddEsc(destination.path)+'"><strong>'+label+'</strong> · SFF '+sffAddEsc(destination.version)+
      '<div class="sff-add-row"><button class="tool" type="button" data-sff-add-change="'+id+'" aria-label="Change file for '+label+'">Change file…</button>'+
      '<button class="tool" type="button" data-sff-add-remove="'+id+'" aria-label="Remove '+label+'">Remove</button></div></li>';
  }).join('');
  for (const button of rows.querySelectorAll('[data-sff-add-change]')) button.onclick = () => {
    const id = button.dataset.sffAddChange, destination = sffAddPicked.find(item => item.id === id);
    sffAddPickDestination(destination.kind === 'new' ? 'chooseNewSff' : 'chooseExistingSff',
      () => rows.querySelector('[data-sff-add-change="'+id+'"]'), id);
  };
  for (const button of rows.querySelectorAll('[data-sff-add-remove]')) button.onclick = () => {
    sffAddPickDestination('removeDestination', sffAdd(sffAddModel.noActive?'sffAddNew':'sffAddExisting'), button.dataset.sffAddRemove);
  };
}
function sffAddPaletteDestinations() {
  if (sffAddModel.noActive || !sffAddSources.length || sffAddSources.some(source => !source.indexed || source.role !== 'image') ||
      sffAddRawPalette() !== 'image' || sffAddModel.writerMode !== 'ikemaker') return [];
  const active = { id:'active', kind:'existing', path:sffAddModel.targetPath || sffAddModel.targetName, version:sffAddModel.targetVersion };
  if (!sffAddManagingDestinations) return [active];
  const assigned = new Set(sffAddSourceDestinations());
  return [active,...sffAddPicked].filter(item => assigned.has(item.id));
}
function sffAddRenderDestinationPalettes() {
  const outputs = sffAddPaletteDestinations();
  const disclosure = sffAdd('sffAddDestinationPalettes'), rows = sffAdd('sffAddDestinationPaletteRows');
  disclosure.hidden = !outputs.length || sffAddWritten;
  const focus = document.activeElement, prior = focus?.dataset?.paletteKey ? focus.dataset : null;
  rows.innerHTML = outputs.map(output => {
    const id = sffAddEsc(output.id), label = output.id==='active' ? 'Current SFF' : sffAddPickedLabel(output);
    const legend = sffAddEsc(label)+' · SFF '+sffAddEsc(output.version);
    if (output.kind==='new') return '<p>'+legend+' uses the image palettes.</p>';
    const value = sffAddDestinationPaletteChoices.get(output.id) || {};
    const input = (key, name, placeholder) => '<label class="sff-add-field">'+name+'<input type="text" autocomplete="off" aria-label="'+name+' for '+
      sffAddEsc(label)+'" data-destination="'+id+'" data-palette-key="'+key+'" placeholder="'+placeholder+'" value="'+sffAddEsc(value[key]||'')+'"></label>';
    return '<fieldset class="sff-add-card sff-add-destination-palette"><legend>'+legend+'</legend><div class="sff-add-fields">'+
      input('base','Base Palette','Image palette')+input('applied','Applied Palette','Same as Base')+
      (output.version==='2.1' ? '<label class="sff-add-check"><input type="checkbox" aria-label="Store Applied for '+sffAddEsc(label)+
        '" data-destination="'+id+'" data-palette-key="store"'+(value.store?' checked':'')+'> Store Applied as default</label>' : '')+
      '</div></fieldset>';
  }).join('');
  for (const input of rows.querySelectorAll('[data-palette-key]')) input.oninput = () => {
    const id = input.dataset.destination, key = input.dataset.paletteKey;
    sffAddDestinationPaletteChoices.set(id, { ...sffAddDestinationPaletteChoices.get(id), [key]:key==='store' ? input.checked : input.value });
    sffAddRefreshAxisSuggestion();
    sffAddRenderDestination();
    sffAddLockPendingAxes();
  };
  if (prior) {
    const restored=rows.querySelector('[data-destination="'+prior.destination+'"][data-palette-key="'+prior.paletteKey+'"]');
    restored?.focus({ preventScroll:true });
    if (restored?.type==='text' && Number.isInteger(focus.selectionStart)) restored.setSelectionRange(focus.selectionStart,focus.selectionEnd);
  }
}
function sffAddPaletteIntent() {
  return Object.fromEntries(sffAddPaletteDestinations().flatMap(output => {
    const choice = sffAddDestinationPaletteChoices.get(output.id);
    return output.kind==='existing' && choice && (choice.base || choice.applied || choice.store) ? [[output.id,choice]] : [];
  }));
}
function sffAddAlternateBlocker() {
  if (sffAddModel.noActive) {
    if (!sffAddSources.length) return 'Choose indexed PNG8 images.';
    if (!sffAddPicked.length) return 'Choose a new SFF file.';
  }
  if (sffAddSourceDestinations().some(choice => !choice)) return 'Choose a destination for every selected image.';
  if (sffAddSources.some(image => !image.indexed || image.role !== 'image')) return 'Alternate destinations use ordinary indexed PNG8 images.';
  if (sffAddModel.writerMode !== 'ikemaker') return 'Select the IKeMaker writer to use an alternate destination.';
  if (sffAddRawPalette() !== 'image') return 'Select Use image palette to review this destination.';
  const proposal = sffAddContract('buildNow');
  if (proposal.directAir || proposal.gifAirAfterBuild || proposal.layerPlan || proposal.previewConversion) return 'Use the current SFF for layered, paired AIR or reviewed conversion imports.';
  if (!guidedCoordinatesValid(['sffAddGroup','sffAddIndex','sffAddX','sffAddY'].map(id=>sffAdd(id).value))) return 'Enter valid whole-number group, index and axis values.';
  return sffAddWriterStale ? 'Review the changed writer before writing.' : '';
}
function sffAddAssignment(id) { return sffAddAssignments.get(id) ?? (sffAddPicked.length === 1 ? sffAddPicked[0].id : ''); }
function sffAddSourceDestinations() { return sffAddSources.map(source => sffAddAssignment(source.id)); }
function sffAddAssignmentDestinations() {
  const current=sffAddModel.noActive?[]:[{id:'active',label:'Current SFF',path:sffAddModel.targetPath||sffAddModel.targetName,version:sffAddModel.targetVersion}];
  return [...current,...sffAddPicked.filter(item=>!sffAddModel.noActive||item.kind==='new').map(item=>({...item,label:sffAddPickedLabel(item)}))];
}
function sffAddUpdateAssignments(ids,target) {
  if (!sffAddManagingDestinations||sffAddUsed||sffAddSubmitting||sffAddWriterPending||
      !sffAddAssignmentDestinations().some(item=>item.id===target)) return false;
  const live=new Set(sffAddSources.map(source=>source.id));
  if (ids.some(id=>!live.has(id))||ids.every(id=>sffAddAssignment(id)===target)) return false;
  sffAddInvalidateWritePlan();
  for (const id of ids) sffAddAssignments.set(id,target);
  sffAddBulkReceipt='';
  return true;
}
function sffAddBulkControls() {
  const target=sffAdd('sffAddBulkTarget').value, checked=[...sffAddCheckedAssignments];
  sffAdd('sffAddBulkApply').disabled=sffAddUsed||sffAddSubmitting||sffAddWriterPending||
    !target||checked.every(id=>sffAddAssignment(id)===target);
  sffAdd('sffAddBulkStatus').textContent=sffAddBulkReceipt||checked.length+' checked';
}
function sffAddRenderBulkAssignments(allowed) {
  const field=sffAdd('sffAddBulkAssignment');
  if (!field) return false;
  const select=sffAdd('sffAddBulkTarget');
  const show=sffAddManagingDestinations&&sffAddPicked.length>0&&sffAddSources.length>1;
  field.hidden=!show;
  const sourceKey=show?JSON.stringify(sffAddSources.map(source=>source.id)):'';
  const targetKey=show?JSON.stringify(allowed.map(({id,path,version,expectedFingerprint})=>[id,path,version,expectedFingerprint])):'';
  if (sourceKey!==sffAddBulkSourceKey) {
    sffAddBulkSourceKey=sourceKey;
    sffAddCheckedAssignments.clear();
    sffAddBulkReceipt='';
    select.value='';
  }
  if (targetKey!==sffAddBulkTargetKey) {
    sffAddBulkTargetKey=targetKey;
    sffAddBulkReceipt='';
    select.innerHTML='<option value="">Choose a destination</option>'+allowed.map(item=>'<option value="'+sffAddEsc(item.id)+
      '" title="'+sffAddEsc(item.path)+'">'+sffAddEsc(item.label+' · SFF '+item.version)+'</option>').join('');
    select.value='';
  }
  if (show) sffAddBulkControls();
  return show;
}
if (sffAdd('sffAddBulkAssignment')) {
  sffAdd('sffAddBulkTarget').onchange=()=>{sffAddBulkReceipt='';sffAddBulkControls();};
  sffAdd('sffAddBulkApply').onclick=()=>{
    const select=sffAdd('sffAddBulkTarget'), target=sffAddAssignmentDestinations().find(item=>item.id===select.value);
    const checked=[...sffAddCheckedAssignments];
    if (!target||!sffAddUpdateAssignments(checked,target.id)) return;
    sffAddCheckedAssignments.clear();
    sffAddBulkReceipt='Assigned '+checked.length+(checked.length===1?' image to ':' images to ')+target.label+'.';
    sffAddRender();
    select.focus();
  };
}
function sffAddRenderDestination() {
  if (!sffAddModel) return;
  const competing = sffAddManagingDestinations, editing = !sffAddWriteProof && !sffAddWritten;
  const noActive = sffAddModel.noActive;
  sffAdd('sffAddDestinationControls').hidden = !editing || (!noActive && !sffAddSources.length);
  sffAdd('sffAddExisting').hidden = noActive;
  sffAdd('sffAddDestinationHint').hidden = noActive || !competing;
  sffAdd('sffAddUseActive').hidden = noActive || !competing;
  if (sffAddDestinationStatus) sffAddDestinationStatus.hidden = competing || Boolean(sffAddModel.standalonePanel && !sffAddSources.length);
  const palette = sffAdd('sffAddPalette');
  for (const option of palette.options) option.disabled = competing && !['auto-base','image'].includes(option.value);
  const destinationPalette = Object.keys(sffAddPaletteIntent()).length > 0 || (sffAddRetryRunBases && palette.value==='auto-base');
  for (const id of ['sffAddStage','sffAddAdvanced','sffAddPaletteWorkshop']) sffAdd(id).hidden = competing || destinationPalette;
  if (!competing && destinationPalette) sffAdd('sffAddReview').textContent = sffAddBlocked || 'Review the current SFF with its destination palette settings.';
  if (!sffAddWriteProof) {
    const current = sffAddModel.targetPath || sffAddModel.targetName;
    const labels = new Map(sffAddPicked.map(item => [item.id,item.path+' · SFF '+item.version]));
    if (!noActive) labels.set('active',current+' · SFF '+sffAddModel.targetVersion);
    const chosen = competing ? [...new Set(sffAddSourceDestinations().filter(Boolean))] : ['active'];
    if (noActive && !sffAddSources.length) chosen.push(...sffAddPicked.map(item=>item.id));
    const target = sffAdd('sffAddTarget');
    target.textContent = chosen.length > 1 ? chosen.length+(noActive && !sffAddSources.length?' picked new SFF files':' assigned SFF archives') :
      labels.get(chosen[0]) || (noActive ? (sffAddPicked.length ? 'Assign images to new SFF files' : 'Choose a new SFF') : 'Choose a destination');
    target.title = chosen.length > 1 ? chosen.map(id => labels.get(id)).join(' / ') : '';
  }
  if (competing && sffAddBuildButton) {
    const blocker = sffAddAlternateBlocker();
    sffAddBuildButton.disabled = sffAddUsed || sffAddWriterPending || Boolean(blocker) || Boolean(sffAddWriteProof?.plan.problem);
    const choices = sffAddSourceDestinations(), count = choices.length;
    const activeCount = choices.filter(choice => choice === 'active').length;
    const outputs = new Set(choices.filter(Boolean)).size;
    sffAddBuildButton.title = blocker || sffAddWriteProof?.plan.problem || (outputs>1 ? 'Write the reviewed SFF destinations' :
      activeCount ? 'Write this reviewed import to the displayed SFF' : noActive ? 'Write the reviewed new SFF' : 'Write the reviewed alternate SFF');
    sffAdd('sffAddReview').textContent = blocker || count+' image'+(count===1?'':'s')+' assigned to '+outputs+' SFF archive'+(outputs===1?'':'s')+'.'+
      (activeCount||noActive?'':' The originating SFF stays unchanged.');
    sffAdd('sffAddFormat').textContent = 'This destination imports ordinary indexed PNG8 images using their image palettes.';
    sffAdd('sffAddColorChoices').hidden = true;
    const pairedAir = sffAdd('sffAddDirectAir');
    if (pairedAir && !pairedAir.checked) sffAdd('sffAddDirectAirField').hidden = true;
  }
  if (sffAddBuildButton && sffAddWriteProof?.plan.problem) {
    sffAddBuildButton.disabled = true;
    sffAddBuildButton.title = sffAddWriteProof.plan.problem;
  }
}
function sffAddPickDestination(action, trigger, destinationId) {
  if (sffAddSubmitting || sffAddWriterPending || sffAddUsed) return;
  sffAddInvalidateWritePlan();
  sffAddDestinationTrigger = typeof trigger==='function' ? trigger : () => trigger;
  sffAddPicking = sffAddUsed = sffAddSubmitting = true;
  sffAdd('sffAddStatus').textContent = 'Choosing the exact destination…';
  sffAddRender();
  vscode.postMessage({type:'sffAddSpritesDialog', action, destinationId, version:sffAdd('sffAddNewVersion').value});
}
sffAdd('sffAddExisting').onclick = () => sffAddPickDestination('chooseExistingSff', sffAdd('sffAddExisting'));
sffAdd('sffAddNew').onclick = () => {
  const show = sffAdd('sffAddNewSettings').hidden;
  sffAddSetNewSettings(show);
  if (show) sffAdd('sffAddNewVersion').focus();
};
sffAdd('sffAddChooseNew').onclick = () => sffAddPickDestination('chooseNewSff', sffAdd('sffAddNew'));
sffAdd('sffAddUseActive').onclick = () => sffAddPickDestination('useActiveDestination', sffAdd('sffAddExisting'));
// Write from the plan in view: the same check as Review, confirmed here. Anything that wants a closer look gets the full review.
let sffAddDirectRequest = 0;
function sffAddDirectFits(plan) {
  return !plan.problem && !plan.skipped.length && !plan.outputs && !plan.pairedAir && !plan.airSummary && !plan.storedPalette && !plan.opacityChanges?.length && !plan.paletteWarnings?.length;
}
function sffAddShowDirect(plan) {
  const lines = plan.rows.map(row => row.identity + ' · ' + row.source + ' · ' + (row.palette ? 'palette ' + row.palette : row.paletteChoice === 'true-color' ? 'true color' : 'its image palette'));
  sffAdd('sffAddDirectFacts').textContent = 'Write ' + plan.rows.length + ' sprite' + (plan.rows.length === 1 ? '' : 's') + ' to ' + plan.destination + ' · SFF ' + plan.version + ' · ' + plan.writer + '\\n' + lines.slice(0, 6).join('\\n') + (lines.length > 6 ? '\\nand ' + (lines.length - 6) + ' more. Review… lists all of them.' : '');
  sffAdd('sffAddDirectConfirm').hidden = false; sffAdd('sffAddCommit').hidden = true;
  sffAdd('sffAddDirectCancel').focus();
}
function sffAddShowWritePlan(proof) {
  sffAddWriteProof = proof;
  if (sffAdd('sffAddDirectConfirm')) sffAdd('sffAddDirectConfirm').hidden = true;
  if (proof && sffAddDirectRequest === sffAddWriteRequest) {
    sffAddDirectRequest = 0;
    if (sffAddDirectFits(proof.plan)) return sffAddShowDirect(proof.plan);
    sffAdd('sffAddStatus').textContent = 'This import needs the full review before writing.';
  }
  sffAdd('sffAddEditView').hidden = Boolean(proof);
  sffAdd('sffAddReviewedPlan').hidden = !proof;
  sffAdd('sffAddReviewedActions').hidden = !proof;
  sffAdd('sffAddCommit').hidden = Boolean(proof) || !sffAddSources.length;
  sffAdd('sffAddReview').hidden = Boolean(proof);
  sffAdd('sffAddReviewTitle').hidden = Boolean(proof) || !sffAddSources.length;
  sffAddRenderDestination();
  if (!proof) return;
  const plan = proof.plan;
  sffAdd('sffAddTarget').title = '';
  sffAdd('sffAddTarget').textContent = plan.outputs ? plan.outputs.length+' SFF archives' : plan.destination+' · SFF '+plan.version;
  sffAdd('sffAddReviewedSummary').textContent = plan.writer+(plan.versionSource && !plan.outputs ? ' · Version '+plan.versionSource : '')+' · '+plan.rows.length+(plan.problem?' resolved':' ready')+(plan.versionSource?'':', '+plan.skipped.length+' skipped');
  sffAdd('sffAddReviewedSources').textContent = 'Selected images · '+plan.sources.join(', ');
  const renderRow = row => {
    const palette = row.palette ? (row.newImagePalette?'Image palette ':'Palette ')+row.palette : row.paletteChoice === 'true-color' ? 'True color' :
      'Image palette · slot assigned at build';
    return '<tr><td>'+sffAddEsc(row.source)+'</td><td>'+sffAddEsc(row.identity)+'</td><td>'+sffAddEsc(palette)+'</td></tr>';
  };
  const renderPalette = output => {
    if (!output.paletteSummary) return '';
    const preview = output.palettePreview, source = output.sources[0] || '';
    const label = source+' · first assigned sprite with Applied '+(preview?.appliedId || '')+' in '+sffAddArchiveName(output.destination);
    const changes = output.opacityChanges || [];
    return '<tr><td colspan="3"><div class="sff-add-output-palette">'+
      (preview?.dataUri?.startsWith('data:image/png;base64,') ? '<img alt="'+sffAddEsc(label)+'" src="'+sffAddEsc(preview.dataUri)+'">' : '')+
      '<div><b>'+sffAddEsc(output.paletteSummary)+'</b>'+
      (preview ? '<p>'+sffAddEsc(source)+' · first assigned sprite, source bounds</p>' : '')+
      (changes.length ? '<p>Stored Applied changes used opacity · '+changes.map(row=>'slot '+row.slot+' (alpha '+row.before+' → '+row.after+')').join(', ')+
        '. Write asks for approval before saving.</p>' : '')+
      (output.paletteWarnings?.length ? '<p>'+sffAddEsc(output.paletteWarnings.join(' '))+'</p>' : '')+
      '</div></div></td></tr>';
  };
  sffAdd('sffAddReviewedRows').innerHTML = plan.outputs ? plan.outputs.map(output =>
    '<tr class="sff-add-plan-destination"><td colspan="3">'+sffAddEsc(output.destination)+' · SFF '+sffAddEsc(output.version)+
    ' · Version '+sffAddEsc(output.versionSource)+'</td></tr>'+output.rows.map(renderRow).join('')+renderPalette(output)).join('') : plan.rows.map(renderRow).join('')+renderPalette(plan);
  sffAdd('sffAddReviewedSkipped').hidden = !plan.skipped.length;
  sffAdd('sffAddReviewedSkipped').innerHTML = plan.skipped.map(row => '<li>Skipped '+sffAddEsc(row.identity)+' · '+sffAddEsc(row.reason)+'</li>').join('');
  const notes = [
    plan.storedPalette ? 'Requested Stored Applied palette '+plan.storedPalette+'. Write checks used-slot opacity and asks for approval when it changes.' : '',
    plan.pairedAir && !plan.airSummary ? 'AIR changes require their separate review before writing.' : '',
    ...(plan.assignmentNotes || []),
    plan.predecessorBase ? sffAddPredecessorBaseStatus(plan.predecessorBase) : '',
    ...(plan.runBases||[]).map(run=>'Run '+run.first+(run.destination?' in '+sffAddArchiveName(run.destination):'')+' · '+(run.predecessor?'From '+run.predecessor+'. ':'')+
      (run.paletteId?'Base '+run.paletteId+(run.choice?' (chosen).':'.'):(run.reason||'Image palette.'))),
    plan.firstAxis ? 'First sprite '+plan.firstAxis.first+' stores axis '+plan.firstAxis.x+','+plan.firstAxis.y+'. '+sffAddAxisStatus(plan.firstAxis) : '',
    plan.runAxes && sffAddAxisState?.suggestion?.skippedSourceIds.some(id=>sffAddRunManualAxes.has(id))
      ? 'Skipped images have edits held in this dialog and stay out of these run assignments.' : '',
    plan.outputs ? 'Destinations are written one at a time. A verified destination stays saved if a later write fails.' : '',
    ...(plan.outputs ? plan.outputs.flatMap(output => [
      output.problem ? output.destination+' · '+output.problem : '',
      output.conflicts.length ? 'Conflicting sprite IDs in '+output.destination+' · '+output.conflicts.join(', ')+'.' : ''
    ]) : [
      plan.problem || '',
      plan.conflicts?.length ? 'Conflicting sprite IDs: '+plan.conflicts.join(', ')+'.' : ''
    ])
  ].filter(Boolean);
  const reviewRuns=sffAdd('sffAddReviewedRuns');
  reviewRuns.hidden=!plan.runAxes?.length;
  reviewRuns.innerHTML=(plan.runAxes||[]).map(run => '<li>'+sffAddEsc('Run '+run.first+(run.destinationLabel?' in '+run.destinationLabel:'')+' stores first axis '+run.x+','+run.y+'. '+sffAddRunDescription(run)+
    (run.automatic.X && run.automatic.Y ? '' : ' Edited '+['X','Y'].filter(axis=>!run.automatic[axis]).join(' and ')+'.'))+'</li>').join('');
  sffAdd('sffAddReviewedNotes').hidden = !notes.length;
  sffAdd('sffAddReviewedNotes').textContent = notes.join(' ');
  const air=plan.airSummary;
  sffAdd('sffAddReviewedAir').hidden=!air;
  if (air) {
    sffAdd('sffAddReviewedAir').open=true;
    const playback=air.frames.at(-1)?.ticks===-1?' · Hold final frame':air.loopAt!==null?' · Loop from imported frame '+(air.loopAt+1):
      air.existingLoopStart!==null?' · Keep loop from existing frame '+(air.existingLoopStart+1):' · Loop from first action frame';
    sffAdd('sffAddReviewedAirTitle').textContent=(air.mode==='append'?'Append to':'New')+' AIR Action '+air.action+
      (air.name?' · '+air.name:'')+playback;
    sffAdd('sffAddReviewedAirPath').textContent=air.filename+(air.ownerDef?' · Character DEF '+air.ownerDef:' · Explicit unassigned nearby AIR');
    const timings={gif:'Preserve GIF delays at 60 Hz','gif-resample':'Resample GIF at 60 Hz',uniform:'Uniform baseline. GIF delays are ignored.'};
    const timingNote=sffAdd('sffAddReviewedAirTiming'), omitted=air.omitted||[];
    timingNote.hidden=!air.timing;
    timingNote.textContent=(timings[air.timing]||'')+
      (omitted.length?' · Omitted from AIR only: '+omitted.map(row=>row.identity).join(', ')+'.':'');
    sffAdd('sffAddReviewedAirDelay').hidden=!air.timing;
    sffAdd('sffAddReviewedAirRows').innerHTML=air.frames.map(row=>'<tr><td>'+sffAddEsc(row.identity)+'</td>'+
      (air.timing?'<td>'+(row.delayMs!=null?sffAddEsc(row.delayMs)+' ms':'—')+'</td>':'')+'<td>'+
      (row.ticks===-1?'Hold (-1)':row.ticks)+'</td><td>'+row.x+'</td><td>'+row.y+'</td></tr>').join('');
  }
  const body = sffAddDialog.querySelector('.sff-add-body');
  if (body) body.scrollTop = 0;
  sffAdd('sffAddReviewedTitle').focus();
}
function sffAddInvalidateWritePlan(focusReview = false) {
  if (!sffAddWriteProof && !sffAddWritePending && !sffAddCompactAir?.open()) return;
  sffAddCompactAir?.reset();
  vscode.postMessage({type:'sffAddSpritesDialog',action:'invalidateWriteReview'});
  if (sffAddWritePending) return;
  sffAddShowWritePlan(null);
  if (focusReview) {
    sffAddRender();
    sffAdd('sffAddReviewWrite').focus();
  }
}
sffAdd('sffAddBack').onclick = () => sffAddInvalidateWritePlan(true);
sffAdd('sffAddDirect').onclick = () => {
  if (sffAddUsed || sffAddWriterPending || sffAddBuildButton?.disabled) return;
  sffAddDirectRequest = sffAddWriteRequest + 1;
  sffAdd('sffAddReviewWrite').onclick();
};
sffAdd('sffAddDirectGo').onclick = () => { if (!sffAddWriteProof) return; sffAdd('sffAddDirectConfirm').hidden = true; sffAddSubmit('buildNow'); };
sffAdd('sffAddDirectCancel').onclick = () => { sffAddInvalidateWritePlan(); sffAddRender(); sffAdd('sffAddStatus').textContent = 'Nothing was written.'; sffAdd('sffAddDirect').focus(); };
sffAdd('sffAddDirectConfirm').onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); sffAdd('sffAddDirectCancel').onclick(); } };
sffAdd('sffAddReviewWrite').onclick = () => {
  if (sffAddUsed || sffAddWriterPending || sffAddBuildButton?.disabled) return;
  const proposal = sffAddContract('buildNow');
  proposal.destinationPalettes = sffAddPaletteIntent();
  const destinations = sffAddManagingDestinations || Object.keys(proposal.destinationPalettes).length > 0 || proposal.groupedRunBases;
  if (destinations) proposal.sourceDestinations = sffAddManagingDestinations ? sffAddSourceDestinations() : sffAddSources.map(()=>'active');
  else delete proposal.destinationPalettes;
  sffAddWritePending = sffAddUsed = sffAddSubmitting = true;
  sffAdd('sffAddStatus').textContent = 'Resolving the exact import plan…';
  sffAddRender();
  vscode.postMessage({...proposal, action:destinations?'reviewAlternate':'reviewWrite', writeReviewRequest:++sffAddWriteRequest});
};
for (const eventName of ['input','change']) sffAddDialog.addEventListener(eventName, event => {
  if (event.target?.closest?.('#sffAddEditView')) sffAddInvalidateWritePlan();
}, true);
function sffAddSubmit(action){if(sffAddUsed||sffAddWriterPending||action==='buildNow'&&!sffAddWriteProof)return;
  const intent = sffAddContract(action);
  if (action==='buildNow') {
    if (sffAddBuildButton?.disabled || sffAddWriteProof.plan.problem) return;
    intent.writeReviewToken = sffAddWriteProof.token;
    const palettes = sffAddPaletteIntent();
    if (sffAddManagingDestinations || Object.keys(palettes).length || intent.groupedRunBases) {
      intent.action = 'writeAlternate';
      intent.sourceDestinations = sffAddManagingDestinations ? sffAddSourceDestinations() : sffAddSources.map(()=>'active');
      intent.destinationPalettes = palettes;
    }
  }sffAddUsed=true;sffAddSubmitting=true;sffAdd('sffAddStatus').textContent='Validating the exact target and source files…';sffAddRender();vscode.postMessage(intent)}
function sffAddChangeWriter(){if(sffAddUsed||sffAddWriterPending)return;sffAddWriterPending=true;sffAddRender();vscode.postMessage({type:'sffAddSpritesDialog',action:'changeWriter',mode:sffAdd('sffAddWriter').value})}sffAdd('sffAddWriter').onchange=sffAddChangeWriter;sffAdd('sffAddWriterRefresh').onclick=sffAddChangeWriter;
if(sffAdd('sffAddDirectAir'))sffAdd('sffAddDirectAir').onchange=()=>{if(sffAdd('sffAddDirectAir').checked)sffAdd('sffAddGuidedGifAir').checked=false;sffAddRender()};sffAdd('sffAddChoose').onclick=()=>vscode.postMessage({type:'sffAddSpritesDialog',action:'chooseFiles'});sffAdd('sffAddSheet').onclick=()=>vscode.postMessage({type:'sffAddSpritesDialog',action:'chooseSheet'});sffAdd('sffAddClear').onclick=()=>{sffAddRetireNearestReview();sffAddLayerPlan?.reset();sffAddSources=[];sffAddRunBaseEdits.clear();sffAddRetryRunBases=false;sffAddMasterRequest++;sffAddMasterState={enabled:false,pending:false,needsReview:false};sffAddRender();sffAdd('sffAddChoose').focus()};sffAdd('sffAddClose').onclick=sffAdd('sffAddCancel').onclick=()=>{if(sffAddSubmitting||sffAddAirPending||(sffAddModel?.standalonePanel&&(sffAddWriterPending||sffAddPicking)))return;sffAddDialog.close();vscode.postMessage({type:'sffAddSpritesDialog',action:'cancel'})};sffAddDialog.addEventListener('cancel',event=>{if(sffAddSubmitting||sffAddAirPending||(sffAddModel?.standalonePanel&&(sffAddWriterPending||sffAddPicking))){event.preventDefault();return}vscode.postMessage({type:'sffAddSpritesDialog',action:'cancel'})});sffAdd('sffAddAirReview').onclick=()=>{if(sffAddAirPending)return;sffAddAirPending=true;sffAddRender();vscode.postMessage({type:'sffAddSpritesDialog',action:'reviewAir'})};sffAdd('sffAddStage').onclick=()=>sffAddSubmit('stage');if(sffAddBuildButton)sffAddBuildButton.onclick=()=>sffAddSubmit('buildNow');sffAdd('sffAddAdvanced').onclick=()=>sffAddSubmit('openAdvanced');sffAdd('sffAddPaletteWorkshop').onclick=()=>sffAddSubmit('paletteWorkshop');for(const id of ['sffAddGroup','sffAddIndex','sffAddDetect','sffAddNumbering','sffAddCollision','sffAddX','sffAddY','sffAddCrop','sffAddPalette','sffAddShare','sffAddReversed','sffAddTiling','sffAddOptimize','sffAddGuidedPsdGroups','sffAddGuidedCosmeticGroup','sffAddGuidedGifAir','sffAddGuidedGifAction'])sffAdd(id).onchange=sffAddSettingsChanged;for(const id of ['sffAddGroup','sffAddIndex'])sffAdd(id).oninput=sffAddRender;
for(const axis of ['X','Y'])sffAdd('sffAdd'+axis).oninput=()=>{
  sffAddManualAxes.add(axis);
  sffAddRender();
};document.querySelectorAll('input[name=sffAddAnchor]').forEach(input=>input.onchange=sffAddRender);
function sffAddPreflightMaster(interactive=false){if(sffAddLayerPlan?.active())return;sffAddMasterRequest++;if(!sffAdd('sffAddPalette').value.startsWith('master:')||!sffAddSources.length){sffAddRetireNearestReview();sffAddMasterState={enabled:false,pending:false,needsReview:false};sffAddRender();return}sffAddMasterState={enabled:false,pending:true,needsReview:false};if(interactive)sffAddWriterPending=true;const requestId=++sffAddMasterRequest;sffAddRender();vscode.postMessage({...sffAddContract(interactive?'reviewMaster':'preflightMaster'),requestId})}sffAdd('sffAddPalette').onchange=sffAddChosenPaletteChanged;sffAdd('sffAddMasterReview').onclick=()=>sffAddPreflightMaster(true);
 function sffAddExplain(){sffAdd('sffAddDirect').disabled=sffAdd('sffAddReviewWrite').disabled=Boolean(sffAddBuildButton?.disabled);const disabled=sffAddSources.length>0&&Boolean(sffAddBuildButton?.disabled)&&!sffAddUsed&&!sffAddWritten,layered=sffAddLayerPlan?.active(),note=sffAdd('sffAddWriteReason');note.hidden=!disabled || sffAddManagingDestinations;note.textContent=disabled?'Write SFF is unavailable: '+((layered?sffAddBuildButton.title:sffAddBlocked)||(sffAddWriterPending?'a check is still running.':'finish the review steps above.')):'';sffAdd('sffAddColorChoices').hidden=sffAddManagingDestinations||Boolean(sffAddWriteProof)||!(disabled&&!layered&&sffAdd('sffAddPalette').value.startsWith('master:')&&sffAddMasterState.unmatched>0)}
 if(sffAddBuildButton)new MutationObserver(sffAddExplain).observe(sffAddBuildButton,{attributes:true});
 sffAdd('sffAddNearest').onclick=()=>{sffAddMasterNearest=sffAddNearestKey();sffAddPreflightMaster()};
 sffAdd('sffAddToWorkshop').onclick=()=>{const palette=sffAdd('sffAddPalette');palette.value='needs-palette';palette.dispatchEvent(new Event('change'))};
if (sffAdd('sffAddBaseTools')) {
  sffAdd('sffAddBaseToggle').onclick=()=>{
    sffAddBaseToolsOpen=!sffAddBaseToolsOpen;
    sffAddRefreshCompactBase();
    if (sffAddBaseToolsOpen) sffAdd('sffAddBaseTyped').focus();
  };
  sffAdd('sffAddBaseTyped').oninput=sffAddRefreshCompactBase;
  sffAdd('sffAddBaseBrowse').onclick=()=>{
    if (!sffAddBaseEligible()) return;
    sffAddBrowsingBase=true;
    sffAdd('sffAddPalette').focus();
  };
  sffAdd('sffAddPalette').addEventListener('blur',()=>{sffAddBrowsingBase=false;});
  sffAdd('sffAddBaseUse').onclick=()=>{
    const selection=sffAddBaseSelection;
    if (!selection || !sffAddBaseEligible() ||
        sffAddBaseKey!==JSON.stringify([sffAddModel.targetPath,sffAddModel.writerMode,sffAddBaseContext()])) return;
    const palette=sffAdd('sffAddPalette');
    if (![...palette.options].some(option=>option.value===selection.palette&&!option.disabled)) return;
    sffAddChosenBase=selection.palette.startsWith('target:')?selection.palette.slice(7):'';
    palette.value=selection.palette;
    sffAdd('sffAddReversed').checked=selection.reversed===true;
    palette.dispatchEvent(new Event('change'));
    palette.focus();
  };
}
addEventListener('message',event=>{const message=event.data||{};
if(message.type==='sffAddSpritesBaseState'){sffAddReceiveBase(message);return;}
if(message.type==='sffAddSpritesAxisSuggestion'){
  if (sffAddAxisState && message.request===sffAddAxisRequest) {
    sffAddAxisState.suggestion=message.suggestion;
    sffAddRender();
  }
  return;
}
if(message.type==='sffAddSpritesDestination'){
  if (!sffAddPicking) return;
  sffAddPicking=sffAddSubmitting=sffAddUsed=false;
  const previous = sffAddSourceDestinations();
  const wasManaged = sffAddManagingDestinations, hadPicked=sffAddPicked.length>0;
  sffAddManagingDestinations=sffAddModel.noActive||message.managing===true;
  if (wasManaged && !sffAddManagingDestinations) {
    sffAddRetryRunBases=sffAddSources.some(source=>sffAddRunBaseEdits.get(source.id)?.has('active'));
  }
  const next = message.destinations||[];
  for (const previous of sffAddPicked) {
    if (!next.some(destination => previous.id===destination.id && previous.path===destination.path &&
        previous.expectedFingerprint===destination.expectedFingerprint)) sffAddDestinationPaletteChoices.delete(previous.id);
  }
  sffAddPicked=next;
  sffAddAssignments.clear();
  if (wasManaged && sffAddManagingDestinations && (!sffAddModel.noActive || hadPicked)) {
    for (const [index, source] of sffAddSources.entries()) {
      const choice = previous[index];
      sffAddAssignments.set(source.id, (!sffAddModel.noActive && choice === 'active') || sffAddPicked.some(item => item.id === choice) ? choice : '');
    }
  }
  sffAddSetNewSettings(false);
  for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;
  sffAdd('sffAddStatus').textContent=message.error||'';
  sffAdd('sffAddStatus').setAttribute('role',message.error?'alert':'status');
  sffAddRender();
  (sffAddDestinationTrigger?.() || sffAdd(sffAddModel.noActive?'sffAddNew':'sffAddExisting')).focus();
  return;
}
if(message.type==='sffAddSpritesDestinationPartial'){
  sffAddSubmitting=sffAddUsed=false;
  sffAddManagingDestinations=sffAddModel.noActive||message.managing===true;
  sffAddPicked=message.destinations||[];
  sffAddAssignments.clear();
  for (const [id, choice] of Object.entries(message.assignments || {})) sffAddAssignments.set(id,choice);
  sffAddSources=message.sources;
  sffAddRetryRunBases=!sffAddManagingDestinations && (sffAddSources.some(source=>sffAddRunBaseEdits.get(source.id)?.has('active')) ||
    (sffAddAxisState?.suggestion?.runs||[]).some(run=>run.destinationId==='active' && run.base && !run.base.disabled));
  for(const id of sffAddRunBaseEdits.keys()) if(!sffAddSources.some(source=>source.id===id)) sffAddRunBaseEdits.delete(id);
  for(const id of sffAddRunManualAxes.keys()) if(!sffAddSources.some(source=>source.id===id)) sffAddRunManualAxes.delete(id);
  sffAddShowWritePlan(null);
  for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;
  sffAdd('sffAddSavedOutputs').textContent=message.message;
  sffAdd('sffAddSavedOutputs').hidden=false;
  sffAdd('sffAddStatus').textContent='';
  sffAddRender();
  sffAdd('sffAddReviewWrite').focus();
  return;
}
if(message.type==='sffAddSpritesWriteReview'){
  if (!sffAddWritePending || message.request!==sffAddWriteRequest) return;
  sffAddWritePending=sffAddSubmitting=sffAddUsed=false;
  for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;
  sffAdd('sffAddStatus').textContent=message.error||'';
  sffAdd('sffAddStatus').className=message.error?'error':'';
  sffAdd('sffAddStatus').setAttribute('role',message.error?'alert':'status');
  sffAddRender();
  if (message.airMapping && !sffAddWriterStale) {
    sffAddCompactAir ||= installCompactAirMapping({
      send(mappingToken,mapping) {
        sffAddWritePending=sffAddUsed=sffAddSubmitting=true;
        vscode.postMessage({type:'sffAddSpritesDialog',action:'reviewAirMapping',mappingToken,mapping,writeReviewRequest:++sffAddWriteRequest});
      },
      cancel() {
        vscode.postMessage({type:'sffAddSpritesDialog',action:'invalidateWriteReview'});
        sffAdd('sffAddStatus').textContent='AIR mapping canceled. Selected images retained.';
        sffAdd('sffAddReviewWrite').focus();
      }
    });
    sffAddCompactAir?.show(message.airMapping);
    return;
  }
  if (message.mappingError && !sffAddWriterStale && sffAddCompactAir?.open()) {
    sffAddCompactAir.error(message.mappingError);
    return;
  }
  sffAddCompactAir?.reset();
  if (message.plan && message.token && !sffAddWriterStale) sffAddShowWritePlan(message);
  else sffAdd('sffAddReviewWrite').focus();
  return;
}
if(sffAddBatch?.receive(message)||sffAddConversion?.receive(message)||sffAddQuickIndex?.receive(message)||sffAddLayerPlan?.advanced?.receive(message))return;if(message.type==='sffAddSpritesMaster'&&message.requestId===sffAddMasterRequest){sffAddWriterPending=false;sffAddMasterState=message;for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;sffAddRender()}if(message.type==='sffAddSpritesWritten'){sffAddShowWritePlan(null);sffAddSubmitting=false;sffAddWritten=true;sffAddAirAvailable=message.gifAirAvailable===true;sffAddUsed=true;sffAddWriterPending=false;sffAdd('sffAddStatus').textContent=message.message;sffAddRender()}if(message.type==='sffAddSpritesAirResult'){sffAddAirPending=false;sffAdd('sffAddStatus').textContent=message.message;sffAddRender();}if(message.type==='sffAddSpritesWriter'&&sffAddModel){sffAddWriterPending=false;sffAddWriterStale=false;sffAddModel={...sffAddModel,writerMode:message.mode,writerLabel:message.label};sffAdd('sffAddWriter').value=message.mode;for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;sffAdd('sffAddStatus').textContent='Writer updated. Selected images retained.';sffAddSettingsChanged()}if(message.type==='sffAddSpritesOpen')sffAddOpen(message.model);if(message.type==='sffAddSpritesFiles'&&!sffAddUsed&&Array.isArray(message.sources)){const focusFirst=!sffAddSources.length&&message.sources.length>0;sffAddSources=message.sources;sffAddAssignments.clear();for(const id of sffAddRunManualAxes.keys())if(!sffAddSources.some(source=>source.id===id))sffAddRunManualAxes.delete(id);for(const id of sffAddRunBaseEdits.keys())if(!sffAddSources.some(source=>source.id===id))sffAddRunBaseEdits.delete(id);sffAddMasterRequest++;sffAddMasterState={enabled:false,pending:false,needsReview:false};sffAdd('sffAddStatus').textContent='Prepared in temporary storage; source files unchanged.';sffAddRender();if(focusFirst&&sffAddDialog.open)sffAdd('sffAddGroup').focus();if(sffAdd('sffAddPalette').value.startsWith('master:'))sffAddPreflightMaster()}if(message.type==='sffAddSpritesResult'){for(const id of message.keepBase||[]){const choices=sffAddDestinationPaletteChoices.get(id);if(choices)sffAddDestinationPaletteChoices.set(id,{...choices,store:false})}sffAddShowWritePlan(null);sffAddWritePending=false;sffAddSubmitting=false;sffAddWriterPending=false;sffAddUsed=message.terminal!==false;if(!sffAddUsed)for(const control of sffAddDialog.querySelectorAll('button,input,select'))control.disabled=false;sffAdd('sffAddStatus').className=message.ok?'ok':'error';sffAdd('sffAddStatus').setAttribute('role',message.ok?'status':'alert');sffAdd('sffAddStatus').textContent=(message.message||'')+(sffAddUsed&&!message.ok?' Close this popup and reopen Add Sprites to try again.':'');sffAddRender();if(message.ok&&!sffAddModel?.standalonePanel)setTimeout(()=>sffAddDialog.open&&sffAddDialog.close(),500)}if(message.type==='sffAddSpritesClose'&&sffAddDialog.open)sffAddDialog.close();if(message.type==='sffWriterPreferenceState'&&sffAddDialog.open&&sffAddModel&&message.mode!==sffAddModel.writerMode){sffAddInvalidateWritePlan();sffAddWriterStale=true;sffAdd('sffAddWriter').value=message.mode;sffAddRender()}});
`; }

module.exports = { styles, html, clientScript };
