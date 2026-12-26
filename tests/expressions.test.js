import test from 'node:test';
import assert from 'node:assert/strict';
import { ExplorerMotion } from '../dist/explorer.js';
import { SoundEffects } from '../dist/sounds.js';

test('explorer expressions are short, bounded and optional', () => {
  const m = new ExplorerMotion();
  m.grab(0); m.look(2, 0);
  const held = m.pose(90, true, true, false);
  assert.ok(held.sx > 1 && held.sx < 1.1);
  assert.equal(held.x, 1);
  assert.equal(held.active, true);
  m.bump(200, 1, 0);
  assert.ok(m.pose(285, true, true, false).sx < 1);
  m.bump(300, 0, 1);
  assert.equal(m.bumpX,true,'bumps are rate limited');
  m.release(400);
  assert.ok(m.pose(540, false, true, false).sy < 1);
  assert.equal(m.pose(700, false, true, false).active,false);
  m.blink(800);
  assert.equal(m.pose(850,false,true,false).blink,true);
  assert.equal(m.pose(950,false,true,false).blink,false);
  m.hint(1000);
  assert.ok(m.pose(1300,true,true,false).sparkle > 0);
  assert.equal(m.pose(1600,true,true,false).sparkle,0);
  assert.deepEqual(m.pose(1300,true,false,false), {sx:1,sy:1,blink:false,x:0,y:0,sparkle:0,active:false});
});

function fakeAudio(state='running') {
  let created=0;
  const voices=[], gain=()=>({value:0,setValueAtTime(){},exponentialRampToValueAtTime(){}});
  const ctx={state, currentTime:0,destination:{}, createGain:()=>({gain:gain(),connect(){},disconnect(){}}),
    createOscillator(){const v={frequency:gain(),connect(){},disconnect(){},start(){v.started=true;},stop(){v.stops=(v.stops||0)+1;}}; voices.push(v);return v;},
    resume(){ctx.state='running';return Promise.resolve();}};
  return {voices,ctx,createContext:()=>{created++;return ctx;},created:()=>created};
}
test('sounds only initialize on play, can be muted and restarted independently', () => {
  const fake=fakeAudio();
  const s=new SoundEffects(fake);
  assert.equal(fake.created(),0);
  s.play('missing'); assert.equal(fake.created(),0);
  s.play('grab'); assert.equal(fake.created(),1);
  assert.equal(fake.voices.length,1);
  s.setEnabled(false); assert.equal(fake.voices[0].stops,2);
  s.play('hint'); assert.equal(fake.voices.length,1);
  s.setEnabled(true); s.play('win'); assert.equal(fake.voices.length,4);
  s.stop(); assert.equal(s.voices.size,0);
  const unsupported=new SoundEffects({createContext:()=>{throw Error('unavailable');}});
  assert.doesNotThrow(()=>unsupported.play('grab'));
});
test('audio that resumes late or after muting does not play stale effects', async () => {
  const fake=fakeAudio('suspended');
  let clock=0;
  let resolve;
  fake.ctx.resume=()=>new Promise(r=>{resolve=()=>{fake.ctx.state='running';r();};});
  const s=new SoundEffects({...fake,now:()=>clock});
  s.play('grab'); clock=300; resolve(); await Promise.resolve();
  assert.equal(fake.voices.length,0);
  fake.ctx.state='suspended'; s.play('hint'); s.setEnabled(false); resolve(); await Promise.resolve();
  assert.equal(fake.voices.length,0);
});

test('victory audio is preloaded, decoded after interaction, and never plays late', async () => {
  const fake = fakeAudio();
  let loads=0, decodes=0;
  const sources=[];
  const bytes = new ArrayBuffer(4), buffer = {};
  fake.ctx.decodeAudioData=async input=>{ assert.equal(input,bytes); decodes++; return buffer; };
  fake.ctx.createBufferSource=()=>{
    const source={connect(){},disconnect(){},start(){source.started=true;},stop(){source.stopped=true;}};
    sources.push(source);
    return source;
  };
  const sound=new SoundEffects({...fake,loadVictory:async()=>{loads++;return bytes;}});
  await sound.victoryLoad;
  assert.equal(loads,1);
  assert.equal(fake.created(),0,'preloading cannot create a context or play sound');
  sound.play('grab');
  await sound.victoryDecode;
  assert.equal(decodes,1);
  assert.equal(sources.length,0);
  sound.play('win');
  assert.equal(sources.length,1);
  assert.equal(sources[0].buffer,buffer);
  assert.equal(sources[0].started,true);
  assert.equal(fake.voices.length,1,'a clip replaces the chime when ready');
  sound.stop();
  assert.equal(sources[0].stopped,true);
  sound.play('win');
  sound.setEnabled(false);
  assert.equal(sources[1].stopped,true,'muting cancels active cheers');
  sound.play('win');
  assert.equal(sources.length,2);
  sound.setEnabled(true);
  sound.play('win');
  assert.equal(sources.length,3);
  sources[2].onended();
  assert.equal(sound.voices.size,0);
  assert.equal(loads,1,'each win reuses the decoded local clip');
});

test('a win before decoding uses the chime without a delayed cheer', async () => {
  const fake=fakeAudio();
  let finishDecode, sources=0;
  fake.ctx.decodeAudioData=()=>new Promise(resolve=>{finishDecode=resolve;});
  fake.ctx.createBufferSource=()=>{sources++;throw Error('unexpected playback');};
  const sound=new SoundEffects({...fake,loadVictory:async()=>new ArrayBuffer(4)});
  await sound.victoryLoad;
  sound.play('win');
  assert.equal(fake.voices.length,3);
  await Promise.resolve();
  sound.stop();
  finishDecode({});
  await sound.victoryDecode;
  assert.equal(sources,0);
});
