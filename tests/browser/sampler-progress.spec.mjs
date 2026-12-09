import assert from 'node:assert/strict';
import {startFixture, attachVideo, config, videoEnabled} from './fixture.mjs';

const fixture = await startFixture();
fixture.projects = {revision: 1, active_project_id: 'p', projects: [{
  id:'p', name:'Progress', document:structuredClone(config.default_document), generations:[],
}]};
try {
  for (const [file, exports] of [['prompt_studio', 'renderChatHistory'], ['promptstudio_video_studio', 'state,renderGenerations']]) {
    await fixture.context.route('**/js/' + file + '.js', async route => {
      const response = await route.fetch();
      await route.fulfill({response, body: await response.text() + '\nexport {' + exports + '};'});
    });
  }
  const page = await fixture.newPage();
  for (const video of videoEnabled ? [false, true] : [false]) {
    if (video) await attachVideo(page);
    await page.evaluate(async video => {
      const output = {
        a:{class_type:'KSampler', inputs:{steps:6, latent_image:['empty',0]}},
        sigmas:{class_type:'ManualSigmas', inputs:{sigmas:Array(22).fill(0.5).join(',')}},
        b:{class_type:'SamplerCustomAdvanced', inputs:{sigmas:['sigmas',0], latent_image:['a',0]}},
      };
      if (video) {
        const {state,renderGenerations} = await import('/extensions/PromptStudio_Video/js/promptstudio_video_studio.js');
        const project=state.projects.find(p=>p.id===state.activeProjectId);
        project.generations=[{id:'sample',prompt_id:'sample',status:'generating',document:project.document,
          workflow_snapshot:{output},result_node_ids:['b'],outputs:[]}];
        renderGenerations();
      } else {
        const {state}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/core/state.js');
        const {renderChatHistory}=await import('/extensions/ComfyUI_PromptStudio/js/prompt_studio.js');
        state.chats.find(c=>c.id===state.activeChatId).messages.push({id:'sample',role:'assistant',
          generationState:'generating',promptId:'sample',generationSnapshot:{output},resultNodeIds:['b'],images:[]});
        renderChatHistory();
      }
    },video);
    const root=video?'[data-generation-id="sample"]':'[data-message-id="sample"]';
    const event=async(type,data)=>page.evaluate(async({type,data})=>{
      const {api}=await import('/scripts/api.js');
      api.dispatchEvent(new CustomEvent(type,{detail:{prompt_id:'sample',...data}}));
    },{type,data});
    const total=page.locator(root+' .promptstudio-step-progress');
    await event('progress',{node:'a',value:6,max:6});
    await total.waitFor();
    await page.waitForFunction(sel=>document.querySelector(sel)?.value===6,root+' .promptstudio-step-progress');
    await event('executing',{node:'b'});
    await event('progress_state',{nodes:{a:{state:'finished'},b:{state:'running',value:2,max:21}}});
    await page.waitForFunction(sel=>document.querySelector(sel)?.value===8,root+' .promptstudio-step-progress');
    const result=await total.evaluate(el=>({max:el.max,text:el.textContent,gap:el.nextElementSibling.getBoundingClientRect().top-el.getBoundingClientRect().bottom}));
    assert.equal(result.max,27); assert.equal(result.text,''); assert.ok(result.gap>=0 && result.gap<=1,JSON.stringify(result));
    await event('execution_cached',{nodes:['a']});
    await total.waitFor({state:'detached'});
  }
} finally { await fixture.close(); }
