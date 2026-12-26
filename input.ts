import { canGrabExplorer, PLAYER_RADIUS } from './maze.js';
import { closestButton } from './dom.js';
import type { Point } from './maze.js';
import type { BoardLayout } from './renderer.js';
import type { GameSession } from './game-session.js';

interface InputOptions {
  readonly canvas: HTMLCanvasElement;
  readonly boardWrap: HTMLElement;
  readonly hintButton: HTMLButtonElement;
  readonly session: Pick<GameSession, 'game' | 'moveToward' | 'moveBy' | 'save'>;
  readonly getLayout: () => BoardLayout;
  readonly canInteract: () => boolean;
  readonly onGrab: (touch: boolean) => void;
  readonly onMove: (dx: number, dy: number) => void;
  readonly onAttempt: (redraw: boolean) => void;
  readonly onBump: (dx: number, dy: number) => void;
  readonly onRelease: (deliberate: boolean, won: boolean) => void;
  readonly onHintTap: () => void;
}

// Input owns pointer identity, offsets and native/compatibility events.
// Movement goes through the session; feedback comes back as callbacks.
export function bindInput({
  canvas, boardWrap, hintButton, session, getLayout, canInteract,
  onGrab, onMove, onAttempt, onBump, onRelease, onHintTap,
}: InputOptions) {
  let pointer: number | null = null;
  let finger: Point | null = null;
  let grabOffset: Point | null = null;
  let ownerType: string | null = null;
  const contacts = new Set<number>();
  const ignoredContacts = new Set<number>();
  const buttonPresses = new Map<number, HTMLButtonElement>();
  const hintPresses = new Set<number>();
  interface PendingClick { button: HTMLButtonElement; pointerId: number; pointerType: string; until: number }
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
  function point(event: Pick<PointerEvent, 'clientX' | 'clientY'>): Point {
    const layout = getLayout();
    const r = canvas.getBoundingClientRect();
    return { x: ((event.clientX - r.left) * layout.width / r.width - layout.offsetX) / layout.unit,
      y: ((event.clientY - r.top) * layout.height / r.height - layout.offsetY) / layout.unit };
  }
  function startDrag(event: PointerEvent) {
    const game = session.game;
    if (!canInteract() || game.won || pointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const p = point(event);
    if (!canGrabExplorer(game, p, getLayout().unit, event.pointerType)) return;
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
    onGrab(event.pointerType === 'touch');
    const before = { ...game.position };
    if (direct && session.moveToward(p)) onMove(game.position.x-before.x, game.position.y-before.y);
    else onAttempt(true);
  }
  // Include the small frame around the maze as well as the canvas, so a
  // player near a maze edge is still easy to grab.
  boardWrap.addEventListener('pointerdown', startDrag);
  function drag(event: PointerEvent) {
    const game = session.game;
    if (pointer !== event.pointerId || game.won || !grabOffset || !finger) return;
    const samples = event.getCoalescedEvents?.() || [];
    let moved = false;
    const before = { ...game.position };
    for (const sample of [...samples, event]) {
      if (game.won) break;
      finger = point(sample);
      moved = session.moveToward({x: finger.x + grabOffset.x, y: finger.y + grabOffset.y}) || moved;
    }
    if (moved) onMove(game.position.x-before.x, game.position.y-before.y);
    else onBump(finger.x + grabOffset.x - before.x, finger.y + grabOffset.y - before.y);
  }
  function releaseOwner(id: number, deliberate = false) {
    if (pointer !== id) return;
    pointer = null; finger = null; grabOffset = null; ownerType = null;
    try {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    } catch { /* The browser may already have released it. */ }
    // A winning release unlocks controls without redrawing or persisting again.
    onRelease(deliberate, session.game.won);
    if (!session.game.won) session.save();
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
      if (!cancelled && !hintButton.disabled && releasedOnHint(event)) onHintTap();
      return;
    }
    if (pointer === id) {
      prevent(event);
      if (!cancelled) drag(event);
      releaseOwner(id, !cancelled);
      return;
    }
    if (!cancelled && pointer === null && pressedButton && closestButton(event.target) === pressedButton) {
      pendingClick = { button: pressedButton, pointerId: id, pointerType: event.pointerType, until: Date.now() + 700 };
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
    // WebKit may deliver a trusted mouse compatibility click with a
    // different pointer ID after a complete touch press. Only accept this
    // when the same button was armed by that touch and no contacts remain.
    // New, interrupted, or ignored contacts invalidate the pending press.
    const touchCompatibility = pendingClick?.pointerType === 'touch' &&
      pointerType === 'mouse' && event.isTrusted && contacts.size === 0;
    const valid = pendingClick?.button === button && Date.now() <= pendingClick.until &&
      (!(pointerId > 0) || pointerId === pendingClick.pointerId || touchCompatibility);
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
    else session.save();
    clearSelection();
  }
  const keyboardDirections = new Map<string, readonly [number, number]>([
    ['ArrowUp', [0, -1]], ['ArrowRight', [1, 0]], ['ArrowDown', [0, 1]], ['ArrowLeft', [-1, 0]],
  ]);
  canvas.addEventListener('keydown', event => {
    const direction = keyboardDirections.get(event.key);
    if (!direction || pointer !== null || session.game.won || !canInteract()) return;
    event.preventDefault();
    if (session.moveBy(...direction)) { onMove(...direction); if (!session.game.won) session.save(); }
    else onAttempt(false);
  });

  function prepareForMaze() {
    // A contact on the previous maze may not activate a hint on a new one.
    for (const id of hintPresses) ignoredContacts.add(id);
    hintPresses.clear();
    const oldPointer = pointer;
    pointer = null; finger = null; grabOffset = null; ownerType = null;
    if (oldPointer !== null && canvas.hasPointerCapture(oldPointer)) {
      try { canvas.releasePointerCapture(oldPointer); } catch { /* Capture may already be gone. */ }
    }
  }

  return {
    get held() { return pointer !== null; },
    get finger() { return finger; },
    prepareForMaze,
    reset: resetInput,
  };
}
