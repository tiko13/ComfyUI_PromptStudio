import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture();
try {
  await fixture.context.route('**/js/prompt_studio.js', async route => {
    const response = await route.fetch();
    await route.fulfill({response, body: await response.text() + '\nexport {renderPlotWorkspace};'});
  });
  const page = await fixture.newPage();
  await page.evaluate(async () => {
    const {renderPlotWorkspace} = await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
    const {state} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
    const {normalizeWorkflowProfile} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/generation/workflow-profile.js');
    const {normalizePlotDraft} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/plot/model.js');
    const profile = normalizeWorkflowProfile({id:'test',kind:'create',promptNodeId:'1',
      snapshot:{workflow:{nodes:[]}, output:{
        1:{class_type:'KCPP_PromptSlot',inputs:{prompt:''}},
        2:{class_type:'RandomNoise',inputs:{noise_seed:7},_meta:{title:'Shared seed'}},
        3:{class_type:'Test',inputs:{steps:6,mode:'Low',hidden:1}},
      }},
      additionalInputs:[
        {id:'4',targetNodeId:'3',targetInputName:'steps',label:'Stage steps',schema:{type:'INT',min:1,max:10},defaultValue:6},
        {id:'5',targetNodeId:'3',targetInputName:'mode',label:'Mode',schema:{type:'COMBO',options:['Low','High']},visibility:'Plot only'},
        {id:'6',targetNodeId:'3',targetInputName:'hidden',label:'Manual',schema:{type:'INT'},visibility:'Generation only'},
      ]});
    state.workflowProfiles = [profile];
    const chat = state.chats.find(item => item.id === state.activeChatId);
    chat.sessionMode = 'plot';
    chat.plotDraft = normalizePlotDraft({prompt:'Test'},profile);
    renderPlotWorkspace();
  });
  const x = page.locator('.promptstudio-plot-axis[data-axis="x"]');
  const y = page.locator('.promptstudio-plot-axis[data-axis="y"]');
  assert.equal(await y.locator('option:checked').last().textContent(),'Shared seed');
  await x.locator('select').first().selectOption('workflow_input');
  assert.deepEqual(await x.locator('select').nth(1).locator('option').allTextContents(),['Stage steps','Mode']);
  const controls = page.locator('#promptstudio-additional-inputs-controls');
  assert.deepEqual(await controls.locator('strong').allTextContents(),['Stage steps','Manual']);
  assert.ok(await controls.locator('[aria-label="Stage steps"]').isDisabled());
  const add = x.getByRole('button',{name:'Add',exact:true});
  await x.getByPlaceholder('Value').fill('11');
  await add.click();
  assert.equal(await x.locator('.promptstudio-plot-chip').count(),0);
  await x.getByPlaceholder('Value').fill('7');
  await add.click();
  assert.equal(await x.locator('.promptstudio-plot-chip').count(),1);
  await x.locator('select').nth(1).selectOption({label:'Mode'});
  assert.ok(await controls.locator('[aria-label="Stage steps"]').isEnabled());
  await x.getByRole('button',{name:'Add all'}).click();
  assert.deepEqual(await x.locator('.promptstudio-plot-chip span').allTextContents(),['Low','High']);
  assert.deepEqual(fixture.errors,[]);
} finally {
  await fixture.close();
}
