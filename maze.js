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

export const LEVELS = [
  { size: 5, difficulty: 'easy' },
  { size: 7, difficulty: 'medium' },
  { size: 9, difficulty: 'medium' },
  { size: 12, difficulty: 'hard' },
  { size: 16, difficulty: 'hard' },
];
export const PLAYER_RADIUS = .27;
const COLLISION_RADIUS = .34;

function buildTree(cols, rows, newestBias, random) {
  const count = cols * rows, walls = new Uint8Array(count).fill(15);
  const seen = new Uint8Array(count), active = [0];
  seen[0] = 1;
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
  return { cols, rows, walls, start: 0, goal: count - 1 };
}

// A tree has exactly one path between any two cells. Root it at the explorer:
// every off-path child is a wrong turn, and its subtree depth measures how
// far a player could travel down that wrong turn before reaching a dead end.
function routeProfiler(maze) {
  const count = maze.cols * maze.rows;
  const parent = new Int32Array(count).fill(-1), depth = new Uint16Array(count);
  const children = Array.from({ length: count }, () => []);
  const queue = [maze.start];
  parent[maze.start] = maze.start;
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i];
    for (const next of neighbors(maze, current)) {
      if (parent[next] !== -1) continue;
      parent[next] = current;
      children[current].push(next);
      queue.push(next);
    }
  }
  for (let i = queue.length - 1; i >= 0; i--) {
    const current = queue[i];
    for (const child of children[current]) depth[current] = Math.max(depth[current], 1 + depth[child]);
  }
  return goal => {
    const path = [goal];
    for (let node = goal; node !== maze.start;) {
      node = parent[node];
      path.push(node);
    }
    path.reverse();
    let branches = 0, decoyDepth = 0, turns = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const current = path[i], next = path[i + 1];
      for (const child of children[current]) {
        if (child === next) continue;
        branches++;
        decoyDepth += Math.min(10, 1 + depth[child]);
      }
      if (i > 0 && next - current !== current - path[i - 1]) turns++;
    }
    return { length: path.length - 1, branches, decoyDepth, turns };
  };
}

export function routeMetrics(maze) {
  return routeProfiler(maze)(maze.goal);
}

export function generateMaze(cols, rows, difficulty = 'easy', random = Math.random) {
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2 || cols > 40 || rows > 40) {
    throw new RangeError('Maze dimensions must be between 2 and 40.');
  }
  if (!DIFFICULTIES.includes(difficulty)) throw new RangeError('Unknown difficulty');
  // Choose from multiple complete mazes and potential exits, instead of
  // merely changing the generation algorithm's bias. A high Hard score
  // requires a long winding route with meaningful wrong turns.
  const trials = { easy: 3, medium: 6, hard: 32 }[difficulty];
  let bestMaze = null, bestScore = -Infinity;
  for (let trial = 0; trial < trials; trial++) {
    const bias = difficulty === 'easy' ? .12 + random() * .20
      : difficulty === 'medium' ? .55 + random() * .25
      : .70 + random() * .30;
    const maze = buildTree(cols, rows, bias, random);
    const profile = routeProfiler(maze);
    for (let goal = 1; goal < cols * rows; goal++) {
      const x = goal % cols, y = Math.floor(goal / cols);
      if (!((x === cols - 1 && y >= Math.floor(rows / 2)) ||
            (y === rows - 1 && x >= Math.floor(cols / 2)))) continue;
      const metrics = profile(goal);
      const { length, branches, decoyDepth, turns } = metrics;
      const score = difficulty === 'easy'
        ? -(length + .6 * branches + .1 * decoyDepth)
        : difficulty === 'medium'
          ? -Math.abs(length - cols * rows * .36) + .35 * branches + .05 * decoyDepth
          : length + 3 * branches + .8 * decoyDepth + .4 * turns -
            5 * Math.max(0, cols * rows * .48 - length);
      if (score > bestScore) {
        bestScore = score;
        bestMaze = { ...maze, goal };
      }
    }
  }
  return bestMaze;
}

function center(maze, index) {
  return { x: index % maze.cols + .5, y: Math.floor(index / maze.cols) + .5 };
}

export function createGame(maze) {
  return { maze, player: maze.start, position: center(maze, maze.start), trail: [maze.start], won: false };
}

function enterCell(game, next) {
  if (next === game.player) return true;
  if (!neighbors(game.maze, game.player).includes(next)) return false;
  game.player = next;
  if (game.trail.at(-2) === next) game.trail.pop();
  else game.trail.push(next);
  return true;
}

export function moveTo(game, next) {
  if (game.won || next === game.player || !enterCell(game, next)) return false;
  game.position = center(game.maze, next);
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

// The visible explorer stays small enough to fit between walls, but a
// child's finger only needs to land near it. Use a physical screen-space
// target so it remains forgiving even when maze cells get very small.
export const MIN_TOUCH_GRAB_RADIUS_PX = 36;

export function canGrabExplorer(game, point, cellPixels, pointerType = 'touch') {
  if (game.won || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !(cellPixels > 0)) return false;
  const isTouch = pointerType !== 'mouse';
  const radius = isTouch ? Math.max(.9, MIN_TOUCH_GRAB_RADIUS_PX / cellPixels) : .75;
  return cellAt(game.maze, point) === game.player ||
    Math.hypot(point.x - game.position.x, point.y - game.position.y) <= radius;
}


const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Circle-versus-segment collision: the explorer fits in a corridor but its
// body (including the visible wall thickness) cannot overlap a wall.
export function canOccupy(maze, point) {
  const { x, y } = point, r = COLLISION_RADIUS, { cols, rows, walls } = maze;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < r || y < r || x > cols - r || y > rows - r) return false;
  const hit = (ax, ay, bx, by) => {
    const dx = x - clamp(x, ax, bx), dy = y - clamp(y, ay, by);
    return dx * dx + dy * dy < r * r - 1e-10;
  };
  for (let cy = Math.max(0, Math.floor(y - r)); cy <= Math.min(rows - 1, Math.floor(y + r)); cy++) {
    for (let cx = Math.max(0, Math.floor(x - r)); cx <= Math.min(cols - 1, Math.floor(x + r)); cx++) {
      const wall = walls[cy * cols + cx];
      if ((wall & 1 && hit(cx, cy, cx + 1, cy)) ||
          (wall & 2 && hit(cx + 1, cy, cx + 1, cy + 1)) ||
          (wall & 4 && hit(cx, cy + 1, cx + 1, cy + 1)) ||
          (wall & 8 && hit(cx, cy, cx, cy + 1))) return false;
    }
  }
  return true;
}

function updatePosition(game, point) {
  const cell = cellAt(game.maze, point);
  if (cell < 0 || !enterCell(game, cell)) return false;
  game.position = point;
  if (cell === game.maze.goal) {
    const goal = center(game.maze, cell);
    game.won = Math.hypot(point.x - goal.x, point.y - goal.y) <= .38;
  }
  return true;
}

// Sweep in small increments, trying each axis independently. If the x-axis
// is blocked, y can still slide along the wall (and vice versa). The target
// is absolute finger position, so movement resumes without re-grabbing.
export function moveToward(game, target) {
  if (game.won || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return false;
  const { cols, rows } = game.maze;
  const x = clamp(target.x, COLLISION_RADIUS, cols - COLLISION_RADIUS);
  const y = clamp(target.y, COLLISION_RADIUS, rows - COLLISION_RADIUS);
  const dx = x - game.position.x, dy = y - game.position.y;
  const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / .045);
  if (!steps) return false;
  const stepX = dx / steps, stepY = dy / steps;
  let moved = false;

  function advance(axis, delta) {
    if (Math.abs(delta) < 1e-8 || game.won) return false;
    const origin = game.position;
    const candidate = { ...origin, [axis]: origin[axis] + delta };
    if (canOccupy(game.maze, candidate)) return updatePosition(game, candidate);
    // Move right up to the wall rather than stopping a visible step away.
    let lo = 0, hi = 1;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      const p = { ...origin, [axis]: origin[axis] + delta * mid };
      if (canOccupy(game.maze, p)) lo = mid; else hi = mid;
    }
    if (lo < .005) return false;
    return updatePosition(game, { ...origin, [axis]: origin[axis] + delta * lo });
  }
  for (let i = 0; i < steps && !game.won; i++) {
    let xMoved, yMoved;
    if (Math.abs(stepX) >= Math.abs(stepY)) {
      xMoved = advance('x', stepX);
      yMoved = advance('y', stepY);
    } else {
      yMoved = advance('y', stepY);
      xMoved = advance('x', stepX);
    }
    moved ||= xMoved || yMoved;
    if (!xMoved && !yMoved) break;
  }
  // Remove insignificant floating-point accumulation at an unobstructed target.
  if (!game.won && Math.hypot(game.position.x - x, game.position.y - y) < 1e-8 && canOccupy(game.maze, { x, y })) {
    updatePosition(game, { x, y });
  }
  return moved;
}

// A rectangular landscape board uses the same cell height as its portrait
// difficulty, adding columns to fill the available space.
export function dimensionsForLevel(level, landscape, aspect = 1) {
  const { size, difficulty } = LEVELS[level - 1];
  const ratio = Number.isFinite(aspect) ? Math.max(1.25, Math.min(2.7, aspect)) : 1.7;
  const cols = landscape ? Math.min(40, Math.max(size + 1, Math.round(size * ratio))) : size;
  return { cols, rows: size, difficulty };
}

export function snapshotGame(game) {
  return {
    maze: { ...game.maze, walls: Array.from(game.maze.walls) },
    player: game.player,
    position: { ...game.position },
    trail: [...game.trail],
    won: game.won,
  };
}

// Treat browser storage as untrusted input. Restore only coherent mazes and
// positions; invalid/missing saves are regenerated without affecting others.
export function restoreGame(snapshot) {
  try {
    const { maze: data, player, position, trail, won } = snapshot;
    const { cols, rows, start, goal, walls } = data;
    if (![cols, rows].every(n => Number.isInteger(n) && n >= 2 && n <= 40)) return null;
    const count = cols * rows;
    const validCell = n => Number.isInteger(n) && n >= 0 && n < count;
    if (!validCell(start) || !validCell(goal) || start === goal || !validCell(player)) return null;
    if (!Array.isArray(walls) || walls.length !== count || !walls.every(w => Number.isInteger(w) && w >= 0 && w <= 15)) return null;
    if (!Array.isArray(trail) || !trail.length || trail.length > count || trail[0] !== start || trail.at(-1) !== player || !trail.every(validCell) || new Set(trail).size !== trail.length) return null;
    if (typeof won !== 'boolean' || !position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
    const maze = { cols, rows, start, goal, walls: Uint8Array.from(walls) };
    let passages = 0;
    for (let i = 0; i < count; i++) {
      const x = i % cols, y = Math.floor(i / cols);
      for (const { dx, dy, wall, opposite } of DIRECTIONS) {
        const nx = x + dx, ny = y + dy;
        const open = !(maze.walls[i] & wall);
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
          if (open) return null;
        } else {
          if (open !== !(maze.walls[ny * cols + nx] & opposite)) return null;
          if (open) passages++;
        }
      }
    }
    if (passages !== 2 * (count - 1) || distances(maze).some(d => d < 0)) return null;
    for (let i = 1; i < trail.length; i++) if (!neighbors(maze, trail[i - 1]).includes(trail[i])) return null;
    if (cellAt(maze, position) !== player || !canOccupy(maze, position)) return null;
    const target = center(maze, goal);
    if (won !== (player === goal && Math.hypot(position.x - target.x, position.y - target.y) <= .38)) return null;
    return { maze, player, position: { ...position }, trail: [...trail], won };
  } catch {
    return null;
  }
}
