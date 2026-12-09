import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';
import {mossCatalog, mossProfile} from '../moss-fixture.mjs';

const fixture = await startFixture();
const profile = await mossProfile(mossCatalog.find(p => p.id === 'moss_sft_controlled'));
try {
  await fixture.context.route('**/js/prompt_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + '\nexport {saveChats,flushChatStore};'});
  });
  const page = await fixture.newPage();
  await page.setViewportSize({width: 1920, height: 1080});
  async function open() {
    await page.evaluate(async profile => {
      const {openSpatialEditor} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/spatial-editor.js');
      const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
      const m = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
      const chat = state.chats.find(c => c.id === state.activeChatId);
      openSpatialEditor({profile, defaults: {}, value: chat.spatialInputs?.[profile.id] || {elements: [
        {id: 'left', description: 'Left', x: .1, y: .15, width: .25, height: .25},
        {id: 'right', description: 'Right', x: .6, y: .15, width: .25, height: .25},
        {id: 'background', description: 'Background', x: 0, y: 0, width: 1, height: 1},
      ]}, save: value => {chat.spatialInputs ||= {}; chat.spatialInputs[profile.id] = value; m.saveChats();},
      upload: async () => {}, imageUrl: () => ''});
    }, profile);
  }
  await open();
  const dialog = page.getByRole('dialog', {name: 'Layout and control maps', exact: true});
  const canvas = dialog.locator('.ps-spatial-canvas');
  const button = name => dialog.getByRole('button', {name, exact: true});
  const row = id => dialog.locator(`[data-segment="${id}"]`);
  const box = id => dialog.locator(`.ps-spatial-box[data-id="${id}"]`);
  const selected = () => dialog.locator('.ps-spatial-box.selected').evaluateAll(boxes => boxes.map(b => b.dataset.id));
  const geometry = () => dialog.locator('.ps-spatial-box').evaluateAll(boxes => boxes.map(b => ({id: b.dataset.id, x: parseFloat(b.style.left), y: parseFloat(b.style.top)})));
  async function clickAt(x, y, shift = false) {
    const rect = await canvas.boundingBox();
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(rect.x + x * rect.width, rect.y + y * rect.height);
    if (shift) await page.keyboard.up('Shift');
  }
  await row('background').click();
  await button('Send backward').click(); await button('Send backward').click();
  assert.deepEqual(await dialog.locator('.ps-spatial-segment-name').allTextContents(), ['Right', 'Left', 'Background']);
  await clickAt(.2, .25);
  assert.deepEqual(await selected(), ['left'], 'Full-canvas selected background does not capture foreground clicks');
  await clickAt(.7, .25, true);
  assert.deepEqual(await selected(), ['left', 'right'], 'Shift-click adds the frontmost box');
  assert.equal(await dialog.locator('.ps-spatial-resize').count(), 0, 'Group selection does not expose misleading single-box resize handles');
  await clickAt(.2, .25, true);
  assert.deepEqual(await selected(), ['right'], 'Shift-click removes a member');
  await row('left').click({modifiers: ['Shift']});
  assert.deepEqual(await selected(), ['left', 'right'], 'Shift-click in the layer list adds covered or visible objects');
  const before = await geometry();
  let rect = await canvas.boundingBox();
  await page.mouse.move(rect.x + rect.width * .2, rect.y + rect.height * .25); await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * .3, rect.y + rect.height * .35, {steps: 5}); await page.mouse.up();
  const moved = await geometry();
  assert.deepEqual(moved[0], before[0], 'Unselected background stays fixed');
  assert.ok(moved[1].x > before[1].x + 9);
  assert.ok(Math.abs((moved[2].x - moved[1].x) - (before[2].x - before[1].x)) < .001, 'Group spacing is preserved');
  await button('Undo').click(); assert.deepEqual(await geometry(), before, 'Group movement is one undo step');
  assert.deepEqual(await selected(), ['left', 'right'], 'Undo restores multi-selection');
  await canvas.focus(); await page.keyboard.press('Shift+ArrowRight');
  const nudged = await geometry(); assert.equal(nudged[1].x, 15); assert.equal(nudged[2].x, 65);
  await button('Undo').click();
  // Clamp the whole group at the edge, without squeezing its spacing.
  rect = await canvas.boundingBox();
  await page.mouse.move(rect.x + rect.width * .2, rect.y + rect.height * .25); await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * .99, rect.y + rect.height * .25); await page.mouse.up();
  const clamped = await geometry();
  assert.ok(Math.abs(clamped[2].x - 75) < .001); assert.ok(Math.abs(clamped[2].x - clamped[1].x - 50) < .001);
  await button('Undo').click();
  await button('Duplicate').click(); assert.equal(await dialog.locator('.ps-spatial-box.selected').count(), 2);
  assert.equal(await dialog.locator('.ps-spatial-box').count(), 5);
  await button('Undo').click();
  await canvas.focus(); await page.keyboard.press('Delete');
  assert.equal(await dialog.locator('.ps-spatial-box').count(), 1);
  await page.keyboard.press('Control+z'); assert.deepEqual(await selected(), ['left', 'right']);
  await button('Send backward').click();
  assert.deepEqual(await dialog.locator('.ps-spatial-segment-name').allTextContents(), ['Background', 'Right', 'Left'], 'Group layer movement preserves internal order');
  await button('Undo').click();
  await clickAt(.2, .25); assert.deepEqual(await selected(), ['left'], 'Plain click reduces a group to one box');
  // A lower layer's resize handles must not escape its stacking context.
  await row('background').click();
  await dialog.getByLabel('width (%)', {exact: true}).fill('20');
  await dialog.getByLabel('height (%)', {exact: true}).fill('25');
  await dialog.getByLabel('height (%)', {exact: true}).press('Tab');
  const coveredHandle = await box('background').locator('[data-edge=se]').boundingBox();
  await page.mouse.click(coveredHandle.x + coveredHandle.width / 2, coveredHandle.y + coveredHandle.height / 2);
  assert.deepEqual(await selected(), ['left'], 'Foreground wins even over a selected background resize handle');
  await button('Undo').click(); await button('Undo').click();
  await button('Apply changes').click(); await dialog.waitFor({state: 'detached'});
  await page.evaluate(async () => (await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js')).flushChatStore());
  const saved = fixture.chats.chats.find(chat => chat.spatialInputs?.[profile.id]).spatialInputs[profile.id];
  assert.deepEqual(saved.elements.map(e => e.id), ['background', 'left', 'right'], 'Actual chat persistence keeps background-to-foreground order');
  assert.equal(saved.elements[0].width, 1); assert.equal(saved.elements[0].height, 1);
  await open();
  assert.deepEqual(await dialog.locator('.ps-spatial-segment-name').allTextContents(), ['Right', 'Left', 'Background']);
  await button('Cancel').click(); await dialog.waitFor({state: 'detached'});
  await page.reload(); await page.waitForFunction(() => window.studioReady);
  await open();
  assert.deepEqual(await dialog.locator('.ps-spatial-segment-name').allTextContents(), ['Right', 'Left', 'Background'], 'Layer order survives a full page revisit');
  await clickAt(.7, .25); assert.deepEqual(await selected(), ['right'], 'Restored background selection does not swallow clicks');
  await button('Cancel').click();
  assert.deepEqual(fixture.errors, []);
  console.log('Spatial depth, Shift selection, group move/clamp/duplicate/delete/reorder, undo, covered handles and durable layer order passed.');
} finally {await fixture.close();}
