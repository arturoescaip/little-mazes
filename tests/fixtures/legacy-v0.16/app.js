import { generateMaze, createGame, moveBy, moveToward, canGrabExplorer, LEVELS, PLAYER_RADIUS, dimensionsForLevel, snapshotGame, restoreGame } from './maze.js';
import { playConfetti } from './celebration.js';
import { HintCoach } from './hints.js';
import { ExplorerMotion } from './explorer.js';
import { SoundEffects } from './sounds.js';
import { fitBoardWidth } from './layout.js';
import { GEM_COLORS, CHARACTERS, characterFor, placeGems, restoreGems, collectGem, restoreCollection, nextGoal, awardGem } from './rewards.js';

const $ = id => document.getElementById(id);
const canvas = $('maze'), ctx = canvas.getContext('2d');
const boardArea = $('board-area'), boardWrap = $('board-wrap');
const app = document.querySelector('.app');
const explorerLayer = $('explorer-layer'), ex = explorerLayer.getContext('2d');
const settings = $('settings-dialog'), settingsButton = $('settings-button');
const motion = new ExplorerMotion();
const charactersDialog = $('characters-dialog'), characterButton = $('character-button');
const modalOpen = () => settings.open || charactersDialog.open;
let sparkleColor = '#e7ab32', pickedGems = [];
let explorerFrame = null, blinkTimer = null;
const landscape = window.matchMedia('(orientation: landscape) and (min-width: 520px)');
const portrait = window.matchMedia('(orientation: portrait)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const confetti = $('confetti'), win = $('win'), scoreBadge = $('score-badge');
let cancelConfetti = null;

function stopCelebration() {
  cancelConfetti?.();
  cancelConfetti = null;
  confetti.hidden = true;
  win.classList.remove('is-celebrating');
  scoreBadge.classList.remove('is-celebrating');
}

function celebrateWin() {
  stopCelebration();
  if (!animationsEnabled()) return;
  win.classList.add('is-celebrating');
  scoreBadge.classList.add('is-celebrating');
  cancelConfetti = playConfetti(confetti, stopCelebration);
}
const preferencesKey = 'little-mazes.preferences.v1';
const gamesKey = 'little-mazes.games.v1';

function loadPreferences() {
  try {
    const p = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
    // Preserve the previous score and migrate the old difficulty menu.
    const legacyLevel = p.difficulty === 'hard' ? 5 : p.difficulty === 'medium' ? 3 : p.size > 5 ? 2 : 1;
    return {
      level: Number.isInteger(p.level) && p.level >= 1 && p.level <= LEVELS.length ? p.level : legacyLevel,
      score: Number.isSafeInteger(p.score) && p.score >= 0 ? p.score : 0,
      sound: p.sound !== false, animations: p.animations !== false,
    };
  } catch { return { level: 1, score: 0, sound: true, animations: true }; }
}
const prefs = loadPreferences();
const sounds = new SoundEffects({ enabled: prefs.sound });
const animationsEnabled = () => prefs.animations && !reducedMotion.matches;
function savePreferences() {
  try { localStorage.setItem(preferencesKey, JSON.stringify(prefs)); return true; }
  catch { return false; /* Play still works. */ }
}

$('score').textContent = prefs.score;

let collection = restoreCollection();
function loadGames() {
  const result = new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(gamesKey) || '{}');
    collection = restoreCollection(saved._collection);
    for (const [key, snapshot] of Object.entries(saved)) {
      const match = /^(portrait|landscape):([1-5])$/.exec(key);
      if (!match) continue;
      const game = restoreGame(snapshot), size = LEVELS[Number(match[2]) - 1].size;
      if (!game || game.maze.rows !== size) continue;
      if (match[1] === 'portrait' ? game.maze.cols !== size : game.maze.cols <= size) continue;
      game.gems = restoreGems(game, snapshot.gems);
      result.set(key, game);
    }
  } catch { /* An absent or invalid save never blocks play. */ }
  return result;
}
const games = loadGames();

function saveGames() {
  try {
    localStorage.setItem(gamesKey, JSON.stringify({
      ...Object.fromEntries([...games].map(([key, game]) => [key, { ...snapshotGame(game), gems: game.gems }])),
      _collection: collection,
    }));
    return true;
  } catch { return false; /* The session still retains progress if storage is unavailable. */ }
}

let game, pointer = null, finger = null, grabOffset = null;
const hintButton = $('hint-button');
let coach = null, hintPath = [], hintTimer = null, hintSuggested = false;

function updateHintButton() {
  hintButton.disabled = game.won;
  hintButton.classList.toggle('is-active', hintPath.length > 1);
  hintButton.classList.toggle('is-suggested', hintSuggested);
  hintButton.setAttribute('aria-pressed', String(hintPath.length > 1));
  hintButton.setAttribute('aria-label', hintPath.length > 1 ? 'Hide hint' : hintSuggested ? 'A hint is available' : 'Show a hint');
}

function stopHintMonitor() {
  if (hintTimer !== null) clearInterval(hintTimer);
  hintTimer = null;
}

function resetHintTracking() {
  stopHintMonitor();
  coach?.reset(game.player);
  hintSuggested = false;
}

function resetHints() {
  stopHintMonitor();
  hintPath = [];
  hintSuggested = false;
  coach = game.won ? null : new HintCoach(game.maze, game.player);
  updateHintButton();
}

function checkHintSuggestion() {
  if (!coach || game.won || modalOpen() || hintPath.length || document.visibilityState === 'hidden') return;
  const suggested = coach.shouldSuggest(performance.now());
  if (suggested !== hintSuggested) {
    hintSuggested = suggested;
    updateHintButton();
  }
}

function noteHintAttempt() {
  if (!coach || game.won) return;
  if (hintPath.length) {
    const index = hintPath.indexOf(game.player);
    if (index >= 0 && index < hintPath.length - 1) {
      hintPath = hintPath.slice(index);
      return;
    }
    // A hint disappears when followed to its end or when the child chooses
    // a different passage. It never extends itself automatically.
    hintPath = [];
    resetHintTracking();
    updateHintButton();
  }
  coach.noteAttempt(game.player, performance.now());
  if (hintTimer === null) hintTimer = setInterval(checkHintSuggestion, 1000);
  checkHintSuggestion();
}

function toggleHint() {
  if (game.won || !coach || modalOpen()) return;
  hintPath = hintPath.length ? [] : coach.route(game.player);
  resetHintTracking();
  updateHintButton();
  if (hintPath.length) { vibrate(12); sparkleColor = '#e7ab32'; motion.hint(performance.now()); sounds.play('hint'); }
  draw();
}
let ownerType = null;
const contacts = new Set();
const ignoredContacts = new Set();
const buttonPresses = new Map();
const hintPresses = new Set();
let pendingClick = null, contactEpoch = 0;
const capture = { capture: true, passive: false };

function prevent(event) {
  if (event.cancelable !== false) event.preventDefault();
}
function block(event) {
  prevent(event);
  event.stopImmediatePropagation();
}

function clearSelection() {
  const selection = window.getSelection?.();
  if (selection && !selection.isCollapsed && selection.rangeCount > 0) selection.removeAllRanges();
}

// This is a game surface, not a document: system text selection, long-press
// menus, image dragging and iOS WebKit's gesture events have no role here.
for (const type of ['selectstart', 'contextmenu', 'dragstart', 'gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, prevent, capture);
}
document.addEventListener('selectionchange', clearSelection);
clearSelection();
let layout = { width: 1, height: 1, offsetX: 0, offsetY: 0, unit: 1 };

function fitBoard() {
  if (!game) return;
  const ratio = game.maze.cols / game.maze.rows;
  canvas.style.aspectRatio = String(ratio);
  // Both full-height layouts reserve a grid row for the board. Fit square
  // cells inside it without pushing the toolbar, hint or footer off screen.
  let width = '';
  if ((landscape.matches || portrait.matches) && boardArea.clientWidth && boardArea.clientHeight) {
    const computed = window.getComputedStyle(boardWrap);
    const px = parseFloat(computed.paddingLeft) + parseFloat(computed.paddingRight);
    const py = parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom);
    width = fitBoardWidth(boardArea.clientWidth, boardArea.clientHeight, px, py, ratio) + 'px';
  }
  if (boardWrap.style.width !== width) boardWrap.style.width = width;
}

function syncLevel() {
  $('level-number').textContent = prefs.level;
  $('level-indicator').setAttribute('aria-label', 'Difficulty ' + prefs.level + ' of ' + LEVELS.length);
  [...$('level-bars').children].forEach((bar, i) => bar.classList.toggle('filled', i < prefs.level));
  $('level-down').disabled = prefs.level === 1;
  $('level-up').disabled = prefs.level === LEVELS.length;
}

function openMaze(mode = 'resume') {
  sounds.stop();
  stopCelebration();
  stopExplorerMotion(); motion.reset();
  // A contact on a previous maze cannot activate a hint on the new one.
  for (const id of hintPresses) ignoredContacts.add(id);
  hintPresses.clear();
  // Each level and orientation has its own game. Changing controls only
  // swaps references; restarting or shuffling replaces just the active one.
  const oldPointer = pointer;
  pointer = null; finger = null; grabOffset = null; ownerType = null;
  if (oldPointer !== null && canvas.hasPointerCapture(oldPointer)) try { canvas.releasePointerCapture(oldPointer); } catch { /* Capture may already be gone. */ }
  const horizontal = landscape.matches;
  const key = (horizontal ? 'landscape:' : 'portrait:') + prefs.level;
  const saved = games.get(key);
  if (mode === 'restart' && saved) {
    game = createGame(saved.maze);
    game.gems = saved.gems;
  }
  else if (mode === 'new' || !saved) {
    const aspect = boardArea.clientHeight > 0 ? boardArea.clientWidth / boardArea.clientHeight : 1.7;
    const { cols, rows, difficulty } = dimensionsForLevel(prefs.level, horizontal, aspect);
    game = createGame(generateMaze(cols, rows, difficulty));
    game.gems = placeGems(game.maze);
  } else game = saved;
  pickedGems = [];
  game.onEnterCell = cell => {
    const color = collectGem(game, cell);
    if (color) { awardGem(collection, color); pickedGems.push(color); }
  };
  games.set(key, game);
  syncRewards();
  syncWinReward();
  resetHints();
  $('win').hidden = !game.won;
  syncLevel();
  fitBoard();
  draw();
  return saveGames();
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

function drawHint() {
  if (hintPath.length < 2 || game.won) return;
  // Gold dotted breadcrumbs stand out above the mint trail, including
  // when the correct direction is to backtrack. The tip stays in its cell.
  const points = hintPath.map(center);
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = '#fff2bb';
  ctx.lineWidth = .27;
  ctx.stroke();
  ctx.setLineDash([.08, .19]);
  ctx.strokeStyle = '#bb7813';
  ctx.lineWidth = .15;
  ctx.stroke();
  ctx.setLineDash([]);
  const [x,y] = points.at(-1), [prevX,prevY] = points.at(-2);
  const dx = x - prevX, dy = y - prevY;
  ctx.beginPath();
  ctx.moveTo(x + dx*.23, y + dy*.23);
  ctx.lineTo(x - dx*.19 - dy*.22, y - dy*.19 + dx*.22);
  ctx.lineTo(x - dx*.19 + dy*.22, y - dy*.19 - dx*.22);
  ctx.closePath();
  ctx.fillStyle = '#bb7813';
  ctx.fill();
  ctx.strokeStyle = '#fff2bb';
  ctx.lineWidth = .035;
  ctx.stroke();
}

function gemIcon(color) {
  const el = document.createElement('span');
  el.className = 'gem-icon' + (color ? ' is-filled' : '');
  el.setAttribute('aria-hidden', 'true');
  if (color) el.style.setProperty('--gem-color', GEM_COLORS[color]);
  return el;
}

function syncRewards(animate = false) {
  const tracker = $('gem-progress'), next = nextGoal(collection);
  // Leave the completed row filled until its character is revealed.
  // Gems earned meanwhile still count toward the following explorer.
  const completed = collection.pendingGems[collection.pending[0]] || [];
  const colors = completed.length ? completed : collection.progress;
  const goal = completed.length || next;
  const icons = goal ? Array.from({ length: goal }, (_, i) => gemIcon(colors[i]))
    : [gemIcon('pink')];
  if (animate && colors.length) icons[colors.length - 1]?.classList.add('gem-pop');
  const marker = document.createElement('span');
  marker.className = 'reward-marker';
  marker.setAttribute('aria-hidden', 'true');
  marker.textContent = goal ? (collection.pending.length ? '🎉' : '🎁') : String(collection.total);
  tracker.replaceChildren(...icons, marker);
  tracker.setAttribute('aria-label', collection.pending.length
    ? 'New explorer ready after finishing a maze'
    : goal ? `${colors.length} of ${goal} gems toward next explorer`
    : `All explorers unlocked, ${collection.total} gems collected`);
  showCharacter($('character-icon'), collection.selected);
  showCharacter($('victory-character'), collection.selected);
  characterButton.setAttribute('aria-label', 'Choose explorer. Current: ' + characterFor(collection.selected).name);
}

function showCharacter(element, id) {
  const character = characterFor(id);
  element.textContent = character.id === 'explorer' ? '' : character.icon;
  element.classList.toggle('green-face', character.id === 'explorer');
}

function syncWinReward() {
  const id = collection.pending[0];
  $('win-art').hidden = $('win-title').hidden = !!id;
  $('unlock-art').hidden = $('reveal-use').hidden = $('keep-icon').hidden = !id;
  win.setAttribute('aria-label', id ? 'Maze complete. New explorer: ' + characterFor(id).name : 'Maze complete');
  $('next').setAttribute('aria-label', id ? 'Keep current explorer and start next maze' : 'Next maze');
  if (id) {
    showCharacter($('unlock-character'), id);
    showCharacter($('reveal-icon'), id);
    showCharacter($('keep-icon'), collection.selected);
    $('reveal-use').setAttribute('aria-label', 'Play as ' + characterFor(id).name);
  }
}

function openCharacters() {
  if (pointer !== null || modalOpen()) return;
  sounds.stop(); stopCelebration(); stopExplorerMotion(); motion.reset();
  resetHintTracking(); updateHintButton();
  const grid = $('character-grid');
  const buttons = CHARACTERS.map(character => {
    const button = document.createElement('button');
    const unlocked = collection.unlocked.includes(character.id) && !collection.pending.includes(character.id);
    button.type = 'button';
    button.className = 'character-tile secondary';
    button.disabled = !unlocked;
    button.setAttribute('aria-label', unlocked ? character.name : 'Mystery explorer, locked');
    button.setAttribute('aria-pressed', String(character.id === collection.selected));
    const icon = document.createElement('span');
    icon.className = 'character-tile-icon';
    if (unlocked) showCharacter(icon, character.id);
    else icon.textContent = '🔒';
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    button.addEventListener('click', () => {
      if (!charactersDialog.open || !unlocked || pointer !== null) return;
      collection.selected = character.id;
      saveGames(); syncRewards(); syncWinReward(); charactersDialog.close(); drawExplorer();
    });
    return button;
  });
  grid.replaceChildren(...buttons);
  $('character-count').textContent = (collection.unlocked.length - collection.pending.length) + ' / ' + CHARACTERS.length;
  charactersDialog.showModal();
  characterButton.setAttribute('aria-expanded', 'true');
  drawExplorer();
}

characterButton.addEventListener('click', openCharacters);
$('characters-close').addEventListener('click', () => charactersDialog.close());
charactersDialog.addEventListener('click', event => { if (event.target === charactersDialog) charactersDialog.close(); });
charactersDialog.addEventListener('close', () => {
  characterButton.setAttribute('aria-expanded', 'false');
  characterButton.focus({ preventScroll: true });
  drawExplorer();
});

function drawGem(x, y, color) {
  // Faceted gem silhouette, small enough to leave the walls and hints clear.
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(.014, .014);
  ctx.beginPath();
  ctx.moveTo(-12, -18); ctx.lineTo(12, -18); ctx.lineTo(20, -5);
  ctx.lineTo(0, 23); ctx.lineTo(-20, -5); ctx.closePath();
  ctx.fillStyle = GEM_COLORS[color]; ctx.fill();
  ctx.strokeStyle = '#594b54'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, -18); ctx.lineTo(-7, -5); ctx.lineTo(7, -5); ctx.lineTo(12, -18);
  ctx.moveTo(-20, -5); ctx.lineTo(20, -5);
  ctx.moveTo(-7, -5); ctx.lineTo(0, 23); ctx.lineTo(7, -5);
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
}

function draw() {
  if (!game) return;
  const held = pointer !== null && !game.won;
  canvas.classList.toggle("is-dragging", held);
  app.classList.toggle("is-dragging", pointer !== null);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (width <= 0 || height <= 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const pixelsWide = Math.round(width * dpr), pixelsHigh = Math.round(height * dpr);
  if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
    canvas.width = pixelsWide; canvas.height = pixelsHigh;
  }
  const { cols, rows, walls, start, goal } = game.maze;
  const wall = Math.max(1.2, Math.min(5.5, width / cols * .085, height / rows * .085));
  const margin = wall * .6;
  const unit = Math.min((width - margin * 2) / cols, (height - margin * 2) / rows);
  const offsetX = (width - unit * cols) / 2, offsetY = (height - unit * rows) / 2;
  layout = { width, height, offsetX, offsetY, unit };
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(offsetX, offsetY);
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
    ctx.strokeStyle = held ? '#69bc91' : '#aad8bc'; ctx.lineWidth = held ? .30 : .24; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
  }

  drawHint();
  if (!game.won) for (const gem of game.gems) drawGem(...center(gem.cell), gem.color);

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
  if (held && finger && Math.hypot(finger.x - px, finger.y - py) > .4 &&
      finger.x >= 0 && finger.y >= 0 && finger.x <= cols && finger.y <= rows) {
    ctx.beginPath(); ctx.arc(finger.x, finger.y, .14, 0, Math.PI * 2);
    ctx.strokeStyle = '#d28d2c'; ctx.lineWidth = .045; ctx.stroke();
  }
  drawExplorer();
}

function stopExplorerMotion() {
  if (explorerFrame !== null) cancelAnimationFrame(explorerFrame);
  if (blinkTimer !== null) clearTimeout(blinkTimer);
  explorerFrame = blinkTimer = null;
}

function motionAvailable() {
  return animationsEnabled() && !modalOpen() && document.visibilityState !== 'hidden' && !game.won;
}

function drawExplorer() {
  if (!game || !ex) return;
  const { x: px, y: py } = game.position;
  const held = pointer !== null && !game.won;
  const enabled = motionAvailable();
  const pose = motion.pose(performance.now(), held, enabled, game.won);
  // A small independently positioned canvas keeps blinks and expressions
  // off the large maze canvas, particularly on high-DPI tablets.
  const size = Math.max(1, Math.ceil(layout.unit * 1.45));
  const pixels = Math.max(1, Math.round(size * Math.min(window.devicePixelRatio || 1, 2)));
  if (explorerLayer.width !== pixels || explorerLayer.height !== pixels) {
    explorerLayer.width = explorerLayer.height = pixels;
  }
  explorerLayer.style.width = explorerLayer.style.height = size + 'px';
  const left = (canvas.offsetLeft || 0) + layout.offsetX + px * layout.unit - size / 2;
  const top = (canvas.offsetTop || 0) + layout.offsetY + py * layout.unit - size / 2;
  explorerLayer.style.transform = `translate3d(${left}px,${top}px,0)`;
  const scale = pixels / size * layout.unit;
  ex.setTransform(1, 0, 0, 1, 0, 0);
  ex.clearRect(0, 0, pixels, pixels);
  ex.setTransform(scale, 0, 0, scale, pixels / 2 - px * scale, pixels / 2 - py * scale);
  if (held) {
    ex.beginPath(); ex.arc(px, py, .45, 0, Math.PI * 2);
    ex.fillStyle = 'rgba(65, 164, 115, .20)'; ex.fill();
    ex.beginPath(); ex.arc(px, py, .38, 0, Math.PI * 2);
    ex.strokeStyle = '#177351'; ex.lineWidth = .045; ex.stroke();
    ex.beginPath(); ex.arc(px, py, .335, 0, Math.PI * 2);
    ex.strokeStyle = '#fffdf7'; ex.lineWidth = .045; ex.stroke();
  }
  if (pose.sparkle > 0) {
    ex.fillStyle = sparkleColor;
    for (const [dx, dy] of [[-.48,-.36],[.48,-.36],[0,.58]]) {
      const x = px+dx, y = py+dy, r = .025 + .085*pose.sparkle;
      ex.beginPath(); ex.moveTo(x,y-r); ex.lineTo(x+r*.35,y-r*.35); ex.lineTo(x+r,y);
      ex.lineTo(x+r*.35,y+r*.35); ex.lineTo(x,y+r); ex.lineTo(x-r*.35,y+r*.35);
      ex.lineTo(x-r,y); ex.lineTo(x-r*.35,y-r*.35); ex.closePath(); ex.fill();
    }
  }
  const a = scale * pose.sx, b = scale * pose.sy;
  ex.setTransform(a, 0, 0, b, pixels / 2 - px*a, pixels / 2 - py*b);
  if (collection.selected !== 'explorer') {
    const character = characterFor(collection.selected);
    ex.setTransform(pose.sx, 0, 0, pose.sy, pixels / 2, pixels / 2);
    ex.font = `${scale * .66}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ex.textAlign = 'center'; ex.textBaseline = 'middle';
    ex.fillText(character.icon, 0, scale * .025);
  } else {
    ex.fillStyle = '#23604c'; ex.beginPath(); ex.arc(px, py + .025, PLAYER_RADIUS, 0, Math.PI * 2); ex.fill();
    ex.fillStyle = held ? '#3ab87e' : '#53a779'; ex.beginPath(); ex.arc(px, py, PLAYER_RADIUS, 0, Math.PI * 2); ex.fill();
    ex.strokeStyle = '#23604c'; ex.lineWidth = .025; ex.stroke();
    for (const eye of [-.11, .11]) {
      if (pose.blink) {
        ex.beginPath(); ex.moveTo(px+eye-.05, py-.055); ex.lineTo(px+eye+.05, py-.055);
        ex.strokeStyle = '#203f36'; ex.lineWidth = .027; ex.stroke();
      } else {
        ex.fillStyle = '#f4f8e9'; ex.beginPath(); ex.arc(px+eye, py-.065, .072, 0, Math.PI*2); ex.fill();
        ex.fillStyle = '#203f36'; ex.beginPath(); ex.arc(px+eye+pose.x*.028, py-.065+pose.y*.028, .032, 0, Math.PI*2); ex.fill();
      }
    }
    ex.beginPath(); ex.arc(px, py + .04, .09, .08, Math.PI - .08);
    ex.strokeStyle = '#203f36'; ex.lineWidth = .027; ex.stroke();
  }
  if (pose.active && explorerFrame === null) {
    explorerFrame = requestAnimationFrame(() => { explorerFrame = null; drawExplorer(); });
  }
  if (!held && enabled && blinkTimer === null && !pose.active) {
    blinkTimer = setTimeout(() => {
      blinkTimer = null;
      if (motionAvailable() && pointer === null) {
        motion.blink(performance.now()); drawExplorer();
      }
    }, 4000 + Math.random() * 3000);
    // Node's test harness need not wait for an idle animation.
    blinkTimer?.unref?.();
  }
}

function syncSettings() {
  $('sound-toggle').setAttribute('aria-checked', String(prefs.sound));
  $('animations-toggle').setAttribute('aria-checked', String(prefs.animations));
  document.documentElement.classList.toggle('motion-off', !animationsEnabled());
  sounds.setEnabled(prefs.sound);
  if (!animationsEnabled()) { stopCelebration(); stopExplorerMotion(); motion.reset(); }
  drawExplorer();
}

let resetIntent = null;

function showResetOptions({ focus = false } = {}) {
  const previous = resetIntent;
  resetIntent = null;
  $('reset-confirmation').hidden = true;
  $('settings-options').hidden = false;
  settings.setAttribute('aria-labelledby', 'settings-title');
  if (focus && previous) $(previous === 'collection' ? 'reset-collection' : 'reset-progress').focus();
}

function requestReset(kind) {
  if (!settings.open || pointer !== null || resetIntent) return;
  resetIntent = kind;
  $('reset-status').hidden = true;
  $('settings-options').hidden = true;
  $('reset-confirmation').hidden = false;
  $('reset-title').textContent = kind === 'collection' ? 'Reset collection?' : 'Reset all game progress?';
  $('reset-description').textContent = kind === 'collection'
    ? 'Remove all collected gems, unlocked explorers and pending rewards. Restore the original explorer. Unfinished mazes get fresh gems, but your maze positions, completed-maze count and difficulty stay the same.'
    : 'Remove all gems, unlocked explorers, saved mazes and completed-maze count. Return to the easiest level with the original explorer. Sound and animation preferences stay the same.';
  settings.setAttribute('aria-labelledby', 'reset-title');
  $('reset-cancel').focus({ preventScroll: true });
  settings.scrollTop = 0;
}

function confirmReset() {
  if (!settings.open || pointer !== null || !resetIntent) return;
  const kind = resetIntent;
  collection = restoreCollection();
  let prefsSaved = true;
  if (kind === 'all') {
    prefs.score = 0;
    prefs.level = 1;
    games.clear();
    $('score').textContent = prefs.score;
    prefsSaved = savePreferences();
  } else {
    // Keep exact mazes and movement progress, but give the new collection
    // fresh gems in unvisited cells; solved mazes stay completed.
    for (const saved of games.values()) {
      saved.gems = saved.won ? [] : placeGems(saved.maze, Math.random, saved.trail);
    }
  }
  // Rebind the game, reset transient animation/hint state, and persist the
  // new collection and all maze snapshots together (never clear other storage).
  const gamesSaved = openMaze(kind === 'all' ? 'new' : 'resume');
  showResetOptions({ focus: true });
  $('reset-status').textContent = prefsSaved && gamesSaved
    ? (kind === 'all' ? 'All game progress reset.' : 'Collection reset.')
    : 'Reset for this session, but device storage could not be updated. Progress may return after reopening.';
  $('reset-status').hidden = false;
  settings.scrollTop = settings.scrollHeight;
}

function openSettings() {
  if (pointer !== null || modalOpen()) return;
  sounds.stop();
  stopCelebration(); stopExplorerMotion(); motion.reset();
  resetHintTracking(); updateHintButton();
  showResetOptions();
  $('reset-status').hidden = true;
  settings.showModal();
  settings.scrollTop = 0;
  settingsButton.setAttribute('aria-expanded', 'true');
  drawExplorer();
}
function closeSettings() { if (settings.open) settings.close(); }
settingsButton.addEventListener('click', openSettings);
$('settings-close').addEventListener('click', closeSettings);
settings.addEventListener('click', event => { if (event.target === settings) closeSettings(); });
settings.addEventListener('close', () => {
  showResetOptions();
  settingsButton.setAttribute('aria-expanded', 'false');
  settingsButton.focus({ preventScroll: true });
  drawExplorer();
});
$('reset-collection').addEventListener('click', () => requestReset('collection'));
$('reset-progress').addEventListener('click', () => requestReset('all'));
$('reset-cancel').addEventListener('click', () => showResetOptions({ focus: true }));
$('reset-confirm').addEventListener('click', confirmReset);
// Escape cancels a pending destructive action before dismissing settings.
settings.addEventListener('cancel', event => {
  if (resetIntent) { event.preventDefault(); showResetOptions({ focus: true }); }
});
$('sound-toggle').addEventListener('click', () => {
  if (!settings.open || resetIntent) return;
  prefs.sound = !prefs.sound; savePreferences(); syncSettings();
});
$('animations-toggle').addEventListener('click', () => {
  if (!settings.open || resetIntent) return;
  prefs.animations = !prefs.animations; savePreferences(); syncSettings();
});

function afterMove() {
  if (pickedGems.length) {
    sparkleColor = GEM_COLORS[pickedGems.at(-1)];
    pickedGems = [];
    motion.hint(performance.now());
    syncRewards(true);
    if (!game.won) { sounds.play('gem'); saveGames(); }
  }
  if (game.won) { resetHints(); stopExplorerMotion(); }
  else noteHintAttempt();
  draw();
  if (!game.won) return;
  prefs.score++;
  savePreferences();
  saveGames();
  $('score').textContent = prefs.score;
  vibrate([25, 35, 25]);
  sounds.play('win');
  win.hidden = false;
  syncWinReward();
  celebrateWin();
  $('next').focus({ preventScroll: true });
}

function vibrate(pattern) {
  try { navigator.vibrate?.(pattern); } catch { /* Optional haptics; visual feedback always works. */ }
}

function point(event) {
  const r = canvas.getBoundingClientRect();
  return { x: ((event.clientX - r.left) * layout.width / r.width - layout.offsetX) / layout.unit,
    y: ((event.clientY - r.top) * layout.height / r.height - layout.offsetY) / layout.unit };
}
function startDrag(event) {
  if (modalOpen() || game.won || pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const p = point(event);
  if (!canGrabExplorer(game, p, layout.unit, event.pointerType)) return;
  // An on-character touch tracks the finger as before. An indirect grab
  // preserves the initial offset so a finger near or beyond a wall never
  // makes the explorer jump to the wrong cell or drift on a simple tap.
  const direct = event.pointerType === 'mouse' ||
    Math.hypot(p.x - game.position.x, p.y - game.position.y) <= PLAYER_RADIUS + .12;
  grabOffset = direct ? {x:0,y:0} : {
    x: game.position.x - p.x, y: game.position.y - p.y,
  };
  pointer = event.pointerId; finger = p; ownerType = event.pointerType;
  // Invalidate other contacts and partially pressed destructive controls.
  // A deliberately pressed hint is harmless and can finish independently.
  for (const id of contacts) if (id !== pointer && !hintPresses.has(id)) ignoredContacts.add(id);
  buttonPresses.clear(); pendingClick = null;
  clearSelection();
  try { canvas.setPointerCapture(pointer); } catch { /* Document listeners are the fallback. */ }
  prevent(event);
  if (event.pointerType === 'touch') vibrate(12);
  stopExplorerMotion(); motion.grab(performance.now()); sounds.play('grab');
  const before = { ...game.position };
  if (direct && moveToward(game, p)) { motion.look(game.position.x-before.x, game.position.y-before.y); afterMove(); } else { noteHintAttempt(); draw(); }
}
// Include the small frame around the maze as well as the canvas, so a
// player near a maze edge is still easy to grab.
boardWrap.addEventListener('pointerdown', startDrag);
function drag(event) {
  if (pointer !== event.pointerId || game.won) return;
  const samples = event.getCoalescedEvents?.() || [];
  let moved = false;
  const before = { ...game.position };
  for (const sample of [...samples, event]) {
    if (game.won) break;
    finger = point(sample);
    moved = moveToward(game, {x: finger.x + grabOffset.x, y: finger.y + grabOffset.y}) || moved;
  }
  if (moved) { motion.look(game.position.x-before.x, game.position.y-before.y); afterMove(); }
  else { motion.bump(performance.now(), finger.x + grabOffset.x - before.x, finger.y + grabOffset.y - before.y); noteHintAttempt(); draw(); }
}
function releaseOwner(id, deliberate = false) {
  if (pointer !== id) return;
  pointer = null; finger = null; grabOffset = null; ownerType = null;
  try {
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  } catch { /* The browser may already have released it. */ }
  // afterMove already drew and saved a finished maze. Releasing the winning
  // finger only unlocks the buttons; avoid a second expensive canvas redraw
  // and synchronous storage write while confetti is moving.
  if (game.won) {
    app.classList.toggle('is-dragging', false);
    return;
  }
  if (deliberate) { motion.release(performance.now()); sounds.play('release'); }
  else { stopExplorerMotion(); motion.reset(); }
  draw();
  saveGames();
}

// Track all contacts at the document level. A secondary touch cannot change
// the owner, move or release the explorer, or arm any button except Hint.
document.addEventListener('pointerdown', event => {
  contactEpoch++;
  const id = event.pointerId;
  // A pointer id may be reused by the browser after a previous touch ends.
  ignoredContacts.delete(id);
  hintPresses.delete(id);
  // A fresh down for the same id means the prior touch ended without a
  // usable termination event. Release the stale drag and allow re-grabbing.
  if (pointer === id && event.pointerType !== 'mouse') releaseOwner(id);
  contacts.add(id);
  pendingClick = null;
  const button = event.target?.closest?.('button');
  // Hints cannot reset or alter the maze. Arm one independent tap, even
  // with an explorer drag in progress. Use pointerup directly: Safari
  // need not synthesize a click for a non-primary touch.
  if (button === hintButton && !hintButton.disabled &&
      (event.pointerType !== 'mouse' || event.button === 0)) {
    if (hintPresses.size === 0) hintPresses.add(id);
    else ignoredContacts.add(id);
    block(event);
    return;
  }
  if (pointer !== null && pointer !== id) {
    ignoredContacts.add(id);
    block(event);
    return;
  }
  if (button && pointer === null && !button.disabled && button !== hintButton) buttonPresses.set(id, button);
}, capture);

document.addEventListener('pointermove', event => {
  if (ignoredContacts.has(event.pointerId) || hintPresses.has(event.pointerId)) { block(event); return; }
  if (pointer !== event.pointerId) return;
  prevent(event);
  if (event.pointerType === 'mouse' && event.buttons === 0) {
    contacts.delete(event.pointerId);
    releaseOwner(event.pointerId);
    return;
  }
  drag(event);
}, capture);

function releasedOnHint(event) {
  // Touch pointers may be implicitly captured by the original button even
  // when their release is elsewhere. Allow a little edge tolerance, but
  // don't trigger a hint for a drag that left the button.
  const rect = hintButton.getBoundingClientRect?.();
  if (rect && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    const slop = event.pointerType === 'touch' ? 10 : 0;
    return event.clientX >= rect.left - slop && event.clientX <= rect.right + slop &&
      event.clientY >= rect.top - slop && event.clientY <= rect.bottom + slop;
  }
  return event.target?.closest?.('button') === hintButton;
}

function endContact(event, cancelled) {
  const id = event.pointerId;
  contacts.delete(id);
  const pressedHint = hintPresses.delete(id);
  const pressedButton = buttonPresses.get(id);
  buttonPresses.delete(id);
  if (ignoredContacts.delete(id)) {
    // Suppress compatibility clicks even when the owner was lifted first.
    pendingClick = null;
    block(event);
    return;
  }
  if (pressedHint) {
    pendingClick = null;
    block(event);
    if (!cancelled && !hintButton.disabled && releasedOnHint(event)) toggleHint();
    return;
  }
  if (pointer === id) {
    prevent(event);
    if (!cancelled) drag(event);
    releaseOwner(id, !cancelled);
    return;
  }
  if (!cancelled && pointer === null && pressedButton && event.target?.closest?.('button') === pressedButton) {
    pendingClick = { button: pressedButton, pointerId: id, until: Date.now() + 700 };
  }
}
document.addEventListener('pointerup', event => endContact(event, false), capture);
document.addEventListener('pointercancel', event => endContact(event, true), capture);

// WebKit can drop pointer capture during an interrupted multi-touch gesture.
// Keep following the same finger via document listeners until it actually
// ends or is cancelled; capture loss alone must not strand the explorer.
canvas.addEventListener('lostpointercapture', event => {
  if (pointer === event.pointerId && !contacts.has(event.pointerId)) releaseOwner(event.pointerId);
});

// Ignore synthetic/compatibility clicks from contacts that never began a
// deliberate button press. Keyboard/assistive clicks (detail 0) remain
// usable when no drag is active.
document.addEventListener('click', event => {
  const button = event.target?.closest?.('button');
  if (!button) return;
  if (pointer !== null) { block(event); return; }
  if (event.detail === 0 && !(event.pointerId > 0) && !event.pointerType) return;
  const valid = pendingClick?.button === button && Date.now() <= pendingClick.until &&
    (!(event.pointerId > 0) || event.pointerId === pendingClick.pointerId);
  pendingClick = null;
  if (!valid) block(event);
}, capture);

// Extra Safari defense: touch events are not always paired cleanly with
// pointer events when the OS recognizes a gesture. Stop browser scrolling
// during a drag; if *all* screen contacts end, release any orphaned owner.
document.addEventListener('touchstart', event => {
  if (event.touches.length > 1 && pointer !== null) prevent(event);
}, capture);
document.addEventListener('touchmove', event => {
  if (pointer !== null || event.touches.length > 1) prevent(event);
}, capture);
function recoverTouchEnd(event) {
  if (event.touches.length !== 0) return;
  // Let the normal pointerup/cancel handlers run first.
  const original = pointer, originalGrab = grabOffset, epoch = contactEpoch;
  setTimeout(() => {
    if (epoch !== contactEpoch) return;
    if (pointer === original && grabOffset === originalGrab && ownerType === 'touch' && pointer !== null) {
      releaseOwner(pointer);
      pendingClick = null;
    }
    if (pointer === null) {
      contacts.clear(); ignoredContacts.clear(); buttonPresses.clear(); hintPresses.clear();
    }
  }, 0);
}
document.addEventListener('touchend', recoverTouchEnd, capture);
document.addEventListener('touchcancel', recoverTouchEnd, capture);
function resetInput() {
  contacts.clear(); ignoredContacts.clear(); buttonPresses.clear(); hintPresses.clear(); pendingClick = null;
  if (pointer !== null) releaseOwner(pointer);
  else saveGames();
  clearSelection();
}
canvas.addEventListener('keydown', event => {
  const direction = { ArrowUp: [0,-1], ArrowRight: [1,0], ArrowDown: [0,1], ArrowLeft: [-1,0] }[event.key];
  if (!direction || pointer !== null || game.won || modalOpen()) return;
  event.preventDefault();
  if (moveBy(game, ...direction)) { motion.look(...direction); afterMove(); if (!game.won) saveGames(); }
  else noteHintAttempt();
});

function changeLevel(delta) {
  if (pointer !== null || modalOpen()) return;
  const next = prefs.level + delta;
  if (next < 1 || next > LEVELS.length) return;
  prefs.level = next;
  savePreferences();
  openMaze();
}
$('level-down').addEventListener('click', () => changeLevel(-1));
$('level-up').addEventListener('click', () => changeLevel(1));
hintButton.addEventListener('click', toggleHint);
$('restart').addEventListener('click', () => { if (pointer === null && !modalOpen()) openMaze('restart'); });
$('new-maze').addEventListener('click', () => { if (pointer === null && !modalOpen()) openMaze('new'); });
function nextMaze(useNewCharacter = false) {
  if (pointer !== null || modalOpen() || !game.won) return;
  const newCharacter = collection.pending.shift();
  if (newCharacter) delete collection.pendingGems[newCharacter];
  if (newCharacter && useNewCharacter) collection.selected = newCharacter;
  openMaze('new');
  canvas.focus({ preventScroll: true });
}
$('next').addEventListener('click', () => nextMaze());
$('reveal-use').addEventListener('click', () => nextMaze(true));
landscape.addEventListener('change', () => { resetInput(); openMaze(); });
window.addEventListener('blur', () => { resetInput(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); });
window.addEventListener('focus', () => drawExplorer());
window.addEventListener('pagehide', () => { resetInput(); stopCelebration(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { resetInput(); stopCelebration(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); }
  else drawExplorer();
});
reducedMotion.addEventListener('change', syncSettings);
const observer = new ResizeObserver(() => { fitBoard(); draw(); });
observer.observe(boardArea);
observer.observe(canvas);
openMaze();
syncSettings();

const connection = $('connection');
function offlineReady() {
  connection.textContent = 'Ready for offline play · v0.16';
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
