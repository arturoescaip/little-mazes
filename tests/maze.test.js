import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTIONS, DIFFICULTIES, generateMaze, neighbors, distances, createGame, moveTo, moveBy, followSegment } from '../maze.js';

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
      const cols = [5,7,9,12,15][seed % 5], rows = seed % 2 ? cols : cols + 1;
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

test('fast swipes stop at walls and cannot teleport', () => {
  // Three horizontal cells with only the first passage open.
  const maze = { cols: 3, rows: 1, walls: new Uint8Array([13, 7, 15]), start: 0, goal: 2 };
  const game = createGame(maze);
  assert.equal(followSegment(game, {x:.5,y:.5}, {x:2.5,y:.5}), true);
  assert.equal(game.player, 1);
  assert.equal(followSegment(game, {x:2.5,y:.5}, {x:1.5,y:.5}), false);
  assert.equal(game.player, 1);
  assert.equal(followSegment(game, {x:1.5,y:.5}, {x:.5,y:.5}), true);
  assert.equal(game.player, 0);
});

test('fast swipes can traverse several open cells and win', () => {
  const maze = { cols: 4, rows: 1, walls: new Uint8Array([13, 5, 5, 7]), start: 0, goal: 3 };
  const game = createGame(maze);
  assert.equal(followSegment(game, {x:.5,y:.5}, {x:3.5,y:.5}), true);
  assert.equal(game.won, true);
  assert.deepEqual(game.trail, [0,1,2,3]);
});

test('diagonal corner crossings do not teleport', () => {
  const game = createGame(generateMaze(5, 5, 'easy', seeded(2)));
  assert.equal(followSegment(game, {x:.5,y:.5}, {x:1.5,y:1.5}), false);
  assert.equal(game.player, 0);
});

test('rejects invalid dimensions and difficulty', () => {
  assert.throws(() => generateMaze(1, 5), RangeError);
  assert.throws(() => generateMaze(5, 5, 'unknown'), RangeError);
});

test('all configured sizes work and seeds are reproducible', () => {
  for (const size of [5,7,9,12,15]) {
    const a = generateMaze(size, size, 'medium', seeded(42));
    assert.deepEqual(a, generateMaze(size, size, 'medium', seeded(42)));
    assert.equal(distances(a).filter(d => d >= 0).length, size * size);
  }
});

test('touch moving left to an exact cell boundary does not enter early', () => {
  const game = createGame({ cols: 3, rows: 1, walls: new Uint8Array([13, 5, 7]), start: 1, goal: 2 });
  assert.equal(followSegment(game, {x:1.5,y:.5}, {x:1,y:.5}), false);
  assert.equal(game.player, 1);
  assert.equal(followSegment(game, {x:1,y:.5}, {x:.9,y:.5}), true);
  assert.equal(game.player, 0);
});
