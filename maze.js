export const DIRECTIONS = [
  { dx: 0, dy: -1, wall: 1, opposite: 4 },
  { dx: 1, dy: 0, wall: 2, opposite: 8 },
  { dx: 0, dy: 1, wall: 4, opposite: 1 },
  { dx: -1, dy: 0, wall: 8, opposite: 2 },
];

export const DIFFICULTIES = ['easy', 'medium', 'hard'];

export function neighbors(maze, index) {
  const { cols, rows, walls } = maze;
  const x = index % cols, y = Math.floor(index / cols);
  return DIRECTIONS.flatMap(({ dx, dy, wall }) => {
    const nx = x + dx, ny = y + dy;
    return nx >= 0 && nx < cols && ny >= 0 && ny < rows && !(walls[index] & wall)
      ? [ny * cols + nx] : [];
  });
}

export function distances(maze, start = maze.start) {
  const result = Array(maze.cols * maze.rows).fill(-1);
  result[start] = 0;
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    for (const n of neighbors(maze, queue[i])) {
      if (result[n] === -1) {
        result[n] = result[queue[i]] + 1;
        queue.push(n);
      }
    }
  }
  return result;
}

export function generateMaze(cols, rows, difficulty = 'easy', random = Math.random) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2 || cols > 40 || rows > 40) {
    throw new RangeError('Maze dimensions must be between 2 and 40.');
  }
  if (!DIFFICULTIES.includes(difficulty)) throw new RangeError('Unknown difficulty');
  const count = cols * rows, walls = new Uint8Array(count).fill(15);
  const seen = new Uint8Array(count), active = [0];
  seen[0] = 1;
  // Growing-tree algorithm: a newest-cell bias creates longer winding passages.
  const newestBias = { easy: 0.15, medium: 0.65, hard: 0.95 }[difficulty];
  while (active.length) {
    const k = random() < newestBias ? active.length - 1 : Math.floor(random() * active.length);
    const current = active[k], x = current % cols, y = Math.floor(current / cols);
    const options = DIRECTIONS.flatMap(d => {
      const nx = x + d.dx, ny = y + d.dy, next = ny * cols + nx;
      return nx >= 0 && nx < cols && ny >= 0 && ny < rows && !seen[next] ? [{ ...d, next }] : [];
    });
    if (!options.length) { active.splice(k, 1); continue; }
    const d = options[Math.floor(random() * options.length)];
    walls[current] &= ~d.wall;
    walls[d.next] &= ~d.opposite;
    seen[d.next] = 1;
    active.push(d.next);
  }
  const maze = { cols, rows, walls, start: 0, goal: count - 1 };
  // Pick an exit on the far edges, with progressively longer solution paths.
  const distance = distances(maze);
  const candidates = Array.from({ length: count }, (_, i) => i).filter(i =>
    (i % cols === cols - 1 && Math.floor(i / cols) >= Math.floor(rows / 2)) ||
    (Math.floor(i / cols) === rows - 1 && i % cols >= Math.floor(cols / 2))
  ).sort((a, b) => distance[a] - distance[b]);
  const percentile = { easy: 0, medium: 0.6, hard: 1 }[difficulty];
  maze.goal = candidates[Math.round((candidates.length - 1) * percentile)];
  return maze;
}

export function createGame(maze) {
  return { maze, player: maze.start, trail: [maze.start], won: false };
}

export function moveTo(game, next) {
  if (game.won || !neighbors(game.maze, game.player).includes(next)) return false;
  game.player = next;
  if (game.trail.at(-2) === next) game.trail.pop();
  else game.trail.push(next);
  game.won = next === game.maze.goal;
  return true;
}

export function moveBy(game, dx, dy) {
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const { cols, rows } = game.maze;
  const x = game.player % cols + dx, y = Math.floor(game.player / cols) + dy;
  if (x < 0 || x >= cols || y < 0 || y >= rows) return false;
  return moveTo(game, y * cols + x);
}

export function cellAt(maze, point) {
  const x = Math.floor(point.x), y = Math.floor(point.y);
  return x >= 0 && x < maze.cols && y >= 0 && y < maze.rows ? y * maze.cols + x : -1;
}

// Grid traversal enumerates all boundary crossings in order, so even a fast
// swipe cannot skip a wall. Corner crossings are handled conservatively.
export function followSegment(game, from, to) {
  if (game.won || cellAt(game.maze, from) !== game.player) return false;
  const dx = to.x - from.x, dy = to.y - from.y;
  const stepX = Math.sign(dx), stepY = Math.sign(dy);
  let x = Math.floor(from.x), y = Math.floor(from.y);
  let tx = dx ? ((stepX > 0 ? x + 1 : x) - from.x) / dx : Infinity;
  let ty = dy ? ((stepY > 0 ? y + 1 : y) - from.y) / dy : Infinity;
  const dtx = dx ? 1 / Math.abs(dx) : Infinity;
  const dty = dy ? 1 / Math.abs(dy) : Infinity;
  let moved = false;
  const targetX = Math.floor(to.x), targetY = Math.floor(to.y);
  while ((x !== targetX || y !== targetY) && Math.min(tx, ty) <= 1) {
    // No diagonal corner jumps.
    if (Math.abs(tx - ty) < 1e-9) break;
    if (tx < ty) {
      if (!moveBy(game, stepX, 0)) break;
      x += stepX; tx += dtx;
    } else {
      if (!moveBy(game, 0, stepY)) break;
      y += stepY; ty += dty;
    }
    moved = true;
    if (game.won) break;
  }
  return moved;
}
