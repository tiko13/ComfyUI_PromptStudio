import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture();
try {
  await fixture.context.route('**/js/prompt_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + '\nexport {restoreChatState, controlsFingerprint, refreshStudioStatus};'});
  });
  await fixture.context.route('**/scripts/api.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + `
      api.queuePrompt = async (_, snapshot) => {
        (window.submittedFinals ||= []).push(snapshot.output['1'].inputs.prompt);
        return {prompt_id: 'finalize-' + window.submittedFinals.length};
      };`});
  });
  const revisions = [];
  await fixture.context.route('**/promptstudio/prompt-studio/revise', route => {
    revisions.push(route.request().postDataJSON());
    return route.fulfill({json: {prompt: 'Rebuilt Final'}});
  });
  const page = await fixture.newPage();
  const finalize = page.getByRole('button', {name: 'Finalize', exact: true});
  const llm = page.locator('#promptstudio-use-llm-amplification');
  if (!await llm.isVisible()) await page.locator('#promptstudio-mobile-toggle-inspector').click();
  await llm.uncheck();
  assert.equal(await finalize.isVisible(), false);
  await llm.check();
  assert.equal(await finalize.isDisabled(), true);
  assert.equal(await page.locator('#promptstudio-constraints').count(), 0);

  const configureWorkflow = async seedChat => page.evaluate(async seedChat => {
    const studio = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    const chat = state.chats.find(item => item.id === state.activeChatId);
    state.workflowProfiles = [{id:'test', path:'test', name:'Test', kind:'create', promptNodeId:'1',
      resultNodeIds:['2'], loraNodes:[], modelNodes:[], snapshot:{workflow:{nodes:[],links:[]},output:{
        '1':{class_type:'KCPP_PromptSlot',inputs:{prompt:''}}, '2':{class_type:'SaveImage',inputs:{}},
      }}}];
    state.workflowBusy = true;
    if (seedChat) Object.assign(chat, {initialized:true, createWorkflowId:'test', mainPrompt:'A cup',
      renderedMainPrompt:'A cup', finalPrompt:'An amber cup', currentPrompt:'An amber cup', renderedFinalPrompt:'An amber cup'});
    studio.restoreChatState(chat);
    if (seedChat) {
      chat.controlsFingerprint = studio.controlsFingerprint();
      studio.refreshStudioStatus();
    }
  }, seedChat);
  await configureWorkflow(true);
  const instructions = page.locator('#promptstudio-additional-instructions');
  const enabled = page.locator('#promptstudio-finalize:enabled');
  const disabled = page.locator('#promptstudio-finalize:disabled');
  assert.equal(await finalize.isDisabled(), true);
  await page.locator('#promptstudio-main-prompt').fill('A glass cup');
  await enabled.waitFor();
  await instructions.fill('Use blue light');
  await finalize.click();
  assert.equal(await finalize.isDisabled(), true);
  await page.waitForFunction(async () => {
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    await state.chatSaveChain;
    return !state.chatSaveInFlight && !state.chatSaveError;
  });
  await page.reload();
  await page.waitForFunction(() => window.studioReady);
  await configureWorkflow(false);
  assert.equal(await instructions.inputValue(), 'Use blue light');
  assert.equal(await page.locator('#promptstudio-main-prompt').inputValue(), 'A glass cup');
  assert.equal(await finalize.isDisabled(), true);

  const create = async count => {
    await page.locator('#promptstudio-send').click();
    await page.waitForFunction(count => window.submittedFinals?.length === count, count);
  };
  await create(1);
  await page.locator('#promptstudio-randomize-seed').uncheck();
  assert.equal(await finalize.isDisabled(), true);
  await create(2);
  assert.equal(revisions.length, 0);
  await instructions.fill('Use green light');
  await enabled.waitFor();
  await instructions.fill('Use blue light');
  await disabled.waitFor();
  await instructions.fill('Use green light');
  await enabled.waitFor();
  await create(3);
  await disabled.waitFor();
  assert.deepEqual(revisions.map(request => request.mode), ['render']);
  assert.equal(revisions[0].additional_instructions, 'Use green light');
  assert.deepEqual(await page.evaluate(() => window.submittedFinals), ['An amber cup','An amber cup','Rebuilt Final']);
  assert.deepEqual(fixture.errors, []);
} finally {
  await fixture.close();
}
