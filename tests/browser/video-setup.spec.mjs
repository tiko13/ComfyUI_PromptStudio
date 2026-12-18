import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {startFixture, videoEnabled} from './fixture.mjs';

if (!videoEnabled) { console.log('Video setup requires the companion.'); process.exit(0); }
const fixture = await startFixture();
try {
  const modern = ['Fast v2', 'Balanced v2', 'Full quality v2'].map(name => `[PSV] MiniMax H3 ${name}.json`);
  const legacy = ['[PSV] MiniMax H3.json', '[PSV] MiniMax H3 Turbo.json'];
  const plans = [], starts = [], stored = [];
  await fixture.context.addInitScript(() => {
    window.questions = [];
    window.confirm = text => { window.questions.push(text); return true; };
  });
  await fixture.context.route('**/js/promptstudio_video_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + `
      window.resumeBundle = async paths => {
        state.workflows = paths.map(path => ({path}));
        await resumeDefaultSetupMonitor();
      };`});
  });
  await fixture.context.route('**/default-workflows?bundle=*', route => {
    const bundle = new URL(route.request().url()).searchParams.get('bundle');
    plans.push(bundle);
    const workflows = (bundle === 'modern' ? modern : legacy).map(path => ({
      path, data: JSON.parse(readFileSync(new URL('../../../PromptStudio_Video/workflows/' + path, import.meta.url))),
    }));
    return route.fulfill({json: {bundle, label: bundle, workflows, models: [{name:'adapter.safetensors'}],
      missing_bytes: 1024, total_bytes: 2048}});
  });
  await fixture.context.route('**/userdata/workflows%2F*', route => {
    const url = new URL(route.request().url());
    stored.push([decodeURIComponent(url.pathname.split('/').pop()), url.searchParams.get('overwrite')]);
    return route.fulfill({json:{}});
  });
  await fixture.context.route('**/promptstudio-video/default-setup', route => {
    if (route.request().method() === 'POST') starts.push(route.request().postDataJSON().bundle);
    return route.fulfill({json: {status:'complete'}});
  });
  const page = await fixture.newPage();
  const questions = await page.evaluate(() => window.questions);
  assert.match(questions[0], /Fast, Balanced and Full quality/);
  assert.match(questions[1], /adapter.safetensors/);
  assert.deepEqual(stored, modern.map(path => ['workflows/' + path, 'false']));
  assert.deepEqual(starts, ['modern']);
  for (const paths of [modern.slice(0, 2), modern, legacy]) {
    await page.evaluate(paths => window.resumeBundle(paths), paths);
  }
  assert.deepEqual(plans, ['modern','modern','legacy']);
  assert.deepEqual(starts, plans);
  assert.equal(stored.length, 3);
  assert.deepEqual(fixture.errors, []);
} finally { await fixture.close(); }
