import test from 'node:test';
import assert from 'node:assert/strict';
import { confettiBufferSize, playConfetti } from '../dist/celebration.js';

function simulation(width=1200,height=820) {
  const frames = new Map(), paints = [], transforms = [];
  let id=0, finished=0, clears=0;
  const ctx = {
    clearRect() { clears++; },
    setTransform(...args) { transforms.push(args); },
    fillRect() { paints.push(this.fillStyle); },
    fill() { paints.push(this.fillStyle); },
    beginPath(){}, arc(){}, moveTo(){}, lineTo(){}, closePath(){},
  };
  const canvas={clientWidth:width,clientHeight:height,width:1,height:1,hidden:true,getContext:()=>ctx};
  const options={
    requestFrame(fn){frames.set(++id,fn);return id;},
    cancelFrame(id){frames.delete(id);},
    random:()=>.5,
  };
  const stop=playConfetti(canvas,()=>finished++,options);
  return {canvas,frames,paints,transforms,stop,get clears(){return clears;},get finished(){return finished;},tick(timestamp){
    const pending=[...frames.values()];frames.clear();pending.forEach(fn=>fn(timestamp));
  }};
}

test('confetti never exceeds the pixel budget or CSS resolution', () => {
  for (const [width,height] of [[390,844],[1024,768],[1366,1024],[3840,2160],[2160,3840]]) {
    const buffer=confettiBufferSize(width,height);
    assert.ok(buffer.width<=width && buffer.height<=height);
    assert.ok(buffer.width*buffer.height<=800_000);
    assert.ok(Math.abs(buffer.width/buffer.height-width/height)<.02);
  }
});

test('the celebration paints in a single capped canvas with one frame callback', () => {
  const s=simulation();
  assert.equal(s.canvas.hidden,false);
  assert.ok(s.canvas.width*s.canvas.height<=800_000);
  assert.equal(s.frames.size,1);
  s.tick(100);
  assert.ok(s.paints.length>0);
  assert.equal(s.frames.size,1);
  const painted=s.paints.length;
  s.tick(108);
  assert.equal(s.paints.length,painted,'avoids repainting at 120 Hz');
  s.tick(117);
  assert.ok(s.paints.length>painted);
  const before=s.paints.length;
  s.tick(1150);
  assert.ok(s.paints.length-before<=84,'bounded particle count');
  const visible=s.transforms.filter(v=>v[4]>0 && v[5]>0);
  assert.ok(visible.some(v=>v[4]<s.canvas.width*.15));
  assert.ok(visible.some(v=>v[4]>s.canvas.width*.85));
  assert.ok(visible.every(v=>v.every(Number.isFinite)));
  s.tick(3200);
  assert.equal(s.canvas.hidden,true);
  assert.equal(s.canvas.width,1);
  assert.equal(s.canvas.height,1);
  assert.equal(s.frames.size,0);
  assert.equal(s.finished,1,'elapsed real time ends the animation even after a slow frame');
  s.stop();
  assert.equal(s.finished,1);
});

test('cancelling immediately releases the canvas and prevents further work', () => {
  const s=simulation(420,850);
  const stale=[...s.frames.values()][0];
  s.tick(0);
  s.stop();
  s.stop();
  assert.equal(s.frames.size,0);
  assert.equal(s.canvas.hidden,true);
  assert.equal(s.canvas.width,1);
  assert.equal(s.finished,0);
  const count=s.paints.length;
  stale(1500);
  assert.equal(s.paints.length,count);
  assert.equal(s.frames.size,0);
});
