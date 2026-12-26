import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { createGame, generateMaze, snapshotGame, neighbors, LEVELS } from '../../dist/maze.js';
import { hintRoute } from '../../dist/hints.js';

export const engine = process.env.BROWSER || 'chromium';
export const prefsKey = 'little-mazes.preferences.v1';
export const gamesKey = 'little-mazes.games.v1';
export const defaultPrefs = { level:1, score:123, sound:false, animations:false };
export const collection = { unlocked:['explorer','fox','dog'], selected:'explorer', total:2, progress:['pink','ruby'] };
export const seeded = (seed=137) => () => ((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/2**32;
export const pathToGoal = snap => hintRoute({...snap.maze,walls:Uint8Array.from(snap.maze.walls)},snap.player,snap.maze.walls.length).slice(1);
export function fixture(level=1, horizontal=false, cols) {
  const {size,difficulty}=LEVELS[level-1];
  const game=createGame(generateMaze(cols ?? (horizontal?size*2:size),size,difficulty,seeded(137+level)));
  const route=hintRoute(game.maze,game.player,game.maze.walls.length).slice(1,-1);
  const gems=route.slice(0,Math.min(3,route.length)).map((cell,i)=>({cell,color:['pink','ruby','emerald'][i]}));
  return {...snapshotGame(game),gems};
}
export const mazeKey = (vp, level) => (vp.width>vp.height && vp.width>=520?'landscape:':'portrait:')+level;
export const viewports = [
  ['phone-portrait',430,932,3], ['phone-landscape',932,430,3],
  ['mini-portrait',744,1133,2], ['mini-landscape',1133,744,2],
  ['phone-portrait-chrome',430,800,3], ['phone-landscape-chrome',932,340,3],
  ['mini-portrait-chrome',744,1010,2], ['mini-landscape-chrome',1133,650,2],
  ['phone-landscape-insets',932,320,3,{left:59,right:44,bottom:21,top:5}],
  ['small-phone',360,640,2], ['portrait-short',430,560,2],
];
const root=fileURLToPath(new URL('../../dist/',import.meta.url));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};

// Serve the actual deploy artifact at a repository subpath. A test can
// temporarily override resources to simulate a release or failed install.
export async function harness() {
  const overrides=new Map(), requests=[];
  let networkAvailable=true;
  const server=createServer(async (req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    requests.push(path);
    if(!networkAvailable){res.writeHead(503,{'Cache-Control':'no-store'});res.end('network unavailable');return;}
    if(path==='/little-mazes/network-probe'){res.writeHead(200,{'Cache-Control':'no-store'});res.end('online');return;}
    try {
      if(!path.startsWith('/little-mazes/')) throw Error('outside scope');
      const relative=path.slice('/little-mazes/'.length)||'index.html';
      const file=resolve(root,relative);
      if(!file.startsWith(root.endsWith(sep)?root:root+sep)) throw Error('invalid path');
      const override=overrides.get(relative);
      if(override===null) {res.writeHead(503);res.end('simulated unavailable asset');return;}
      const data=override??await readFile(file);
      res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
      res.end(data);
    } catch {res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    browser=await ({chromium,webkit}[engine]).launch(process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{});
  } catch(e) {await new Promise(r=>server.close(r));throw e;}
  const url='http://127.0.0.1:'+server.address().port+'/little-mazes/';
  return {browser,url,overrides,requests,setNetworkAvailable(value){networkAvailable=value;},async close(){await browser.close();await new Promise(r=>server.close(r));}};
}
export async function session(h, {viewport={width:430,height:932},scale=3,prefs=defaultPrefs,saved={_collection:collection},insets,seed=137}={}) {
  const context=await h.browser.newContext({viewport,deviceScaleFactor:scale,isMobile:true,hasTouch:true,reducedMotion:'reduce',locale:'en-US'});
  const errors=[], external=[];
  const watch=page=>{
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>{if(!req.url().startsWith(h.url)&&!req.url().startsWith('data:')&&!req.url().startsWith('blob:'))external.push(req.url());});
  };
  context.on('page',watch);
  await context.addInitScript(({prefs,saved,prefsKey,gamesKey,insets,seed})=>{
    if(!location.pathname.startsWith('/little-mazes/'))return;
    Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/2**32;
    if(!localStorage.getItem(prefsKey))localStorage.setItem(prefsKey,JSON.stringify(prefs));
    if(!localStorage.getItem(gamesKey))localStorage.setItem(gamesKey,JSON.stringify(saved));
    if(insets)document.addEventListener('DOMContentLoaded',()=>{
      const style=document.createElement('style');
      style.textContent='@media (orientation: landscape) { body { --pad-left:'+insets.left+'px; --pad-right:'+insets.right+'px; --pad-bottom:'+insets.bottom+'px; --pad-top:'+insets.top+'px; } }';
      document.head.append(style);
    },{once:true});
  },{prefs,saved,prefsKey,gamesKey,insets,seed});
  await context.tracing.start({screenshots:true,snapshots:true});
  const page=await context.newPage();
  try {
    await page.goto(h.url);
    await ready(page,mazeKey(viewport,prefs.level));
  } catch(error) {
    const folder=resolve('test-results',engine);
    await mkdir(folder,{recursive:true});
    await page.screenshot({path:resolve(folder,'startup-'+viewport.width+'x'+viewport.height+'-level-'+prefs.level+'.png')}).catch(()=>{});
    await context.tracing.stop({path:resolve(folder,'startup-'+viewport.width+'x'+viewport.height+'-level-'+prefs.level+'.zip')}).catch(()=>{});
    await context.close();
    throw error;
  }
  return {page,context,errors,external};
}
export const saves=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),gamesKey);
export const prefs=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),prefsKey);
export const ready=async(page,key)=>{
  await page.waitForFunction(({key,gamesKey})=>{
    const snap=JSON.parse(localStorage.getItem(gamesKey)||'{}')[key];
    const canvas=document.querySelector('#maze');
    return snap && canvas && !document.querySelector('.app').inert &&
      Math.abs(parseFloat(canvas.style.aspectRatio)-snap.maze.cols/snap.maze.rows)<.00001 &&
      canvas.width>0 && canvas.height>0;
  },{key,gamesKey});
  // ResizeObserver and rotation can settle on the next paint.
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
};
export const offlineReady=page=>page.waitForFunction(()=>navigator.serviceWorker.controller && document.querySelector('#connection').classList.contains('ready'));
// WebKit's headless network emulation can abort navigation before service
// workers see the request. Deny all server assets instead (also bypass the
// HTTP cache via no-store). Chromium additionally exercises setOffline().
export async function setOffline(h,s,offline){
  if(offline){
    assert.equal(await s.page.evaluate(async()=> (await fetch('./network-probe?'+Date.now(),{cache:'no-store'})).ok),true,'uncached network access works before disconnect');
  }
  h.setNetworkAvailable(!offline);
  if(engine==='chromium') await s.context.setOffline(offline);
  if(offline){
    const reachable=await s.page.evaluate(async()=>{
      try{return (await fetch('./network-probe?'+Date.now(),{cache:'no-store'})).ok;}
      catch{return false;}
    });
    assert.equal(reachable,false,'uncached network access is unavailable');
  }
}

export async function rotate(page,viewport,level) {
  await page.setViewportSize(viewport);
  await ready(page,mazeKey(viewport,level));
}
export const tap=(page,id)=>page.locator('#'+id).tap();
export async function keyboardMove(page,snap,cell) {
  const d=cell-snap.player;
  await page.locator('#maze').focus();
  await page.keyboard.press(d===1?'ArrowRight':d===-1?'ArrowLeft':d===snap.maze.cols?'ArrowDown':'ArrowUp');
}
export async function solveKeyboard(page,key) {
  let snap=(await saves(page))[key];
  for(const cell of pathToGoal(snap)){
    await keyboardMove(page,snap,cell);
    snap=(await saves(page))[key];
    assert.equal(snap.player,cell,'keyboard reaches legal neighbor');
  }
  assert.equal(snap.won,true);
  return snap;
}
// Locate the actual painted exterior walls, independently of the renderer's
// margin and device-pixel-ratio calculations. Also detects a blank canvas.
export async function paintedBounds(page){
  const bounds=await page.locator('#maze').evaluate(canvas=>{
    const {width,height}=canvas,r=canvas.getBoundingClientRect();
    const data=canvas.getContext('2d').getImageData(0,0,width,height).data;
    let l=width,t=height,rr=-1,b=-1,count=0;
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4;
      if(Math.abs(data[i]-53)<6&&Math.abs(data[i+1]-89)<6&&Math.abs(data[i+2]-78)<6&&data[i+3]>220){
        l=Math.min(l,x);rr=Math.max(rr,x);t=Math.min(t,y);b=Math.max(b,y);count++;
      }
    }
    return {x:r.x+l*r.width/width,y:r.y+t*r.height/height,width:(rr-l+1)*r.width/width,height:(b-t+1)*r.height/height,count};
  });
  assert.ok(bounds.count>100&&bounds.width>0&&bounds.height>0,'maze walls are actually painted');
  return bounds;
}
export async function point(page,snap,cell=snap.player,xOffset=0,yOffset=0) {
  const b=await paintedBounds(page);
  const {cols,rows}=snap.maze;
  return {x:b.x+(cell%cols+.5+xOffset)*b.width/cols,y:b.y+(Math.floor(cell/cols)+.5+yOffset)*b.height/rows};
}
export async function center(page,id){
  const b=await page.locator('#'+id).boundingBox();
  return {x:b.x+b.width/2,y:b.y+b.height/2};
}
export const held=page=>page.locator('.app').evaluate(el=>el.classList.contains('is-dragging'));
export async function assertHeld(page,value){
  await page.waitForFunction(value=>document.querySelector('.app').classList.contains('is-dragging')===value,value);
}
export const neighborCells=snap=>neighbors({...snap.maze,walls:Uint8Array.from(snap.maze.walls)},snap.player);
export const touch=async(s)=> {
  const cdp=await s.context.newCDPSession(s.page);
  return async(type,points=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({...p,id:p.id??i+1,radiusX:2,radiusY:2,force:1}))});
};
export async function captureFailure(s,name,fn) {
  try {
    await fn();
    assert.deepEqual(s.errors,[],'no uncaught browser exceptions');
    assert.deepEqual(s.external,[],'no external runtime requests');
    await s.context.tracing.stop();
  } catch(error) {
    const folder=resolve('test-results',engine);
    await mkdir(folder,{recursive:true});
    await s.page.screenshot({path:resolve(folder,name+'.png')}).catch(()=>{});
    await s.context.tracing.stop({path:resolve(folder,name+'.zip')}).catch(()=>{});
    throw error;
  } finally {await s.context.close();}
}
