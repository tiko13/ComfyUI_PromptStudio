import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture({contextOptions: {hasTouch: true, viewport: {width: 1024, height: 768}}});
try {
  // Model LiteGraph's draw loop and exercise both production attachment paths.
  await fixture.context.route('**/scripts/app.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + `
      window.graphPaints = 0;
      app.canvas.is_rendering = true;
      app.canvas.stopRendering = () => { app.canvas.is_rendering = false; };
      function draw() {
        if (!app.canvas.is_rendering) return;
        window.graphPaints++;
        requestAnimationFrame(draw);
      }
      draw();`});
  });
  const page = await fixture.context.newPage();
  await page.goto(fixture.origin + '/PromptStudio');
  await page.locator('#promptstudio-image-mount #promptstudio-prompt-studio:visible').waitFor();
  const host = await (await page.locator('#promptstudio-standalone-host').elementHandle()).contentFrame();
  await page.waitForFunction(() => document.querySelector('#promptstudio-standalone-host').hasAttribute('data-attached'));
  assert.equal(fixture.requests.filter(r => r.path === '/promptstudio/prompt-studio/config').length, 1,
    'The embedded host reuses the fresh config from standalone readiness');
  assert.equal(await host.evaluate(async () => (await import('/scripts/app.js')).app.canvas.is_rendering), false);
  assert.equal(await page.locator('#promptstudio-standalone-host').evaluate(el => getComputedStyle(el).contentVisibility), 'hidden');
  const paints = await host.evaluate(() => window.graphPaints);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await host.evaluate(() => window.graphPaints), paints);
  assert.deepEqual(await host.evaluate(async () => (await import('/scripts/app.js')).app.graphToPrompt()),
    {workflow: {}, output: {}});

  const editor = await fixture.newPage();
  const popupReady = editor.waitForEvent('popup');
  await editor.evaluate(() => window.open('/PromptStudio'));
  const popup = await popupReady;
  await popup.locator('#promptstudio-image-mount #promptstudio-prompt-studio:visible').waitFor();
  const before = await editor.evaluate(() => window.graphPaints);
  await editor.waitForFunction(previous => window.graphPaints > previous, before);
  assert.equal(await popup.locator('#promptstudio-standalone-host').getAttribute('src'), null);
  console.log('Standalone tablet shell stops private graph draws and keeps a separate workflow editor rendering.');
} finally {
  await fixture.close();
}
