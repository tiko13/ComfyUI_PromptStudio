import assert from 'node:assert/strict';
import { startFixture } from './fixture.mjs';
import { interruptedSubmissionMessage } from '../../web/js/prompt-studio/generation/recovery.js';

const fixture = await startFixture();
try {
  const image = {filename:'saved.webp', subfolder:'renders', type:'output', width:32, height:32};
  const operation = {id:'message', operationId:'tracked', role:'assistant', generationState:'error',
    operationPhase:'error', operationStatus:'Interrupted', text:interruptedSubmissionMessage, createdAt:100,
    resultNodeIds:['1'], generationSnapshot:{output:{'1':{class_type:'Save_as_webp_cond', inputs:{save:'yes', filename_prefix:'ComfyUI'}}}}};
  fixture.chats = {revision:1, activeChatId:'active', chats:[
    {id:'active', initialized:true, messages:[operation, {...operation, id:'existing', operationId:'existing', images:[image]}]},
    {id:'unrelated', initialized:true, messages:[{id:'other', role:'user', text:'Older saved message'}]},
  ]};
  await fixture.context.route('**/promptstudio/prompt-studio/recover-image-outputs', route => {
    assert.deepEqual(route.request().postDataJSON().map(item => item.id), ['tracked']);
    return route.fulfill({json:{images:{tracked:[image]}}});
  });
  const page = await fixture.newPage();
  await page.waitForFunction(() => document.querySelectorAll('#promptstudio-history img').length >= 2
    && !document.querySelector('#promptstudio-history').textContent.includes('Reload interrupted'));
  await page.evaluate(async () => {
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    await state.chatSaveChain;
  });
  assert.ok(fixture.chats.chats[0].messages.every(message => message.generationState === 'complete'));
  assert.ok(fixture.requests.filter(r => r.method === 'PUT' && r.path.endsWith('/chats'))
    .every(r => !r.chatIds.includes('unrelated')), 'Normalizing an untouched older chat must not upload it');
  assert.equal(fixture.requests.some(r => r.path === '/prompt'), false);
  assert.deepEqual(fixture.errors, []);
} finally { await fixture.close(); }
