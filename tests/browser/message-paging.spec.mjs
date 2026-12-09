import assert from 'node:assert/strict';
import { startFixture } from './fixture.mjs';

const fixture = await startFixture();
const messages = Array.from({length: 515}, (_, i) => ({
  id: String(i), role: 'user', text: 'Message ' + i, createdAt: i + 1,
}));
const reads = [];
let revision = 1;
let saved;
let release;
const delayed = new Promise(resolve => { release = resolve; });
try {
  await fixture.context.route('**/promptstudio/prompt-studio/chats?*', async route => {
    const query = new URL(route.request().url()).searchParams;
    if (Number(query.get('revision')) === revision) return route.fulfill({status: 204});
    assert.equal(query.get('message_limit'), '64');
    const before = query.get('before_message');
    const end = before === null ? messages.length : messages.findIndex(m => m.id === before);
    const anchors = JSON.parse(query.get('message_starts') || '{}').book || [];
    const earliest = messages.findIndex(message => anchors.includes(message.id));
    const start = Math.min(Math.max(0, end - 64), earliest < 0 ? end : earliest);
    reads.push([start, end]);
    if (before === '451') await delayed;
    const chat = {id:'book', initialized:true, mainPrompt:'Original', messages:messages.slice(start, end),
      messageWindow:{first:messages[start].id, remaining:start}, trackedMessages:[]};
    await route.fulfill({json:{activeChatId:'book', revision, total:1, chats:[chat],
      summaries:[{id:'book', activity:515, messageCount:515}]}});
  });
  await fixture.context.route('**/promptstudio/prompt-studio/chats', async route => {
    const update = route.request().postDataJSON();
    if (update.revision !== revision) return route.fulfill({status:409, json:{error:'Concurrent edit'}});
    saved = update;
    await route.fulfill({json:{ok:true, revision:++revision}});
  });
  const page = await fixture.newPage();
  const history = page.locator('#promptstudio-history');
  const rows = history.locator('[data-message-id]');
  await page.waitForFunction(() => {
    const h = document.querySelector('#promptstudio-history');
    return h.scrollTop > 0 && h.scrollHeight - h.scrollTop - h.clientHeight < 3;
  });
  assert.equal(await rows.count(), 64);
  assert.equal(await rows.first().getAttribute('data-message-id'), '451');
  assert.deepEqual(reads, [[451,515]]);
  const first = history.locator('[data-message-id="451"]');
  await history.evaluate(h => h.scrollTo({top:0, behavior:'instant'}));
  await history.getByRole('button', {name:'Loading earlier messages…'}).waitFor();
  const top = await first.evaluate(n => n.getBoundingClientRect().top);
  await page.locator('#promptstudio-main-prompt').fill('Edited during fetch');
  release();
  await history.locator('[data-message-id="387"]').waitFor({state:'attached'});
  assert.equal(await rows.count(), 128);
  assert.ok(Math.abs((await first.evaluate(n => n.getBoundingClientRect().top)) - top) < 3);
  assert.equal(await page.locator('#promptstudio-main-prompt').inputValue(), 'Edited during fetch');
  await history.getByRole('button', {name:/Show earlier messages/}).evaluate(button => button.click());
  await history.locator('[data-message-id="323"]').waitFor({state:'attached'});
  assert.equal(await rows.count(), 192);
  assert.deepEqual(reads, [[451,515], [387,451], [323,387]]);
  // Another device edited an expanded row and appended a new one before the
  // local editor was saved. The conflict refresh must cover the reader's range.
  messages[350] = {...messages[350], text:'Edited from another device'};
  messages.push({...messages.at(-1), id:'515', text:'New message', createdAt:516});
  revision++;
  await page.locator('#promptstudio-save-changes').click();
  await history.getByText('Edited from another device', {exact:true}).waitFor({state:'attached'});
  await history.locator('[data-message-id="515"]').waitFor({state:'attached'});
  await page.waitForFunction(async () => {
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    return state.chatRevision === 3 && !state.chatSaveInFlight;
  });
  assert.equal(saved.chats[0].mainPrompt, 'Edited during fetch');
  assert.equal(saved.chats[0].messages.length, 193);
  assert.equal(saved.chats[0].messageWindow.remaining, 323);
  assert.deepEqual(reads.at(-1), [323,516]);
  assert.deepEqual(fixture.errors, []);
} finally {
  release();
  await fixture.close();
}
