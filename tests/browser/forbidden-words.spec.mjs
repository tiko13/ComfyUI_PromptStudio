import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture();
try {
  let submitted = null;
  let checked = null;
  await fixture.context.route('**/js/prompt_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + '\nexport {queueGeneration,controlsFingerprint,refreshWorkflowControls,restoreChatState};'});
  });
  await fixture.context.route('**/scripts/api.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text()
      + '\napi.queuePrompt=async(_,snapshot)=>(await fetch("/test-submit",{method:"POST",body:JSON.stringify(snapshot)})).json();'});
  });
  await fixture.context.route('**/test-submit', async route => {
    submitted = route.request().postDataJSON();
    await route.fulfill({json:{prompt_id:'checked'}});
  });
  await fixture.context.route('**/validate-final-prompts', async route => {
    checked = route.request().postDataJSON().prompts;
    await route.fulfill({status:500,json:{error:'Unexpected Final validation'}});
  });
  const page = await fixture.newPage();
  for (const prompt of ['dreamlike forest', 'cinematic forest']) {
    checked = null;
    await page.evaluate(async prompt => {
      const {queueGeneration} = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
      window.forbiddenQueueError = null;
      window.forbiddenQueueDone = false;
      const snapshot = {workflow:{nodes:[],extra:{}},output:{
        '1':{class_type:'KCPP_PromptSlot',inputs:{prompt}},'2':{class_type:'SaveImage',inputs:{}}
      }};
      window.queueTask = queueGeneration({generationSnapshot:snapshot,executionPrompt:prompt,finalPrompt:prompt,
        mainPrompt:'A forest',resultNodeIds:['2'],resultFields:['images']})
        .catch(error => {window.forbiddenQueueError=error.message;})
        .finally(() => {window.forbiddenQueueDone=true;});
    }, prompt);
    await page.getByRole('button',{name:'Replay saved inputs',exact:true}).click();
    await page.waitForFunction(() => window.forbiddenQueueDone);
    assert.equal(checked,null);
    assert.equal(await page.evaluate(() => window.forbiddenQueueError),null);
    assert.equal(submitted.output['1'].inputs.prompt,prompt);
  }
  // A second client saves new rule or preset contents under the same name.
  // A normal Send must rebuild even when Main and every selected control still match.
  let revisions = {mutation_revision:'rules-1',model_profiles_revision:'profile-1'};
  await page.route('**/promptstudio/prompt-studio/config-revisions', route => route.fulfill({json:revisions}));
  await page.route('**/promptstudio/prompt-studio/config', async route => {
    const response = await route.fetch();
    await route.fulfill({json:{...await response.json(),...revisions}});
  });
  const renders = [];
  await page.route('**/promptstudio/prompt-studio/revise', route => {
    renders.push(route.request().postDataJSON());
    return route.fulfill({json:{prompt:'Final '+renders.length}});
  });
  await page.evaluate(async revisions => {
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    const studio = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
    const chat = state.chats.find(c=>c.id===state.activeChatId);
    Object.assign(state.config,revisions);
    Object.assign(chat,{initialized:true,mainPrompt:'A woman',renderedMainPrompt:'A woman',finalPrompt:'Old Final',
      renderedFinalPrompt:'Old Final',currentPrompt:'Old Final',pendingGeneration:null});
    state.workflowProfiles=[{id:'fresh',path:'fresh',name:'Fresh',kind:'create',promptNodeId:'1',loraNodes:[],modelNodes:[]}];
    chat.createWorkflowId='fresh';
    studio.refreshWorkflowControls(); studio.restoreChatState(chat);
    document.querySelector('#promptstudio-auto-generate').checked=false;
    document.querySelector('#promptstudio-use-llm-amplification').checked=true;
    chat.controlsFingerprint=studio.controlsFingerprint();
  }, revisions);
  for (const [key,revision] of [['mutation_revision','rules-2'],['model_profiles_revision','profile-2']]) {
    revisions={...revisions,[key]:revision};
    await page.locator('#promptstudio-send').click();
    await page.waitForFunction(count=>document.querySelector('#promptstudio-current-prompt').value==='Final '+count,
      key==='mutation_revision'?1:2);
    assert.deepEqual(renders.at(-1).mode,'render');
    assert.equal(renders.at(-1).revision,'A woman');
  }
  assert.equal(renders.length,2);
  assert.deepEqual(fixture.errors,[]);
  console.log('Saved Final prompts reach the replay workflow verbatim.');
} finally {await fixture.close();}
