import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMaze, createGame, moveToward, distances, neighbors } from '../dist/maze.js';
import { GEM_COLORS, CHARACTERS, placeGems, restoreGems, collectGem, restoreCollection, nextGoal, awardGem } from '../dist/rewards.js';

test('random gems are reachable, distinct, avoid endpoints, and reward both route and exploration', () => {
  const colors = new Set();
  for (const [rows, min, max] of [[5,1,2],[7,2,3],[9,2,3],[12,3,5],[16,3,5]]) {
    for (let i=0; i<20; i++) {
      const maze = generateMaze(rows + i%3, rows, 'medium');
      const gems = placeGems(maze);
      const fromStart = distances(maze), fromGoal = distances(maze, maze.goal);
      const onRoute = cell => fromStart[cell] + fromGoal[cell] === fromStart[maze.goal];
      assert.ok(gems.length >= min && gems.length <= max);
      assert.equal(new Set(gems.map(g => g.cell)).size, gems.length);
      assert.ok(gems.every(g => g.cell !== maze.start && g.cell !== maze.goal && fromStart[g.cell] >= 0));
      assert.ok(gems.some(g => onRoute(g.cell)));
      if (gems.length > 1 && fromStart.some((_,cell) => !onRoute(cell) && neighbors(maze,cell).length === 1)) {
        assert.ok(gems.some(g => !onRoute(g.cell) && neighbors(maze,g.cell).length === 1));
      }
      gems.forEach(g => colors.add(g.color));
    }
  }
  assert.equal(colors.size, Object.keys(GEM_COLORS).length);
  assert.ok(colors.has('pink'));
});

test('pink is weighted, all colors have equal unlock value, and no duplicates are possible', () => {
  const maze = generateMaze(5,5);
  // Specify random values so the palette boundaries are deterministic.
  for (const [roll,color] of [[.01,'pink'],[.20,'pink'],[.26,'ruby'],[.99,'orange']]) {
    let calls=0;
    assert.equal(placeGems(maze, () => [0,0,roll][calls++] ?? 0)[0].color,color);
  }
  const state = restoreCollection();
  assert.equal(state.unlocked.length,3);
  assert.equal(nextGoal(state),3);
  awardGem(state,'ruby'); awardGem(state,'pink');
  assert.deepEqual(state.progress,['ruby','pink']);
  assert.equal(awardGem(state,'emerald',()=>0),'cat');
  assert.equal(nextGoal(state),5);
  assert.deepEqual(state.pending,['cat']);
  for(let i=0; i<40; i++) awardGem(state,'pink',()=>0);
  assert.equal(state.unlocked.length,CHARACTERS.length);
  assert.equal(new Set(state.unlocked).size,CHARACTERS.length);
  assert.equal(nextGoal(state),0);
  awardGem(state,'orange');
  assert.equal(state.total,44);
  assert.deepEqual(restoreCollection(JSON.parse(JSON.stringify(state))),state);
});

test('each gem is collected once, even through intermediate cells of a fast drag; restart retains remaining gems', () => {
  const maze = {cols:4,rows:1,start:0,goal:3,walls:Uint8Array.from([13,5,5,7])};
  const game = createGame(maze), state = restoreCollection();
  game.gems=[{cell:1,color:'pink'},{cell:2,color:'ruby'}];
  game.onEnterCell = cell => { const color=collectGem(game,cell); if(color) awardGem(state,color); };
  moveToward(game,{x:3.5,y:.5});
  assert.equal(game.won,true);
  assert.deepEqual(state.progress,['pink','ruby']);
  assert.equal(collectGem(game,1),null);
  assert.deepEqual(restoreGems(createGame(maze),game.gems),[]);
});
test('legacy saves gain gems without changing the maze or putting gems on already traversed cells', () => {
  const game=createGame(generateMaze(7,7));
  game.trail.push(neighbors(game.maze,game.maze.start)[0]);
  const restored=restoreGems(game,undefined);
  assert.ok(restored.length);
  assert.ok(restored.every(g=>!game.trail.includes(g.cell)));
  assert.deepEqual(restoreGems(game,[]),[]);
  assert.deepEqual(restoreGems(game,[{cell:game.maze.goal,color:'pink'},{cell:-1,color:'pink'},{cell:3,color:'invalid'}]),[]);
});

test('untrusted collection data is validated without losing known progress', () => {
  assert.deepEqual(restoreCollection(null), restoreCollection());
  assert.deepEqual(restoreCollection('invalid'), restoreCollection());
  const collection = restoreCollection({
    unlocked: ['fox', 'cat', 'cat', {}, 'unknown'],
    pending: ['fox', 'cat', 'cat', 'unknown'], selected: 'unknown',
    pendingGems: { cat: ['pink', 'unknown', 'ruby', null] },
    total: '4', progress: ['pink', {}, 'gold'],
  });
  assert.deepEqual(collection.unlocked, ['explorer', 'fox', 'dog', 'cat']);
  assert.deepEqual(collection.pending, ['cat']);
  assert.deepEqual(collection.pendingGems, { cat: ['pink', 'ruby'] });
  assert.deepEqual(collection.progress, ['pink', 'gold']);
  assert.equal(collection.selected, 'explorer');
  assert.equal(collection.total, 0);
});

test('malformed gem records cannot introduce duplicate cells or exceed the reward cap',()=>{
  const game=createGame(generateMaze(7,7));
  const eligible=[...Array(49).keys()].filter(cell=>cell!==game.maze.start&&cell!==game.maze.goal);
  const saved=[...eligible.flatMap(cell=>[{cell,color:'not-a-color'},{cell,color:'pink'},{cell,color:'gold'}]),{cell:1.5,color:'ruby'}];
  const restored=restoreGems(game,saved);
  assert.equal(restored.length,5);
  assert.equal(new Set(restored.map(g=>g.cell)).size,5);
  assert.ok(restored.every(g=>g.color==='pink'));
});

test('fully unlocked collection remains stable when receiving more gems',()=>{
  const state=restoreCollection({unlocked:CHARACTERS.map(c=>c.id),selected:'astronaut',total:47,progress:['pink']});
  assert.equal(nextGoal(state),0);assert.deepEqual(state.progress,[]);
  for(const color of Object.keys(GEM_COLORS))assert.equal(awardGem(state,color,()=>0),null);
  assert.equal(state.total,47+Object.keys(GEM_COLORS).length);
  assert.equal(state.selected,'astronaut');
  assert.deepEqual(state.pending,[]);
  assert.deepEqual(restoreCollection(JSON.parse(JSON.stringify(state))),state);
});
