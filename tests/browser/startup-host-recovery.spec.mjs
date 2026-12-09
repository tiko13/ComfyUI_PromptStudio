import assert from 'node:assert/strict';
import {startFixture, videoEnabled} from './fixture.mjs';

const fixture = await startFixture();
try {
  for (const mode of ['image', 'video']) {
    const page = await fixture.context.newPage();
    await page.clock.install();
    let navigations = 0;
    let hostAttempts = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    const configRequested = Promise.withResolvers();
    const configReady = Promise.withResolvers();
    await page.route('**/prompt-studio/config', async route => {
      configRequested.resolve();
      await configReady.promise;
      await route.continue();
    });
    const hostRequested = Promise.withResolvers();
    let stalledRoute;
    await page.route(fixture.origin + '/', async route => {
      if (++hostAttempts > 1) return route.continue();
      hostRequested.resolve();
      if (mode === 'video') {
        stalledRoute = route;
        return; // No response and no iframe load event.
      }
      return route.fulfill({status: 503, contentType: 'text/html', body: '<p>Workflow host starting</p>'});
    });
    await page.goto(fixture.origin + '/PromptStudio?mode=' + mode);
    await configRequested.promise;
    await page.clock.fastForward(6000);
    assert.equal(hostAttempts, 0);
    configReady.resolve();
    await hostRequested.promise;
    if (mode === 'image') {
      await page.frameLocator('#promptstudio-standalone-host').getByText('Workflow host starting').waitFor({state: 'attached'});
    }
    await page.clock.fastForward(61000);
    await page.waitForFunction(() => !document.getElementById('promptstudio-startup'));
    if (mode === 'video' && videoEnabled) {
      await page.locator('#promptstudio-video-mount .psvstudio-app:visible').waitFor();
    } else {
      await page.locator('#promptstudio-prompt-studio:visible').waitFor();
    }
    await page.clock.fastForward(310000);
    assert.equal(hostAttempts, 2, 'Retry the failed workflow host and stop after attachment');
    assert.equal(navigations, 1, 'Keep the standalone page throughout recovery');
    if (stalledRoute) await stalledRoute.abort();
    await page.close();
  }

  const page = await fixture.context.newPage();
  await page.route('**/runtime-health', route => route.fulfill({
    status: 401, json: {error: 'Prompt Studio LAN authentication required'},
  }));
  await page.route('**/lan/login?*', route => route.fulfill({contentType: 'text/html', body: 'Sign in'}));
  await page.goto(fixture.origin + '/PromptStudio?mode=video', {waitUntil: 'commit'});
  await page.waitForURL('**/lan/login?*');
  assert.equal(new URL(page.url()).searchParams.get('next'), '/PromptStudio?mode=video');
  console.log('Startup survives slow services, failed or stalled workflow hosts, and expired LAN sessions.');
} finally {
  await fixture.close();
}
