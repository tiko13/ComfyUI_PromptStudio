import assert from 'node:assert/strict';
import { startFixture, attachVideo, videoEnabled } from './fixture.mjs';

const fixture = await startFixture({contextOptions: {reducedMotion: 'no-preference'}});
try {
  if (videoEnabled) {
    await fixture.context.route('**/js/promptstudio_video_studio.js', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + '\nexport {state, renderHeader};'});
    });
  }
  const page = await fixture.newPage();
  const endpoint = '**/promptstudio/lora-studio/training';
  async function check(selector, reply) {
    const button = page.locator(selector);
    const {promise, resolve} = Promise.withResolvers();
    await page.route(endpoint, route => resolve(route), {times: 1});
    // Observe the state inside the click task, before the next animation frame
    // and before the server can reply. A timing threshold could hide a delay.
    const feedback = await button.evaluate(node => {
      node.click();
      const style = getComputedStyle(node);
      return [node.getAttribute('aria-busy'), style.cursor, style.transitionProperty];
    });
    assert.deepEqual(feedback, ['true', 'progress', 'none']);
    const route = await promise;
    assert.equal(await button.getAttribute('aria-busy'), 'true');
    await route.fulfill(reply);
    await page.waitForFunction(id => !document.querySelector(id).hasAttribute('aria-busy'), selector);
    if (reply.json.job) {
      const dialog = page.getByRole('dialog', {name: 'LoRA Studio is training'});
      await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
      await dialog.waitFor({state: 'detached'});
    }
  }
  const training = {json: {job: 'running', can_pause: true}};
  const offline = {status: 503, json: {error: 'Trainer unreachable'}};
  assert.equal(await page.locator('#promptstudio-send').textContent(), 'Create new');
  await check('#promptstudio-send', training);
  await check('#promptstudio-reroll', offline);
  assert.equal(await page.locator('#promptstudio-status').textContent(), offline.json.error);
  if (videoEnabled) {
    await attachVideo(page);
    await page.locator('#psvstudio-new-project').click();
    await page.evaluate(async () => {
      const {state, renderHeader} = await import('/extensions/PromptStudio_Video/js/promptstudio_video_studio.js');
      state.workflows = [{id: 'synthetic', name: '[PSV] Synthetic'}];
      renderHeader();
    });
    await check('#psvstudio-generate', training);
    await check('#psvstudio-generate', offline);
    assert.equal(await page.locator('#psvstudio-status').textContent(), offline.json.error);
  }
  assert.deepEqual(fixture.errors, []);
  console.log('Immediate generation feedback, training cancellation and failure cleanup passed.');
} finally {
  await fixture.close();
}
