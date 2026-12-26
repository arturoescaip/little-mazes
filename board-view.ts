import { requiredContext } from './dom.js';
import { playConfetti } from './celebration.js';
import { ExplorerMotion } from './explorer.js';
import { renderBoard, renderExplorer } from './renderer.js';
import type { BoardLayout } from './renderer.js';
import type { GameView } from './game-session.js';
import type { CharacterId } from './rewards.js';
import type { Point } from './maze.js';

interface BoardFrame {
  readonly game: GameView;
  readonly character: CharacterId;
  readonly hintPath: readonly number[];
  readonly held: boolean;
  readonly finger: Point | null;
}
interface BoardViewOptions {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly explorerLayer: HTMLCanvasElement;
  readonly confetti: HTMLCanvasElement;
  readonly win: HTMLElement;
  readonly scoreBadge: HTMLElement;
  readonly frame: () => BoardFrame;
  readonly animationsEnabled: () => boolean;
  readonly modalOpen: () => boolean;
}

// Render and animate the current read-only frame. Animation scheduling stays
// separate from game state, collision geometry and storage.
export function createBoardView({
  root, canvas, explorerLayer, confetti, win, scoreBadge,
  frame, animationsEnabled, modalOpen,
}: BoardViewOptions) {
  const ctx = requiredContext(canvas), ex = explorerLayer.getContext('2d');
  const motion = new ExplorerMotion();
  let layout: BoardLayout = { width: 1, height: 1, offsetX: 0, offsetY: 0, unit: 1 };
  let sparkleColor = '#e7ab32';
  let explorerFrame: number | null = null;
  let blinkTimer: ReturnType<typeof setTimeout> | null = null;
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

  function stopMotion() {
    if (explorerFrame !== null) cancelAnimationFrame(explorerFrame);
    if (blinkTimer !== null) clearTimeout(blinkTimer);
    explorerFrame = blinkTimer = null;
  }

  function resetMotion() {
    stopMotion();
    motion.reset();
  }

  function motionAvailable(won: boolean) {
    return animationsEnabled() && !modalOpen() && document.visibilityState !== 'hidden' && !won;
  }

  function drawExplorer() {
    if (!ex) return;
    const { game, held, character } = frame();
    const holding = held && !game.won;
    const enabled = motionAvailable(game.won);
    const pose = motion.pose(performance.now(), holding, enabled, game.won);
    renderExplorer(canvas, explorerLayer, ex, layout, game.position, holding, pose,
      character, sparkleColor, window.devicePixelRatio || 1);
    if (pose.active && explorerFrame === null) {
      explorerFrame = requestAnimationFrame(() => { explorerFrame = null; drawExplorer(); });
    }
    if (!holding && enabled && blinkTimer === null && !pose.active) {
      blinkTimer = setTimeout(() => {
        blinkTimer = null;
        const current = frame();
        if (motionAvailable(current.game.won) && !current.held) {
          motion.blink(performance.now()); drawExplorer();
        }
      }, 4000 + Math.random() * 3000);
    }
  }

  function draw() {
    const { game, held, hintPath, finger } = frame();
    const holding = held && !game.won;
    canvas.classList.toggle('is-dragging', holding);
    root.classList.toggle('is-dragging', held);
    const nextLayout = renderBoard(canvas, ctx, game, hintPath, finger, holding, window.devicePixelRatio || 1);
    if (!nextLayout) return;
    layout = nextLayout;
    drawExplorer();
  }

  return {
    get layout() { return layout; },
    draw, drawExplorer, stopMotion, resetMotion, stopCelebration, celebrateWin,
    grab() { stopMotion(); motion.grab(performance.now()); },
    release() { motion.release(performance.now()); },
    look(dx: number, dy: number) { motion.look(dx, dy); },
    bump(dx: number, dy: number) { motion.bump(performance.now(), dx, dy); },
    sparkle(color: string) { sparkleColor = color; motion.hint(performance.now()); },
    unlockAfterWin() { root.classList.toggle('is-dragging', false); },
  };
}
