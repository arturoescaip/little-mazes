import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameSession } from '../dist/game-session.js';
import { neighbors, snapshotGame } from '../dist/maze.js';
import { hintRoute } from '../dist/hints.js';
import { loadPreferences, loadProgress, savePreferences, saveProgress, gamesKey, preferencesKey } from '../dist/storage.js';

const portrait={horizontal:false,aspect:.7};
const landscape={horizontal:true,aspect:2.4};
function seeded(seed=42) { return () => ((seed=Math.imul(1664525,seed)+1013904223|0)>>>0)/2**32; }
function fixture({saved, prefs, writable=true}={}) {
  const values=new Map([
    [preferencesKey, JSON.stringify(prefs??{level:1,score:7,sound:false,animations:false})],
    [gamesKey, JSON.stringify(saved??{})],
  ]);
  const port=()=>({getItem:key=>values.get(key)??null,
    setItem:(key,value)=>{if(!writable)throw new Error('storage denied');values.set(key,value);}});
  const make=(board=portrait)=>createGameSession({
    preferences:loadPreferences(port),progress:loadProgress(port),board,
    persistPreferences:p=>savePreferences(p,port),
    persistProgress:(games,collection)=>saveProgress(games,collection,port),
    random:seeded(),
  });
  return {make,read:()=>JSON.parse(values.get(gamesKey)),prefs:()=>JSON.parse(values.get(preferencesKey))};
}
const snapshot=game=>({...snapshotGame(game),gems:structuredClone(game.gems)});
function step(session, cell) {
  const d=cell-session.game.player, cols=session.game.maze.cols;
  assert.ok(session.moveBy(d===1?1:d===-1?-1:0,d===cols?1:d===-cols?-1:0));
}
function moveOnce(session) { step(session,neighbors(session.game.maze,session.game.player)[0]); return session.takeMoveOutcome(); }

test('session switches level and orientation atomically and preserves exact progress',()=>{
  const {make,read}=fixture();
  const session=make();
  moveOnce(session);
  const first=snapshot(session.game);
  assert.equal(session.changeLevel(1,portrait),true);
  assert.equal(session.preferences.level,2);
  assert.equal(session.game.maze.rows,7);
  moveOnce(session);
  const second=snapshot(session.game);
  session.openMaze('resume',landscape);
  assert.equal(session.game.maze.rows,7);
  assert.ok(session.game.maze.cols>7);
  moveOnce(session);
  const wide=snapshot(session.game);
  assert.equal(session.changeLevel(-1,portrait),true);
  assert.deepEqual(snapshot(session.game),first);
  assert.equal(session.changeLevel(-1,portrait),false);
  assert.equal(session.changeLevel(.5,portrait),false);
  assert.deepEqual(snapshot(session.game),first);
  assert.equal(session.changeLevel(1,portrait),true);
  assert.deepEqual(snapshot(session.game),second);
  session.openMaze('resume',landscape);
  assert.deepEqual(snapshot(session.game),wide);
  session.openMaze('restart',landscape);
  assert.deepEqual(snapshot(session.game).maze,wide.maze);
  assert.deepEqual(snapshot(session.game).gems,wide.gems);
  assert.equal(session.game.player,session.game.maze.start);
  session.openMaze('new',landscape);
  assert.notDeepEqual(snapshot(session.game).maze,wide.maze);
  assert.equal(session.save(),true);
  assert.deepEqual(read()['portrait:1'],first);
  assert.deepEqual(read()['portrait:2'],second);
  assert.deepEqual(snapshot(make(landscape).game),snapshot(session.game));
});

test('gem collection and winning score belong to the session and produce one-time feedback',()=>{
  const {make,read,prefs}=fixture({saved:{_collection:{progress:['pink','ruby'],total:2}}});
  const session=make();
  assert.equal(session.nextMaze(true,portrait),false);
  const route=hintRoute(session.game.maze,session.game.player,session.game.maze.walls.length).slice(1);
  for(const cell of route) step(session,cell); // simulate a coalesced movement batch
  assert.equal(session.game.won,true);
  assert.equal(session.preferences.score,8,'score is awarded by the session before any UI feedback');
  const outcome=session.takeMoveOutcome();
  assert.equal(outcome.kind,'won');
  assert.ok(outcome.gems.length>0);
  assert.equal(session.collection.total,2+outcome.gems.length);
  assert.equal(session.collection.pending.length,1);
  const unlocked=session.collection.pending[0];
  assert.equal(session.selectCharacter(unlocked),false,'a pending reveal is not selectable');
  assert.deepEqual(session.takeMoveOutcome(),{kind:'idle'});
  assert.equal(session.preferences.score,8);
  assert.equal(session.savePreferences(),true);
  assert.equal(session.save(),true);
  assert.equal(prefs().score,8);
  const restored=make();
  assert.equal(restored.game.won,true);
  assert.deepEqual(restored.takeMoveOutcome(),{kind:'idle'});
  assert.equal(restored.preferences.score,8,'resuming a solved maze cannot earn the score twice');
  assert.equal(restored.nextMaze(true,portrait),true);
  assert.equal(restored.collection.selected,unlocked);
  assert.deepEqual(restored.collection.pending,[]);
  assert.equal(restored.game.won,false);
  assert.equal(restored.selectCharacter('fox'),true);
  assert.equal(read()._collection.selected,'fox');
});

test('session collection reset preserves maze state and full reset preserves preferences',()=>{
  const {make,read,prefs}=fixture({saved:{_collection:{unlocked:['explorer','fox','dog','cat'],selected:'cat',total:5,progress:['pink']}}});
  const session=make();
  moveOnce(session);
  session.save();
  session.openMaze('resume',landscape);
  moveOnce(session);
  session.save();
  const before=read();
  assert.equal(session.resetProgress('collection',landscape),true);
  assert.equal(session.save(),true);
  const after=read();
  for(const key of ['portrait:1','landscape:1']) {
    const {gems:oldGems,...old}=before[key],{gems:newGems,...current}=after[key];
    assert.deepEqual(current,old);
    assert.ok(newGems.every(g=>!current.trail.includes(g.cell)));
  }
  assert.equal(session.collection.total,0);
  assert.equal(session.preferences.score,7);
  assert.equal(session.collection.selected,'explorer');
  session.togglePreference('sound');
  assert.equal(session.resetProgress('all',landscape),true);
  assert.equal(session.save(),true);
  assert.deepEqual(Object.keys(read()).sort(),['_collection','landscape:1']);
  assert.deepEqual(prefs(),{level:1,score:0,sound:true,animations:false});
  assert.equal(session.game.player,session.game.maze.start);
});

test('failed persistence does not block the in-memory session, and is reported to the caller',()=>{
  const session=fixture({writable:false}).make();
  moveOnce(session);
  assert.equal(session.save(),false);
  assert.equal(session.resetProgress('all',portrait),false);
  assert.equal(session.preferences.score,0);
  assert.equal(session.game.player,session.game.maze.start);
  assert.equal(session.savePreferences(),false);
  assert.equal(session.save(),false);
});
