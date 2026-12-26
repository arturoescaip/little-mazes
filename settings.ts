import { requiredElement as $ } from './dom.js';
import type { GameSession, ResetIntent } from './game-session.js';

interface SettingsOptions {
  readonly session: Pick<GameSession, 'preferences' | 'togglePreference'>;
  readonly settings: HTMLDialogElement;
  readonly settingsButton: HTMLButtonElement;
  readonly canOpen: () => boolean;
  readonly isHeld: () => boolean;
  readonly isRotating: () => boolean;
  readonly beforeOpen: () => void;
  readonly drawExplorer: () => void;
  readonly resetProgress: (kind: ResetIntent) => boolean;
  readonly animationsEnabled: () => boolean;
  readonly preferencesChanged: () => void;
}

// The adult settings dialog owns confirmation and focus, never direct
// storage operations or game mutation.
export function bindSettings({
  session, settings, settingsButton, canOpen, isHeld, isRotating,
  beforeOpen, drawExplorer, resetProgress, animationsEnabled, preferencesChanged,
}: SettingsOptions) {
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
    if (!settings.open || isHeld() || resetIntent) return;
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
    if (!settings.open || isHeld() || !resetIntent || isRotating()) return;
    const kind = resetIntent;
    const saved = resetProgress(kind);
    showResetOptions({ focus: true });
    $('reset-status').textContent = saved
      ? (kind === 'all' ? 'All game progress reset.' : 'Collection reset.')
      : 'Reset for this session, but device storage could not be updated. Progress may return after reopening.';
    $('reset-status').hidden = false;
    settings.scrollTop = settings.scrollHeight;
  }

  function openSettings() {
    if (!canOpen()) return;
    beforeOpen();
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
    session.togglePreference('sound'); preferencesChanged();
  });
  $('animations-toggle').addEventListener('click', () => {
    if (!settings.open || resetIntent) return;
    session.togglePreference('animations'); preferencesChanged();
  });

  function sync() {
    $('sound-toggle').setAttribute('aria-checked', String(session.preferences.sound));
    $('animations-toggle').setAttribute('aria-checked', String(session.preferences.animations));
    document.documentElement.classList.toggle('motion-off', !animationsEnabled());
  }
  return { sync };
}
