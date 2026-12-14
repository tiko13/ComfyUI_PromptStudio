import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {startFixture, attachVideo, config, root, videoEnabled} from './fixture.mjs';
if (!videoEnabled) process.exit(0);
const fixture=await startFixture();
try {
  await fixture.context.route('**/promptstudio-video/config',route=>route.fulfill({json:{...config,
    camera_types:['Static Shot','Push In','Pull Out','Tracking Shot','Arc Shot','Pan Right']}}));
  await fixture.context.route('**/js/promptstudio_video_studio.js',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:await response.text()+'\nwindow.composerTest={activeProject,renderAll,persistProjects};'});
  });
  const page=await fixture.newPage();
  page.setDefaultTimeout(7500);
  await attachVideo(page);
  await page.locator('#psvstudio-new-project').click();
  const doc=()=>page.evaluate(()=>composerTest.activeProject().document);
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const fill=(name,value)=>page.getByLabel(name,{exact:true}).fill(value);
  await fill('Opening action','A glass bead rolls.');
  assert.match(await page.locator('.psvstudio-shot-nav-card.is-selected small').innerText(),/^1 step ·/);
  await click('Slow push');
  assert.equal((await doc()).shots[0].camera.speed,'slow');
  await click('Look & sound');
  await click('Paper craft');
  await fill('Overall soundscape','Rain taps on the glass.');
  await click('Story');
  await click('+ Dialogue');
  await fill('Speaker','Mara');
  await fill('Language','Slovak');
  await fill('Exact dialogue','Počkaj, počkaj!');
  await click('Details');
  await page.getByLabel(/Visible text/).fill('VSTUP');
  await click('Save shot');
  await page.locator('#psvstudio-add-shot').click();
  await fill('Opening action','A glass door opens.');
  await click('+ Dialogue');
  await page.getByLabel('Cast',{exact:true}).selectOption('S1');
  await fill('Exact dialogue','Už idem.');
  await click('Save shot');
  const authored=await doc();
  assert.match(authored.style,/paper/);
  assert.deepEqual(authored.shots[0].visible_text,['VSTUP']);
  assert.equal(authored.shots[1].steps[1].speaker,'Mara');
  assert.equal(authored.shots[1].steps[1].language,'Slovak');
  assert.equal(authored.shots[0].steps[1].text,'Počkaj, počkaj!');
  await page.evaluate(()=>{
    const p=composerTest.activeProject();
    p.document.references=[
      {id:'tone',kind:'audio',path:'tone.wav',name:'Tone',roles:['exact_audio'],duration_seconds:1},
      {id:'guide',kind:'image',path:'guide.png',roles:['timeline_guide'],guide_frame:10},
      {id:'role',kind:'image',path:'lead.png',name:'Lead',roles:['subject']}];
    composerTest.renderAll();
  });
  await click('<Picture 1>');
  assert.match((await doc()).shots[1].steps[0].text,/<Picture 1>/);
  await click('Open shot editor');
  await click('Mix');
  await click('Place audio');
  await fill('Start in shot (seconds)','0.125');
  await page.keyboard.press('Tab');
  await click('Save shot');
  assert.equal((await doc()).shots[1].audio_clips[0].start,.125);
  await page.route('**/promptstudio-video/document/compile',route=>{
    const d=route.request().postDataJSON().document;
    return route.fulfill({json:{compiled_prompt:'[Shot 2] '+d.shots[1].steps[1].text,advisories:[{message:'Test advisory'}]}});
  });
  await click('Checks');
  assert.equal(await page.getByLabel('Compiled H3 prompt').inputValue(),'[Shot 2] Už idem.');
  await page.getByText('Test advisory').waitFor();
  await page.getByText(/<Picture 1>.*Lead/).waitFor();
  await click('Story');
  await page.screenshot({path:resolve(root,'test-results/browser/video-composer.png')});
  await page.evaluate(()=>composerTest.persistProjects({immediate:true}));
  await page.reload();await page.waitForFunction(()=>window.studioReady);await attachVideo(page);
  assert.equal((await doc()).shots[1].steps[1].text,'Už idem.');
  assert.equal((await doc()).shots[1].audio_clips[0].start,.125);
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(root,'test-results/browser/video-composer-phone.png')});
  await click('Open shot editor');
  await click('Camera');
  assert.ok(await page.locator('dialog[open]').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(fixture.errors,[]);
  console.log('Composer, camera, reference insertion, cast, exact audio, persistence and phone layout passed.');
} finally { await fixture.close(); }
