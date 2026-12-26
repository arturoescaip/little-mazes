// Optional real-browser regression suite. See README; no runtime dependency.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { neighbors } from '../dist/maze.js';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); }
catch { throw new Error('Browser layout checks require Playwright. See README.'); }
const engine = process.env.BROWSER || 'webkit';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const basePath = '/little-mazes/';
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
const server = createServer(async (req,res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!pathname.startsWith(basePath)) throw new Error('outside repository subpath');
    const relativePath = pathname.slice(basePath.length) || 'index.html';
    const file = resolve(root, relativePath);
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw new Error('invalid path');
    const data = await readFile(file);
    res.writeHead(200, {'Content-Type': mime[extname(file)] || 'application/octet-stream'});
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
  for (const [name,width,height,scale] of cases) {
    const context = await browser.newContext({viewport:{width,height},deviceScaleFactor:scale,isMobile:true,hasTouch:true});
    try {
      const page = await context.newPage();
      const errors=[]; page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(() => {
        if (!localStorage.getItem('little-mazes.games.v1')) {
          localStorage.setItem('little-mazes.games.v1',JSON.stringify({_collection:{
            unlocked:['explorer','fox','dog','cat'],selected:'fox',total:7,progress:['pink','ruby','gold','emerald'],
          }}));
          localStorage.setItem('little-mazes.preferences.v1',JSON.stringify({level:1,score:123,sound:false,animations:false}));
        }
      });
      await page.goto(url);
      await page.waitForFunction(() => document.querySelector('#maze').style.aspectRatio && navigator.serviceWorker.controller);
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
      if (horizontal && width>=1024 && height>=600) {
        assert.ok(Math.abs((boxes['gem-progress'].y+boxes['gem-progress'].height/2)-(boxes['hint-button'].y+boxes['hint-button'].height/2))<5,name+' tablet single row');
      } else if(horizontal) {
        assert.ok(boxes['gem-progress'].y >= boxes['hint-button'].y+boxes['hint-button'].height-1,name+' unchanged phone rows');
      } else assert.ok(boxes['hint-button'].y>=boxes.maze.y+boxes.maze.height-1,name+' hint below board');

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
      for(const k of Object.keys(preCollection).filter(k=>k!=='_collection')) {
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
      assert.deepEqual(Object.keys(after).sort(),['_collection',key].sort());
      await page.locator('#settings-close').tap();
      await context.setOffline(true);
      await page.reload();
      assert.equal((await save())._collection.total,0,name+' reset survives offline reload');
      assert.deepEqual(errors,[],name+' no script errors');
      console.log('PASS '+name);
    } finally { await context.close(); }
  }
} finally {
  await browser?.close();
  await new Promise(r => server.close(r));
}
