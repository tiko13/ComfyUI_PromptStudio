import assert from 'node:assert/strict';
import {startFixture} from './fixture.mjs';

const fixture=await startFixture();
try {
  const page=await fixture.newPage();
  await page.evaluate(async()=>{
    const {createEditReferenceController}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/edit-reference.js');
    const {sceneGenerationInputs}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/generation/scene-activity.js');
    const host=document.createElement('div');
    host.style.cssText='position:fixed;bottom:15px;right:15px;z-index:999999';
    host.innerHTML='<div id="activity-tile"><input type="file" hidden><button class="promptstudio-edit-reference-choose"><img hidden width="20"><small></small></button><button class="promptstudio-edit-reference-remove">Remove</button></div>';
    document.body.append(host);
    const profile={id:'edit',kind:'edit',promptNodeId:'prompt',imageNodeId:'base',resultNodeIds:['out'],snapshot:{output:{
      guide:{class_type:'PS_StructureInput',inputs:{guide_types:'pose'}},
      ref:{class_type:'PS_ReferenceCollection',inputs:{maximum:3}},
      out:{class_type:'Result',inputs:{references:['ref',0],guide:['guide',0]}},
    }}};
    const chat={id:'chat',qwenEditReferences:[]};
    const controller=createEditReferenceController({
      panel:host,tile:host.firstChild,activeChat:()=>chat,selectedProfile:()=>profile,
      sceneEditor:{save(){}},changed(){},refresh(){},imageUrl:()=>document.createElement('canvas').toDataURL(),
    });
    controller.render();
    window.activityTest={chat,controller,capture:()=>sceneGenerationInputs(chat,profile)};
  });
  const button=page.locator('#activity-tile .promptstudio-edit-reference-choose');
  const tip=page.locator('.ps-scene-tooltip');
  const time=new Date('2026-01-01T00:00:00Z');
  await page.clock.install({time});
  await page.clock.pauseAt(new Date(time.getTime()+1000));
  const leave=()=>page.mouse.move(2,2);
  assert.equal(await button.getAttribute('title'),null);
  await button.hover();
  await page.clock.fastForward(500);
  assert.equal(await tip.count(),0);
  await leave();
  const original=await page.evaluate(()=>{
    const {chat,controller,capture}=activityTest;
    chat.qwenEditReferences=[
      {image:{filename:'jacket.png',type:'input'},role:'clothing',instruction:'Use the jacket'},
      {image:{filename:'pose.png',type:'input'},use:'structure',guide:{type:'pose',strength:.7}},
      {image:{filename:'off.png',type:'input'},use:'structure',guide:{type:'pose',strength:0}},
    ];
    controller.render();
    return capture();
  });
  await button.hover();
  await page.clock.fastForward(299);
  assert.equal(await tip.count(),0);
  await leave();
  await page.clock.fastForward(500);
  assert.equal(await tip.count(),0);
  await button.hover();
  await page.clock.fastForward(300);
  assert.ok(await tip.isVisible());
  assert.deepEqual(await tip.locator('li').allTextContents(),[
    'Reference 1 · Clothing — jacket.png · Use the jacket','Reference 2 · Pose guide 70% — pose.png',
  ]);
  assert.ok(await tip.evaluate(t=>t.getBoundingClientRect().right<=innerWidth && t.getBoundingClientRect().bottom<=innerHeight));
  await button.click({button:'right'});
  assert.equal(await tip.count(),0);
  assert.equal(await button.locator('.ps-scene-disabled').textContent(),'Disabled');
  assert.deepEqual(await page.evaluate(()=>activityTest.capture().qwenReferences),[]);
  await page.clock.fastForward(299);
  assert.equal(await tip.count(),0);
  await page.clock.fastForward(1);
  assert.equal(await tip.locator('strong').innerText(),'Disabled');
  assert.equal(await tip.locator('strong').evaluate(el=>getComputedStyle(el).color),'rgb(255, 133, 133)');
  assert.equal(await tip.locator('li').count(),2);
  await page.keyboard.press('Escape');
  assert.equal(await tip.count(),0);
  await button.click({button:'right'});
  assert.deepEqual(await page.evaluate(()=>activityTest.capture()),original);
  await page.evaluate(()=>{activityTest.chat.qwenEditReferences=[];activityTest.controller.render();});
  await page.clock.fastForward(500);
  assert.equal(await tip.count(),0);
  assert.deepEqual(fixture.errors,[]);
  console.log('Scene editor hover delay, empty state, dismissal, bypass and exact restoration passed.');
} finally {await fixture.close();}
