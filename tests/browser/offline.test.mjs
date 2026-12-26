import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {harness,session,fixture,collection,defaultPrefs,saves,prefs,ready,rotate,offlineReady,setOffline,tap,solveKeyboard,keyboardMove,neighborCells,captureFailure,mazeKey} from './support.mjs';
let h;
before(async()=>{h=await harness();});after(async()=>{await h?.close();});
const key='portrait:1';
test('cached app can reopen offline, generate/solve, collect/unlock, rotate, change level and retain settings',{timeout:90000},async()=>{
  const s=await session(h,{saved:{_collection:collection,[key]:fixture()}});
  try {await captureFailure(s,'offline-play',async()=>{
    let {page}=s;
    await offlineReady(page);
    const cached=await page.evaluate(async()=>{
      const registration=await navigator.serviceWorker.ready;
      const keys=await caches.keys(),cache=await caches.open(keys.find(k=>k.startsWith('little-mazes-'+registration.scope)));
      return (await cache.keys()).map(r=>new URL(r.url).pathname.split('/little-mazes/')[1]).sort();
    });
    for(const asset of ['index.html','styles.css','manifest.webmanifest','assets/icon-192.png','assets/icon-512.png','assets/victory.mp3',...(await readdir('dist')).filter(f=>f.endsWith('.js')&&f!=='sw.js')])
      assert.ok(cached.includes(asset),'cached '+asset);
    await page.evaluate(()=>localStorage.setItem('unrelated','keep'));
    await setOffline(h,s,true);
    await page.close();page=await s.context.newPage();s.page=page;
    await page.goto(h.url);await ready(page,key);await offlineReady(page);
    await solveKeyboard(page,key);
    const won=await saves(page);
    assert.equal(won[key].won,true);
    assert.ok(won._collection.total>collection.total);
    assert.ok(won._collection.pending.length>0);
    assert.equal((await prefs(page)).score,124);
    assert.equal(await page.locator('#unlock-art').isVisible(),true);
    await tap(page,'reveal-use');await ready(page,key);
    assert.equal((await saves(page))._collection.selected,won._collection.pending[0]);
    assert.equal((await saves(page))[key].won,false);
    await tap(page,'settings-button');await tap(page,'sound-toggle');await tap(page,'animations-toggle');await tap(page,'settings-close');
    await page.waitForFunction(()=>document.querySelector('#settings-button').getAttribute('aria-expanded')==='false');
    // Audio asset can really be fetched/offline-decoded. Browser playback
    // itself depends on the device's audio output and user gesture.
    const audio=await page.evaluate(async()=>{
      const bytes=await (await fetch('./assets/victory.mp3')).arrayBuffer();
      const size=bytes.byteLength;
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio)return {bytes:size,duration:null};
      const ctx=new Audio();
      try {const decoded=await ctx.decodeAudioData(bytes);return {bytes:size,duration:decoded.duration};}
      finally {await ctx.close();}
    });
    assert.ok(audio.bytes>1000);
    if(audio.duration!==null)assert.ok(audio.duration>0);
    const portrait={width:430,height:932},landscape={width:932,height:340};
    for(let level=1;level<=5;level++){
      for(const vp of [portrait,landscape]){
        await rotate(page,vp,level);
        const k=mazeKey(vp,level);
        await tap(page,'new-maze');await ready(page,k);
        const snap=(await saves(page))[k];
        await keyboardMove(page,snap,neighborCells(snap)[0]);
        assert.notEqual((await saves(page))[k].player,snap.player);
      }
      await rotate(page,portrait,level);
      if(level<5){await tap(page,'level-up');await ready(page,mazeKey(portrait,level+1));}
    }
    const expected=await saves(page),expectedPrefs=await prefs(page);
    assert.equal(Object.keys(expected).filter(k=>!k.startsWith('_')).length,10);
    assert.equal(expectedPrefs.sound,true);assert.equal(expectedPrefs.animations,true);
    await page.reload();await ready(page,'portrait:5');
    assert.deepEqual(await saves(page),expected);
    assert.deepEqual(await prefs(page),expectedPrefs);
    assert.equal(await page.evaluate(()=>localStorage.getItem('unrelated')),'keep');
    await tap(page,'restart');await ready(page,'portrait:5');
    assert.equal((await saves(page))['portrait:5'].player,(await saves(page))['portrait:5'].maze.start);
    assert.deepEqual((await saves(page))['landscape:5'],expected['landscape:5']);
  });} finally {h.setNetworkAvailable(true);}
});

const legacyRoot=new URL('../fixtures/legacy-v0.16/',import.meta.url);
const legacySave=JSON.parse(await readFile(new URL('../fixtures/saves/v0.16.json',import.meta.url),'utf8'));
async function attemptUpdate(page){
  await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    window.__upgradeState='checking';
    registration.addEventListener('updatefound',()=>{
      const candidate=registration.installing||registration.waiting;
      if(candidate){
        window.__upgradeState=candidate.state;
        candidate.addEventListener('statechange',()=>{window.__upgradeState=candidate.state;});
      }
    },{once:true});
    try {await registration.update();} catch(e){window.__upgradeError=String(e);}
  });
}
test('real pre-TypeScript app upgrades on the same origin; failed install keeps playable old release',{timeout:120000},async()=>{
  for(const file of await readdir(legacyRoot))if(!file.endsWith('.md'))h.overrides.set(file,await readFile(new URL(file,legacyRoot)));
  const viewport={width:932,height:430},active='landscape:5';
  let s;
  try{
    s=await session(h,{viewport,prefs:legacySave.preferences,saved:legacySave.progress});
    await captureFailure(s,'release-upgrade',async()=>{
      const {page}=s;
      await offlineReady(page);
      assert.equal(await page.locator('.version-label').textContent(),'v0.16');
      const before=(await saves(page))[active];
      assert.equal(before.maze.cols,20);
      assert.equal(before.player,legacySave.progress[active].player);
      await page.evaluate(async()=>{await caches.open('unrelated-cache');localStorage.setItem('unrelated','keep');});
      const oldKeys=await page.evaluate(()=>caches.keys());
      const oldKey=oldKeys.find(k=>k.endsWith('-v16'));
      assert.ok(oldKey,'old service worker installed');
      const oldPrefs=await prefs(page),oldGames=await saves(page);
      h.overrides.clear();h.overrides.set('game-session.js',null);
      await attemptUpdate(page);
      await page.waitForFunction(()=>window.__upgradeState==='redundant');
      assert.ok((await page.evaluate(()=>caches.keys())).includes(oldKey),'failed new install retains old active cache');
      await setOffline(h,s,true);
      await page.reload();await ready(page,active);
      assert.equal(await page.locator('.version-label').textContent(),'v0.16');
      assert.deepEqual((await saves(page))[active],oldGames[active]);
      h.overrides.clear();
      await setOffline(h,s,false);
      // Retry with complete assets. An update found during reconnection may
      // already be installing; wait for actual new controller/cache cleanup.
      // An offline reload may cause an automatic, failed update. Retry the
      // explicit update until the new cache is installed and the new active
      // controller has claimed this document. Do not navigate mid-install.
      const deadline=Date.now()+30000;
      let installed=false;
      while(Date.now()<deadline){
        installed=await page.evaluate(async oldKey=>{
          const registration=await navigator.serviceWorker.ready;
          const keys=await caches.keys();
          return !keys.includes(oldKey)&&
            keys.some(key=>key.startsWith('little-mazes-'+registration.scope))&&
            navigator.serviceWorker.controller===registration.active&&
            registration.active.state==='activated';
        },oldKey);
        if(installed)break;
        await page.evaluate(async()=>{
          const registration=await navigator.serviceWorker.ready;
          if(!registration.installing&&!registration.waiting)try{await registration.update();}catch{}
        });
        await new Promise(r=>setTimeout(r,200));
      }
      assert.ok(installed,'new cache activated and old app cache removed');
      await page.reload();await ready(page,active);await offlineReady(page);
      assert.notEqual(await page.locator('.version-label').textContent(),'v0.16');
      assert.deepEqual((await saves(page))[active],oldGames[active]);
      assert.equal((await prefs(page)).score,oldPrefs.score);
      assert.equal((await saves(page))._collection.selected,oldGames._collection.selected);
      assert.deepEqual((await saves(page))._collection.progress,oldGames._collection.progress);
      assert.equal(await page.evaluate(()=>localStorage.getItem('unrelated')),'keep');
      assert.ok((await page.evaluate(()=>caches.keys())).includes('unrelated-cache'));
      await setOffline(h,s,true);
      await page.reload();await ready(page,active);await offlineReady(page);
      await tap(page,'new-maze');await ready(page,active);
      assert.notDeepEqual((await saves(page))[active].maze,oldGames[active].maze);
    });
  } finally {h.overrides.clear();h.setNetworkAvailable(true);}
});
