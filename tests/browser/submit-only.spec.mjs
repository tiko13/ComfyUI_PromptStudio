import assert from 'node:assert/strict';
import {startFixture, attachVideo, videoEnabled} from './fixture.mjs';

const fixture = await startFixture();
try {
  await fixture.context.route('**/js/prompt_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + '\nexport {appendMessage};'});
  });
  const page = await fixture.newPage();
  const key = 'promptstudio.promptStudio.settings.v1';
  const save = page.locator('#promptstudio-save-changes');
  const editor = page.locator('#promptstudio-main-prompt');
  const modifier = page.locator('#promptstudio-style-modifier');
  const settle = () => page.evaluate(async () => {
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    await state.chatSaveChain;
  });
  const writes = path => fixture.requests.filter(request => request.path.endsWith(path) && request.method === 'PUT').length;
  await editor.fill('Submitted scene');
  await modifier.fill('Warm daylight');
  await save.click();
  await settle();
  const baseline = writes('/chats');
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).style_modifier, key), 'Warm daylight');
  await page.evaluate(() => {
    window.draftWrites = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...rest) {
      if (message.method === 'putReceipt') window.draftWrites++;
      return post.call(this, message, ...rest);
    };
  });
  await page.clock.install();
  await editor.fill('Still editing');
  await modifier.fill('Unsubmitted light');
  await modifier.press('Tab');
  await page.clock.fastForward(31000);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await settle();
  assert.equal(writes('/chats'), baseline);
  assert.equal(await page.evaluate(() => window.draftWrites), 0);
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).style_modifier, key), 'Warm daylight');
  await page.evaluate(async () => {
    const {appendMessage} = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
    appendMessage('assistant', 'A submitted job finished');
  });
  await settle();
  assert.equal(fixture.chats.chats[0].messages.at(-1).text, 'A submitted job finished');
  assert.equal(fixture.chats.chats[0].mainPrompt, 'Submitted scene');
  assert.equal(fixture.chats.chats[0].studioSettings.style_modifier, 'Warm daylight');
  assert.equal(await editor.inputValue(), 'Still editing');
  await page.reload();
  await page.waitForFunction(() => window.studioReady);
  assert.equal(await editor.inputValue(), 'Submitted scene');
  assert.equal(await modifier.inputValue(), 'Warm daylight');

  // Exercise an actual HTTP 413 followed by a second failed explicit submission.
  await page.route('**/promptstudio/prompt-studio/chats', route => route.request().method() === 'PUT'
    ? route.fulfill({status:413, json:{error:'Content Too Large'}}) : route.continue());
  await editor.fill('Keep this after dismissal');
  await save.click();
  const warning = page.locator('[data-chat-save-failure]');
  await warning.getByRole('button', {name:'Dismiss warning'}).click();
  await save.click();
  await settle();
  assert.equal(await warning.count(), 0);
  assert.equal(await editor.inputValue(), 'Keep this after dismissal');
  await page.unroute('**/promptstudio/prompt-studio/chats');
  await save.click();
  await settle();
  assert.equal(fixture.chats.chats[0].mainPrompt, 'Keep this after dismissal');

  if (videoEnabled) {
    await attachVideo(page);
    await page.locator('#psvstudio-new-project').click();
    await page.waitForFunction(() => document.querySelector('#psvstudio-save-state').textContent === 'Saved');
    const count = writes('/projects');
    const title = page.locator('#psvstudio-project-title');
    await title.fill('Unsaved project title');
    await title.press('Tab');
    await page.clock.fastForward(31000);
    assert.equal(writes('/projects'), count);
    await page.locator('#psvstudio-save-project').click();
    await page.waitForFunction(() => document.querySelector('#psvstudio-save-state').textContent === 'Saved');
    assert.equal(fixture.projects.projects[0].name, 'Unsaved project title');
  }
  assert.deepEqual(fixture.errors, []);
} finally { await fixture.close(); }
