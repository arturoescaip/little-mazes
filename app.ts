import { generateMaze, createGame, moveBy, moveToward, canGrabExplorer, LEVELS, PLAYER_RADIUS, dimensionsForLevel } from './maze.js';
import { playConfetti } from './celebration.js';
import { HintCoach } from './hints.js';
import { ExplorerMotion } from './explorer.js';
import { SoundEffects } from './sounds.js';
import { fitBoardWidth, boardAspect, landscapeLayoutReady } from './layout.js';
import { GEM_COLORS, CHARACTERS, characterFor, placeGems, collectGem, restoreCollection, nextGoal, awardGem } from './rewards.js';

import type { Point } from './maze.js';
import type { GemColor, CharacterId, MazeGame } from './rewards.js';
import { loadPreferences, savePreferences as persistPreferences, loadProgress, saveProgress } from './storage.js';
import type { MazeKey } from './storage.js';
import { requiredElement as $, requiredContext, closestButton } from './dom.js';
import { renderBoard, renderExplorer } from './renderer.js';
import type { BoardLayout } from './renderer.js';
const canvas = $('maze', 'canvas'), ctx = requiredContext(canvas);
const boardArea = $('board-area'), boardWrap = $('board-wrap');
const app = (() => {
  const element = document.querySelector<HTMLElement>('.app');
  if (!element) throw new Error('Missing app container');
  return element;
})();
const explorerLayer = $('explorer-layer', 'canvas'), ex = explorerLayer.getContext('2d');
const settings = $('settings-dialog', 'dialog'), settingsButton = $('settings-button', 'button');
const motion = new ExplorerMotion();
const charactersDialog = $('characters-dialog', 'dialog'), characterButton = $('character-button', 'button');
const modalOpen = () => settings.open || charactersDialog.open;
let sparkleColor = '#e7ab32';
let pickedGems: GemColor[] = [];
let explorerFrame: number | null = null;
let blinkTimer: ReturnType<typeof setTimeout> | null = null;
const landscape = window.matchMedia('(orientation: landscape) and (min-width: 520px)');
const portrait = window.matchMedia('(orientation: portrait)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const confetti = $('confetti', 'canvas'), win = $('win'), scoreBadge = $('score-badge');
let cancelConfetti: (() => void) | null = null;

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
const prefs = loadPreferences();
const sounds = new SoundEffects({ enabled: prefs.sound });
const animationsEnabled = () => prefs.animations && !reducedMotion.matches;
const savePreferences = () => persistPreferences(prefs);

$('score').textContent = String(prefs.score);

const progress = loadProgress();
let collection = progress.collection;
const games = progress.games;
const saveGames = () => saveProgress(games, collection);

let game: MazeGame;
let pointer: number | null = null;
let finger: Point | null = null;
let grabOffset: Point | null = null;
const hintButton = $('hint-button', 'button');
let coach: HintCoach | null = null;
let hintPath: number[] = [];
let hintTimer: ReturnType<typeof setInterval> | null = null;
let hintSuggested = false;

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
let ownerType: string | null = null;
const contacts = new Set<number>();
const ignoredContacts = new Set<number>();
const buttonPresses = new Map<number, HTMLButtonElement>();
const hintPresses = new Set<number>();
interface PendingClick { button: HTMLButtonElement; pointerId: number; until: number }
let pendingClick: PendingClick | null = null;
let contactEpoch = 0;
const capture = { capture: true, passive: false };

function prevent(event: Event) {
  if (event.cancelable !== false) event.preventDefault();
}
function block(event: Event) {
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
let layout: BoardLayout = { width: 1, height: 1, offsetX: 0, offsetY: 0, unit: 1 };

function boardPadding() {
  const computed = window.getComputedStyle(boardWrap);
  return {
    horizontal: parseFloat(computed.paddingLeft) + parseFloat(computed.paddingRight),
    vertical: parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom),
  };
}

function fitBoard() {
  if (!game) return;
  const ratio = game.maze.cols / game.maze.rows;
  canvas.style.aspectRatio = String(ratio);
  // Both full-height layouts reserve a grid row for the board. Fit square
  // cells inside it without pushing the toolbar, hint or footer off screen.
  let width = '';
  if ((landscape.matches || portrait.matches) && boardArea.clientWidth && boardArea.clientHeight) {
    const padding = boardPadding();
    width = fitBoardWidth(boardArea.clientWidth, boardArea.clientHeight, padding.horizontal, padding.vertical, ratio) + 'px';
  }
  if (boardWrap.style.width !== width) boardWrap.style.width = width;
}

function syncLevel() {
  $('level-number').textContent = String(prefs.level);
  $('level-indicator').setAttribute('aria-label', 'Difficulty ' + prefs.level + ' of ' + LEVELS.length);
  Array.from($('level-bars').children).forEach((bar, i) => bar.classList.toggle('filled', i < prefs.level));
  $('level-down', 'button').disabled = prefs.level === 1;
  $('level-up', 'button').disabled = prefs.level === LEVELS.length;
}

type MazeMode = 'resume' | 'restart' | 'new';

function openMaze(mode: MazeMode = 'resume') {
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
  const key: MazeKey = `${horizontal ? 'landscape' : 'portrait'}:${prefs.level}`;
  const saved = games.get(key);
  if (mode === 'restart' && saved) {
    game = { ...createGame(saved.maze), gems: saved.gems };
  }
  else if (mode === 'new' || !saved) {
    const padding = boardPadding();
    const aspect = boardAspect(boardArea.clientWidth, boardArea.clientHeight, padding.horizontal, padding.vertical);
    const { cols, rows, difficulty } = dimensionsForLevel(prefs.level, horizontal, aspect);
    const maze = generateMaze(cols, rows, difficulty);
    game = { ...createGame(maze), gems: placeGems(maze) };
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

function gemIcon(color?: GemColor) {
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

function showCharacter(element: HTMLElement, id: CharacterId) {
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

function draw() {
  if (!game) return;
  const held = pointer !== null && !game.won;
  canvas.classList.toggle('is-dragging', held);
  app.classList.toggle('is-dragging', pointer !== null);
  const nextLayout = renderBoard(canvas, ctx, game, hintPath, finger, held, window.devicePixelRatio || 1);
  if (!nextLayout) return;
  layout = nextLayout;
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
  const held = pointer !== null && !game.won;
  const enabled = motionAvailable();
  const pose = motion.pose(performance.now(), held, enabled, game.won);
  renderExplorer(canvas, explorerLayer, ex, layout, game.position, held, pose,
    collection.selected, sparkleColor, window.devicePixelRatio || 1);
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

type ResetIntent = 'collection' | 'all';
let resetIntent: ResetIntent | null = null;

function showResetOptions({ focus = false } = {}) {
  const previous = resetIntent;
  resetIntent = null;
  $('reset-confirmation').hidden = true;
  $('settings-options').hidden = false;
  settings.setAttribute('aria-labelledby', 'settings-title');
  if (focus && previous) $(previous === 'collection' ? 'reset-collection' : 'reset-progress').focus();
}

function requestReset(kind: ResetIntent) {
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
  if (!settings.open || pointer !== null || !resetIntent || rotationPending) return;
  const kind = resetIntent;
  collection = restoreCollection();
  let prefsSaved = true;
  if (kind === 'all') {
    prefs.score = 0;
    prefs.level = 1;
    games.clear();
    $('score').textContent = String(prefs.score);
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
    sparkleColor = GEM_COLORS[pickedGems[pickedGems.length - 1]];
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
  $('score').textContent = String(prefs.score);
  vibrate([25, 35, 25]);
  sounds.play('win');
  win.hidden = false;
  syncWinReward();
  celebrateWin();
  $('next').focus({ preventScroll: true });
}

function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* Optional haptics; visual feedback always works. */ }
}

function point(event: Pick<PointerEvent, 'clientX' | 'clientY'>): Point {
  const r = canvas.getBoundingClientRect();
  return { x: ((event.clientX - r.left) * layout.width / r.width - layout.offsetX) / layout.unit,
    y: ((event.clientY - r.top) * layout.height / r.height - layout.offsetY) / layout.unit };
}
function startDrag(event: PointerEvent) {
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
function drag(event: PointerEvent) {
  if (pointer !== event.pointerId || game.won || !grabOffset || !finger) return;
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
function releaseOwner(id: number, deliberate = false) {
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
  const button = closestButton(event.target);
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

function releasedOnHint(event: PointerEvent) {
  // Touch pointers may be implicitly captured by the original button even
  // when their release is elsewhere. Allow a little edge tolerance, but
  // don't trigger a hint for a drag that left the button.
  const rect = hintButton.getBoundingClientRect?.();
  if (rect && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
    const slop = event.pointerType === 'touch' ? 10 : 0;
    return event.clientX >= rect.left - slop && event.clientX <= rect.right + slop &&
      event.clientY >= rect.top - slop && event.clientY <= rect.bottom + slop;
  }
  return closestButton(event.target) === hintButton;
}

function endContact(event: PointerEvent, cancelled: boolean) {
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
  if (!cancelled && pointer === null && pressedButton && closestButton(event.target) === pressedButton) {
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
  const button = closestButton(event.target);
  if (!button) return;
  if (pointer !== null) { block(event); return; }
  const pointerId = 'pointerId' in event && typeof event.pointerId === 'number' ? event.pointerId : 0;
  const pointerType = 'pointerType' in event && typeof event.pointerType === 'string' ? event.pointerType : '';
  if (event.detail === 0 && !(pointerId > 0) && !pointerType) return;
  const valid = pendingClick?.button === button && Date.now() <= pendingClick.until &&
    (!(pointerId > 0) || pointerId === pendingClick.pointerId);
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
function recoverTouchEnd(event: TouchEvent) {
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
const keyboardDirections = new Map<string, readonly [number, number]>([
  ['ArrowUp', [0, -1]], ['ArrowRight', [1, 0]], ['ArrowDown', [0, 1]], ['ArrowLeft', [-1, 0]],
]);
canvas.addEventListener('keydown', event => {
  const direction = keyboardDirections.get(event.key);
  if (!direction || pointer !== null || game.won || modalOpen()) return;
  event.preventDefault();
  if (moveBy(game, ...direction)) { motion.look(...direction); afterMove(); if (!game.won) saveGames(); }
  else noteHintAttempt();
});

function changeLevel(delta: number) {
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
// Existing games can resume immediately, but do not commit a new landscape
// layout until the browser has measured the new orientation. In particular
// WebKit can dispatch the media-query change before the board row resizes.
let rotationPending = false;
let rotationFrame: number | null = null;
function finishRotation() {
  if (!rotationPending) return;
  if (landscape.matches && !games.has(`landscape:${prefs.level}`) &&
      !landscapeLayoutReady(boardArea.clientWidth, boardArea.clientHeight, window.innerWidth, window.innerHeight)) return;
  rotationPending = false;
  app.inert = false;
  if (rotationFrame !== null) cancelAnimationFrame(rotationFrame);
  rotationFrame = null;
  openMaze();
}
landscape.addEventListener('change', () => {
  resetInput();
  rotationPending = true;
  app.inert = true;
  // Resume a saved board immediately; give a new landscape at least one
  // rendering opportunity before sampling its dimensions.
  if (!landscape.matches || games.has(`landscape:${prefs.level}`)) finishRotation();
  else rotationFrame = requestAnimationFrame(() => { rotationFrame = null; finishRotation(); });
});
window.addEventListener('resize', finishRotation);
window.addEventListener('blur', () => { resetInput(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); });
window.addEventListener('focus', () => drawExplorer());
window.addEventListener('pagehide', () => { resetInput(); stopCelebration(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { resetInput(); stopCelebration(); resetHintTracking(); updateHintButton(); stopExplorerMotion(); motion.reset(); sounds.stop(); }
  else drawExplorer();
});
reducedMotion.addEventListener('change', syncSettings);
const observer = new ResizeObserver(() => { finishRotation(); fitBoard(); draw(); });
observer.observe(boardArea);
observer.observe(canvas);
openMaze();
syncSettings();

const connection = $('connection');
function offlineReady() {
  connection.textContent = 'Ready for offline play · v0.18';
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
