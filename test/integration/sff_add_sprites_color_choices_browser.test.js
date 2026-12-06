'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium } = require('playwright');
const dialog = require('../../src/sff_add_sprites_dialog');

test('a blocked master mapping explains itself and offers nearest colours or the Workshop', async () => {
  const browser = await chromium.launch({ channel: process.env.PALETTE_TEST_BROWSER || 'msedge' });
  try {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<style>${dialog.styles()}</style>${dialog.html()}<script>window.posted=[];window.acquireVsCodeApi=()=>({postMessage:m=>posted.push(m),getState(){},setState(){}});const vscode=acquireVsCodeApi();${dialog.clientScript()}</script>`);
    const send = data => page.evaluate(message => window.dispatchEvent(new MessageEvent('message', { data: message })), data);
    const state = () => page.evaluate(() => ({ blocked: sffAddBuild.disabled, note: sffAddWriteReason.hidden ? '' : sffAddWriteReason.textContent, choices: !sffAddColorChoices.hidden }));
    const last = () => page.evaluate(() => posted.filter(m => m.action === 'preflightMaster').at(-1));
    await send({ type: 'sffAddSpritesOpen', model: { targetName: 'a.sff', targetVersion: '2.1', writerMode: 'ikemaker', writerLabel: 'IKEMaker', palettes: [{ id: '1,0' }], writeAvailability: { ikemaker: { enabled: true } }, defaults: {} } });
    await send({ type: 'sffAddSpritesFiles', sources: [{ id: 's1', name: 'a.png', indexed: true, imagePalette: { available: true } }] });
    await page.selectOption('#sffAddPalette', 'master:1,0');
    let request = await last();
    assert.equal(request.masterNearest, undefined);
    await send({ type: 'sffAddSpritesMaster', requestId: request.requestId, enabled: false, needsReview: false, unmatched: 2, reason: '2 used color(s) are not in this master.' });
    await page.waitForFunction(() => !sffAddColorChoices.hidden);
    assert.match((await state()).note, /^Write SFF is unavailable: 2 used color/);
    assert.deepEqual(await page.evaluate(() => [sffAddStage.disabled, sffAddAdvanced.disabled]), [true, true]);
    await page.click('#sffAddNearest');
    request = await last();
    assert.equal(request.masterNearest, true);
    await send({ type: 'sffAddSpritesMaster', requestId: request.requestId, enabled: true, needsReview: false, reason: '2 color(s) will be replaced.' });
    await page.waitForFunction(() => sffAddColorChoices.hidden);
    assert.equal((await state()).choices, false);
    // Changing palette drops the nearest-colour approval.
    await page.selectOption('#sffAddPalette', 'image');
    await page.selectOption('#sffAddPalette', 'needs-palette');
    await page.waitForFunction(() => /Needs Palette/.test(sffAddWriteReason.textContent));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
