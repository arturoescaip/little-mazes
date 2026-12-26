import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { harness,session,engine,defaultPrefs,fixture,collection,captureFailure,tap,saves,point,assertHeld,solveKeyboard,paintedBounds,mazeKey } from './support.mjs';
let h;
before(async()=>{h=await harness();});after(async()=>{await h?.close();});
const baseline=new URL('../fixtures/visual/',import.meta.url);
const updating=process.env.UPDATE_VISUAL==='1';
assert.ok(!updating||(!process.env.CI&&engine==='chromium'),'reference screenshots must be deliberately updated locally in Chromium');

// Full-page screenshot comparisons complement exact geometry and canvas
// assertions. Font/emoji antialiasing can differ between Linux installations;
// tolerate small perceptual differences, not large layout or color changes.
async function compare(page,name){
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  const buffer=await page.screenshot({animations:'disabled',scale:'css',caret:'hide'});
  const target=new URL(name+'.png',baseline);
  if(updating){await writeFile(target,buffer);return;}
  if(engine!=='chromium')return; // WebKit gets independent structural/pixel checks, not unreviewed Chromium goldens.
  const expected=PNG.sync.read(await readFile(target)),actual=PNG.sync.read(buffer);
  assert.equal(actual.width,expected.width,name+' screenshot width');
  assert.equal(actual.height,expected.height,name+' screenshot height');
  const diff=new PNG({width:actual.width,height:actual.height});
  const changed=pixelmatch(expected.data,actual.data,diff.data,actual.width,actual.height,{threshold:.18,includeAA:false});
  const ratio=changed/(actual.width*actual.height);
  if(ratio>.035){
    const folder=resolve('test-results',engine);
    await mkdir(folder,{recursive:true});
    await writeFile(resolve(folder,name+'-actual.png'),buffer);
    await writeFile(resolve(folder,name+'-diff.png'),PNG.sync.write(diff));
    assert.fail(name+' differs from approved reference by '+(ratio*100).toFixed(2)+'% (limit 3.5%)');
  }
}

// Pixel assertions are independent of a particular engine's AA/font rasterizer.
// A blank canvas, invisible explorer, missing gem, or missing goal is not a
// successful visual test just because its DOM rectangle is correct.
async function painted(page,key){
  const snap=(await saves(page))[key];
  await paintedBounds(page);
  const data=await page.evaluate(()=>{
    const board=document.querySelector('#maze'),explorer=document.querySelector('#explorer-layer');
    const pixels=canvas=>canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const visible=el=>{const s=getComputedStyle(el);return s.visibility==='visible'&&Number(s.opacity)>.7&&s.display!=='none';};
    const b=pixels(board),e=pixels(explorer);
    const count=(array,color)=>{let n=0;for(let i=0;i<array.length;i+=4)if(array[i+3]>200&&color.every((v,j)=>Math.abs(v-array[i+j])<12))n++;return n;};
    const colors=[[247,197,76],[239,101,174],[228,67,89],[40,174,115],[53,133,235],[153,90,224],[229,171,25],[238,132,52]];
    let opaque=0;for(let i=3;i<e.length;i+=4)if(e[i]>100)opaque++;
    return {visible:visible(board)&&visible(explorer),goal:count(b,colors[0]),gems:colors.slice(1).map(c=>count(b,c)),opaque};
  });
  assert.ok(data.visible,'board and explorer visible');
  assert.ok(data.opaque>15,'explorer has visible painted pixels');
  if(!snap.won) {
    assert.ok(data.goal>10,'goal is painted');
    if(snap.gems.length)assert.ok(data.gems.some(n=>n>3),'gems are painted');
  }
}
const scenes=[
  ['phone-portrait',430,932,1],['phone-landscape',932,430,1],
  ['mini-portrait',744,1133,1],['mini-landscape',1133,744,1],
  ['phone-hard',430,932,5],['mini-hard-landscape',1133,744,5],
];
for(const [name,width,height,level] of scenes){
  test('visual '+name,{timeout:30000},async()=>{
    const vp={width,height},key=mazeKey(vp,level);
    const s=await session(h,{viewport:vp,scale:1,prefs:{...defaultPrefs,level}});
    await captureFailure(s,'visual-'+name,async()=>{
      await painted(s.page,key);
      await compare(s.page,name);
    });
  });
}
test('visual hint, held explorer, collection picker, settings, and unlock victory',{timeout:60000},async()=>{
  const key='portrait:1';
  const s=await session(h,{scale:1,prefs:defaultPrefs,saved:{_collection:collection,[key]:fixture()}});
  await captureFailure(s,'visual-states',async()=>{
    const {page}=s;
    await tap(page,'hint-button');assert.equal(await page.locator('#hint-button').getAttribute('aria-pressed'),'true');
    await painted(page,key);await compare(page,'active-hint');
    const p=await point(page,(await saves(page))[key]);
    await page.mouse.move(p.x,p.y);await page.mouse.down();await assertHeld(page,true);
    await painted(page,key);await compare(page,'held-explorer');
    await page.mouse.up();await assertHeld(page,false);
    await tap(page,'character-button');
    assert.equal(await page.locator('#characters-dialog').evaluate(el=>el.open),true);
    assert.equal(await page.locator('.character-tile:not(:disabled)').count(),3);
    await compare(page,'character-picker');
    await tap(page,'characters-close');
    await page.waitForFunction(()=>document.querySelector('#character-button').getAttribute('aria-expanded')==='false');
    await tap(page,'settings-button');assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),true);
    await compare(page,'settings');
    await tap(page,'reset-collection');assert.equal(await page.locator('#reset-confirmation').isVisible(),true);
    await compare(page,'reset-confirmation');
    await tap(page,'reset-cancel');await tap(page,'settings-close');
    await page.waitForFunction(()=>document.querySelector('#settings-button').getAttribute('aria-expanded')==='false');
    await solveKeyboard(page,key);
    assert.equal(await page.locator('#unlock-art').isVisible(),true);
    await compare(page,'unlock-victory');
  });
});
test('normal victory reference without pending unlock',{timeout:30000},async()=>{
  const key='portrait:1',snap=fixture();snap.gems=[];
  const s=await session(h,{scale:1,saved:{_collection:collection,[key]:snap}});
  await captureFailure(s,'visual-normal-victory',async()=>{
    await solveKeyboard(s.page,key);
    assert.equal(await s.page.locator('#unlock-art').isVisible(),false);
    await compare(s.page,'normal-victory');
  });
});
