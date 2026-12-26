import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, DIFFICULTIES, generateMaze, neighbors, distances, createGame, moveTo, moveBy, moveToward, canOccupy, routeMetrics, LEVELS, cellAt } from '../dist/maze.js';

function seeded(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function solve(maze) {
  const queue = [maze.start], parent = new Map([[maze.start, null]]);
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    if (current === maze.goal) break;
    for (const next of neighbors(maze, current)) {
      if (!parent.has(next)) { parent.set(next, current); queue.push(next); }
    }
  }
  const path = [];
  for (let x = maze.goal; x !== null; x = parent.get(x)) path.unshift(x);
  return path;
}

for (const difficulty of DIFFICULTIES) {
  test(`${difficulty}: 100 random mazes have reciprocal walls, enclosed edges, and a unique solution`, () => {
    for (let seed = 1; seed <= 100; seed++) {
      const cols = [5,7,9,12,16][seed % 5], rows = seed % 2 ? cols : cols + 1;
      const maze = generateMaze(cols, rows, difficulty, seeded(seed));
      assert.ok(distances(maze).every(d => d >= 0));
      assert.notEqual(maze.start, maze.goal);
      assert.equal(maze.walls.length, cols * rows);
      let edges = 0;
      for (let i = 0; i < maze.walls.length; i++) {
        const x = i % cols, y = Math.floor(i / cols);
        for (const { dx, dy, wall, opposite } of DIRECTIONS) {
          const nx = x + dx, ny = y + dy;
          const open = !(maze.walls[i] & wall);
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) assert.equal(open, false);
          else {
            assert.equal(open, !(maze.walls[ny * cols + nx] & opposite));
            if (open) edges++;
          }
        }
      }
      assert.equal(edges / 2, cols * rows - 1);
      const game = createGame(maze);
      const path = solve(maze);
      for (const next of path.slice(1)) assert.equal(moveTo(game, next), true);
      assert.equal(game.won, true);
      assert.deepEqual(game.trail, path);
      assert.equal(moveTo(game, path.at(-2)), false);
    }
  });
}

test('movement cannot cross walls or leave maze; backtracking erases the trail', () => {
  const maze = generateMaze(5, 5, 'easy', seeded(4)), game = createGame(maze);
  assert.equal(moveBy(game, -1, 0), false);
  assert.equal(moveBy(game, 1, 1), false);
  assert.equal(moveTo(game, maze.goal), false);
  const n = neighbors(maze, game.player)[0];
  assert.equal(moveTo(game, n), true);
  assert.equal(moveTo(game, maze.start), true);
  assert.deepEqual(game.trail, [maze.start]);
  for (const d of DIRECTIONS) if (maze.walls[maze.start] & d.wall) assert.equal(moveBy(game, d.dx, d.dy), false);
});

test('the explorer follows an arbitrary fractional finger position, not cell centers', () => {
  const game = createGame({ cols: 4, rows: 1, walls: new Uint8Array([13, 5, 5, 7]), start: 0, goal: 3 });
  assert.equal(moveToward(game, {x:.77,y:.57}), true);
  assert.deepEqual(game.position, {x:.77,y:.57});
  assert.equal(game.player, 0);
  assert.equal(moveToward(game, {x:1.19,y:.53}), true);
  assert.deepEqual(game.position, {x:1.19,y:.53});
  assert.equal(game.player, 1);
});

test('fast drags stop at walls and resume without re-grabbing', () => {
  const maze = { cols: 3, rows: 1, walls: new Uint8Array([13, 7, 15]), start: 0, goal: 2 };
  const game = createGame(maze);
  assert.equal(moveToward(game, {x:2.5,y:.5}), true);
  assert.equal(game.player, 1);
  assert.ok(game.position.x <= 1.66001 && game.position.x > 1.65);
  assert.ok(canOccupy(maze, game.position));
  assert.equal(moveToward(game, {x:.55,y:.55}), true);
  assert.equal(game.player, 0);
  assert.deepEqual(game.trail, [0]);
  assert.deepEqual(game.position, {x:.55,y:.55});
});

test('fast drags traverse several open cells and win near the star', () => {
  const maze = { cols: 4, rows: 1, walls: new Uint8Array([13, 5, 5, 7]), start: 0, goal: 3 };
  const game = createGame(maze);
  assert.equal(moveToward(game, {x:3.5,y:.5}), true);
  assert.equal(game.won, true);
  assert.deepEqual(game.trail, [0,1,2,3]);
  assert.ok(Math.abs(game.position.x-3.5) <= .38);
});

test('dragging diagonally into a side wall slides down the open corridor', () => {
  const maze = { cols: 2, rows: 2, walls: new Uint8Array([11,15,14,15]), start: 0, goal: 3 };
  const game = createGame(maze);
  moveToward(game, {x:1.5,y:1.5});
  assert.equal(game.player, 2);
  assert.ok(game.position.x <= .66001 && game.position.x > .65);
  assert.ok(Math.abs(game.position.y - 1.5) < 1e-8);
  assert.ok(canOccupy(maze, game.position));
});

test('turning around a corner works without lifting the finger', () => {
  const maze = { cols: 2, rows: 2, walls: new Uint8Array([13,3,15,14]), start: 0, goal: 3 };
  const game = createGame(maze);
  moveToward(game, {x:1.5,y:.5});
  assert.deepEqual(game.position, {x:1.5,y:.5});
  moveToward(game, {x:1.5,y:1.5});
  assert.equal(game.won, true);
  assert.deepEqual(game.trail, [0,1,3]);
});

test('a closed corner cannot be crossed even with a large diagonal drag', () => {
  const maze = { cols: 2, rows: 2, walls: new Uint8Array([15,15,15,15]), start: 0, goal: 3 };
  const game = createGame(maze);
  moveToward(game, {x:1.5,y:1.5});
  assert.equal(game.player, 0);
  assert.ok(game.position.x <= .66001 && game.position.y <= .66001);
  assert.ok(canOccupy(maze, game.position));
});

test('all five difficulty levels can be solved with continuous dragging', () => {
  for (const {size,difficulty} of LEVELS) {
    for (let seed=1; seed<=15; seed++) {
      const maze = generateMaze(size,size,difficulty,seeded(seed));
      const game = createGame(maze);
      for (const next of solve(maze).slice(1)) {
        moveToward(game, {x:next % size + .5,y:Math.floor(next / size) + .5});
        assert.equal(game.player,next);
        assert.ok(canOccupy(maze,game.position));
      }
      assert.equal(game.won,true);
    }
  }
});

test('random fast drags never clip through walls or corrupt the trail', () => {
  for (const {size,difficulty} of LEVELS) {
    const random = seeded(size);
    const maze = generateMaze(size,size,difficulty,random);
    const game = createGame(maze);
    for (let i=0;i<250 && !game.won;i++) {
      moveToward(game, {x:(random()*1.4-.2)*size,y:(random()*1.4-.2)*size});
      assert.ok(canOccupy(maze,game.position));
      assert.equal(cellAt(maze,game.position),game.player);
      assert.equal(game.trail.at(-1),game.player);
      for(let j=1;j<game.trail.length;j++) assert.ok(neighbors(maze,game.trail[j-1]).includes(game.trail[j]));
    }
  }
});

test('difficulty changes route length meaningfully even for the same maze dimensions', () => {
  const avg = (size,difficulty) => {
    const metrics = Array.from({length: 24}, (_,i)=>routeMetrics(generateMaze(size,size,difficulty,seeded(i+1))));
    return {length: metrics.reduce((a,b)=>a+b.length,0)/metrics.length, branches: metrics.reduce((a,b)=>a+b.branches,0)/metrics.length};
  };
  const easy=avg(15,'easy'), medium=avg(15,'medium'), hard=avg(15,'hard');
  assert.ok(hard.length > medium.length*1.5);
  assert.ok(hard.length > easy.length*4);
  assert.ok(hard.branches > easy.branches);
  const levelLengths = LEVELS.map(({size,difficulty}) => avg(size,difficulty).length);
  for (let i=1;i<levelLengths.length;i++) assert.ok(levelLengths[i] > levelLengths[i-1]*1.25);
});
test('rejects invalid dimensions and difficulty', () => {
  assert.throws(() => generateMaze(1, 5), RangeError);
  assert.throws(() => generateMaze(5, 5, 'unknown'), RangeError);
});

test('all configured sizes work and seeds are reproducible', () => {
  for (const size of [5,7,9,12,16]) {
    const a = generateMaze(size, size, 'medium', seeded(42));
    assert.deepEqual(a, generateMaze(size, size, 'medium', seeded(42)));
    assert.equal(distances(a).filter(d => d >= 0).length, size * size);
  }
});

test('drag moving left to an exact cell boundary does not enter early', () => {
  const game = createGame({ cols: 3, rows: 1, walls: new Uint8Array([13, 5, 7]), start: 1, goal: 2 });
  assert.equal(moveToward(game, {x:1,y:.5}), true);
  assert.equal(game.player, 1);
  assert.equal(moveToward(game, {x:.9,y:.5}), true);
  assert.equal(game.player, 0);
});

test('landscape dimensions scale to the viewport without stretching cells', async () => {
  const { dimensionsForLevel } = await import('../dist/maze.js');
  for(let level=1;level<=5;level++) {
    const square=dimensionsForLevel(level,false,2.6);
    const phone=dimensionsForLevel(level,true,2.45);
    const tablet=dimensionsForLevel(level,true,1.55);
    assert.equal(square.cols,square.rows);
    assert.ok(phone.cols > tablet.cols && tablet.cols > square.cols);
    assert.equal(phone.rows,square.rows);
    assert.ok(phone.cols<=40);
    const short=dimensionsForLevel(level,true,3.4);
    assert.ok(short.cols>phone.cols);
    const maze=generateMaze(phone.cols,phone.rows,phone.difficulty,seeded(level));
    assert.ok(distances(maze).every(d=>d>=0));
  }
});

test('game snapshots preserve walls, fractional position, trail, and completion', async () => {
  const { snapshotGame, restoreGame } = await import('../dist/maze.js');
  const maze=generateMaze(12,7,'hard',seeded(10)), game=createGame(maze);
  const path=solve(maze);
  for(const next of path.slice(1,4)) moveTo(game,next);
  moveToward(game,{x:game.position.x+.05,y:game.position.y+.07});
  const serialized=JSON.parse(JSON.stringify(snapshotGame(game)));
  assert.deepEqual(restoreGame(serialized),game);
  for(const next of path.slice(4)) moveTo(game,next);
  assert.equal(game.won,true);
  assert.deepEqual(restoreGame(snapshotGame(game)),game);
  assert.equal(restoreGame({...serialized,player:-1}),null);
  assert.equal(restoreGame({...serialized,position:{x:-1,y:0}}),null);
  assert.equal(restoreGame({...serialized,trail:[maze.goal]}),null);
  assert.equal(restoreGame({...serialized,maze:{...serialized.maze,walls:[]}}),null);
});


test('touch grab has a generous physical minimum without shrinking on dense mazes', async () => {
  const { canGrabExplorer, MIN_TOUCH_GRAB_RADIUS_PX } = await import('../dist/maze.js');
  const game = createGame(generateMaze(16,16,'hard',seeded(7)));
  assert.equal(MIN_TOUCH_GRAB_RADIUS_PX,36);
  for(const unit of [12,18,24,32,42]) {
    const near={x:game.position.x+35/unit,y:game.position.y};
    assert.ok(canGrabExplorer(game,near,unit,'touch'));
    const far={x:game.position.x+Math.max(37/unit,.91),y:game.position.y};
    assert.equal(canGrabExplorer(game,far,unit,'touch'),false);
  }
  assert.equal(canGrabExplorer(game,{x:1.5,y:.5},24,'mouse'),false);
  assert.ok(canGrabExplorer(game,{x:1.5,y:.5},24,'touch'));
  assert.equal(canGrabExplorer(game,{x:NaN,y:0},24,'touch'),false);
});

function corridorMaze(cols, rows, points) {
  const cells=points.map(([x,y])=>y*cols+x);
  const walls=new Uint8Array(cols*rows).fill(15);
  for(let i=1;i<cells.length;i++){
    const [x1,y1]=points[i-1], [x2,y2]=points[i];
    const d=DIRECTIONS.find(d=>d.dx===x2-x1 && d.dy===y2-y1);
    assert.ok(d);
    walls[cells[i-1]] &= ~d.wall;
    walls[cells[i]] &= ~d.opposite;
  }
  return {cols,rows,walls,start:cells[0],goal:cells.at(-1)};
}

test('corner assist catches up when a finger cuts across an inside wall', () => {
  const maze=corridorMaze(3,4,[[0,0],[1,0],[1,1],[1,2],[1,3]]);
  const game=createGame(maze);
  moveToward(game,{x:1.21,y:.94});
  assert.equal(game.player,1);
  moveToward(game,{x:1.24,y:1.55});
  assert.equal(game.player,4);
  assert.ok(Math.abs(game.position.y-1.55)<.02);
  assert.ok(game.position.x>=1.3399 && game.position.x<=1.51);
  assert.ok(canOccupy(maze,game.position));
  assert.deepEqual(game.trail,[0,1,4]);
});

test('dragging far ahead down the next straight corridor still rounds the nearby corner', () => {
  const maze=corridorMaze(3,7,[[0,0],[1,0],[1,1],[1,2],[1,3],[1,4],[1,5],[1,6]]);
  const game=createGame(maze);
  moveToward(game,{x:1.24,y:5.5});
  assert.equal(game.player,16);
  assert.ok(Math.abs(game.position.y-5.5)<.02);
  assert.ok(canOccupy(maze,game.position));
  assert.deepEqual(game.trail,[0,1,4,7,10,13,16]);
});

test('a finger slightly past the side of an open corner can still guide the explorer', () => {
  const maze=corridorMaze(3,4,[[0,0],[1,0],[1,1],[1,2],[1,3]]);
  const game=createGame(maze);
  moveToward(game,{x:1.18,y:.65});
  // This point lies 0.08 cells outside the corridor, past its left wall.
  moveToward(game,{x:.92,y:1.5});
  assert.equal(game.player,4);
  assert.ok(Math.abs(game.position.y-1.5)<.02);
  assert.ok(game.position.x>=1.3399);
  assert.ok(canOccupy(maze,game.position));
});

test('the corner assist works in all eight mirrored or rotated orientations', () => {
  const transforms=[
    ([x,y])=>[x,y],([x,y])=>[3-x,y],([x,y])=>[x,3-y],([x,y])=>[3-x,3-y],
    ([x,y])=>[y,x],([x,y])=>[3-y,x],([x,y])=>[y,3-x],([x,y])=>[3-y,3-x],
  ];
  // Transform cell centers, then transform the off-center touch coordinates
  // consistently (the center-to-center reflection uses a width of four).
  for(const transform of transforms){
    const points=[[0,0],[1,0],[1,1],[1,2],[1,3]].map(transform);
    const maze=corridorMaze(4,4,points);
    const game=createGame(maze);
    const aim=transform([.74,1.05]);
    moveToward(game,{x:aim[0]+.5,y:aim[1]+.5});
    assert.equal(game.player,points[2][1]*4+points[2][0]);
    assert.ok(canOccupy(maze,game.position));
  }
});

test('corner assist never solves a U-turn detour behind a closed wall', () => {
  const maze=corridorMaze(2,2,[[0,0],[0,1],[1,1],[1,0]]);
  const game=createGame(maze);
  for(let i=0;i<4;i++)moveToward(game,{x:1.5,y:.5});
  assert.equal(game.player,0);
  assert.equal(game.won,false);
  assert.deepEqual(game.trail,[0]);
  assert.ok(canOccupy(maze,game.position));
});

test('corner guidance does not overshoot a finger just entering a cell', () => {
  const maze=corridorMaze(3,4,[[0,0],[1,0],[1,1],[1,2],[1,3]]);
  const game=createGame(maze);
  moveToward(game,{x:1.22,y:.7});
  moveToward(game,{x:1.24,y:1.03});
  assert.equal(game.player,4);
  assert.ok(Math.abs(game.position.y-1.03)<.02);
  assert.ok(canOccupy(maze,game.position));
});

test('invalid serialized shapes are rejected at the runtime boundary', async () => {
  const { snapshotGame, restoreGame } = await import('../dist/maze.js');
  const valid = snapshotGame(createGame(generateMaze(5, 5)));
  for (const snapshot of [
    null, [], 'invalid', {}, { ...valid, maze: null },
    { ...valid, maze: { ...valid.maze, cols: '5' } },
    { ...valid, position: { x: '0.5', y: 0.5 } },
    { ...valid, trail: ['0'] },
    { ...valid, won: 0 },
  ]) assert.equal(restoreGame(snapshot), null);
  assert.deepEqual(snapshotGame(restoreGame(JSON.parse(JSON.stringify(valid)))), valid);
});

test('wide landscape maze snapshots round-trip at the new bounded sizes', async () => {
  const { dimensionsForLevel, snapshotGame, restoreGame } = await import('../dist/maze.js');
  const { cols, rows, difficulty } = dimensionsForLevel(5,true,4.5);
  assert.equal(cols,64);
  assert.equal(rows,16);
  const maze=generateMaze(cols,rows,difficulty,seeded(42));
  assert.ok(distances(maze).every(d=>d>=0));
  const snap=snapshotGame(createGame(maze));
  assert.deepEqual(snapshotGame(restoreGame(snap)),snap);
  assert.throws(()=>generateMaze(65,16),RangeError);
  assert.throws(()=>generateMaze(16,41),RangeError);
});
