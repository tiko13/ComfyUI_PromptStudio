import assert from 'node:assert/strict';
import { startFixture, attachVideo, videoEnabled, config } from './fixture.mjs';

const fixture = await startFixture();
try {
  for (const product of videoEnabled ? ['image', 'video'] : ['image']) {
    const video = product === 'video';
    const records = video ? 'projects' : 'chats';
    const endpoint = video ? '/promptstudio-video/projects' : '/promptstudio/prompt-studio/chats';
    const rows = ['first', 'slow', 'last'].map((id, i) => video
      ? {id, name:id, created_at:3-i, updated_at:3-i, generation_count:0}
      : {id, createdAt:3-i, activity:3-i, messageCount:1});
    const detail = row => video
      ? {...row, generations:[], document: structuredClone(config.default_document)}
      : {...row, mainPrompt:row.id, initialized:true, messages:[{id:row.id, role:'user', text:row.id}]};
    let release, requested;
    const slow = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { requested = resolve; });
    const reads = [];
    await fixture.context.route('**' + endpoint + '?*', async route => {
      const query = new URL(route.request().url()).searchParams;
      const id = query.get(video ? 'project_id' : 'chat_id');
      if (id) {
        reads.push(id);
        if (id === 'slow') { requested(); await slow; }
        await route.fulfill({json:{ revision:1, [records]:[detail(rows.find(row => row.id === id))]}});
      } else {
        const sidebar = query.get('sidebar') === '1';
        await route.fulfill({json:{ revision:1, total:3, activeChatId:'first', active_project_id:'first',
          [records]:sidebar ? [detail(rows[0])] : rows.map(detail), summaries:rows }});
      }
    });
    const page = await fixture.newPage();
    if (video) await attachVideo(page);
    const buttons = page.locator(video ? '.psvstudio-project-row .psvstudio-project' : '.promptstudio-chat-item');
    const editor = page.locator(video ? '#psvstudio-project-title' : '#promptstudio-main-prompt');
    assert.equal(await buttons.count(), 3);
    assert.equal(await editor.inputValue(), 'first');
    const rowButton = id => page.locator(video ? `[data-project-id="${id}"] > .psvstudio-project`
      : `.promptstudio-chat-row[data-chat-id="${id}"] > .promptstudio-chat-item`);
    await rowButton('slow').click();
    await started;
    assert.equal(await rowButton('slow').getAttribute('aria-busy'), 'true');
    await editor.fill('Typing while loading');
    await rowButton('last').click();
    await page.waitForFunction(selector => document.querySelector(selector).value === 'last',
      video ? '#psvstudio-project-title' : '#promptstudio-main-prompt', {timeout:5000}).catch(async error => {
      throw new Error(`${product} selection failed: ${JSON.stringify({reads, errors:fixture.errors,
        status:await page.locator(video ? '#psvstudio-status' : '#promptstudio-status').textContent(), value:await editor.inputValue()})}`, {cause:error});
    });
    release();
    await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'));
    assert.deepEqual(reads, ['slow', 'last']);
    assert.equal(await editor.inputValue(), 'last');
    await rowButton('first').click();
    assert.equal(await editor.inputValue(), 'Typing while loading');
    await page.close();
    await fixture.context.unroute('**' + endpoint + '?*');
  }
  assert.deepEqual(fixture.errors, []);
} finally { await fixture.close(); }
