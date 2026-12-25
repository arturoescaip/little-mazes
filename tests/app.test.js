import test from 'node:test';
import assert from 'node:assert/strict';

test('one-row difficulty controls, continuous touch, independent saved progress, and rectangular landscape', async () => {
  let arcs = [], rects = [];
  const ctx = new Proxy({
    clearRect() { arcs = []; rects = []; },
    arc(x,y,r) { arcs.push({x,y,r}); },
    fillRect(x,y,w,h) { rects.push({x,y,w,h}); },
  }, { get(target,key) { return target[key] ?? (() => {}); } });
  class Element {
    constructor() {
      this.listeners = {}; this.attrs = {}; this.hidden = true;
      this.style = {}; this.children = []; this.disabled = false;
      this.classList = { toggle() {} };
    }
    addEventListener(type,fn) { this.listeners[type]=fn; }
    setAttribute(key,value) { this.attrs[key] = value; }
    fire(type, event={}) { this.listeners[type]?.(event); }
    focus() {}
  }
  const ids = ['maze','score','win','next','restart','new-maze','connection','board-area','board-wrap','level-down','level-up','level-bars','level-number','level-indicator'];
  const elements = Object.fromEntries(ids.map(id=>[id,new Element()]));
  const canvas = elements.maze, area = elements['board-area'], wrap = elements['board-wrap'];
  Object.assign(area, {clientWidth:414,clientHeight:414});
  Object.assign(canvas, {
    width:400,height:400,
    classList: { toggle(name,value){ canvas.dragging=value; } },
    getContext:()=>ctx,
    getBoundingClientRect:()=>({ left:0,top:0,width:canvas.clientWidth,height:canvas.clientHeight }),
    setPointerCapture(){}, hasPointerCapture(){return false;}, releasePointerCapture(){},
  });
  Object.defineProperties(canvas, {
    clientWidth: { get: () => (parseFloat(wrap.style.width) || 414) - (media.matches ? 10 : 14) },
    clientHeight: { get: () => canvas.clientWidth / (Number(canvas.style.aspectRatio) || 1) },
  });
  elements['level-bars'].children = Array.from({length:5},()=>new Element());
  const media = {matches:false, addEventListener(type,fn){this.change=fn;}};
  const storage = new Map([['little-mazes.preferences.v1',JSON.stringify({size:5,difficulty:'easy',score:4})]]);
  const vibration = [], saveKey='little-mazes.games.v1';
  const saved = key => JSON.parse(storage.get(saveKey))[key];
  const mocks = {
    document: { getElementById:id=>elements[id], addEventListener(){}, visibilityState:'visible' },
    window: {
      devicePixelRatio: 1, matchMedia:()=>media, addEventListener(){},
      getComputedStyle:()=>({paddingLeft:'5px',paddingRight:'5px',paddingTop:'5px',paddingBottom:'5px'}),
    },
    localStorage: { getItem:key=>storage.get(key), setItem:(key,value)=>storage.set(key,value) },
    ResizeObserver: class { observe(){} },
    navigator: { vibrate:pattern=>vibration.push(pattern) },
  };
  const previous = Object.fromEntries(Object.keys(mocks).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for (const [key,value] of Object.entries(mocks)) Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  const finger=(x,y,cols,rows)=>{
    const width=canvas.clientWidth,height=canvas.clientHeight;
    const wall=Math.max(1.2,Math.min(5.5,width/cols*.085,height/rows*.085));
    const unit=Math.min((width-wall*1.2)/cols,(height-wall*1.2)/rows);
    const ox=(width-unit*cols)/2,oy=(height-unit*rows)/2;
    return {pointerId:1,pointerType:'touch',button:0,clientX:ox+x*unit,clientY:oy+y*unit,preventDefault(){}};
  };
  try {
    await import('../app.js');
    assert.equal(elements['level-number'].textContent,1);
    assert.equal(elements['level-down'].disabled,true);
    assert.equal(elements.score.textContent,4);
    assert.ok(rects.some(r=>r.w===5 && r.h===5));

    const initial=saved('portrait:1');
    wrap.fire('pointerdown',finger(.5,.5,5,5));
    assert.ok(arcs.some(a=>a.r===.45),'held explorer shows halo immediately');
    assert.equal(canvas.dragging,true);
    assert.deepEqual(vibration,[12]);
    canvas.fire('pointermove',finger(.62,.56,5,5));
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.62)<1e-8 && Math.abs(a.y-.56)<1e-8),'player follows fractional touch position');
    canvas.fire('pointerup',finger(.62,.56,5,5));
    assert.ok(!arcs.some(a=>a.r===.45),'halo disappears on release');
    assert.equal(canvas.dragging,false);
    const progress=saved('portrait:1');
    assert.notDeepEqual(progress.position,initial.position);

    // Changing difficulty preserves the exact maze, position and trail.
    elements['level-up'].fire('click');
    assert.equal(elements['level-number'].textContent,2);
    assert.ok(rects.some(r=>r.w===7 && r.h===7));
    const level2=saved('portrait:2');
    elements['level-down'].fire('click');
    assert.deepEqual(saved('portrait:1'),progress);
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.62)<1e-8 && Math.abs(a.y-.56)<1e-8));
    for(let i=0;i<4;i++)elements['level-up'].fire('click');
    assert.equal(elements['level-number'].textContent,5);
    assert.equal(elements['level-up'].disabled,true);
    assert.ok(rects.some(r=>r.w===16 && r.h===16));
    // On the hardest portrait maze, a grab beyond the neighboring cell
    // still selects the explorer while keeping its position unchanged.
    const hardBefore=saved('portrait:5');
    wrap.fire('pointerdown',finger(1.70,.50,16,16));
    assert.equal(canvas.dragging,true);
    assert.ok(arcs.some(a=>a.r===.27 && a.x===.5 && a.y===.5),'nearby grab does not jump');
    canvas.fire('pointerup',finger(1.70,.50,16,16));
    assert.deepEqual(saved('portrait:5'),hardBefore,'tapping nearby does not move the explorer');
    wrap.fire('pointerdown',finger(1.70,.50,16,16));
    canvas.fire('pointermove',finger(1.82,.56,16,16));
    canvas.fire('pointerup',finger(1.82,.56,16,16));
    const hardAfter=saved('portrait:5');
    assert.ok(Math.abs(hardAfter.position.x-.62)<1e-8 && Math.abs(hardAfter.position.y-.56)<1e-8,'off-center drag retains the finger offset');
    wrap.fire('pointerdown',finger(3.5,.50,16,16));
    assert.equal(canvas.dragging,false,'touching far away does not select the explorer');
    for(let i=0;i<3;i++)elements['level-down'].fire('click');
    assert.deepEqual(saved('portrait:2'),level2);

    // Rotate: the rectangular board fits the available area, with equal
    // cell scales, while the portrait board remains intact.
    media.matches=true; area.clientWidth=820; area.clientHeight=335; media.change();
    const horizontal=saved('landscape:2');
    assert.equal(horizontal.maze.rows,7);
    assert.ok(horizontal.maze.cols>horizontal.maze.rows);
    assert.ok(rects.some(r=>r.w===horizontal.maze.cols && r.h===7));
    assert.ok(canvas.clientWidth <= area.clientWidth && canvas.clientHeight <= area.clientHeight);
    const cols=horizontal.maze.cols;
    wrap.fire('pointerdown',finger(.5,.5,cols,7));
    canvas.fire('pointermove',finger(.59,.61,cols,7));
    canvas.fire('pointerup',finger(.59,.61,cols,7));
    const horizontalProgress=saved('landscape:2');
    assert.ok(Math.abs(horizontalProgress.position.x-.59)<1e-8);
    assert.ok(Math.abs(horizontalProgress.position.y-.61)<1e-8);

    media.matches=false; area.clientWidth=414;area.clientHeight=414;media.change();
    assert.deepEqual(saved('portrait:2'),level2);
    media.matches=true; area.clientWidth=820;area.clientHeight=335;media.change();
    assert.deepEqual(saved('landscape:2'),horizontalProgress);

    // Reload from local storage, without losing the active maze.
    await import('../app.js?reload');
    assert.ok(rects.some(r=>r.w===cols && r.h===7));
    assert.deepEqual(saved('landscape:2'),horizontalProgress);
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.59)<1e-8 && Math.abs(a.y-.61)<1e-8));
    elements.restart.fire('click');
    assert.deepEqual(saved('landscape:2').maze,horizontalProgress.maze);
    assert.deepEqual(saved('landscape:2').position,{x:.5,y:.5});
    assert.deepEqual(saved('portrait:1'),progress);
    assert.deepEqual(saved('portrait:2'),level2);
    elements['new-maze'].fire('click');
    assert.deepEqual(saved('landscape:2').position,{x:.5,y:.5});
    assert.deepEqual(saved('portrait:1'),progress);
    assert.equal(JSON.parse(storage.get('little-mazes.preferences.v1')).score,4);
  } finally {
    for(const [key,descriptor] of Object.entries(previous)) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
