import { HintCoach } from './hints.js';
import type { GameSession } from './game-session.js';

interface HintOptions {
  readonly session: Pick<GameSession, 'game'>;
  readonly hintButton: HTMLButtonElement;
  readonly modalOpen: () => boolean;
  readonly onReveal: () => void;
  readonly draw: () => void;
}

// Own the temporary hint path, suggestion timer and visual button state.
export function createHintUI({ session, hintButton, modalOpen, onReveal, draw }: HintOptions) {
  let coach: HintCoach | null = null;
  let hintPath: number[] = [];
  let hintTimer: ReturnType<typeof setInterval> | null = null;
  let hintSuggested = false;

  function updateHintButton() {
    hintButton.disabled = session.game.won;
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
    coach?.reset(session.game.player);
    hintSuggested = false;
    updateHintButton();
  }

  function resetHints() {
    stopHintMonitor();
    hintPath = [];
    hintSuggested = false;
    coach = session.game.won ? null : new HintCoach(session.game.maze, session.game.player);
    updateHintButton();
  }

  function checkHintSuggestion() {
    if (!coach || session.game.won || modalOpen() || hintPath.length || document.visibilityState === 'hidden') return;
    const suggested = coach.shouldSuggest(performance.now());
    if (suggested !== hintSuggested) {
      hintSuggested = suggested;
      updateHintButton();
    }
  }

  function noteHintAttempt() {
    if (!coach || session.game.won) return;
    if (hintPath.length) {
      const index = hintPath.indexOf(session.game.player);
      if (index >= 0 && index < hintPath.length - 1) {
        hintPath = hintPath.slice(index);
        return;
      }
      // A hint disappears when followed to its end or when the child chooses
      // a different passage. It never extends itself automatically.
      hintPath = [];
      resetHintTracking();
    }
    coach.noteAttempt(session.game.player, performance.now());
    if (hintTimer === null) hintTimer = setInterval(checkHintSuggestion, 1000);
    checkHintSuggestion();
  }

  function toggleHint() {
    if (session.game.won || !coach || modalOpen()) return;
    hintPath = hintPath.length ? [] : coach.route(session.game.player);
    resetHintTracking();
    if (hintPath.length) onReveal();
    draw();
  }

  return {
    get path(): readonly number[] { return hintPath; },
    reset: resetHints,
    resetTracking: resetHintTracking,
    noteAttempt: noteHintAttempt,
    toggle: toggleHint,
  };
}
