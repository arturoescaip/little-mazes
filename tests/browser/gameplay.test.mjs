import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {harness,session,engine,fixture,collection,defaultPrefs,saves,prefs,tap,point,center,touch,assertHeld,captureFailure,pathToGoal,paintedBounds,neighborCells,rotate,ready} from './support.mjs';
let h;
before(async()=>{h=await harness();});after(async()=>{await h?.close();});
const key='portrait:1';
async function hintActive(page,value){assert.equal(await page.locator('#hint-button').getAttribute('aria-pressed'),String(value));}
async function dragRoute(s,key,nativeTouch){
  const snap=(await saves(s.page))[key],b=await paintedBounds(s.page),{cols,rows}=snap.maze;
  const p=cell=>({x:b.x+(cell%cols+.5)*b.width/cols,y:b.y+(Math.floor(cell/cols)+.5)*b.height/rows});
  const start=p(snap.player);
  const dispatch=nativeTouch?await touch(s):null;
  if(dispatch){await dispatch('touchStart',[start]);}
  else {await s.page.mouse.move(start.x,start.y);await s.page.mouse.down();}
  await assertHeld(s.page,true);
  try {
    for(const cell of pathToGoal(snap)){
      const next=p(cell);
      if(dispatch)await dispatch('touchMove',[next]);else await s.page.mouse.move(next.x,next.y);
    }
  } finally {
    if(dispatch)await dispatch('touchEnd');else await s.page.mouse.up();
  }
  await assertHeld(s.page,false);
  const after=(await saves(s.page))[key];
  assert.equal(after.player,after.maze.goal);
  assert.equal(after.won,true,'continuous drag completes the maze');
  assert.equal(await s.page.locator('#win').isVisible(),true);
}
for(const level of [1,5]){
  test('complete level '+level+' with real browser pointer movement',{timeout:90000},async()=>{
    const vp={width:430,height:932},key='portrait:'+level;
    const s=await session(h,{viewport:vp,prefs:{...defaultPrefs,level},saved:{_collection:collection,[key]:fixture(level)}});
    await captureFailure(s,'continuous-drag-'+level,async()=>{
      await dragRoute(s,key,engine==='chromium');
      assert.equal((await prefs(s.page)).score,124);
      assert.ok((await saves(s.page))._collection.total>collection.total);
      await s.page.reload();await ready(s.page,key);
      assert.equal((await prefs(s.page)).score,124);
      assert.equal(await s.page.locator('#win').isVisible(),true);
      await tap(s.page,'next');await ready(s.page,key);
      assert.equal((await saves(s.page))[key].won,false);
    });
  });
}

test('native touch: off-center grab, wall bump, independent hint and blocked destructive contacts',{skip:engine!=='chromium'?'CDP native multi-contact injection is Chromium-only':false,timeout:30000},async()=>{
  const s=await session(h,{saved:{_collection:collection,[key]:fixture()}});
  await captureFailure(s,'multi-touch',async()=>{
    const {page}=s, dispatch=await touch(s);
    const initial=await saves(page),snap=initial[key];
    const origin=await point(page,snap,snap.player,.43,0);
    const owner={...origin,id:1};
    await dispatch('touchStart',[owner]);
    await assertHeld(page,true);
    // Additional touch starts while explorer is held; release only that
    // contact. CDP emits pointer events in the browser, not DOM mocks.
    const hint={...await center(page,'hint-button'),id:2};
    await dispatch('touchStart',[owner,hint]);
    await dispatch('touchEnd',[hint]);
    await hintActive(page,true);
    await assertHeld(page,true);
    for(const id of ['new-maze','restart','level-up','settings-button','character-button']){
      const other={...await center(page,id),id:2};
      await dispatch('touchStart',[owner,other]);await dispatch('touchEnd',[other]);
      assert.equal((await prefs(page)).level,1);
      assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),false);
      assert.equal(await page.locator('#characters-dialog').evaluate(el=>el.open),false);
      await assertHeld(page,true);
    }
    await dispatch('touchEnd');await assertHeld(page,false);
    assert.deepEqual((await saves(page))[key].position,snap.position,'indirect grab without movement does not jump');
    assert.deepEqual((await saves(page))[key].maze,snap.maze,'secondary taps never replace maze');
    assert.equal((await prefs(page)).score,123,'hint has no cost');
    // Direct swipe towards the outside wall; no out-of-maze position.
    const p=await point(page,snap),wall={x:p.x-45,y:p.y};
    await dispatch('touchStart',[p]);await dispatch('touchMove',[wall]);await dispatch('touchEnd');
    const after=(await saves(page))[key];
    assert.equal(after.player,snap.player);
    assert.ok(after.position.x>=.33);
    assert.equal((await prefs(page)).score,123);
  });
});

test('cancelled or interrupted pointer releases, orientation recovery, fresh deliberate input',{timeout:30000},async()=>{
  const s=await session(h,{saved:{_collection:collection,[key]:fixture()}});
  await captureFailure(s,'interruptions',async()=>{
    const {page}=s,snap=(await saves(page))[key],start=await point(page,snap);
    if(engine==='chromium'){
      const dispatch=await touch(s);
      await dispatch('touchStart',[start]);await assertHeld(page,true);
      await dispatch('touchCancel');await assertHeld(page,false);
      await dispatch('touchStart',[start]);await assertHeld(page,true);
      await rotate(page,{width:932,height:430},1);await assertHeld(page,false);
      await dispatch('touchEnd');
    } else {
      // WebKit has no CDP multi-touch injection. Exercise actual pointer
      // capture with mouse and the real DOM cancellation handler.
      await page.mouse.move(start.x,start.y);await page.mouse.down();await assertHeld(page,true);
      await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      await assertHeld(page,false);await page.mouse.up();
      await page.mouse.move(start.x,start.y);await page.mouse.down();await assertHeld(page,true);
      await rotate(page,{width:932,height:430},1);await assertHeld(page,false);await page.mouse.up();
    }
    await rotate(page,{width:430,height:932},1);
    const restored=(await saves(page))[key];
    assert.deepEqual(restored.maze,snap.maze);
    assert.equal(restored.player,snap.player);
    const p=await point(page,restored),next=await point(page,restored,neighborCells(restored)[0]);
    await page.mouse.move(p.x,p.y);await page.mouse.down();
    await assertHeld(page,true);
    await page.mouse.move(next.x,next.y);await page.mouse.up();await assertHeld(page,false);
    assert.equal((await saves(page))[key].player,neighborCells(restored)[0]);
    await tap(page,'hint-button');await hintActive(page,true);
    // A normal hint tap toggles once; a cancelled/outside mouse press does not toggle.
    const button=await center(page,'hint-button');
    await page.mouse.move(button.x,button.y);await page.mouse.down();
    await page.mouse.move(3,3);await page.mouse.up();
    await hintActive(page,true);
    await tap(page,'hint-button');await hintActive(page,false);
    await tap(page,'settings-button');
    assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),true);
    await rotate(page,{width:932,height:340},1);
    assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),true);
    await tap(page,'settings-close');
    await page.waitForFunction(()=>document.querySelector('#settings-button').getAttribute('aria-expanded')==='false');
    assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),false);
  });
});

test('hint activation is optional, keyboard and DOM compatibility clicks cannot bypass held lock',{timeout:30000},async()=>{
  const s=await session(h,{saved:{_collection:collection,[key]:fixture()}});
  await captureFailure(s,'held-lock',async()=>{
    const {page}=s,initial=await saves(page),p=await point(page,initial[key]);
    await tap(page,'hint-button');await hintActive(page,true);
    assert.deepEqual((await saves(page))[key],initial[key]);
    await page.mouse.move(p.x,p.y);await page.mouse.down();await assertHeld(page,true);
    await page.locator('#maze').focus();await page.keyboard.press('ArrowRight');
    // Real DOM dispatch targets the actual controls and capture listeners;
    // this is a compatibility-click fault injection, not a native gesture.
    await page.evaluate(()=>{
      for(const id of ['restart','new-maze','level-up','settings-button','character-button'])
        document.getElementById(id).dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    });
    await page.mouse.up();await assertHeld(page,false);
    assert.deepEqual((await saves(page))[key].maze,initial[key].maze);
    assert.equal((await saves(page))[key].player,initial[key].player);
    assert.equal((await prefs(page)).level,1);
    assert.equal(await page.locator('#settings-dialog').evaluate(el=>el.open),false);
    assert.equal(await page.locator('#characters-dialog').evaluate(el=>el.open),false);
  });
});
