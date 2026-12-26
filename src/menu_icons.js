'use strict';

// Gutter art for dropdown rows, taken only from artwork the viewers already draw. A row with no matching
// picture keeps an empty gutter: no text glyphs and no stand-ins.

const colored = svg => svg.replace('<svg ', '<svg aria-hidden="true" focusable="false" ');

function art() {
  const { ICONS } = require('./air_destination_strip');
  const { spriteTools, shader, paletteTools } = require('./sff_action_icons');
  const { ANIMATION_ICONS, CONTACT_ICONS, CONTACT_SHAPES, CONTACT_BADGES } = require('./air_character_shell');
  const view = new Map([...require('./sff_viewer_row').html([]).matchAll(/aria-label="([^"]+)"[^>]*>(<svg[\s\S]*?<\/svg>)/g)].map(match => [match[1], match[2]]));
  const sprite = Object.fromEntries(spriteTools);
  const animation = name => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ANIMATION_ICONS[name] + '</svg>';
  const contact = ([shape, badge]) => '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><g stroke="currentColor" stroke-width="1.7" fill="currentColor" fill-opacity=".12" stroke-linejoin="round" stroke-linecap="round">' +
    CONTACT_SHAPES[shape] + '</g>' + (badge ? '<path d="' + CONTACT_BADGES[badge] + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' : '') + '</svg>';
  const pictures = {
    ...Object.fromEntries(Object.entries(ICONS).map(([name, svg]) => [name, colored(svg)])),
    ...sprite, shader, ...Object.fromEntries(Object.entries(paletteTools).map(([name, svg]) => ['palette:' + name, svg])),
    ...Object.fromEntries([...view].map(([name, svg]) => ['view:' + name, svg])),
    ...Object.fromEntries(Object.keys(ANIMATION_ICONS).map(name => ['animation:' + name, animation(name)])),
    ...Object.fromEntries(Object.entries(CONTACT_ICONS).map(([id, spec]) => ['contact:' + id, contact(spec)]))
  };

  // [picture, label pattern, id pattern]. The first match wins.
  const rules = [
    ...Object.keys(CONTACT_ICONS).map(id => ['contact:' + id, '', '^air\\.element\\.' + id + '$']),
    ['addSprites', '^Add Sprites…', '\\.addSprites$'],
    ['deleteSprite', '^Delete (Selected Sprites|selected sprite)', '\\.deleteSprite$'],
    ['duplicateSprite', '^Duplicate Sprite', '\\.duplicateSprite$'],
    ['changeImage', '^(Replace Sprite Image|Change image)', '\\.changeImage$'],
    ['renameGroup', '^Rename( sprite)? group', '\\.renameGroup$'],
    ['exportPreviewPng', '^Export proof preview PNG', '\\.exportPreviewPng$'],
    ['openImageEditor', '^(Image editor|Open in image editor|Choose image editor)', '\\.(openImageEditor|chooseImageEditor)$'],
    ['advancedSffCreator', '^Advanced (SFF )?Creator', 'sff\\.openCreator$'],
    ['shader', 'Shader', ''],
    ['palette:importAct', '^Import ACT', ''], ['palette:exportAct', '^Export ACT', ''], ['palette:compareAct', '^Compare ACT', ''],
    ['palette:replacePalette', '^Replace Palette from ACT', ''], ['palette:previewReversedPalette', '^Preview Reversed', ''],
    ['palette:auditPalettes', '^Audit Palette', ''], ['palette:protectMaster', '^Protect Selected as Master', ''],
    ['palette:applyPalettePreview', '^Apply Palette Preview', ''], ['palette:reset', '^Reset Color Draft', ''],
    ['palette:workshop', '^(Palette Workspace|Palette Workshop|Open (IKEMaker: Open )?Player Palette Work)', ''],
    ['view:Undo', '(^Undo |^Text / Input Undo|^Undo$)', ''], ['view:Redo', '(^Redo |^Text / Input Redo|^Redo$)', ''],
    ['view:Previous sprite', '^Previous sprite', ''], ['view:Next sprite', '^Next sprite', ''],
    ['view:Fit', '^Fit (sprite|animation)', ''], ['view:100%', '^100% zoom', ''], ['view:Center view', '^Center view', ''],
    ['view:Axis', '^Toggle axis$', ''], ['view:Grid', '^Toggle grid', ''], ['view:Transparency', '^(Toggle transparency proof|Transparency proof)', ''],
    ['view:Reset layout', '^Reset (viewer )?[Ll]ayout', ''],
    ['animation:New animation', '^New action', ''], ['animation:Delete animations', '^Delete selected actions', ''],
    ['animation:Duplicate animation', '^Duplicate action', ''], ['animation:Edit AIR source', '^Edit (file|Action) code', ''],
    ['animation:Play / Pause', '^(Play|Play Once)$', ''], ['animation:Stop', '^Stop$', ''],
    ['sff', '^(New|Open) SFF|^Open connected SFF|^SFF$|^Sprites / SFF', ''],
    ['air', '^(New|Open) AIR|^Open connected AIR', ''],
    ['snd', '^(New|Open) SND|^Open connected SND', ''],
    ['palettes', '^(New Palette|Open Palette or SFF|New Master Palette)', ''],
    ['stage', '^(New Stage|Open Stage|Stage Workspace)', ''],
    ['code', '^(New (CNS|ZSS) File|Open Code or Data File|Open / Focus Text Editor|New text file)', ''],
    ['def', '^(Open Character DEF|Choose Character DEF)', ''],
    ['cmd', '^Command & Movelist', ''],
    ['nav', '^Code Structure', ''],
    ['link', '^Connected Resources', ''],
    ['browser', '(Sprite|SFF|AIR|Sound) (Browser|Lists)|^Animation Lists', ''],
    ['project', '^(Project (&|/) (Team )?Manager|Project & Team Manager)', ''],
    ['run', '^Run (Normal Game|Training Mirror|Infinite Quick VS Mirror|IKEMEN)$', '']
  ].filter(([picture]) => pictures[picture]);
  return { pictures, rules };
}

module.exports = { art };
