import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture = await startFixture();
try {
  const page = await fixture.newPage();
  await page.evaluate(async () => {
    const {createEditReferenceController} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/edit-reference.js');
    const {defaultPose} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/generation/pose.js');
    const host = document.createElement('section');
    document.body.prepend(host);
    host.innerHTML = '<div id="scene-tile"><input type="file" hidden><button class="promptstudio-edit-reference-choose"><img hidden><small></small></button><button class="promptstudio-edit-reference-remove">Remove</button></div>';
    const image = {filename:'person.png', type:'input', subfolder:''};
    const data = defaultPose();
    const chat = window.sceneChat = {id:'chat',messages:[{generationState:'complete',images:[
      ...Array.from({length:11},(_,i)=>({filename:'landscape_output_batch_'+i+'.png',type:'output'})),
      {filename:'new.png',type:'output'}]}],
      qwenEditReferences:[{id:'one',image,use:'structure',
      guide:{type:'pose',input:'prepared'},pose:{image,data,original:data}}]};
    const profile = window.sceneProfile = {id:'qwen',kind:'create',promptNodeId:'p',resultNodeIds:['out'],snapshot:{output:{
      p:{class_type:'KCPP_PromptSlot',inputs:{}},
      guide:{class_type:'PS_StructureInput',inputs:{guide_types:'pose'}},
      out:{class_type:'PS_ApplyQwenStructure',inputs:{guide:['guide',0],strength:['guide',1]}},
    }}};
    window.sceneController=createEditReferenceController({
      panel:host,tile:host.firstElementChild,activeChat:()=>chat,findChat:id=>id===chat.id?chat:null,selectedProfile:()=>profile,
      sceneEditor:{dimensions:()=>({width:768,height:1024}),imageReferenceWithDimensions:async()=>({width:768,height:1024}),save(){},
        recentChats:()=>[{id:'previous',title:'Previous chat'}],
        loadChatDetail:async id=>({id,messages:[{generationState:'complete',images:[{filename:'old.png',subfolder:'results',type:'output'}]}]})},
      analysisSettings:()=>({llm_provider:'ollama'}),
      imageUrl:()=>document.createElement('canvas').toDataURL(),changed(){},refresh(){},report(){},
      sourceImage:()=>sceneChat.selectedSource || {filename:'source.png',type:'input',width:768,height:1024},
      fetchApi:async (path,options)=>path==='/prompt' && window.allowPose ? {ok:true,json:async()=>{
        window.poseCalls=(window.poseCalls || 0)+1;
        window.posePrompt=JSON.parse(options.body).prompt;
        return {prompt_id:'test-pose'};
      }} : path==='/history/test-pose' ? {ok:true,json:async()=>({'test-pose':{outputs:{
        ps_structure_preview:{images:[image]},ps_structure_guide:{pose_json:[JSON.stringify({
          data:[{...data,people:[...data.people,{pose_keypoints_2d:Array(54).fill(0)},
            {pose_keypoints_2d:[50,20,1,50,110,1]}]}],
        })]},
      }}})} : path==='/promptstudio/references/scene' ? {ok:true,json:async()=>{
        const {task,instruction}=JSON.parse(options.body);
        if(instruction==='ambiguous') return {clarification:'Which element?',changes:[]};
        return {width:768,height:1024,changes:[task==='describe' ? {action:'describe',target:1,coords:[],value:'Woven basket'}
          : {action:'object',target:0,coords:[100,100,500,500],value:'Basket'}]};
      }} : ({ok:path!=='/prompt',json:async()=>({ready:true,methods:{pose:{ready:true}},
        width:768,height:1024,source_digest:'a'.repeat(64),mask:{filename:'mask.png',type:'input'}})}),
    });
    sceneController.render();
  });
  const open = page.locator('#scene-tile').getByRole('button',{name:'Scene editor'});
  const dialog = page.getByRole('dialog',{name:'Scene editor'});
  const active = open.locator('.ps-scene-active');
  assert.equal(await active.count(),1);
  await page.evaluate(()=>{sceneChat.qwenEditReferences[0].guide.strength=0;sceneController.render();});
  assert.equal(await active.count(),0,'A zero-strength guide alone has no effect');
  await page.evaluate(()=>{sceneChat.qwenEditReferences[0].guide.strength=.8;sceneController.render();});
  const click = name => dialog.getByRole('button',{name,exact:true}).click();
  const picker = page.getByRole('dialog',{name:'Recent generations'});
  const originalSize=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await open.click();
  const footer = dialog.locator('.ps-spatial-footer');
  assert.deepEqual(await footer.getByRole('button').allTextContents(),['Reset scene','Cancel','Apply changes']);
  assert.ok(await footer.evaluate(f=>f.scrollWidth<=f.clientWidth && [...f.querySelectorAll('button')].every(b=>b.getBoundingClientRect().right<=innerWidth)));
  await click('Reset scene');
  assert.equal(await dialog.getByRole('button',{name:'Move pose to scene'}).count(),0);
  await click('Undo');
  await dialog.getByRole('button',{name:'Move pose to scene'}).waitFor();
  await click('Recent generations');
  await picker.getByRole('button',{name:'Use new.png'}).waitFor();
  assert.ok(await picker.locator('.ps-recent-grid').evaluate(grid=>grid.scrollHeight>grid.clientHeight
    && grid.scrollWidth<=grid.clientWidth && [...grid.querySelectorAll('button')].every(tile=>tile.scrollHeight<=tile.clientHeight+1)));
  await picker.getByLabel('Source chat').selectOption('previous');
  await picker.getByRole('button',{name:'Use results/old.png'}).click();
  await picker.waitFor({state:'detached'});
  await dialog.getByText('old.png',{exact:true}).waitFor();
  await dialog.getByRole('tab',{name:'Scene',exact:true}).click();
  assert.match(await dialog.getByLabel('Canvas background').locator('option:checked').innerText(),/old.png/);
  await click('Recent generations');
  await picker.getByLabel('Source chat').selectOption('previous');
  await picker.getByRole('button',{name:'Use results/old.png'}).click();
  await picker.waitFor({state:'detached'});
  assert.equal(await dialog.getByLabel('Canvas background').locator('option').count(),3);
  await click('Undo');
  assert.equal(await dialog.getByLabel('Canvas background').locator('option').count(),2);
  await click('Cancel');
  await dialog.waitFor({state:'detached'});
  await page.setViewportSize(originalSize);
  assert.equal(await page.evaluate(()=>sceneChat.spatialInputs),undefined);
  await open.click();
  await click('Move pose to scene');
  await dialog.getByLabel('Character pose').waitFor();
  await dialog.evaluate(d=>d.close());
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>{sceneChat.id='another';sceneController.render();});
  await open.click();
  assert.equal(await dialog.getByText(/Draft recovered/).count(),0);
  await click('Cancel');
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>{sceneChat.id='chat';sceneController.render();});
  await open.click();
  await dialog.getByText(/Draft recovered/).waitFor();
  await dialog.getByLabel('Character pose').waitFor();
  await dialog.getByRole('tab',{name:'References'}).click();
  assert.equal(await dialog.getByRole('button',{name:'Move pose to scene'}).count(),0);
  assert.equal(await page.evaluate(()=>sceneChat.qwenEditReferences.length),1);
  await click('Cancel');
  await dialog.waitFor({state:'detached'});
  for (const action of ['Cancel','Apply changes']) {
    await open.click();
    await click('Move pose to scene');
    await dialog.getByLabel('Character pose').waitFor();
    assert.equal(await page.evaluate(()=>sceneChat.qwenEditReferences.length),1);
    await click('Undo');
    await dialog.getByRole('tab',{name:'References'}).click();
    await dialog.getByRole('button',{name:'Move pose to scene'}).waitFor();
    await click('Redo');
    await click(action);
    await dialog.waitFor({state:'detached'});
    const result = await page.evaluate(()=>sceneChat);
    if (action === 'Cancel') {
      assert.equal(result.qwenEditReferences.length,1);
      assert.equal(result.spatialInputs,undefined);
    } else {
      assert.equal(result.qwenEditReferences.length,0);
      assert.equal(result.spatialInputs.$scene.elements[0].pose.people.length,1);
      assert.equal(result.spatialInputs.$scene.sources[0].id,'one');
    }
  }
  await open.click();
  const tab = name => dialog.getByRole('tab',{name,exact:true}).click();
  await tab('Control maps');
  await page.evaluate(()=>{window.allowPose=true;});
  await click('Recent generations');
  await picker.getByLabel('Source chat').selectOption('previous');
  await picker.getByRole('button',{name:'Use results/old.png'}).click();
  await dialog.getByRole('button',{name:'Pose guide · 2'}).waitFor();
  await dialog.getByText('1 pose added. Skipped 2 small or empty detections.').waitFor();
  const guide=dialog.getByLabel('Combined pose guide',{exact:true});
  assert.ok(await guide.isVisible());
  assert.ok(await guide.evaluate(canvas=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    .data.some((v,i)=>i%4!==3 && v>0)),'The guide must paint a visible skeleton');
  const prompt = await page.evaluate(()=>{window.allowPose=false;return window.posePrompt;});
  assert.equal(prompt.ps_structure_guide.inputs.emit_pose,true);
  assert.equal(prompt.ps_structure_guide.inputs.input_mode,'photo');
  assert.equal(JSON.parse(prompt.ps_structure_source.inputs.image_ref).subfolder,'results');
  const minimum=dialog.getByRole('slider',{name:'Minimum pose size'});
  assert.equal(await minimum.inputValue(),'55');
  await minimum.press('Home');
  await dialog.getByRole('button',{name:'Pose guide · 3'}).waitFor();
  await click('Undo');
  assert.equal(await minimum.inputValue(),'55');
  await click('Redo');
  assert.equal(await minimum.inputValue(),'0');
  await minimum.press('End');
  await dialog.getByRole('button',{name:'Pose guide · 2'}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await open.click();
  await dialog.getByText(/Draft recovered/).waitFor();
  assert.equal(await minimum.inputValue(),'100');
  await minimum.press('Home');
  await dialog.getByRole('button',{name:'Pose guide · 3'}).waitFor();
  await click('Undo');
  await click('Undo');
  assert.equal(await minimum.inputValue(),'55');
  assert.equal(await page.evaluate(()=>window.poseCalls),1);
  await tab('References');
  assert.equal(await dialog.getByText('old.png',{exact:true}).count(),0);
  const assist = page.locator('.ps-scene-assist');
  const preview = name => assist.getByRole('button',{name,exact:true}).click();
  await click('Build from photo');
  await preview('Preview');
  await assist.getByText('Add object · Basket').waitFor();
  await preview('Show original');
  assert.equal(await assist.locator('.ps-spatial-box').count(),1);
  await preview('Show proposal');
  assert.equal(await assist.locator('.ps-spatial-box').count(),2);
  await preview('Use changes');
  await assist.waitFor({state:'detached'});
  await click('Describe from photo');
  await preview('Preview');
  await preview('Use changes');
  await assist.waitFor({state:'detached'});
  assert.equal(await dialog.getByLabel('Description',{exact:true}).inputValue(),'Woven basket');
  await click('Undo');
  assert.equal(await dialog.getByLabel('Description',{exact:true}).inputValue(),'Basket');
  await click('Undo');
  const viewport=page.viewportSize();
  await page.setViewportSize({width:390,height:844});
  await click('Scene assist');
  await assist.getByLabel('Scene request').fill('ambiguous');
  await preview('Preview');
  await assist.getByText('Which element?').waitFor();
  assert.equal(await assist.getByRole('button',{name:'Use changes'}).count(),0);
  await assist.getByLabel('Scene request').fill('Add a basket');
  await preview('Preview');
  await assist.getByText('Add object · Basket').waitFor();
  assert.ok(await assist.evaluate(d=>d.scrollWidth<=d.clientWidth && d.querySelector('footer, .ps-spatial-footer').getBoundingClientRect().bottom<=innerHeight));
  await preview('Cancel');
  await assist.waitFor({state:'detached'});
  await page.setViewportSize(viewport);
  assert.equal(await dialog.locator('.ps-spatial-box').count(),1);
  assert.equal(await page.evaluate(()=>sceneChat.spatialInputs.$scene.elements.length),1);
  await tab('Scene');
  await click('Add object');
  const prop = dialog.locator('.ps-spatial-box.selected');
  const left = () => prop.evaluate(node=>parseFloat(node.style.left));
  await dialog.getByLabel('Attach to',{exact:true}).selectOption({index:1});
  await dialog.getByLabel('Anchor',{exact:true}).selectOption('4');
  const attached = await left();
  const person=dialog.locator('.ps-spatial-box').first();
  const box=await person.boundingBox();
  await page.mouse.move(box.x+box.width*.5,box.y+box.height*.2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*.5+22,box.y+box.height*.2,{steps:4});
  await page.mouse.up();
  const propLeft=()=>dialog.locator('.ps-spatial-box').last().evaluate(node=>parseFloat(node.style.left));
  assert.ok(await propLeft()>attached,'Dragging a character carries attached props');
  await click('Undo');
  assert.equal(await propLeft(),attached);
  await dialog.locator('.ps-spatial-segment').last().click();
  await click('Edit pose');
  const editor=page.getByRole('dialog',{name:'Edit pose',exact:true});
  await page.evaluate(()=>{
    sceneChat.selectedSource={filename:'finished.png',type:'output',width:768,height:1024};
    sceneController.render();
  });
  await editor.getByRole('button',{name:'Joints',exact:true}).click();
  await editor.getByRole('button',{name:'Move limb'}).click();
  await editor.locator('select[name=jointIndex]').selectOption('4');
  await editor.getByLabel('Pose canvas').press('Shift+ArrowRight');
  await editor.getByRole('button',{name:'Apply pose'}).click();
  await editor.waitFor({state:'detached'});
  await dialog.locator('.ps-spatial-segment').first().click();
  assert.ok(await left()>attached,'The prop follows its wrist');
  await click('Detach');
  await click('Undo');
  assert.equal(await dialog.getByLabel('Anchor',{exact:true}).inputValue(),'4');
  await click('Apply changes');
  await dialog.waitFor({state:'detached'});
  await page.evaluate(()=>{
    const scene=sceneChat.spatialInputs.$scene;
    if(!scene.poseProjects?.[scene.elements.find(e=>e.pose).id]) throw Error('Missing private RealPose project');
    if(sceneChat.spatialInputs.qwen.poseProjects) throw Error('Private project copied to workflow');
    Object.assign(sceneProfile,{id:'edit',kind:'edit',imageNodeId:'source',resultNodeIds:['save']});
    sceneChat.selectedSource={filename:'source.png',type:'input',width:768,height:1024};
    const graph=sceneProfile.snapshot.output;
    graph.source={class_type:'KCPP_ChatImageInput',inputs:{}};
    graph.guide.inputs.source=['source',0];
    Object.assign(graph.out.inputs,{inpaint_image:['guide',2],inpaint_mask:['guide',3]});
    graph.mask={class_type:'PS_EditMask',inputs:{generated:['out',0],source:['source',0],inpaint_mask:['guide',3]}};
    graph.save={class_type:'SaveImage',inputs:{images:['mask',0]}};
    sceneController.render();
  });
  assert.equal(await active.count(),1,'The shared pose is active in Edit');
  await open.click();
  await tab('Control maps');
  await click('Edit background mask');
  const mask=page.getByRole('dialog',{name:'Edit background mask'});
  await mask.getByText(/paint the mask manually/i).waitFor();
  await mask.getByLabel('Background mask canvas').click();
  await page.evaluate(()=>{
    sceneChat.selectedSource={filename:'new-output.png',type:'output',width:640,height:512};
    sceneChat.autoAdvanceGenerationId='complete';
    sceneController.render();
  });
  await mask.getByRole('button',{name:'Apply mask'}).click();
  await mask.waitFor({state:'detached'});
  await dialog.getByText(/Reviewed mask active/).waitFor();
  await click('Apply changes');
  await dialog.getByText(/Choose Keep original/).waitFor();
  assert.equal(await page.evaluate(()=>sceneChat.selectedSource.filename),'new-output.png');
  await dialog.getByLabel('Keep original on Apply').check();
  await click('Apply changes');
  await dialog.waitFor({state:'detached'});
  const store=await page.evaluate(()=>sceneChat.spatialInputs);
  assert.equal(store.edit.sceneMask.image.filename,'mask.png');
  assert.equal(store.edit.sceneMask.sourceImage.filename,'source.png');
  assert.deepEqual(await page.evaluate(()=>[sceneChat.selectedSource.filename,sceneChat.autoAdvanceGenerationId]),['source.png','']);
  assert.equal(store.$scene.sceneMask,undefined);
  await open.click();
  await tab('Control maps');
  await click('Remove mask');
  await dialog.getByLabel('Allow whole-image pose edits without a background mask').check();
  await page.evaluate(()=>{
    sceneChat.selectedSource={filename:'next.png',type:'output',width:768,height:1024};
    sceneController.render();
  });
  await click('Apply changes');
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>sceneChat.selectedSource.filename),'next.png');
  await open.click();
  await tab('Scene');
  await dialog.getByLabel('Use scene',{exact:true}).uncheck();
  await click('Apply changes');
  await page.locator('dialog.ps-spatial-editor').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>sceneChat.spatialInputs.$scene.enabled),false);
  assert.equal(await active.count(),0,'Disabling the scene clears Active in Edit');
  const beforeReset = await page.evaluate(()=>{
    const graph=sceneProfile.snapshot.output;
    graph.ref={class_type:'KCPP_ChatImageReference',inputs:{reference_mode:'grounded_edit'}};
    graph.out.inputs.reference=['ref',0];
    const image={filename:'sample.png',type:'input'};
    sceneChat.editReferenceImage=image;
    sceneChat.workflowReferences={edit:{ref:image},other:{ref:image}};
    sceneChat.sceneEditorDisabled=true;
    sceneController.render();
    return sceneChat;
  });
  await open.click();
  await tab('Scene');
  await click('Zoom in');
  await click('Pan');
  await click('Reset scene');
  assert.equal(await dialog.getByRole('tab',{name:'References'}).getAttribute('aria-selected'),'true');
  assert.equal(await dialog.locator('.ps-reference-remove').isDisabled(),true);
  await tab('Scene');
  assert.equal(await dialog.locator('.ps-spatial-box').count(),0);
  assert.equal(await dialog.getByLabel('Use scene',{exact:true}).isChecked(),true);
  assert.equal(await dialog.getByRole('button',{name:'Select',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await dialog.locator('.ps-spatial-zoom span').innerText(),'100%');
  await click('Undo');
  assert.equal(await dialog.locator('.ps-spatial-box').count(),beforeReset.spatialInputs.$scene.elements.length);
  await click('Redo');
  await click('Cancel');
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(()=>sceneChat),beforeReset);
  await open.click();
  await click('Reset scene');
  await click('Apply changes');
  await dialog.waitFor({state:'detached'});
  const reset = await page.evaluate(()=>sceneChat);
  assert.deepEqual(reset.spatialInputs.$scene,{enabled:true,elements:[],sources:[],poseStrength:1});
  assert.deepEqual(reset.spatialInputs.edit.guides,{});
  assert.equal(reset.spatialInputs.edit.wholeImagePose,undefined);
  assert.equal(reset.sceneEditorDisabled,undefined);
  assert.equal(reset.editReferenceImage,null);
  assert.deepEqual(reset.workflowReferences,{other:beforeReset.workflowReferences.other});
  assert.deepEqual(reset.spatialInputs.qwen,beforeReset.spatialInputs.qwen);
  assert.deepEqual(reset.selectedSource,beforeReset.selectedSource);
  assert.equal(await active.count(),0);
  await open.click();
  await page.evaluate(()=>{sceneProfile.id='different-workflow';sceneController.render();});
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(fixture.errors,[]);
  console.log('Reference transfer, shared scene history, Cancel and Apply passed.');
} finally {await fixture.close();}
