import { generateMaze, createGame, moveBy, followSegment, cellAt } from './maze.js';

const $ = id => document.getElementById(id);
const canvas = $('maze'), ctx = canvas.getContext('2d');
const sizeInput = $('size'), difficultyInput = $('difficulty');
const preferencesKey = 'little-mazes.preferences.v1';
const sizes = [5, 7, 9, 12, 15];

function loadPreferences() {
  try {
    const p = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
    return {
      size: sizes.includes(p.size) ? p.size : 5,
      difficulty: ['easy', 'medium', 'hard'].includes(p.difficulty) ? p.difficulty : 'easy',
      score: Number.isSafeInteger(p.score) && p.score >= 0 ? p.score : 0,
    };
  } catch { return { size: 5, difficulty: 'easy', score: 0 }; }
}
const prefs = loadPreferences();
function savePreferences() {
  try { localStorage.setItem(preferencesKey, JSON.stringify(prefs)); } catch { /* Play still works. */ }
}

sizeInput.value = String(prefs.size);
difficultyInput.value = prefs.difficulty;
$('score').textContent = prefs.score;
let game, pointer = null, previous = null;
let layout = { size: 1, margin: 1, unit: 1 };

function freshMaze(regenerate = true) {
  if (regenerate || !game) game = createGame(generateMaze(prefs.size, prefs.size, prefs.difficulty));
  else game = createGame(game.maze);
  if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  pointer = null; previous = null;
  $('win').hidden = true;
  $('level').textContent = prefs.difficulty[0].toUpperCase() + prefs.difficulty.slice(1) + ' · ' + prefs.size + ' × ' + prefs.size;
  $('hint').innerHTML = '<span class="dot"></span> Drag your explorer to the star.';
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
  const width = canvas.clientWidth;
  if (width <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixels = Math.round(width * dpr);
  if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
  const { cols, rows, walls, start, goal } = game.maze;
  const scale = canvas.width / width;
  const wall = Math.max(2.2, Math.min(5.5, width / cols * .09));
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
  if (game.trail.length > 1) {
    ctx.beginPath();
    for (let i = 0; i < game.trail.length; i++) {
      const [x, y] = center(game.trail[i]);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#aad8bc'; ctx.lineWidth = .24; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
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

  const [px, py] = center(game.player);
  ctx.fillStyle = '#23604c'; ctx.beginPath(); ctx.arc(px, py + .035, .32, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#53a779'; ctx.beginPath(); ctx.arc(px, py, .32, 0, Math.PI * 2); ctx.fill();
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
  $('hint').textContent = 'You did it!';
  $('win').hidden = false;
  $('next').focus({ preventScroll: true });
}

function point(event) {
  const r = canvas.getBoundingClientRect();
  return { x: ((event.clientX - r.left) * layout.size / r.width - layout.margin) / layout.unit,
    y: ((event.clientY - r.top) * layout.size / r.height - layout.margin) / layout.unit };
}
canvas.addEventListener('pointerdown', event => {
  if (game.won || pointer !== null || event.button !== 0) return;
  const p = point(event);
  if (cellAt(game.maze, p) !== game.player) return;
  pointer = event.pointerId; previous = p;
  canvas.setPointerCapture(pointer);
  event.preventDefault();
});
canvas.addEventListener('pointermove', event => {
  if (pointer !== event.pointerId || game.won) return;
  const samples = event.getCoalescedEvents?.() || [];
  let moved = false;
  for (const sample of samples.length ? samples : [event]) {
    const p = point(sample);
    moved = followSegment(game, previous, p) || moved;
    previous = p;
    if (game.won) break;
  }
  if (moved) afterMove();
});
function release(event) {
  if (pointer === event.pointerId) { pointer = null; previous = null; }
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
canvas.addEventListener('keydown', event => {
  const direction = { ArrowUp: [0,-1], ArrowRight: [1,0], ArrowDown: [0,1], ArrowLeft: [-1,0] }[event.key];
  if (!direction) return;
  event.preventDefault();
  if (moveBy(game, ...direction)) afterMove();
});

$('settings-toggle').addEventListener('click', () => {
  const open = $('settings').hidden;
  $('settings').hidden = !open;
  $('settings-toggle').setAttribute('aria-expanded', String(open));
});
$('apply').addEventListener('click', () => {
  prefs.size = Number(sizeInput.value);
  prefs.difficulty = difficultyInput.value;
  savePreferences();
  $('settings').hidden = true;
  $('settings-toggle').setAttribute('aria-expanded', 'false');
  freshMaze();
});
$('restart').addEventListener('click', () => freshMaze(false));
$('new-maze').addEventListener('click', () => freshMaze());
$('next').addEventListener('click', () => { freshMaze(); canvas.focus({ preventScroll: true }); });
new ResizeObserver(draw).observe(canvas);
freshMaze();

const connection = $('connection');
function offlineReady() {
  connection.textContent = 'Ready for offline play';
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
