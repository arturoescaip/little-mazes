import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS } from '../../dist/rewards.js';
import {harness,session,fixture,collection,defaultPrefs,saves,prefs,prefsKey,gamesKey,ready,tap,solveKeyboard,captureFailure} from './support.mjs';
let h;
before(async()=>{h=await harness();});after(async()=>{await h?.close();});
const key='portrait:1';

for(const failed of [prefsKey,gamesKey]){
  test('browser partial storage failure: '+failed,{timeout:30000},async()=>{
    const s=await session(h,{saved:{_collection:collection,[key]:fixture()}});
    await captureFailure(s,'write-failure-'+failed,async()=>{
      const {page}=s;
      // Complete all but the last step, then fail only the targeted write.
      const {pathToGoal,keyboardMove}=await import('./support.mjs');
      let snap=(await saves(page))[key];
      const route=pathToGoal(snap);
      for(const cell of route.slice(0,-1)){await keyboardMove(page,snap,cell);snap=(await saves(page))[key];}
      await page.evaluate(failed=>{
        const original=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(key===failed)throw new DOMException('injected write failure','QuotaExceededError');
          return original.call(this,key,value);
        };
      },failed);
      await keyboardMove(page,snap,route.at(-1));
      assert.equal(await page.locator('#win').isVisible(),true,'storage failures do not prevent gameplay');
      assert.equal(await page.locator('#score').textContent(),'124');
      await page.reload();await ready(page,key);
      const won=failed===prefsKey;
      assert.equal((await saves(page))[key].won,won);
      assert.equal(await page.locator('#score').textContent(),won?'124':'123');
      if(!won){await solveKeyboard(page,key);assert.equal(await page.locator('#score').textContent(),'124');}
    });
  });
}

test('fully unlocked collection is usable; cancel and reset scopes preserve their exact contracts',{timeout:45000},async()=>{
  const saved={_collection:{unlocked:CHARACTERS.map(c=>c.id),pending:[],selected:'astronaut',total:63,progress:[]}};
  for(let level=1;level<=5;level++){
    saved['portrait:'+level]=fixture(level);
    saved['landscape:'+level]=fixture(level,true);
  }
  const s=await session(h,{saved,prefs:{...defaultPrefs,score:1234}});
  await captureFailure(s,'full-collection-resets',async()=>{
    const {page}=s;
    await page.evaluate(()=>localStorage.setItem('unrelated','keep'));
    await tap(page,'character-button');
    assert.equal(await page.locator('.character-tile:not(:disabled)').count(),CHARACTERS.length);
    await page.locator('.character-tile').nth(1).tap();
    await page.waitForFunction(()=>document.querySelector('#character-button').getAttribute('aria-expanded')==='false');
    assert.equal((await saves(page))._collection.selected,'fox');
    const before=await saves(page),beforePrefs=await prefs(page);
    await tap(page,'settings-button');
    await tap(page,'reset-progress');await tap(page,'reset-cancel');
    assert.deepEqual(await saves(page),before);
    assert.deepEqual(await prefs(page),beforePrefs);
    await tap(page,'reset-collection');await tap(page,'reset-confirm');
    const after=await saves(page);
    for(const k of Object.keys(before).filter(k=>!k.startsWith('_'))){
      const {gems:oldGems,...old}=before[k],{gems:newGems,...current}=after[k];
      assert.deepEqual(current,old,k+' geometry and movement retained');
      assert.ok(newGems.every(g=>!current.trail.includes(g.cell)));
    }
    assert.equal(after._collection.total,0);
    assert.equal(after._score,1234);
    assert.deepEqual(await prefs(page),beforePrefs);
    await tap(page,'sound-toggle');await tap(page,'animations-toggle');
    await tap(page,'reset-progress');await tap(page,'reset-confirm');
    const reset=await saves(page);
    assert.deepEqual(Object.keys(reset).sort(),['_collection','_score',key].sort());
    assert.equal(reset._score,0);
    assert.deepEqual(await prefs(page),{level:1,score:0,sound:true,animations:true});
    assert.equal(await page.evaluate(()=>localStorage.getItem('unrelated')),'keep');
    await tap(page,'settings-close');
    await page.waitForFunction(()=>document.querySelector('#settings-button').getAttribute('aria-expanded')==='false');
    await solveKeyboard(page,key);
    assert.equal(await page.locator('#confetti').isVisible(),false,'system reduce motion overrides animation preference');
    assert.equal(await page.locator('#win').isVisible(),true,'static win feedback remains');
  });
});
