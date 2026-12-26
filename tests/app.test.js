import test from 'node:test';
import assert from 'node:assert/strict';
import { neighbors } from '../dist/maze.js';
import { hintRoute } from '../dist/hints.js';

test('single-finger drag, saved mazes, hints, toolbar safeguards, and win celebration', async () => {
  let arcs = [], rects = [], goldPath = [], currentPath = [], mazeDraws=0, storageWrites=0, resizeCallback;
  const ctx = new Proxy({
    clearRect() { mazeDraws++; arcs = []; rects = []; goldPath = []; },
    beginPath() { currentPath = []; },
    moveTo(x,y) { currentPath.push([x,y]); },
    lineTo(x,y) { currentPath.push([x,y]); },
    stroke() { if (this.strokeStyle === '#bb7813') goldPath = [...currentPath]; },
    arc(x,y,r) { arcs.push({x,y,r}); },
    fillRect(x,y,w,h) { rects.push({x,y,w,h}); },
  }, { get(target,key) { return target[key] ?? (() => {}); } });
  class Element {
    constructor() {
      this.listeners = {}; this.attrs = {}; this.hidden = true;
      this.style = { setProperty(name,value) { this[name]=value; } }; this.children = []; this.disabled = false;
      const classes = new Set();
      this.classList = { toggle(name,value) { if(value) classes.add(name); else classes.delete(name); }, add(name){classes.add(name);}, remove(name){classes.delete(name);}, contains(name){return classes.has(name);} };
      this.isButton = false; this.open = false;
    }
    addEventListener(type,fn) { this.listeners[type]=fn; }
    setAttribute(key,value) { this.attrs[key] = value; }
    fire(type, event={}) { this.listeners[type]?.(event); }
    focus() {}
    showModal() { this.open = true; }
    close() { this.open = false; this.fire('close'); }
    append(child) { this.children.push(child); }
    replaceChildren(...children) { this.children = children.flatMap(child => child.isFragment ? child.children : [child]); }
    closest(selector) { return selector === 'button' && this.isButton ? this : null; }
  }
  const ids = ['maze','score','win','next','restart','new-maze','connection','board-area','board-wrap','level-down','level-up','level-bars','level-number','level-indicator','confetti','score-badge','hint-button','explorer-layer','settings-button','settings-dialog','settings-close','sound-toggle','animations-toggle','gem-progress','character-button','character-icon','characters-dialog','characters-close','character-grid','character-count','victory-character','win-art','win-title','unlock-art','unlock-character','reveal-use','reveal-icon','keep-icon','settings-options','reset-collection','reset-progress','reset-status','reset-confirmation','reset-title','reset-description','reset-cancel','reset-confirm'];
  const elements = Object.fromEntries(ids.map(id=>[id,new Element()]));
  const canvas = elements.maze, area = elements['board-area'], wrap = elements['board-wrap'];
  const app = new Element(), doc = new Element(), win = new Element(), root = new Element();
  const explorerCtx = new Proxy({clearRect(){arcs=[];},arc(x,y,r){arcs.push({x,y,r});}}, {get(target,key){return target[key] ?? (()=>{});}});
  Object.assign(elements['explorer-layer'],{width:1,height:1,getContext:()=>explorerCtx});
  for (const id of ['level-down','level-up','restart','new-maze','next','hint-button','settings-button','settings-close','sound-toggle','animations-toggle','character-button','characters-close','reveal-use','reset-collection','reset-progress','reset-cancel','reset-confirm']) elements[id].isButton = true;
  app.classList.toggle = (name,value) => { app.dragging=value; };
  const selection = {isCollapsed:false,rangeCount:1,removeAllRanges(){this.isCollapsed=true;this.rangeCount=0;}};
  const dispatch = (type, event={}, target=canvas) => {
    Object.assign(event,{target,cancelable:true,defaultPrevented:false,stopped:false});
    event.preventDefault=()=>{event.defaultPrevented=true;};
    event.stopImmediatePropagation=()=>{event.stopped=true;};
    doc.fire(type,event);
    if (!event.stopped) {
      if (type==='pointerdown' && (target===wrap || target===canvas)) wrap.fire(type,event);
      else if (type==='click') target.fire(type,event);
    }
    return event;
  };
  Object.assign(area, {clientWidth:414,clientHeight:414});
  Object.assign(canvas, {
    width:400,height:400,
    classList: { toggle(name,value){ canvas.dragging=value; } },
    getContext:()=>ctx,
    getBoundingClientRect:()=>({ left:0,top:0,width:canvas.clientWidth,height:canvas.clientHeight }),
    setPointerCapture(){}, hasPointerCapture(){return false;}, releasePointerCapture(){},
  });
  Object.defineProperties(canvas, {
    clientWidth: { get: () => (parseFloat(wrap.style.width) || 414) - 10 },
    clientHeight: { get: () => canvas.clientWidth / (Number(canvas.style.aspectRatio) || 1) },
  });
  elements['level-bars'].children = Array.from({length:5},()=>new Element());
  // A deterministic animation clock lets tests advance without real waits.
  const animationFrames = new Map();
  let frameId = 0;
  const requestFrame = fn => { animationFrames.set(++frameId, fn); return frameId; };
  const cancelFrame = id => animationFrames.delete(id);
  const advanceFrame = time => {
    const pending = [...animationFrames.values()]; animationFrames.clear();
    pending.forEach(fn => fn(time));
  };
  let clock=0, intervalId=0;
  const intervals = new Map();
  const tick = ms => { clock += ms; [...intervals.values()].forEach(fn=>fn()); };
  const confettiCtx = new Proxy({}, {get(target,key){return target[key] ?? (()=>{});}});
  Object.assign(elements.confetti,{width:1,height:1,clientWidth:1000,clientHeight:700,getContext:()=>confettiCtx});
  const media = {matches:false, addEventListener(type,fn){this.change=fn;}};
  const portraitMedia = {get matches(){return !media.matches;}};
  const reducedMotion = {matches:false, addEventListener(type,fn){this.change=fn;}};
  const storage = new Map([['little-mazes.preferences.v1',JSON.stringify({size:5,difficulty:'easy',score:4})]]);
  const vibration = [], saveKey='little-mazes.games.v1';
  const saved = key => JSON.parse(storage.get(saveKey))[key];
  // Model the DOM contracts used by the typed controller, and ensure idle
  // expression timers cannot outlive a simulated page/module instance.
  for (const element of Object.values(elements)) element.tagName = element.isButton ? 'BUTTON' : 'DIV';
  for (const id of ['maze','explorer-layer','confetti']) elements[id].tagName = 'CANVAS';
  for (const id of ['settings-dialog','characters-dialog']) elements[id].tagName = 'DIALOG';
  const realSetTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout;
  const idleTimers = new Set();
  const mocks = {
    Element,
    setTimeout: (fn, delay, ...args) => {
      const timer = realSetTimeout(fn, delay, ...args);
      if (delay >= 4000) { idleTimers.add(timer); timer.unref(); }
      return timer;
    },
    document: { documentElement:root, getElementById:id=>elements[id], querySelector:()=>app, createElement:()=>new Element(), createDocumentFragment:()=>Object.assign(new Element(),{isFragment:true}), addEventListener:(...args)=>doc.addEventListener(...args), visibilityState:'visible' },
    window: {
      innerWidth: 430, innerHeight: 932, devicePixelRatio: 1, matchMedia:query=>query.includes('reduced-motion') ? reducedMotion : query.includes('portrait') ? portraitMedia : media, addEventListener:(...args)=>win.addEventListener(...args), getSelection:()=>selection,
      getComputedStyle:()=>({paddingLeft:'5px',paddingRight:'5px',paddingTop:'5px',paddingBottom:'5px'}),
    },
    requestAnimationFrame:requestFrame, cancelAnimationFrame:cancelFrame,
    performance:{now:()=>clock},
    setInterval:fn=>{intervals.set(++intervalId,fn);return intervalId;},
    clearInterval:id=>intervals.delete(id),
    localStorage: { getItem:key=>storage.get(key), setItem:(key,value)=>{storageWrites++; storage.set(key,value);} },
    ResizeObserver: class { constructor(fn){resizeCallback=fn;} observe(){} },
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
    await import('../dist/app.js');
    assert.equal(elements['level-number'].textContent,String(1));
    assert.equal(elements['level-down'].disabled,true);
    assert.equal(elements.score.textContent,String(4));
    assert.ok(rects.some(r=>r.w===5 && r.h===5));
    assert.equal(selection.isCollapsed,true,'existing Safari selection is cleared on launch');
    selection.isCollapsed=false; selection.rangeCount=1;
    doc.fire('selectionchange');
    assert.equal(selection.isCollapsed,true,'new selection is cleared');
    for(const type of ['selectstart','contextmenu','dragstart','gesturestart','gesturechange']) {
      assert.equal(dispatch(type).defaultPrevented,true,type+' is suppressed');
    }

    const hint=elements['hint-button'];
    tick(60000);
    assert.equal(hint.classList.contains('is-suggested'),false,'untouched maze never prompts');
    assert.equal(intervals.size,0);
    const initial=saved('portrait:1');
    // The portrait board fits both width-limited tall phones and short
    // viewports, retaining square cells and the exact existing maze.
    area.clientWidth=410; area.clientHeight=630; resizeCallback();
    assert.equal(wrap.style.width,'410px');
    assert.equal(canvas.clientWidth,canvas.clientHeight);
    area.clientHeight=290; resizeCallback();
    assert.equal(wrap.style.width,'290px');
    assert.equal(canvas.clientWidth,canvas.clientHeight);
    assert.deepEqual(saved('portrait:1'),initial);
    area.clientWidth=414; area.clientHeight=414; resizeCallback();
    dispatch('pointerdown',finger(.5,.5,5,5));
    assert.ok(arcs.some(a=>a.r===.45),'held explorer shows halo immediately');
    assert.equal(canvas.dragging,true);
    assert.deepEqual(vibration,[12]);
    assert.equal(app.dragging,true);
    elements['settings-button'].fire('click');
    assert.equal(elements['settings-dialog'].open,false,'settings cannot interrupt a drag');
    const drawsBeforePose=mazeDraws;
    clock += 80; advanceFrame(clock);
    assert.equal(mazeDraws,drawsBeforePose,'explorer animation does not redraw the maze');
    // A hint is the one exception to the secondary touch lock. Activate
    // on pointerup even if the secondary touch never produces a click.
    dispatch('pointerdown',{pointerId:21,pointerType:'touch'},hint);
    dispatch('pointerup',{pointerId:21,pointerType:'touch'},hint);
    assert.equal(hint.attrs['aria-pressed'],'true');
    assert.ok(goldPath.length>=2);
    assert.equal(app.dragging,true);
    assert.ok(arcs.some(a=>a.r===.27 && a.x===.5 && a.y===.5),'hint does not move the explorer');
    assert.equal(dispatch('click',{detail:1,pointerId:21,pointerType:'touch'},hint).stopped,true,'compatibility click cannot toggle hint twice');
    dispatch('pointerdown',{pointerId:22,pointerType:'touch'},hint);
    dispatch('pointercancel',{pointerId:22,pointerType:'touch'},hint);
    assert.equal(hint.attrs['aria-pressed'],'true','cancelled hint tap does nothing');
    dispatch('pointerdown',{pointerId:23,pointerType:'touch'},hint);
    dispatch('pointerup',{pointerId:23,pointerType:'touch'},canvas);
    assert.equal(hint.attrs['aria-pressed'],'true','release away from hint does nothing');
    // Multiple simultaneous hint contacts still toggle just once.
    dispatch('pointerdown',{pointerId:24,pointerType:'touch'},hint);
    dispatch('pointerdown',{pointerId:25,pointerType:'touch'},hint);
    dispatch('pointerup',{pointerId:24,pointerType:'touch'},hint);
    dispatch('pointerup',{pointerId:25,pointerType:'touch'},hint);
    assert.equal(hint.attrs['aria-pressed'],'false');
    assert.equal(app.dragging,true);
    // A second finger on the toolbar cannot take ownership or change level.
    const extraDown=dispatch('pointerdown',{...finger(.5,.5,5,5),pointerId:2},elements['level-up']);
    assert.equal(extraDown.defaultPrevented,true);
    assert.equal(extraDown.stopped,true);
    dispatch('pointermove',{...finger(3.5,3.5,5,5),pointerId:2});
    assert.ok(arcs.some(a=>a.r===.27 && a.x===.5 && a.y===.5),'extra finger cannot move explorer');
    elements['level-up'].fire('click');
    assert.equal(elements['level-number'].textContent,String(1),'toolbar handler also guards against active drag');
    assert.equal(dispatch('touchmove',{touches:[{},{}]}).defaultPrevented,true);
    // Lost capture is not a release while the owner contact remains down.
    canvas.fire('lostpointercapture',{pointerId:1});
    assert.equal(canvas.dragging,true);
    dispatch('pointermove',finger(.62,.56,5,5));
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.62)<1e-8 && Math.abs(a.y-.56)<1e-8),'player follows fractional touch position');
    dispatch('pointerup',finger(.62,.56,5,5));
    assert.ok(!arcs.some(a=>a.r===.45),'halo disappears on release');
    assert.equal(canvas.dragging,false);
    assert.equal(app.dragging,false);
    // Lifting that extra finger *after* the owner cannot invoke a late click.
    assert.equal(dispatch('pointerup',{...finger(.5,.5,5,5),pointerId:2},elements['level-up']).stopped,true);
    assert.equal(dispatch('click',{detail:1,pointerId:2,pointerType:'touch'},elements['level-up']).stopped,true);
    assert.equal(dispatch('click',{detail:1,pointerId:1,pointerType:'mouse',isTrusted:true},elements['level-up']).stopped,true,'late WebKit compatibility click cannot activate a secondary press');
    assert.equal(elements['level-number'].textContent,String(1));
    const progress=saved('portrait:1');
    assert.notDeepEqual(progress.position,initial.position);
    tick(19000);
    assert.equal(hint.classList.contains('is-suggested'),true,'a pause after trying offers a hint');
    assert.equal(goldPath.length,0,'suggestion alone never reveals the route');
    dispatch('pointerdown',{pointerId:20,pointerType:'touch'},hint);
    dispatch('pointerup',{pointerId:20,pointerType:'touch'},hint);
    assert.equal(dispatch('click',{detail:1,pointerId:20,pointerType:'touch'},hint).stopped,true,'hint was already activated on pointerup');
    assert.equal(hint.attrs['aria-pressed'],'true');
    assert.equal(hint.classList.contains('is-suggested'),false);
    assert.ok(goldPath.length>=2 && goldPath.length<=5);
    assert.deepEqual(saved('portrait:1'),progress,'hint does not move the explorer or alter its saved progress');
    assert.equal(intervals.size,0);
    hint.fire('click');
    assert.equal(goldPath.length,0);
    assert.equal(hint.attrs['aria-pressed'],'false');

    dispatch('pointerdown',finger(.62,.56,5,5));
    dispatch('pointerdown',{pointerId:26,pointerType:'touch'},hint);
    dispatch('pointerup',finger(.62,.56,5,5));
    assert.equal(app.dragging,false);
    dispatch('pointerup',{pointerId:26,pointerType:'touch'},hint);
    assert.equal(hint.attrs['aria-pressed'],'true','hint also works if the explorer finger lifts first');
    assert.equal(dispatch('click',{detail:1,pointerId:26,pointerType:'touch'},hint).stopped,true);
    hint.fire('click');
    hint.getBoundingClientRect=()=>({left:100,right:300,top:500,bottom:560});
    dispatch('pointerdown',{pointerId:27,pointerType:'touch',clientX:200,clientY:530},hint);
    dispatch('pointerup',{pointerId:27,pointerType:'touch',clientX:200,clientY:400},hint);
    assert.equal(hint.attrs['aria-pressed'],'false','implicit capture does not make off-button release a tap');
    delete hint.getBoundingClientRect;

    // A normal toolbar touch still works when there is no active drag.
    // WebKit emits a trusted mouse click after a completed touch, using a
    // different pointer ID. An unrelated/untrusted mismatched click must
    // still be rejected, and the accepted compatibility click is single-use.
    const up=elements['level-up'];
    const touchGear=elements['settings-button'];
    dispatch('pointerdown',{pointerId:31,pointerType:'touch'},touchGear);
    dispatch('pointerup',{pointerId:31,pointerType:'touch'},touchGear);
    assert.equal(dispatch('click',{detail:1,pointerId:1,pointerType:'mouse',isTrusted:false},touchGear).stopped,true);
    assert.equal(elements['settings-dialog'].open,false);
    dispatch('pointerdown',{pointerId:32,pointerType:'touch'},touchGear);
    dispatch('pointerup',{pointerId:32,pointerType:'touch'},touchGear);
    assert.equal(dispatch('click',{detail:1,pointerId:1,pointerType:'mouse',isTrusted:true},up).stopped,true,'not a click on the armed button');
    dispatch('pointerdown',{pointerId:33,pointerType:'touch'},touchGear);
    dispatch('pointerup',{pointerId:33,pointerType:'touch'},touchGear);
    assert.equal(dispatch('click',{detail:1,pointerId:1,pointerType:'mouse',isTrusted:true},touchGear).stopped,false);
    assert.equal(elements['settings-dialog'].open,true);
    assert.equal(dispatch('click',{detail:1,pointerId:1,pointerType:'mouse',isTrusted:true},touchGear).stopped,true,'compatibility click can only be consumed once');
    elements['settings-close'].fire('click');
    assert.equal(elements['settings-dialog'].open,false);
    dispatch('pointerdown',{pointerId:3,pointerType:'touch'},up);
    dispatch('pointerup',{pointerId:3,pointerType:'touch'},up);
    assert.equal(dispatch('click',{detail:1,pointerId:3,pointerType:'touch'},up).stopped,false);
    // Changing difficulty preserves the exact maze, position and trail.
    assert.equal(elements['level-number'].textContent,String(2));
    assert.ok(rects.some(r=>r.w===7 && r.h===7));
    const level2=saved('portrait:2');
    dispatch('pointerdown',{...finger(.5,.5,7,7),pointerId:7},elements['new-maze']);
    dispatch('pointerdown',{...finger(.5,.5,7,7),pointerId:8});
    assert.equal(canvas.dragging,true,'a second finger can acquire if the first is resting');
    dispatch('pointercancel',{...finger(.5,.5,7,7),pointerId:8});
    assert.equal(canvas.dragging,false,'cancel releases the owner safely');
    dispatch('pointerup',{pointerId:7,pointerType:'touch'},elements['new-maze']);
    assert.equal(dispatch('click',{detail:1,pointerId:7,pointerType:'touch'},elements['new-maze']).stopped,true);
    assert.deepEqual(saved('portrait:2'),level2);
    dispatch('pointerdown',finger(.5,.5,7,7));
    assert.equal(canvas.dragging,true);
    dispatch('touchend',{touches:[]});
    await new Promise(resolve=>setTimeout(resolve,5));
    assert.equal(canvas.dragging,false,'all contacts ending recovers a missing pointerup');
    dispatch('pointerdown',finger(.5,.5,7,7));
    // A fresh pointerdown with a reused id recovers stale ownership too.
    dispatch('pointerdown',finger(.5,.5,7,7));
    assert.equal(canvas.dragging,true);
    dispatch('pointercancel',finger(.5,.5,7,7));
    assert.equal(canvas.dragging,false);
    elements['level-down'].fire('click');
    assert.deepEqual(saved('portrait:1'),progress);
    assert.ok(arcs.some(a=>a.r===.27 && Math.abs(a.x-.62)<1e-8 && Math.abs(a.y-.56)<1e-8));
    for(let i=0;i<4;i++)elements['level-up'].fire('click');
    assert.equal(elements['level-number'].textContent,String(5));
    assert.equal(elements['level-up'].disabled,true);
    assert.ok(rects.some(r=>r.w===16 && r.h===16));
    // On the hardest portrait maze, a grab beyond the neighboring cell
    // still selects the explorer while keeping its position unchanged.
    const hardBefore=saved('portrait:5');
    dispatch('pointerdown',finger(1.70,.50,16,16));
    assert.equal(canvas.dragging,true);
    assert.ok(arcs.some(a=>a.r===.27 && a.x===.5 && a.y===.5),'nearby grab does not jump');
    dispatch('pointerup',finger(1.70,.50,16,16));
    assert.deepEqual(saved('portrait:5'),hardBefore,'tapping nearby does not move the explorer');
    dispatch('pointerdown',finger(1.70,.50,16,16));
    dispatch('pointermove',finger(1.82,.56,16,16));
    dispatch('pointerup',finger(1.82,.56,16,16));
    const hardAfter=saved('portrait:5');
    assert.ok(Math.abs(hardAfter.position.x-.62)<1e-8 && Math.abs(hardAfter.position.y-.56)<1e-8,'off-center drag retains the finger offset');
    dispatch('pointerdown',finger(3.5,.50,16,16));
    assert.equal(canvas.dragging,false,'touching far away does not select the explorer');
    for(let i=0;i<3;i++)elements['level-down'].fire('click');
    assert.deepEqual(saved('portrait:2'),level2);

    // Rotate: the rectangular board fits the available area, with equal
    // cell scales, while the portrait board remains intact.
    // Safari may announce the new orientation before the board row updates.
    // No narrow landscape maze should be generated or saved from that row.
    media.matches=true; window.innerWidth=932; window.innerHeight=430; media.change();
    assert.equal(saved('landscape:2'),undefined,'stale portrait measurements are not persisted');
    assert.equal(app.inert,true,'the old board cannot be played during rotation');
    advanceFrame(clock);
    assert.equal(saved('landscape:2'),undefined);
    area.clientWidth=820; area.clientHeight=335; resizeCallback();
    assert.equal(app.inert,false);
    const horizontal=saved('landscape:2');
    assert.equal(horizontal.maze.rows,7);
    assert.equal(horizontal.maze.cols,17,'uses the new landscape playing area');
    assert.ok(canvas.clientWidth > area.clientWidth*.95);
    assert.ok(rects.some(r=>r.w===horizontal.maze.cols && r.h===7));
    assert.ok(canvas.clientWidth <= area.clientWidth && canvas.clientHeight <= area.clientHeight);
    const cols=horizontal.maze.cols;
    dispatch('pointerdown',finger(.5,.5,cols,7));
    dispatch('pointermove',finger(.59,.61,cols,7));
    dispatch('pointerup',finger(.59,.61,cols,7));
    const horizontalProgress=saved('landscape:2');
    assert.ok(Math.abs(horizontalProgress.position.x-.59)<1e-8);
    assert.ok(Math.abs(horizontalProgress.position.y-.61)<1e-8);

    media.matches=false; area.clientWidth=414;area.clientHeight=414;media.change();
    assert.deepEqual(saved('portrait:2'),level2);
    media.matches=true; area.clientWidth=820;area.clientHeight=335;media.change();
    assert.deepEqual(saved('landscape:2'),horizontalProgress);

    // Settings are independent, modal, and do not modify maze or hints.
    const gear=elements['settings-button'], dialog=elements['settings-dialog'];
    const sound=elements['sound-toggle'], animate=elements['animations-toggle'];
    assert.equal(sound.attrs['aria-checked'],'true');
    assert.equal(animate.attrs['aria-checked'],'true');
    gear.fire('click');
    assert.equal(dialog.open,true);
    assert.equal(gear.attrs['aria-expanded'],'true');
    elements['new-maze'].fire('click');
    elements['level-up'].fire('click');
    assert.deepEqual(saved('landscape:2'),horizontalProgress);
    sound.fire('click'); animate.fire('click');
    assert.equal(sound.attrs['aria-checked'],'false');
    assert.equal(animate.attrs['aria-checked'],'false');
    assert.equal(root.classList.contains('motion-off'),true);
    assert.equal(animationFrames.size,0);
    elements['settings-close'].fire('click');
    assert.equal(dialog.open,false);
    assert.equal(gear.attrs['aria-expanded'],'false');
    assert.deepEqual(saved('landscape:2'),horizontalProgress);

    // Reload from local storage, without losing the active maze.
    win.fire('pagehide');
    assert.equal(intervals.size,0);
    await import('../dist/app.js?reload');
    assert.equal(sound.attrs['aria-checked'],'false','saved sound preference survives reload');
    assert.equal(animate.attrs['aria-checked'],'false','saved animation preference survives reload');
    gear.fire('click'); animate.fire('click');
    assert.equal(root.classList.contains('motion-off'),false);
    assert.equal(sound.attrs['aria-checked'],'false','animation toggle does not change sound preference');
    elements['settings-close'].fire('click');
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

    // A requested hint uses only legal cells, shrinks as those cells are
    // followed, and disappears on deviation or after its fourth step.
    const snap=saved('landscape:2');
    const path=hintRoute(snap.maze,snap.player);
    assert.equal(path.length,5);
    const asPoint=cell=>[cell%snap.maze.cols+.5,Math.floor(cell/snap.maze.cols)+.5];
    const pressStep=(from,to)=>{
      const delta=to-from;
      canvas.fire('keydown',{key:delta===1?'ArrowRight':delta===-1?'ArrowLeft':delta===snap.maze.cols?'ArrowDown':'ArrowUp',preventDefault(){}});
    };
    hint.fire('click');
    assert.deepEqual(goldPath,path.map(asPoint));
    pressStep(path[0],path[1]);
    assert.deepEqual(goldPath,path.slice(1).map(asPoint));
    pressStep(path[1],path[0]);
    assert.equal(goldPath.length,0);
    assert.equal(hint.attrs['aria-pressed'],'false');
    hint.fire('click');
    for(let i=1;i<path.length;i++) pressStep(path[i-1],path[i]);
    assert.equal(goldPath.length,0);
    assert.equal(hint.attrs['aria-pressed'],'false');
    assert.equal(elements.score.textContent,String(4),'hints cost no stars');
    assert.equal(saved('landscape:2').player,path.at(-1));
    // Show another hint, then switching levels should clear it without
    // losing the maze or replaying the suggestion.
    hint.fire('click');
    assert.equal(hint.attrs['aria-pressed'],'true');
    const beforeSwitch=saved('landscape:2');
    elements['level-down'].fire('click');
    assert.equal(hint.attrs['aria-pressed'],'false');
    assert.equal(intervals.size,0);
    elements['level-up'].fire('click');
    assert.deepEqual(saved('landscape:2'),beforeSwitch);
    assert.equal(goldPath.length,0);
    assert.equal(hint.classList.contains('is-suggested'),false);

    // Solve via actual keyboard input, verify the reward is earned once and
    // the full-screen layer is removed immediately on the next maze.
    function solveActive(touch=false) {
      const {maze,player}=saved('landscape:2');
      const queue=[player], previous=new Map([[player,null]]);
      for(let i=0;i<queue.length;i++){
        if(queue[i]===maze.goal) break;
        for(const next of neighbors(maze,queue[i])) if(!previous.has(next)){
          previous.set(next,queue[i]); queue.push(next);
        }
      }
      const path=[];
      for(let cell=maze.goal;cell!==player;cell=previous.get(cell))path.unshift(cell);
      const centerFinger=cell=>finger(cell%maze.cols+.5,Math.floor(cell/maze.cols)+.5,maze.cols,maze.rows);
      if(touch) dispatch('pointerdown', centerFinger(player));
      let current=player;
      for(const cell of path){
        const delta=cell-current;
        if(touch) dispatch('pointermove',centerFinger(cell));
        else canvas.fire('keydown',{key:delta===1?'ArrowRight':delta===-1?'ArrowLeft':delta===maze.cols?'ArrowDown':'ArrowUp',preventDefault(){}});
        current=cell;
      }
      return centerFinger(maze.goal);
    }
    const winningFinger=solveActive(true);
    assert.equal(elements.score.textContent,String(5));
    assert.equal(elements.win.hidden,false);
    assert.equal(elements.confetti.hidden,false);
    assert.equal(animationFrames.size,1,'only one animation frame is scheduled');
    assert.equal(elements.confetti.width,1000);
    advanceFrame(0);
    assert.equal(animationFrames.size,1);
    assert.equal(elements.win.classList.contains('is-celebrating'),true);
    assert.equal(elements['score-badge'].classList.contains('is-celebrating'),true);
    assert.equal(saved('landscape:2').won,true);
    assert.equal(hint.disabled,true);
    assert.equal(intervals.size,0);
    assert.equal(app.dragging,true,'the winning finger retains ownership until lifted');
    const drawsAtWin=mazeDraws,writesAtWin=storageWrites;
    advanceFrame(1000);
    dispatch('pointerup',winningFinger);
    assert.equal(app.dragging,false);
    assert.equal(mazeDraws,drawsAtWin,'no extra full maze redraw during celebration');
    assert.equal(storageWrites,writesAtWin,'no redundant sync storage write after winning');
    canvas.fire('keydown',{key:'ArrowRight',preventDefault(){}});
    assert.equal(elements.score.textContent,String(5),'a completed maze awards only one star');
    // Restoring difficulty does not replay the celebration or award a star.
    elements['level-down'].fire('click');
    assert.equal(elements.confetti.hidden,true);
    assert.equal(animationFrames.size,0);
    assert.equal(elements.confetti.width,1);
    elements['level-up'].fire('click');
    assert.equal(elements.win.hidden,false);
    assert.equal(elements.confetti.hidden,true);
    assert.equal(elements.score.textContent,String(5));
    elements.next.fire('click');
    assert.equal(elements.win.hidden,true);
    assert.equal(elements['score-badge'].classList.contains('is-celebrating'),false);
    assert.equal(saved('landscape:2').won,false);
    assert.equal(hint.disabled,false);

    // Reduced motion keeps the same static win card and reward without
    // particles or animated classes.
    reducedMotion.matches=true; reducedMotion.change();
    solveActive();
    assert.equal(elements.score.textContent,String(6));
    assert.equal(elements.win.hidden,false);
    assert.equal(elements.confetti.hidden,true);
    assert.equal(animationFrames.size,0);
    assert.equal(elements.confetti.width,1);
    assert.equal(elements.win.classList.contains('is-celebrating'),false);
    elements.next.fire('click');
    assert.equal(saved('landscape:2').won,false);
    reducedMotion.matches=false; reducedMotion.change();
    gear.fire('click'); animate.fire('click'); elements['settings-close'].fire('click');
    solveActive();
    assert.equal(elements.confetti.hidden,true,'manual animation preference disables confetti');
    assert.equal(elements.win.hidden,false);
    elements.next.fire('click');
    gear.fire('click'); animate.fire('click'); elements['settings-close'].fire('click');
    solveActive();
    assert.equal(elements.confetti.hidden,false);
    const next=elements.next;
    dispatch('pointerdown',{pointerId:9,pointerType:'touch'},next);
    dispatch('pointerup',{pointerId:9,pointerType:'touch'},next);
    assert.equal(dispatch('click',{detail:1,pointerId:9,pointerType:'touch'},next).stopped,false);
    assert.equal(elements.confetti.hidden,true);
    assert.equal(animationFrames.size,0);
    assert.equal(elements.confetti.width,1);
    solveActive();
    advanceFrame(0);
    advanceFrame(3100);
    assert.equal(elements.confetti.hidden,true,'particles disappear after the animation');
    assert.equal(animationFrames.size,0);
    assert.equal(elements.confetti.width,1);
    assert.equal(elements.win.hidden,false,'the next button remains visible after confetti ends');

    // A deterministic migrated save one gem away from the first unlock.
    elements.next.fire('click');
    const all=JSON.parse(storage.get(saveKey)), active=all['landscape:2'];
    const gemCell=neighbors(active.maze,active.maze.start)[0];
    active.gems=[{cell:gemCell,color:'pink'}];
    all._collection={unlocked:['explorer','fox','dog'],pending:[],selected:'explorer',total:2,progress:['ruby','sapphire']};
    storage.set(saveKey,JSON.stringify(all));
    await import('../dist/app.js?rewards-test');
    const rewardState=()=>JSON.parse(storage.get(saveKey))._collection;
    const gemPoint=finger(gemCell%active.maze.cols+.5,Math.floor(gemCell/active.maze.cols)+.5,active.maze.cols,active.maze.rows);
    dispatch('pointerdown',finger(.5,.5,active.maze.cols,active.maze.rows));
    elements['character-button'].fire('click');
    assert.equal(elements['characters-dialog'].open,false,'collection cannot interrupt a drag');
    dispatch('pointermove',gemPoint);
    assert.equal(rewardState().total,3,'a touch immediately saves the gem before release');
    const [newExplorer]=rewardState().pending;
    assert.ok(newExplorer);
    assert.deepEqual(rewardState().pendingGems[newExplorer],['ruby','sapphire','pink']);
    assert.deepEqual(elements['gem-progress'].children.slice(0,3).map(el=>el.style['--gem-color']),['#e44359','#3585eb','#ef65ae']);
    assert.equal(elements['unlock-art'].hidden,true,'the explorer reveal waits for a win');
    dispatch('pointerup',gemPoint);
    assert.deepEqual(saved('landscape:2').gems,[]);
    elements['restart'].fire('click');
    assert.deepEqual(saved('landscape:2').gems,[],'reset never respawns collected gems');
    assert.equal(rewardState().total,3);
    elements['character-button'].fire('click');
    assert.equal(elements['characters-dialog'].open,true);
    assert.equal(elements['character-grid'].children.filter(button=>!button.disabled).length,3);
    elements['characters-close'].fire('click');
    solveActive();
    assert.equal(elements['unlock-art'].hidden,false);
    assert.equal(elements['reveal-use'].hidden,false);
    elements['reveal-use'].fire('click');
    assert.equal(rewardState().selected,newExplorer);
    assert.equal(rewardState().pending.length,0);
    assert.equal(rewardState().unlocked.length,4);
    assert.equal(elements['gem-progress'].children.length,6,'subsequent rewards require five gems');
    const persisted=rewardState();
    await import('../dist/app.js?rewards-reload-test');
    assert.deepEqual(rewardState(),persisted);
    elements['character-button'].fire('click');
    assert.equal(elements['character-grid'].children.filter(button=>!button.disabled).length,4);
    elements['character-grid'].children[1].fire('click');
    assert.equal(rewardState().selected,'fox','an unlocked explorer can be selected directly');
    assert.equal(elements['characters-dialog'].open,false);

    // Reset confirmations must be explicit, reversible until confirmed,
    // and preserve exactly what their descriptions promise.
    const beforeReset=JSON.parse(storage.get(saveKey));
    const pendingId=['cat','dinosaur','robot','panda'].find(id=>!beforeReset._collection.unlocked.includes(id));
    beforeReset._collection.unlocked.push(pendingId);
    beforeReset._collection.pending=[pendingId];
    beforeReset._collection.pendingGems={[pendingId]:['pink','gold','ruby','emerald','orange']};
    beforeReset._collection.progress=['pink','amethyst'];
    beforeReset._collection.total=12;
    storage.set(saveKey,JSON.stringify(beforeReset));
    await import('../dist/app.js?reset-test');
    const gear2=elements['settings-button'], settings2=elements['settings-dialog'];
    const collectionReset=elements['reset-collection'], allReset=elements['reset-progress'];
    const confirm=elements['reset-confirm'], cancel=elements['reset-cancel'];
    const currentGames=JSON.parse(storage.get(saveKey)), beforePrefs=JSON.parse(storage.get('little-mazes.preferences.v1'));
    confirm.fire('click');
    assert.deepEqual(JSON.parse(storage.get(saveKey)),currentGames,'confirm does nothing outside settings');
    gear2.fire('click');
    collectionReset.fire('click');
    assert.equal(elements['reset-confirmation'].hidden,false);
    assert.equal(elements['settings-options'].hidden,true);
    assert.deepEqual(JSON.parse(storage.get(saveKey)),currentGames,'opening confirmation never erases progress');
    cancel.fire('click');
    assert.equal(elements['reset-confirmation'].hidden,true);
    confirm.fire('click');
    assert.deepEqual(JSON.parse(storage.get(saveKey)),currentGames,'cancel disarms confirmation');
    allReset.fire('click');
    let escapeCancelled=false;
    settings2.fire('cancel',{preventDefault(){escapeCancelled=true;}});
    assert.equal(escapeCancelled,true);
    assert.equal(settings2.open,true);
    confirm.fire('click');
    assert.deepEqual(JSON.parse(storage.get(saveKey)),currentGames,'Escape cancels the pending reset');
    allReset.fire('click');
    elements['settings-close'].fire('click');
    gear2.fire('click');
    confirm.fire('click');
    assert.deepEqual(JSON.parse(storage.get(saveKey)),currentGames,'closing settings disarms the reset');

    // A separate deliberate touch on the confirmation button is required.
    const tap=(target,id)=>{
      dispatch('pointerdown',{pointerId:id,pointerType:'touch'},target);
      dispatch('pointerup',{pointerId:id,pointerType:'touch'},target);
      dispatch('click',{detail:1,pointerId:id,pointerType:'touch'},target);
    };
    tap(collectionReset,80);
    assert.equal(elements['reset-confirmation'].hidden,false);
    tap(confirm,81);
    assert.deepEqual(rewardState(),{unlocked:['explorer','fox','dog'],pending:[],selected:'explorer',pendingGems:{},total:0,progress:[]});
    const afterCollection=JSON.parse(storage.get(saveKey));
    for(const [key, snapshot] of Object.entries(currentGames)){
      if(key.startsWith('_')) continue;
      const {gems:oldGems,...oldMaze}=snapshot;
      const {gems:newGems,...newMaze}=afterCollection[key];
      assert.deepEqual(newMaze,oldMaze,'collection reset preserves every saved maze and trail');
      assert.ok(newGems.every(g=>!oldMaze.trail.includes(g.cell) && g.cell!==oldMaze.maze.goal));
      if(snapshot.won) assert.deepEqual(newGems,[]);
    }
    assert.deepEqual(JSON.parse(storage.get('little-mazes.preferences.v1')),beforePrefs);
    assert.equal(elements.score.textContent,String(beforePrefs.score));
    assert.equal(elements['level-number'].textContent,String(beforePrefs.level));
    assert.equal(elements['reset-status'].textContent,'Collection reset.');
    assert.equal(elements['gem-progress'].children.length,4,'three-gem first reward is restored');
    elements['settings-close'].fire('click');
    await import('../dist/app.js?collection-reset-reload');
    assert.equal(rewardState().total,0,'collection reset survives a new app session');
    assert.deepEqual(rewardState().unlocked,['explorer','fox','dog']);

    // Reset all clears both orientations and all difficulty levels, but
    // retains the independently configured preferences and offline assets.
    gear2.fire('click');
    elements['sound-toggle'].fire('click');
    elements['animations-toggle'].fire('click');
    const configured=JSON.parse(storage.get('little-mazes.preferences.v1'));
    allReset.fire('click');
    confirm.fire('click');
    assert.deepEqual(Object.keys(JSON.parse(storage.get(saveKey))).sort(),['_collection','_score','landscape:1']);
    assert.equal(saved('landscape:1').won,false);
    assert.equal(saved('landscape:1').player,saved('landscape:1').maze.start);
    assert.deepEqual(JSON.parse(storage.get('little-mazes.preferences.v1')),{...configured,score:0,level:1});
    assert.equal(elements.score.textContent,String(0));
    assert.equal(elements['level-number'].textContent,String(1));
    assert.equal(elements['reset-status'].textContent,'All game progress reset.');
    elements['settings-close'].fire('click');
    await import('../dist/app.js?full-reset-reload');
    assert.equal(elements.score.textContent,String(0));
    assert.equal(rewardState().total,0);
    media.matches=false;area.clientWidth=724;area.clientHeight=850;media.change();
    assert.equal(saved('portrait:1').maze.cols,5);
    assert.equal(saved('portrait:1').position.x,.5);
    assert.equal(wrap.style.width,'724px','tablet portrait uses its full available width');

  } finally {
    for (const timer of idleTimers) realClearTimeout(timer);
    for(const [key,descriptor] of Object.entries(previous)) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else delete globalThis[key];
    }
  }
});
