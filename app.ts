// Composition root: assemble independently testable domain logic, browser
// input, layout, presentation and persistence. No maze algorithms here.
import { LEVELS } from './maze.js';
import { GEM_COLORS } from './rewards.js';
import { requiredElement as $ } from './dom.js';
import { loadPreferences, savePreferences, loadProgress, saveProgress } from './storage.js';
import { createGameSession } from './game-session.js';
import { createBoardViewport } from './layout.js';
import { createBoardView } from './board-view.js';
import { createHintUI } from './hint-ui.js';
import { bindInput } from './input.js';
import { bindCollectionUI } from './collection-ui.js';
import { bindSettings } from './settings.js';
import { SoundEffects } from './sounds.js';
import type { MazeMode, ResetIntent } from './game-session.js';

const root = document.querySelector<HTMLElement>('.app');
if (!root) throw new Error('Missing app container');

const canvas = $('maze', 'canvas'), boardWrap = $('board-wrap');
const win = $('win'), hintButton = $('hint-button', 'button');
const settings = $('settings-dialog', 'dialog'), charactersDialog = $('characters-dialog', 'dialog');
const modalOpen = () => settings.open || charactersDialog.open;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const viewport = createBoardViewport({ root, canvas, wrap: boardWrap, area: $('board-area') });
const session = createGameSession({
  preferences: loadPreferences(), progress: loadProgress(), board: viewport.shape(),
  persistPreferences: savePreferences,
  persistProgress: (games, collection, score) => saveProgress(games, collection, undefined, score),
});
const sounds = new SoundEffects({ enabled: session.preferences.sound });
const animationsEnabled = () => session.preferences.animations && !reducedMotion.matches;
const canInteract = () => !modalOpen() && !viewport.rotationPending;
const canOpen = () => !input.held && canInteract();

function vibrate(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* Optional haptics; visual feedback always works. */ }
}

// Frame reads and event callbacks are evaluated after initialization, not
// while the factories are being assembled.
const view: ReturnType<typeof createBoardView> = createBoardView({
  root, canvas, win, confetti: $('confetti', 'canvas'),
  explorerLayer: $('explorer-layer', 'canvas'), scoreBadge: $('score-badge'),
  frame: () => ({
    game: session.game, character: session.collection.selected,
    hintPath: hints.path, held: input.held, finger: input.finger,
  }),
  animationsEnabled, modalOpen,
});
const hints: ReturnType<typeof createHintUI> = createHintUI({
  session, hintButton, modalOpen,
  onReveal: () => { vibrate(12); view.sparkle('#e7ab32'); sounds.play('hint'); },
  draw: view.draw,
});
const input: ReturnType<typeof bindInput> = bindInput({
  session, canvas, boardWrap, hintButton,
  getLayout: () => view.layout, canInteract,
  onGrab: touch => { if (touch) vibrate(12); view.grab(); sounds.play('grab'); },
  onMove: (dx, dy) => { view.look(dx, dy); afterMove(); },
  onAttempt: redraw => { hints.noteAttempt(); if (redraw) view.draw(); },
  onBump: (dx, dy) => { view.bump(dx, dy); hints.noteAttempt(); view.draw(); },
  onRelease: (deliberate, won) => {
    if (won) { view.unlockAfterWin(); return; }
    if (deliberate) { view.release(); sounds.play('release'); }
    else view.resetMotion();
    view.draw();
  },
  onHintTap: () => hints.toggle(),
});

function pauseFeedback() {
  sounds.stop();
  view.stopCelebration();
  view.resetMotion();
  hints.resetTracking();
}

const collectionUI = bindCollectionUI({
  session, win, charactersDialog, characterButton: $('character-button', 'button'),
  canOpen, isHeld: () => input.held, beforeOpen: pauseFeedback, drawExplorer: view.drawExplorer,
});
const settingsUI = bindSettings({
  session, settings, settingsButton: $('settings-button', 'button'),
  canOpen, isHeld: () => input.held, isRotating: () => viewport.rotationPending,
  beforeOpen: pauseFeedback, drawExplorer: view.drawExplorer,
  resetProgress, animationsEnabled, preferencesChanged: syncSettings,
});

function syncScore() { $('score').textContent = String(session.preferences.score); }

function syncLevel() {
  const { level } = session.preferences;
  $('level-number').textContent = String(level);
  $('level-indicator').setAttribute('aria-label', 'Difficulty ' + level + ' of ' + LEVELS.length);
  Array.from($('level-bars').children).forEach((bar, i) => bar.classList.toggle('filled', i < level));
  $('level-down', 'button').disabled = level === 1;
  $('level-up', 'button').disabled = level === LEVELS.length;
}

function fitAndDraw() {
  const { cols, rows } = session.game.maze;
  viewport.fit(cols, rows);
  view.draw();
}

// Every session transition has the same UI refresh and persistence path.
function showMaze() {
  sounds.stop();
  view.stopCelebration();
  view.resetMotion();
  input.prepareForMaze();
  collectionUI.syncRewards();
  collectionUI.syncWinReward();
  hints.reset();
  win.hidden = !session.game.won;
  syncLevel();
  fitAndDraw();
  return session.save();
}

function openMaze(mode: MazeMode = 'resume') {
  session.openMaze(mode, viewport.shape());
  return showMaze();
}

function resetProgress(kind: ResetIntent) {
  const preferencesSaved = session.resetProgress(kind, viewport.shape());
  syncScore();
  const gamesSaved = showMaze();
  return preferencesSaved && gamesSaved;
}

function syncSettings() {
  settingsUI.sync();
  sounds.setEnabled(session.preferences.sound);
  if (!animationsEnabled()) { view.stopCelebration(); view.resetMotion(); }
  view.drawExplorer();
}

function afterMove() {
  const outcome = session.takeMoveOutcome();
  if (outcome.kind === 'idle') return;
  if (outcome.gems.length) {
    view.sparkle(GEM_COLORS[outcome.gems[outcome.gems.length - 1]]);
    collectionUI.syncRewards(true);
    if (!session.game.won) { sounds.play('gem'); session.save(); }
  }
  if (session.game.won) { hints.reset(); view.stopMotion(); }
  else hints.noteAttempt();
  view.draw();
  if (outcome.kind !== 'won') return;
  // Only mirror the score to legacy preferences after the atomic progress write.
  if (session.save()) session.savePreferences();
  syncScore();
  vibrate([25, 35, 25]);
  sounds.play('win');
  win.hidden = false;
  collectionUI.syncWinReward();
  view.celebrateWin();
  $('next').focus({ preventScroll: true });
}

function changeLevel(delta: number) {
  if (canOpen() && session.changeLevel(delta, viewport.shape())) showMaze();
}
function nextMaze(useNewCharacter = false) {
  if (!canOpen() || !session.nextMaze(useNewCharacter, viewport.shape())) return;
  showMaze();
  canvas.focus({ preventScroll: true });
}
$('level-down').addEventListener('click', () => changeLevel(-1));
$('level-up').addEventListener('click', () => changeLevel(1));
hintButton.addEventListener('click', () => hints.toggle());
$('restart').addEventListener('click', () => { if (canOpen()) openMaze('restart'); });
$('new-maze').addEventListener('click', () => { if (canOpen()) openMaze('new'); });
$('next').addEventListener('click', () => nextMaze());
$('reveal-use').addEventListener('click', () => nextMaze(true));

viewport.observe({
  hasSavedLandscape: session.hasSavedLandscape, resetInput: input.reset,
  openMaze: () => openMaze(), redraw: fitAndDraw,
});

function suspend(stopCelebration: boolean) {
  input.reset();
  if (stopCelebration) view.stopCelebration();
  hints.resetTracking();
  view.resetMotion();
  sounds.stop();
}
window.addEventListener('blur', () => suspend(false));
window.addEventListener('focus', view.drawExplorer);
window.addEventListener('pagehide', () => suspend(true));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') suspend(true);
  else view.drawExplorer();
});
reducedMotion.addEventListener('change', syncSettings);

syncScore();
showMaze();
syncSettings();

const connection = $('connection');
function offlineReady() {
  connection.textContent = 'Ready for offline play · v0.20';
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
