import test from 'node:test';
import assert from 'node:assert/strict';

test('visual level selector, continuous touch feedback, and responsive drag release', async () => {
  let arcs = [], rects = [];
  const ctx = new Proxy({
    clearRect() { arcs = []; rects = []; },
    arc(x,y,r) { arcs.push({x,y,r}); },
    fillRect(x,y,w,h) { rects.push({x,y,w,h}); },
  }, { get(target,key) { return target[key] ?? (() => {}); } });
  class Element {
    constructor() { this.listeners = {}; this.attrs = {}; this.hidden = true; this.dataset = {}; }
    addEventListener(type,fn) { this.listeners[type]=fn; }
    setAttribute(key,value) { this.attrs[key] = value; }
    fire(type, event={}) { this.listeners[type]?.(event); }
    focus() {}
  }
  const ids = ['maze','score','win','next','restart','new-maze','connection'];
  const elements = Object.fromEntries(ids.map(id=>[id,new Element()]));
  const canvas = elements.maze;
  Object.assign(canvas, {
    width:400,height:400,clientWidth:400,
    classList: { toggle(name,value){ canvas.dragging=value; } },
    getContext:()=>ctx,
    getBoundingClientRect:()=>({ left:0,top:0,width:400,height:400 }),
    setPointerCapture(){}, hasPointerCapture(){return false;}, releasePointerCapture(){},
  });
  const levelButtons = Array.from({length:5}, (_,i)=>{
    const button=new Element(); button.dataset.level=String(i+1); return button;
  });
  let stored = JSON.stringify({ size: 5, difficulty: 'easy', score: 4 });
  const vibration = [];
  const mocks = {
    document: { getElementById:id=>elements[id], querySelectorAll:()=>levelButtons },
    window: { devicePixelRatio: 1 },
    localStorage: { getItem:()=>stored, setItem:(key,value)=>{stored=value;} },
    ResizeObserver: class { observe(){} },
    navigator: { vibrate:pattern=>vibration.push(pattern) },
  };
  const previous = Object.fromEntries(Object.keys(mocks).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for (const [key,value] of Object.entries(mocks)) Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  try {
    await import('../app.js');
    assert.equal(levelButtons[0].attrs['aria-pressed'],'true');
    assert.equal(elements.score.textContent,4);
    assert.ok(rects.some(r=>r.w===5 && r.h===5));
    levelButtons[4].fire('click');
    assert.equal(levelButtons[4].attrs['aria-pressed'],'true');
    assert.equal(JSON.parse(stored).level,5);
    assert.ok(rects.some(r=>r.w===16 && r.h===16));
    levelButtons[0].fire('click');
    const margin=5.5*.6, unit=(400-margin*2)/5;
    const touch=(x,y)=>({pointerId:1,pointerType:'touch',button:0,clientX:margin+x*unit,clientY:margin+y*unit,preventDefault(){}});
    canvas.fire('pointerdown',touch(.5,.5));
    assert.ok(arcs.some(a=>a.r===.45),'held explorer shows halo immediately');
    assert.equal(canvas.dragging,true);
    assert.deepEqual(vibration,[12]);
    canvas.fire('pointermove',touch(.62,.56));
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.62)<1e-8 && Math.abs(a.y-.56)<1e-8),'player follows fractional touch position');
    canvas.fire('pointerup',touch(.62,.56));
    assert.ok(!arcs.some(a=>a.r===.45),'halo disappears on release');
    assert.equal(canvas.dragging,false);
    elements.restart.fire('click');
    assert.ok(arcs.some(a=>a.r===.27 && a.x===.5 && a.y===.5));
    elements['new-maze'].fire('click');
    assert.ok(rects.some(r=>r.w===5 && r.h===5));
  } finally {
    for(const [key,descriptor] of Object.entries(previous)) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
