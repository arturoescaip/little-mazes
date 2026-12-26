// Retained real-browser regression suite. See README; no runtime dependency.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { neighbors, generateMaze, createGame, snapshotGame, moveBy } from '../dist/maze.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { throw new Error('Browser layout checks require Playwright. See README.'); }
const engine = process.env.BROWSER || 'webkit';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const basePath = '/little-mazes/';
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
let networkAvailable=true;
const server = createServer(async (req,res) => {
  if(!networkAvailable){res.writeHead(503,{'Cache-Control':'no-store'});res.end('network unavailable');return;}
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!pathname.startsWith(basePath)) throw new Error('outside repository subpath');
    const relativePath = pathname.slice(basePath.length) || 'index.html';
    const file = resolve(root, relativePath);
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('invalid path');
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type': mime[extname(file)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port + basePath;
const cases = [
  ['phone portrait',430,932,3], ['phone landscape',932,430,3],
  ['mini portrait',744,1133,2], ['mini landscape',1133,744,2],
  ['phone portrait with browser chrome',430,800,3], ['phone landscape with browser chrome',932,340,3],
  ['mini portrait with browser chrome',744,1010,2], ['mini landscape with browser chrome',1133,650,2],
  ['phone landscape with Safari chrome and safe insets',932,320,3,59],
];
const inViewport = (b,w,h) => b && b.x >= -1 && b.y >= -1 && b.x+b.width <= w+1 && b.y+b.height <= h+1;
const overlap = (a,b) => Math.min(a.x+a.width,b.x+b.width) - Math.max(a.x,b.x) > 1 &&
  Math.min(a.y+a.height,b.y+b.height) - Math.max(a.y,b.y) > 1;
const controls = ['gem-progress','character-button','score-badge','settings-button','level-down','level-indicator','level-up','hint-button','restart','new-maze','maze'];
const pathTo = (maze,from,to) => {
  const queue=[from], parents=new Map([[from,null]]);
  for(let i=0;i<queue.length;i++) {
    if(queue[i]===to) break;
    for(const n of neighbors(maze,queue[i])) if(!parents.has(n)) { parents.set(n,queue[i]); queue.push(n); }
  }
  const path=[];
  while(to!==from) { path.unshift(to); to=parents.get(to); }
  return path;
};
let browser;
try {
  browser = await playwright[engine].launch(process.env.BROWSER_PATH ? {executablePath:process.env.BROWSER_PATH} : {});
  for (const [name,width,height,scale,inset] of process.env.ROTATION_ONLY ? [] : cases) {
    const context = await browser.newContext({viewport:{width,height},deviceScaleFactor:scale,isMobile:true,hasTouch:true});
    const page = await context.newPage();
    try {
      const errors=[]; page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript((safeInset) => {
        if (safeInset) document.addEventListener('DOMContentLoaded', () => {
          document.body.style.setProperty('--pad-left',safeInset+'px');
          document.body.style.setProperty('--pad-right',safeInset+'px');
          document.body.style.setProperty('--pad-bottom','21px');
        }, {once:true});
        if (!localStorage.getItem('little-mazes.games.v1')) {
          localStorage.setItem('little-mazes.games.v1',JSON.stringify({_collection:{
            unlocked:['explorer','fox','dog','cat'],selected:'fox',total:7,progress:['pink','ruby','gold','emerald'],
          }}));
          localStorage.setItem('little-mazes.preferences.v1',JSON.stringify({level:1,score:123,sound:false,animations:false}));
        }
      },inset);
      await page.goto(url);
      await page.waitForFunction(() => document.querySelector('#maze').style.aspectRatio && navigator.serviceWorker.controller);
      if (inset) await page.locator('#new-maze').tap();
      const save = () => page.evaluate(() => JSON.parse(localStorage.getItem('little-mazes.games.v1')));
      const boxes = Object.fromEntries(await Promise.all(controls.map(async id => [id,await page.locator('#'+id).boundingBox()])));
      for (const [id,b] of Object.entries(boxes)) assert.ok(inViewport(b,width,height),name+' '+id+' in bounds');
      for(let i=0;i<controls.length;i++) for(let j=i+1;j<controls.length;j++) {
        assert.ok(!overlap(boxes[controls[i]],boxes[controls[j]]),name+' overlap: '+controls[i]+' / '+controls[j]);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth+1 && document.documentElement.scrollHeight<=innerHeight+1),name+' no page scrolling');
      const horizontal=width>height, key=(horizontal?'landscape:':'portrait:')+'1';
      const snap=(await save())[key], ratio=snap.maze.cols/snap.maze.rows;
      assert.ok(Math.abs(boxes.maze.width-boxes.maze.height*ratio)<3,name+' square cells');
      if (horizontal && (width>=1024 && height>=600 || width>=756 && height<600)) {
        assert.ok(Math.abs((boxes['gem-progress'].y+boxes['gem-progress'].height/2)-(boxes['hint-button'].y+boxes['hint-button'].height/2))<5,name+' landscape single row');
        assert.ok(boxes['hint-button'].width>=90,name+' wide hint touch target');
      } else if(horizontal) {
        assert.ok(boxes['gem-progress'].y >= boxes['hint-button'].y+boxes['hint-button'].height-1,name+' unchanged phone rows');
      } else assert.ok(boxes['hint-button'].y>=boxes.maze.y+boxes.maze.height-1,name+' hint below board');

      const boardArea = await page.locator('#board-area').boundingBox();
      if (horizontal) {
        assert.ok(boxes.maze.width >= boardArea.width*.91,name+' fresh maze fills the safe width');
      }
      await page.locator('#character-button').tap();
      assert.ok(inViewport(await page.locator('#characters-dialog').boundingBox(),width,height),name+' picker fits');
      await page.locator('#characters-close').tap();

      await page.locator('#settings-button').tap();
      assert.ok(inViewport(await page.locator('#settings-dialog').boundingBox(),width,height),name+' settings fits');
      const before=await save();
      await page.locator('#reset-collection').tap();
      assert.equal(await page.locator('#reset-confirmation').isVisible(),true);
      await page.locator('#reset-cancel').tap();
      assert.deepEqual(await save(),before,name+' cancel retains progress');
      await page.locator('#settings-close').tap();
      // Closing a native dialog queues its close handler, which restores
      // focus to the gear. Wait until that handler completes before typing.
      await page.waitForFunction(() => document.querySelector('#settings-button').getAttribute('aria-expanded') === 'false');
      await page.locator('#maze').focus();

      // Solve a maze using keyboard input so both the normal and unlock
      // celebrations are checked at their rendered viewport size.
      let current=snap.player;
      for(const cell of pathTo(snap.maze,current,snap.maze.goal)) {
        const delta=cell-current;
        await page.locator('#maze').press(delta===1?'ArrowRight':delta===-1?'ArrowLeft':delta===snap.maze.cols?'ArrowDown':'ArrowUp');
        assert.equal((await save())[key].player,cell,name+' keyboard reaches expected cell');
        current=cell;
      }
      assert.ok(inViewport(await page.locator('.win-card').boundingBox(),width,height),name+' win card fits');
      assert.equal(await page.locator('#unlock-art').isVisible(),true,name+' unlock reveal fits');
      await page.locator('#next').tap();
      await page.locator('#settings-button').tap();
      const preCollection=await save();
      await page.locator('#reset-collection').tap();
      await page.locator('#reset-confirm').tap();
      const afterCollection=await save();
      for(const k of Object.keys(preCollection).filter(k=>!k.startsWith('_'))) {
        const {gems:oldGems,...oldMaze}=preCollection[k];
        const {gems:newGems,...newMaze}=afterCollection[k];
        assert.deepEqual(oldMaze,newMaze,name+' collection reset keeps geometry and movement');
      }
      assert.equal(afterCollection._collection.total,0);
      await page.locator('#reset-progress').tap();
      await page.locator('#reset-confirm').tap();
      const after=await save();
      assert.equal(after._collection.total,0);
      assert.deepEqual(after._collection.unlocked,['explorer','fox','dog']);
      assert.deepEqual(Object.keys(after).sort(),['_collection','_score',key].sort());
      await page.locator('#settings-close').tap();
      // Keep the service-worker navigation path active in WebKit; forbid
      // all origin responses rather than relying on its offline emulation.
      networkAvailable=false;
      if(engine==='chromium')await context.setOffline(true);
      await page.reload();
      assert.equal((await save())._collection.total,0,name+' reset survives offline reload');
      assert.deepEqual(errors,[],name+' no script errors');
      console.log('PASS '+name);
    } catch(error) {
      await mkdir('test-results/'+engine,{recursive:true});
      await page.screenshot({path:'test-results/'+engine+'/legacy-'+name.replaceAll(' ','-')+'.png'}).catch(()=>{});
      throw error;
    } finally { networkAvailable=true; await context.close(); }
  }

  // Real resize/rotation regression at the hardest level, including an
  // existing narrow saved board from an earlier app version.
  const context = await browser.newContext({viewport:{width:430,height:932},deviceScaleFactor:3,isMobile:true,hasTouch:true});
  const page = await context.newPage();
  try {
    const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(() => {
      if (!localStorage.getItem('little-mazes.preferences.v1')) {
        localStorage.setItem('little-mazes.preferences.v1',JSON.stringify({level:5,score:15,sound:false,animations:false}));
        localStorage.setItem('little-mazes.games.v1',JSON.stringify({_collection:{unlocked:['explorer','fox','dog','cat'],selected:'fox',total:7,progress:['pink','ruby','gold','emerald']}}));
      }
      document.addEventListener('DOMContentLoaded', () => {
        const style=document.createElement('style');
        style.textContent='@media (orientation:landscape) { body { --pad-left:59px; --pad-right:59px; --pad-bottom:21px; } }';
        document.head.append(style);
      }, {once:true});
    });
    const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('little-mazes.games.v1')));
    const rotate=async (width,height,key)=>{
      await page.setViewportSize({width,height});
      await page.waitForFunction(key=>{
        const saved=JSON.parse(localStorage.getItem('little-mazes.games.v1'));
        const board=document.querySelector('#maze');
        const maze=saved[key]?.maze;
        return maze && parseFloat(board.style.aspectRatio)===maze.cols/maze.rows && !document.querySelector('.app').inert;
      },key);
    };
    const wideBoard=async ()=>{
      const snapshot=(await save())['landscape:5'];
      const canvas=await page.locator('#maze').boundingBox(), area=await page.locator('#board-area').boundingBox();
      assert.ok(snapshot.maze.cols>40,'short landscape can exceed old limit');
      assert.ok(canvas.width/area.width>=.94,'hard maze uses at least 94% of safe content width');
      assert.ok(Math.abs(canvas.width-canvas.height*snapshot.maze.cols/snapshot.maze.rows)<3,'hard maze retains square cells');
      const boxes=Object.fromEntries(await Promise.all(controls.map(async id=>[id,await page.locator('#'+id).boundingBox()])));
      assert.ok(boxes['hint-button'].width>=100,'hint stays wide');
      for(const [id,b] of Object.entries(boxes)) assert.ok(inViewport(b,932,320),id+' remains visible after rotation');
      for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++)assert.ok(!overlap(boxes[controls[i]],boxes[controls[j]]),controls[i]+' / '+controls[j]+' do not overlap');
      return snapshot;
    };
    await page.goto(url);
    await page.waitForFunction(()=>document.querySelector('#maze').style.aspectRatio);
    const portrait=(await save())['portrait:5'];
    await rotate(932,320,'landscape:5');
    const landscape=await wideBoard();
    await rotate(430,932,'portrait:5');
    assert.deepEqual((await save())['portrait:5'],portrait,'rotation preserves portrait progress');
    await rotate(932,320,'landscape:5');
    assert.deepEqual((await save())['landscape:5'],landscape,'rotation preserves wide landscape progress');
    // Reproduce the earlier narrow maze, with actual movement so that
    // automatic replacement would erase progress.
    const old=createGame(generateMaze(20,16,'hard'));
    const neighbor=neighbors(old.maze,old.player)[0];
    const delta=neighbor-old.player;
    moveBy(old,delta===1?1:delta===-1?-1:0,delta===20?1:delta===-20?-1:0);
    const oldSnapshot={...snapshotGame(old),gems:[]};
    await page.addInitScript(snapshot=>{
      const saved=JSON.parse(localStorage.getItem('little-mazes.games.v1'));
      saved['landscape:5']=snapshot;
      localStorage.setItem('little-mazes.games.v1',JSON.stringify(saved));
    },oldSnapshot);
    await page.reload();
    await page.waitForFunction(()=>parseFloat(document.querySelector('#maze').style.aspectRatio)===1.25);
    assert.deepEqual((await save())['landscape:5'],oldSnapshot,'old saved geometry and movement are preserved');
    const beforeShuffle=await save();
    await page.locator('#new-maze').tap();
    await wideBoard();
    const after=await save();
    assert.deepEqual(after['portrait:5'],portrait,'shuffle only replaces active maze');
    assert.deepEqual(after._collection,beforeShuffle._collection);
    assert.equal(await page.locator('#score').textContent(),'15');
    assert.deepEqual(errors,[]);
    if(process.env.ROTATION_SCREENSHOT) await page.screenshot({path:process.env.ROTATION_SCREENSHOT});
    console.log('PASS rotation, legacy landscape save, square cells, and wide shuffle');
  } catch(error) {
    await mkdir('test-results/'+engine,{recursive:true});
    await page.screenshot({path:'test-results/'+engine+'/legacy-rotation.png'}).catch(()=>{});
    throw error;
  } finally { await context.close(); }
} finally {
  await browser?.close();
  await new Promise(r => server.close(r));
}
