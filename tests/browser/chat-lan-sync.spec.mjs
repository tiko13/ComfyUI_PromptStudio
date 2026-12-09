import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture();
const secondDevice = await fixture.browser.newContext();
const sockets = new Set();
const contexts = [fixture.context, secondDevice];
let publish = true;
let conflicts = 0;
let releaseReply;
const reply = new Promise(resolve => { releaseReply = resolve; });
try {
  for (const context of contexts) {
    await context.route('**/js/prompt_studio.js', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + '\nexport {appendMessage};'});
    });
    // Model the ComfyUI host's socket-to-api event bridge in each isolated profile.
    await context.routeWebSocket('**/ws', socket => {
      sockets.add(socket);
      socket.onClose(() => sockets.delete(socket));
    });
    await context.route('**/scripts/api.js', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + `
        const events = new WebSocket('ws://' + location.host + '/ws');
        events.onmessage = event => {
          const {type, data} = JSON.parse(event.data);
          api.dispatchEvent(new CustomEvent(type, {detail: data}));
        };`});
    });
    await context.route('**/promptstudio/prompt-studio/chats', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      const update = route.request().postDataJSON();
      if (update.revision !== fixture.chats.revision) {
        conflicts++;
        return route.fulfill({status: 409, json: {error: 'Stale revision'}});
      }
      const chats = new Map(fixture.chats.chats.map(chat => [chat.id, chat]));
      for (const chat of update.chats) chats.set(chat.id, chat);
      for (const id of update.deletedChatIds || []) chats.delete(id);
      const revision = fixture.chats.revision + 1;
      fixture.chats = {revision, activeChatId: update.activeChatId, chats: [...chats.values()]};
      if (publish) for (const socket of sockets) socket.send(JSON.stringify({type: 'promptstudio-chat-revision', data: {revision}}));
      await route.fulfill({json: {ok: true, revision}});
    });
    await context.route('**/promptstudio/prompt-studio/chat', async route => {
      await reply;
      await route.fulfill({json: {message: 'One reply across devices'}});
    });
  }

  async function open(context) {
    const page = await context.newPage();
    page.on('pageerror', error => fixture.errors.push(error.message));
    await page.goto(fixture.origin);
    await page.waitForFunction(() => window.studioReady || window.bootError);
    assert.equal(await page.evaluate(() => window.bootError), undefined);
    await page.evaluate(async () => {
      const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
      clearInterval(state.chatSyncTimer); // Require push delivery, even on a backgrounded device.
      window.chatState = state;
    });
    return page;
  }
  const waitForSave = page => page.waitForFunction(async () => {
    const chain = window.chatState.chatSaveChain;
    await chain;
    return chain === window.chatState.chatSaveChain && !window.chatState.chatSaveTimer && !window.chatState.chatSaveInFlight;
  });
  const first = await open(fixture.context);
  await first.locator('#promptstudio-main-prompt').fill('Shared scene');
  await first.locator('#promptstudio-save-changes').click();
  await waitForSave(first);
  const second = await open(secondDevice);
  await waitForSave(second);
  assert.equal(sockets.size, 2);
  await first.locator('#promptstudio-main-prompt').fill('Edit from the first device');
  await first.locator('#promptstudio-save-changes').click();
  await second.waitForFunction(() => document.querySelector('#promptstudio-main-prompt').value === 'Edit from the first device');

  await Promise.all([first, second].map(page => page.locator('#promptstudio-toggle-consult').click()));
  await first.locator('#promptstudio-consult-input').fill('Private unsent draft');
  await second.locator('#promptstudio-consult-input').fill('Hello from the second device');
  await second.locator('#promptstudio-consult-send').click();
  await first.getByText('Hello from the second device', {exact: true}).waitFor();
  await waitForSave(second);
  releaseReply();
  for (const page of [first, second]) {
    await page.locator('#promptstudio-consult-history').getByText('One reply across devices', {exact: true}).waitFor();
    await waitForSave(page);
  }
  assert.equal(await first.locator('#promptstudio-consult-input').inputValue(), 'Private unsent draft');
  assert.equal(fixture.chats.chats[0].consultMessages.filter(message => message.role === 'assistant').length, 1);

  // Miss a notification and edit an independent field from that stale browser.
  publish = false;
  const conflictsBefore = conflicts;
  await first.locator('#promptstudio-toggle-consult').evaluate(button => button.click());
  const remoteSave = first.waitForResponse(response => response.request().method() === 'PUT' && response.ok()
    && response.url().endsWith('/chats') && response.request().postDataJSON().chats.some(chat => chat.mainPrompt === 'Keep this remote change'));
  await first.locator('#promptstudio-main-prompt').fill('Keep this remote change');
  await first.locator('#promptstudio-save-changes').click();
  await remoteSave;
  await waitForSave(first);
  assert.equal(fixture.chats.chats[0].mainPrompt, 'Keep this remote change');
  publish = true;
  await second.locator('#promptstudio-consult-input').fill('Keep this local question');
  await second.locator('#promptstudio-consult-send').click();
  await first.waitForFunction(() => document.querySelector('#promptstudio-consult-history').textContent.includes('Keep this local question'));
  assert.ok(conflicts > conflictsBefore);
  assert.equal(await second.locator('#promptstudio-main-prompt').inputValue(), 'Keep this remote change');
  assert.equal(fixture.chats.chats[0].mainPrompt, 'Keep this remote change');
  await waitForSave(second);

  publish = false;
  const offlineSave = first.waitForResponse(response => response.request().method() === 'PUT' && response.ok()
    && response.url().endsWith('/chats') && response.request().postDataJSON().chats.some(chat => chat.mainPrompt === 'Changed while offline'));
  await first.locator('#promptstudio-main-prompt').fill('Changed while offline');
  await first.locator('#promptstudio-save-changes').click();
  await offlineSave;
  await second.evaluate(async () => {
    const {api} = await import('/scripts/api.js');
    api.dispatchEvent(new Event('reconnected'));
  });
  await second.waitForFunction(() => document.querySelector('#promptstudio-main-prompt').value === 'Changed while offline');
  publish = true;
  await second.evaluate(() => {
    window.chatState.busy = true;
    window.preparingChat = window.chatState.chats.find(chat => chat.id === window.chatState.activeChatId);
  });
  await first.evaluate(async () => {
    const {appendMessage} = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
    appendMessage('assistant', 'Image Studio history update');
  });
  await second.waitForFunction(() => document.querySelector('#promptstudio-history').textContent.includes('Image Studio history update'));
  assert.equal(await second.evaluate(() => window.preparingChat === window.chatState.chats.find(chat => chat.id === window.chatState.activeChatId)), true);
  assert.deepEqual(fixture.errors, []);
  console.log('Isolated LAN clients synchronized edits and Consult replies over socket notifications, including a missed revision.');
} finally {
  releaseReply();
  await secondDevice.close();
  await fixture.close();
}
