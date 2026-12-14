import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import {startFixture,root} from './fixture.mjs';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
const fixture=await startFixture({contextOptions:{hasTouch:true}});
try{
 const page=await fixture.newPage();
 await mkdir(resolve(root,'test-results/browser'),{recursive:true});
 const composer=page.locator('.promptstudio-compose'),options=page.locator('.promptstudio-compose-options');
 for(const [width,height] of [[1194,834],[1366,1024],[1600,1000],[1024,768],[844,390]]){
   await page.setViewportSize({width,height});
   await page.waitForFunction(()=>document.querySelector('#promptstudio-prompt-studio').hasAttribute('data-compact-composer'));
   await page.locator('#promptstudio-revision').fill('Keep this draft');
   // Resize and textarea autosizing settle on animation frames. Observe stable
   // geometry before comparing separate bounding-box reads across those frames.
   await page.evaluate(async()=>{
     await document.fonts.ready;
     let previous='',stable=0;
     while(stable<2){
       await new Promise(requestAnimationFrame);
       const current=JSON.stringify(['.promptstudio-compose','#promptstudio-revision','#promptstudio-send']
         .map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));
       stable=current===previous?stable+1:0;previous=current;
     }
   });
   const size=await composer.boundingBox();
   assert.ok(size.height<=80,`Landscape composer at ${width}x${height}: ${size.height}px`);
   const input=await page.locator('#promptstudio-revision').boundingBox(),send=await page.locator('#promptstudio-send').boundingBox();
   assert.ok(Math.abs(input.y-send.y)<3,'Input and Send share one row');
   await options.locator('summary').click();
   assert.ok(Math.abs((await composer.boundingBox()).height-size.height)<3,'More must float above the composer');
   const menu=await options.boundingBox();
   assert.ok(menu.x>=size.x && menu.x+menu.width<=size.x+size.width && menu.y>=0 && menu.y+menu.height<=size.y,
     'More stays above the input and within the conversation column');
   assert.ok(await options.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'More must fit its labels without horizontal scrolling');
   const extras=await options.locator('.promptstudio-compose-extras button').evaluateAll(buttons=>
     buttons.map(b=>b.getBoundingClientRect()).map(r=>[r.left,r.right]));
   assert.equal(extras.length,3);
   assert.ok(extras.every(([left,right],i)=>left>=menu.x && right<=menu.x+menu.width && (!i||left>=extras[i-1][1])),
     'Undo, Stop and Reroll have separate targets inside More');
   assert.equal(await page.locator('#promptstudio-reroll').isVisible(),true);
   await page.locator('#promptstudio-auto-generate').uncheck();
   await page.keyboard.press('Escape');
   assert.equal(await options.evaluate(n=>n.open),false);
   assert.equal(await page.locator('#promptstudio-auto-generate').isChecked(),false);
   assert.equal(await page.locator('#promptstudio-revision').inputValue(),'Keep this draft');
   if(width===1366){
     await page.screenshot({path:resolve(root,'test-results/browser/compact-composer-landscape.png')});
     await options.locator('summary').click();
     const audit=await new AxeBuilder({page}).include('.promptstudio-compose').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
     assert.deepEqual(audit.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[]);
     const finalize=options.getByRole('button',{name:'Finalize',exact:true});
     assert.equal(await finalize.isVisible(),true);
     assert.equal(await finalize.isDisabled(),true,'An empty chat has no Final to accept');
     await page.keyboard.press('Escape');
     assert.equal(await options.locator('summary').evaluate(n=>n===document.activeElement),true,'Escape returns focus to More');
   }
 }
 await page.locator('#promptstudio-revision').fill('Long draft\nsecond line\nthird line\nfourth line\nfifth line');
 const editingHeight=(await page.locator('#promptstudio-revision').boundingBox()).height;
 assert.ok(editingHeight>44&&editingHeight<=112,'Long drafts expand only within the compact editing limit');
 await options.locator('summary').click();
 assert.equal((await page.locator('#promptstudio-revision').boundingBox()).height,44);
 await page.setViewportSize({width:1024,height:1366});
 await page.waitForFunction(()=>!document.querySelector('#promptstudio-prompt-studio').hasAttribute('data-compact-composer'));
 assert.equal(await page.locator('.promptstudio-actions #promptstudio-reroll').count(),1,'Portrait restores existing controls');
 assert.match(await page.locator('#promptstudio-revision').inputValue(),/fifth line/);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await options.locator('summary').textContent(),'Options');
 assert.equal(await page.locator('#promptstudio-auto-generate').isChecked(),false);
 assert.deepEqual(fixture.errors,[]);
 console.log('Compact landscape composer: <=80px, one input row, upward More, accessible controls, draft/settings retention and rotation passed.');
}finally{await fixture.close();}
