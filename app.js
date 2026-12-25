import { generateMaze, createGame, moveBy, moveToward, cellAt, LEVELS, PLAYER_RADIUS } from './maze.js';

const $ = id => document.getElementById(id);
const canvas = $('maze'), ctx = canvas.getContext('2d');
const levelButtons = [...document.querySelectorAll('.level-button')];
const preferencesKey = 'little-mazes.preferences.v1';


function loadPreferences() {
  try {
    const p = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
    // Preserve the previous score and migrate the old difficulty menu.
    const legacyLevel = p.difficulty === 'hard' ? 5 : p.difficulty === 'medium' ? 3 : p.size > 5 ? 2 : 1;
    return {
      level: Number.isInteger(p.level) && p.level >= 1 && p.level <= LEVELS.length ? p.level : legacyLevel,
      score: Number.isSafeInteger(p.score) && p.score >= 0 ? p.score : 0,
    };
  } catch { return { level: 1, score: 0 }; }
}
const prefs = loadPreferences();
function savePreferences() {
  try { localStorage.setItem(preferencesKey, JSON.stringify(prefs)); } catch { /* Play still works. */ }
}

$('score').textContent = prefs.score;
let game, pointer = null, finger = null;
let layout = { size: 1, margin: 1, unit: 1 };

function freshMaze(regenerate = true) {
  const { size, difficulty } = LEVELS[prefs.level - 1];
  if (regenerate || !game) game = createGame(generateMaze(size, size, difficulty));
  else game = createGame(game.maze);
  if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  pointer = null; finger = null;
  $('win').hidden = true;
  for (const button of levelButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.level) === prefs.level));

  draw();
}

function center(index) {
  return [index % game.maze.cols + .5, Math.floor(index / game.maze.cols) + .5];
}

function star(x, y, outer, inner) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? inner : outer;
    const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function draw() {
  if (!game) return;
  canvas.classList.toggle("is-dragging", pointer !== null && !game.won);
  const width = canvas.clientWidth;
  if (width <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixels = Math.round(width * dpr);
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  const { cols, rows, walls, start, goal } = game.maze;
  const scale = canvas.width / width;
  const wall = Math.max(1.2, Math.min(5.5, width / cols * .085));
  const margin = wall * .6;
  const unit = (width - margin * 2) / cols;
  layout = { size: width, margin, unit };
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, width);
  ctx.translate(margin, margin);
  ctx.scale(unit, unit);
  ctx.fillStyle = '#fefcf3';
  ctx.fillRect(0, 0, cols, rows);

  // Subtle alternating path cells support spatial orientation.
  ctx.fillStyle = '#f5f4e9';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) if ((x + y) % 2 === 0) ctx.fillRect(x, y, 1, 1);
  }
  const [sx, sy] = center(start);
  ctx.fillStyle = '#dcecdc'; ctx.fillRect(sx - .44, sy - .44, .88, .88);
  const [gx, gy] = center(goal);
  ctx.fillStyle = '#fff1bc'; ctx.fillRect(gx - .46, gy - .46, .92, .92);

  // Trail disappears as the explorer backtracks.
  if (game.trail.length > 1 || Math.hypot(game.position.x - sx, game.position.y - sy) > .01) {
    ctx.beginPath();
    for (let i = 0; i < game.trail.length; i++) {
      const [x, y] = center(game.trail[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.lineTo(game.position.x, game.position.y);
    ctx.strokeStyle = pointer !== null ? '#69bc91' : '#aad8bc'; ctx.lineWidth = pointer !== null ? .30 : .24; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }

  ctx.strokeStyle = '#35594e'; ctx.lineWidth = wall / unit; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < walls.length; i++) {
    const x = i % cols, y = Math.floor(i / cols), w = walls[i];
    if (w & 1) { ctx.moveTo(x, y); ctx.lineTo(x + 1, y); }
    if (w & 8) { ctx.moveTo(x, y); ctx.lineTo(x, y + 1); }
    if (x === cols - 1 && w & 2) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + 1); }
    if (y === rows - 1 && w & 4) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 1, y + 1); }
  }
  ctx.stroke();

  if (!game.won) {
    star(gx, gy + .035, .34, .16); ctx.fillStyle = '#d99b28'; ctx.fill();
    star(gx, gy, .34, .16); ctx.fillStyle = '#f7c54c'; ctx.fill();
    ctx.strokeStyle = '#c1801e'; ctx.lineWidth = .025; ctx.stroke();
  }

  const { x: px, y: py } = game.position;
  if (pointer !== null && !game.won) {
    // A high-contrast halo confirms that the explorer is grabbed even
    // when the fingertip covers it or the explorer is blocked by a wall.
    ctx.beginPath(); ctx.arc(px, py, .45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(65, 164, 115, .20)'; ctx.fill();
    ctx.beginPath(); ctx.arc(px, py, .38, 0, Math.PI * 2);
    ctx.strokeStyle = '#177351'; ctx.lineWidth = .045; ctx.stroke();
    ctx.beginPath(); ctx.arc(px, py, .335, 0, Math.PI * 2);
    ctx.strokeStyle = '#fffdf7'; ctx.lineWidth = .045; ctx.stroke();
    if (finger && Math.hypot(finger.x - px, finger.y - py) > .4 &&
        finger.x >= 0 && finger.y >= 0 && finger.x <= cols && finger.y <= rows) {
      ctx.beginPath(); ctx.arc(finger.x, finger.y, .14, 0, Math.PI * 2);
      ctx.strokeStyle = '#d28d2c'; ctx.lineWidth = .045; ctx.stroke();
    }
  }
  ctx.fillStyle = '#23604c'; ctx.beginPath(); ctx.arc(px, py + .025, PLAYER_RADIUS, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = pointer !== null ? '#3ab87e' : '#53a779'; ctx.beginPath(); ctx.arc(px, py, PLAYER_RADIUS, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#23604c'; ctx.lineWidth = .025; ctx.stroke();
  ctx.fillStyle = '#f4f8e9';
  for (const ex of [-.11, .11]) { ctx.beginPath(); ctx.arc(px + ex, py - .065, .072, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#203f36';
  for (const ex of [-.11, .11]) { ctx.beginPath(); ctx.arc(px + ex + .012, py - .06, .032, 0, Math.PI * 2); ctx.fill(); }
  ctx.beginPath(); ctx.arc(px, py + .04, .09, .08, Math.PI - .08); ctx.strokeStyle = '#203f36'; ctx.lineWidth = .027; ctx.stroke();
}

function afterMove() {
  draw();
  if (!game.won) return;
  prefs.score++;
  savePreferences();
  $('score').textContent = prefs.score;
  vibrate([25, 35, 25]);
  $('win').hidden = false;
  $('next').focus({ preventScroll: true });
}

function vibrate(pattern) {
  try { navigator.vibrate?.(pattern); } catch { /* Optional haptics; visual feedback always works. */ }
}

function point(event) {
  const r = canvas.getBoundingClientRect();
  return { x: ((event.clientX - r.left) * layout.size / r.width - layout.margin) / layout.unit,
    y: ((event.clientY - r.top) * layout.size / r.height - layout.margin) / layout.unit };
}
canvas.addEventListener('pointerdown', event => {
  if (game.won || pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const p = point(event);
  const close = Math.hypot(p.x - game.position.x, p.y - game.position.y) <= .75;
  if (cellAt(game.maze, p) !== game.player && !close) return;
  pointer = event.pointerId; finger = p;
  canvas.setPointerCapture(pointer);
  event.preventDefault();
  // Put the explorer under the finger, not at the cell center.
  if (event.pointerType === 'touch') vibrate(12);
  if (moveToward(game, p)) afterMove(); else draw();
});

function drag(event) {
  if (pointer !== event.pointerId || game.won) return;
  const samples = event.getCoalescedEvents?.() || [];
  let moved = false;
  for (const sample of [...samples, event]) {
    if (game.won) break;
    finger = point(sample);
    moved = moveToward(game, finger) || moved;
  }
  if (moved) afterMove(); else draw();
}
canvas.addEventListener('pointermove', drag);
canvas.addEventListener('pointerup', event => {
  drag(event);
  release(event);
});
function release(event) {
  if (pointer === event.pointerId) { pointer = null; finger = null; draw(); }
}
for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
canvas.addEventListener('keydown', event => {
  const direction = { ArrowUp: [0,-1], ArrowRight: [1,0], ArrowDown: [0,1], ArrowLeft: [-1,0] }[event.key];
  if (!direction) return;
  event.preventDefault();
  if (moveBy(game, ...direction)) afterMove();
});

for (const button of levelButtons) {
  button.addEventListener('click', () => {
    const level = Number(button.dataset.level);
    if (level === prefs.level) return;
    prefs.level = level;
    savePreferences();
    freshMaze();
  });
}
$('restart').addEventListener('click', () => freshMaze(false));
$('new-maze').addEventListener('click', () => freshMaze());
$('next').addEventListener('click', () => { freshMaze(); canvas.focus({ preventScroll: true }); });
new ResizeObserver(draw).observe(canvas);
freshMaze();

const connection = $('connection');
function offlineReady() {
  connection.textContent = 'Ready for offline play · v0.2';
  connection.classList.add('ready');
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => {
    if (navigator.serviceWorker.controller) offlineReady();
    navigator.serviceWorker.addEventListener('controllerchange', offlineReady);
    navigator.serviceWorker.ready.then(() => {
      if (navigator.serviceWorker.controller) offlineReady();
    });
  }).catch(() => { connection.textContent = 'Offline setup unavailable'; });
} else {
  connection.textContent = 'Offline setup requires HTTPS';
}
