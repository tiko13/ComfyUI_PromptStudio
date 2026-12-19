import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {startFixture,root} from './fixture.mjs';
const fixture=await startFixture();
try{
 const page=await fixture.newPage();
 await page.evaluate(async()=>{
  const {defaultPose}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/generation/pose.js');
  const {openPoseEditor}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/pose-editor.js');
  const style=document.createElement('link');style.rel='stylesheet';style.href='/extensions/ComfyUI_PromptStudio/css/reference-inputs.css';
  const loaded=new Promise((resolve,reject)=>{style.onload=resolve;style.onerror=reject;});document.head.append(style);await loaded;
  const data=defaultPose();window.rotationTest={original:structuredClone(data),saved:null};
  window.rotationTest.open=()=>openPoseEditor({doc:document,data:rotationTest.saved?.data||data,original:data,apply:async result=>{rotationTest.saved={data:result.data,original:result.original};}});
  rotationTest.open();
 });
 const editor=page.getByRole('dialog',{name:'Edit pose',exact:true}),canvas=editor.getByLabel('Pose canvas');
 // ResizeObserver and scrollbar layout run after zoom/viewport changes. Sample
 // the ring coordinates only once its canvas geometry has settled across frames.
 const settledCanvas=()=>canvas.evaluate(async node=>{
  let previous='',stable=0;
  for(let frame=0;frame<60;frame++){
   await new Promise(requestAnimationFrame);
   const {x,y,width,height}=node.getBoundingClientRect(),current=JSON.stringify([x,y,width,height]);
   stable=current===previous?stable+1:0;previous=current;
   if(stable>=3)return {x,y,width,height};
  }
  throw new Error('Pose canvas layout did not settle');
 });
 const button=name=>editor.getByRole('button',{name,exact:true});
 const elbowPosition=async()=>{
  const box=await settledCanvas(),v=await editor.evaluate(d=>d.getPoseView());
  return {x:box.x+v.x+768*.32*v.zoom,y:box.y+v.y+1024*.43*v.zoom};
 };
 await button('Joints').click();await button('Fit canvas (F)').click();
 const elbow=await elbowPosition();
 await page.mouse.click(elbow.x,elbow.y);
 assert.equal(await editor.locator('select[name=jointIndex]').inputValue(),'3');
 assert.ok(await button('Undo (Ctrl+Z)').isDisabled());
 await page.mouse.move(elbow.x+48,elbow.y);await page.mouse.down();
 await page.mouse.move(elbow.x+24,elbow.y-24*Math.sqrt(3),{steps:8});await page.mouse.up();
 await button('Undo (Ctrl+Z)').click();
 assert.ok(await button('Undo (Ctrl+Z)').isDisabled(),'One gesture is one undo step');
 await button('Redo (Ctrl+Shift+Z)').click();
 await mkdir(resolve(root,'test-results/browser'),{recursive:true});
 await editor.screenshot({path:resolve(root,'test-results/browser/pose-rotation.png')});
 await editor.getByRole('button',{name:'Apply pose',exact:true}).click();await editor.waitFor({state:'detached'});
 const state=await page.evaluate(()=>rotationTest);
 const a=state.saved.data.people[0].pose_keypoints_2d,b=state.original.people[0].pose_keypoints_2d;
 assert.deepEqual(a.slice(0,12),b.slice(0,12));assert.deepEqual(a.slice(15),b.slice(15));
 assert.notDeepEqual(a.slice(12,14),b.slice(12,14));
 assert.ok(Math.abs(Math.hypot(a[12]-a[9],a[13]-a[10])-Math.hypot(b[12]-b[9],b[13]-b[10]))<1e-6);
 // The RealPose joint ring stays 48 CSS pixels across view changes.
 await page.evaluate(()=>rotationTest.open());
 await button('Joints').click();
 await editor.locator('select[name=jointIndex]').selectOption('3');
 await page.setViewportSize({width:390,height:900});await button('Fit canvas (F)').click();
 let pivot=await elbowPosition();
 const zoom=await editor.evaluate(d=>d.getPoseView().zoom);
 await page.mouse.move(pivot.x,pivot.y);await page.mouse.wheel(0,-450);
 await page.waitForFunction(z=>document.querySelector('.ps-pose-dialog').getPoseView().zoom>z,zoom);
 pivot=await elbowPosition();
 const view=await settledCanvas();
 await page.keyboard.down('Shift');await page.mouse.move(pivot.x+48,pivot.y);await page.mouse.down();
 await page.mouse.move(pivot.x+48*Math.cos(22*Math.PI/180),pivot.y+48*Math.sin(22*Math.PI/180),{steps:5});
 await editor.locator('#position').filter({hasText:/15°/}).waitFor();
 assert.ok(Math.abs((await canvas.boundingBox()).y-view.y)<1);
 await page.mouse.up();await page.keyboard.up('Shift');
 await editor.locator('select[name=jointIndex]').selectOption('10');
 assert.equal(await editor.locator('select[name=jointIndex]').inputValue(),'10');
 await editor.getByRole('button',{name:'Cancel',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>rotationTest.saved.data),state.saved.data,'Cancel discards rotation draft');
 await editor.waitFor({state:'detached'});
 // Fixed-size reference canvases still allow out-of-frame rotation when opted in.
 await page.setViewportSize({width:1100,height:900});
 await page.evaluate(async()=>{
  const {openPoseEditor}=await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/pose-editor.js');
  const data=structuredClone(rotationTest.original);
  data.canvas_width=512;
  const body=data.people[0].pose_keypoints_2d;
  for(let i=0;i<body.length;i+=3) body[i]-=128;
  window.openNarrow=()=>openPoseEditor({doc:document,data:window.narrow?.data||data,original:data,
    project:window.narrow?.project,apply:r=>{window.narrow=r;}});
  openNarrow();
 });
 const outside=editor.getByRole('checkbox',{name:'Allow rotation outside the frame'});
 const tilt=editor.locator('input[type=number][data-control=roll]');
 assert.equal(await outside.isChecked(),false);
 await tilt.fill('90');await tilt.blur();
 assert.ok(await button('Undo (Ctrl+Z)').isDisabled());
 await outside.check();
 await tilt.fill('90');await tilt.blur();
 assert.ok(await button('Undo (Ctrl+Z)').isEnabled());
 await outside.uncheck();
 await button('Apply pose').click();await editor.waitFor({state:'detached'});
 assert.ok(await page.evaluate(()=>narrow.project.currentPose.people[0].pose_keypoints_2d[0]>512
   && narrow.data.people[0].pose_keypoints_2d[2]===0 && narrow.file.size>0));
 await page.evaluate(()=>{openNarrow();});
 assert.equal(await tilt.inputValue(),'90');
 assert.equal(await outside.isChecked(),false);
 await button('Cancel').click();
 assert.deepEqual(fixture.errors,[]);
 console.log('Joint rings: selection, limb rotation, fixed pivot/length, one-step undo/redo, saved data, zoomed narrow view, snapping and endpoints passed.');
}finally{await fixture.close();}
