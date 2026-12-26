import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import { harness,session,viewports,mazeKey,ready,saves,prefs,tap,rotate,fixture,defaultPrefs,collection,captureFailure,keyboardMove,neighborCells,paintedBounds } from './support.mjs';
let h;
before(async()=>{h=await harness();});after(async()=>{await h?.close();});
const controls=['gem-progress','character-button','score-badge','settings-button','level-down','level-indicator','level-up','hint-button','restart','new-maze','maze'];
const near=(a,b,tol=2,msg='dimensions')=>assert.ok(Math.abs(a-b)<=tol,msg+': '+a+' vs '+b);
const intersects=(a,b)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1 && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
export async function checkGeometry(page,key,viewport,{fresh=true}={}){
  const snap=(await saves(page))[key],{rows,cols}=snap.maze, ratio=cols/rows;
  const geometry=await page.evaluate(ids=>{
    const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    const area=document.querySelector('#board-area'),wrap=document.querySelector('#board-wrap'),canvas=document.querySelector('#maze'),root=document.querySelector('.app');
    const p=getComputedStyle(wrap),b=getComputedStyle(document.body);
    return {boxes:Object.fromEntries(ids.map(id=>[id,rect(document.getElementById(id))])),area:rect(area),wrap:rect(wrap),root:rect(root),
      padX:parseFloat(p.paddingLeft)+parseFloat(p.paddingRight),padY:parseFloat(p.paddingTop)+parseFloat(p.paddingBottom),
      safeW:innerWidth-parseFloat(b.paddingLeft)-parseFloat(b.paddingRight),
      scrollW:document.documentElement.scrollWidth,scrollH:document.documentElement.scrollHeight,dpr:Math.min(devicePixelRatio,3),
      backing:[canvas.width,canvas.height],client:[canvas.clientWidth,canvas.clientHeight],
      overlay:rect(document.querySelector('#explorer-layer'))};
  },controls);
  const {boxes,area,wrap,padX,padY,root,safeW}=geometry,c=boxes.maze;
  // Independently derive the largest fitting rectangle. No calls to layout.ts.
  near(area.width,root.width,2,'board row uses full app width');
  near(root.width,Math.min(safeW,key.startsWith('portrait')?1000:safeW),2,'app uses available safe width');
  const ideal=Math.min(area.width-padX,(area.height-padY)*ratio);
  near(c.width,ideal,2.5,'canvas maximizes available space');
  near(c.width,c.height*ratio,2.5,'square cells');
  near(wrap.x+wrap.width/2,area.x+area.width/2,2,'board horizontally centered');
  near(wrap.y+wrap.height/2,area.y+area.height/2,2,'board vertically centered');
  if(key.startsWith('portrait')) {
    assert.equal(cols,rows);
    assert.ok(boxes['hint-button'].y>=c.y+c.height-1,'portrait hint below maze');
  } else {
    assert.ok(cols>rows);
    if(fresh) assert.ok(c.width>=.91*area.width,'fresh landscape uses safe width');
    if((viewport.height<600&&safeW>=740)||(viewport.width>=1024&&viewport.height>=600)) {
      near(boxes['gem-progress'].y+boxes['gem-progress'].height/2,boxes['hint-button'].y+boxes['hint-button'].height/2,5,'single-row toolbar');
    }
  }
  for(const [id,b] of Object.entries(boxes)){
    assert.ok(b.x>=-1&&b.y>=-1&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,id+' visible within viewport');
  }
  for(let i=0;i<controls.length;i++)for(let j=i+1;j<controls.length;j++)
    assert.ok(!intersects(boxes[controls[i]],boxes[controls[j]]),controls[i]+' overlaps '+controls[j]);
  for(const id of ['character-button','settings-button','level-down','level-up','hint-button','restart','new-maze']){
    assert.ok(boxes[id].width>=43.5&&boxes[id].height>=43.5,id+' touch target at least 44px');
  }
  assert.ok(boxes['hint-button'].width>=90,'wide hint');
  assert.ok(geometry.scrollW<=viewport.width+1&&geometry.scrollH<=viewport.height+1,'no page scrolling');
  near(geometry.backing[0],geometry.client[0]*geometry.dpr,1,'canvas backing width');
  near(geometry.backing[1],geometry.client[1]*geometry.dpr,1,'canvas backing height');
  const painted=await paintedBounds(page);
  const expectedX=painted.x+snap.position.x*painted.width/cols;
  const expectedY=painted.y+snap.position.y*painted.height/rows;
  near(geometry.overlay.x+geometry.overlay.width/2,expectedX,4,'explorer cell alignment x');
  near(geometry.overlay.y+geometry.overlay.height/2,expectedY,4,'explorer cell alignment y');
  near(geometry.overlay.width,geometry.overlay.height,1,'square independent explorer layer');
}

for(const [name,width,height,scale,insets] of viewports){
  for(const level of [1,2,3,4,5]){
    test(name+' level '+level,{timeout:30000},async()=>{
      const viewport={width,height},key=mazeKey(viewport,level);
      const s=await session(h,{viewport,scale,insets,prefs:{...defaultPrefs,level},saved:{_collection:{...collection,unlocked:['explorer','fox','dog','cat'],progress:['pink','ruby','gold','emerald'],total:7}}});
      await captureFailure(s,name+'-level-'+level,async()=>{
        if(insets){await tap(s.page,'new-maze');await ready(s.page,key);}
        await checkGeometry(s.page,key,viewport);
      });
    });
  }
}

test('rotate repeatedly, preserve all ten progress states, resize same orientation, shuffle only active maze',{timeout:90000},async()=>{
  const portrait={width:430,height:932},landscape={width:932,height:340};
  const s=await session(h,{viewport:portrait});
  await captureFailure(s,'rotation-all-states',async()=>{
    const {page}=s;
    for(let level=1;level<=5;level++){
      const pkey=mazeKey(portrait,level),lkey=mazeKey(landscape,level);
      const p=(await saves(page))[pkey];
      await keyboardMove(page,p,neighborCells(p)[0]);
      const pMoved=(await saves(page))[pkey];
      assert.notEqual(pMoved.player,p.player);
      await rotate(page,landscape,level);
      await checkGeometry(page,lkey,landscape);
      const l=(await saves(page))[lkey];
      await keyboardMove(page,l,neighborCells(l)[0]);
      assert.notEqual((await saves(page))[lkey].player,l.player);
      await rotate(page,portrait,level);
      assert.deepEqual((await saves(page))[pkey],pMoved);
      if(level<5){await tap(page,'level-up');await ready(page,mazeKey(portrait,level+1));}
    }
    const all=await saves(page);
    for(let level=5;level>=1;level--){
      await rotate(page,landscape,level);
      assert.deepEqual((await saves(page))[mazeKey(landscape,level)],all[mazeKey(landscape,level)]);
      await rotate(page,portrait,level);
      await checkGeometry(page,mazeKey(portrait,level),portrait);
      assert.deepEqual((await saves(page))[mazeKey(portrait,level)],all[mazeKey(portrait,level)]);
      if(level>1){await tap(page,'level-down');await ready(page,mazeKey(portrait,level-1));}
    }
    await page.setViewportSize({width:430,height:560});
    await ready(page,'portrait:1');
    await checkGeometry(page,'portrait:1',{width:430,height:560});
    await rotate(page,landscape,1);await tap(page,'new-maze');await ready(page,'landscape:1');
    const after=await saves(page);
    assert.notDeepEqual(after['landscape:1'],all['landscape:1']);
    for(const key of Object.keys(all).filter(k=>k!=='landscape:1'))assert.deepEqual(after[key],all[key],key);
    assert.equal((await prefs(page)).level,1);
  });
});

test('legacy narrow landscape save is fitted, never replaced automatically',{timeout:30000},async()=>{
  const vp={width:932,height:320},key='landscape:5',old=fixture(5,true,20);
  const s=await session(h,{viewport:vp,prefs:{...defaultPrefs,level:5},saved:{_collection:collection,[key]:old}});
  await captureFailure(s,'legacy-narrow',async()=>{
    await checkGeometry(s.page,key,vp,{fresh:false});
    assert.deepEqual((await saves(s.page))[key],old);
    await tap(s.page,'new-maze');await ready(s.page,key);
    await checkGeometry(s.page,key,vp);
    assert.ok((await saves(s.page))[key].maze.cols>40);
  });
});
