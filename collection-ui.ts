import { requiredElement as $ } from './dom.js';
import { GEM_COLORS, CHARACTERS, characterFor, nextGoal } from './rewards.js';
import type { CharacterId, GemColor } from './rewards.js';
import type { GameSession } from './game-session.js';

interface CollectionOptions {
  readonly session: Pick<GameSession, 'collection' | 'selectCharacter'>;
  readonly charactersDialog: HTMLDialogElement;
  readonly characterButton: HTMLButtonElement;
  readonly win: HTMLElement;
  readonly canOpen: () => boolean;
  readonly isHeld: () => boolean;
  readonly beforeOpen: () => void;
  readonly drawExplorer: () => void;
}

// Display collection progress, choose unlocked explorers and reveal rewards.
// The session (not this dialog) owns collection changes and persistence.
export function bindCollectionUI({
  session, charactersDialog, characterButton, win,
  canOpen, isHeld, beforeOpen, drawExplorer,
}: CollectionOptions) {
  function gemIcon(color?: GemColor) {
    const el = document.createElement('span');
    el.className = 'gem-icon' + (color ? ' is-filled' : '');
    el.setAttribute('aria-hidden', 'true');
    if (color) el.style.setProperty('--gem-color', GEM_COLORS[color]);
    return el;
  }

  function syncRewards(animate = false) {
    const collection = session.collection;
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
    const collection = session.collection;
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
    if (!canOpen()) return;
    beforeOpen();
    const collection = session.collection;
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
        if (!charactersDialog.open || !unlocked || isHeld() || !session.selectCharacter(character.id)) return;
        syncRewards(); syncWinReward(); charactersDialog.close(); drawExplorer();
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

  return { syncRewards, syncWinReward };
}
