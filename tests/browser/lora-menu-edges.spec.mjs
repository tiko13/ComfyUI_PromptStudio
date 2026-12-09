import assert from 'node:assert/strict';
import { startFixture } from './fixture.mjs';

const fixture = await startFixture({contextOptions:{isMobile:true, hasTouch:true}});
try {
  const page = await fixture.newPage();
  await page.setViewportSize({width:980,height:540});
  await page.evaluate(async () => {
    const {createSearchableSelect} = await import('/extensions/ComfyUI_PromptStudio/js/prompt-studio/ui/searchable-select.js');
    const items = Array.from({length:180}, (_, i) => ({
      name:`Outer/Inner/file-${i}`, label:`file-${i}`,
    }));
    const {element} = createSearchableSelect({items,label:'Edge test',placeholder:'Add a LoRA',onSelect:name => {window.edgePick=name;}});
    element.id = 'edge-picker';
    element.style.cssText = 'position:fixed;width:210px;z-index:20000';
    document.body.append(element);
  });
  const control = page.locator('#edge-picker');
  const input = control.getByRole('combobox');
  const inner = control.getByRole('group',{name:'Inner',exact:true});
  const setCorner = (x,y) => control.evaluate((el,[x,y]) => {
    for (const side of ['left','right','top','bottom']) el.style[side] = 'auto';
    el.style[x] = '2px';
    el.style[y] = '2px';
  }, [x,y]);
  async function enterFolders() {
    await page.evaluate(() => {window.edgePick=null;});
    await input.click();
    await input.press('ArrowRight');
    await input.press('ArrowRight');
    await inner.waitFor();
  }
  function checkBounds() {
    return page.waitForFunction(() => {
      const {offsetLeft:x,offsetTop:y,width,height} = visualViewport;
      const panels = [...document.querySelectorAll('#edge-picker :popover-open')];
      return panels.length === 3 && panels.every(panel => {
        const r = panel.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left >= x + 7 && r.top >= y + 7
          && r.right <= x + width - 7 && r.bottom <= y + height - 7;
      });
    });
  }
  for (const x of ['left','right']) {
    for (const y of ['top','bottom']) {
      await setCorner(x,y);
      await enterFolders();
      await checkBounds();
      const root = await control.getByRole('tree').boundingBox();
      const outer = await control.getByRole('group',{name:'Outer',exact:true}).boundingBox();
      assert.ok(x === 'right' ? outer.x + outer.width <= root.x + 1 : outer.x >= root.x + root.width - 1);
      // Wrap to the last file in a tall submenu, then hit it with the mouse.
      await input.press('ArrowUp');
      await inner.getByRole('treeitem',{name:'file-179',exact:true}).click();
      assert.equal(await page.evaluate(() => window.edgePick),'Outer/Inner/file-179');
    }
  }

  await setCorner('left','top');
  await enterFolders();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
  await page.waitForFunction(() => visualViewport.scale >= 1.9);
  await checkBounds();
  // Pan the magnified visual viewport while the folder chain stays open.
  await page.evaluate(() => {
    const corner = document.createElement('span');
    corner.style.cssText = 'position:fixed;bottom:2px;right:2px;width:1px;height:1px';
    document.body.append(corner);
    corner.scrollIntoView({block:'end',inline:'end',behavior:'instant'});
  });
  await page.waitForFunction(() => visualViewport.offsetLeft > 0 && visualViewport.offsetTop > 0);
  await checkBounds();
  await input.press('ArrowUp');
  await input.press('Enter');
  assert.equal(await page.evaluate(() => window.edgePick),'Outer/Inner/file-179');
  assert.deepEqual(fixture.errors,[]);
  console.log('LoRA menus stay visible at all four corners and during zoom and pan with two folders open.');
} finally {
  await fixture.close();
}
