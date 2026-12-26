// Largest whole-CSS-pixel frame that fits its actual available board row.
// Padding is included in the frame; the canvas retains square cells.
// This is intentionally independent of device model and viewport chrome.
export function fitBoardWidth(availableWidth: number, availableHeight: number, horizontalPadding: number, verticalPadding: number, ratio: number) {
  const innerWidth = Math.max(0, Math.min(availableWidth - horizontalPadding, (availableHeight - verticalPadding) * ratio));
  return Math.max(1, Math.floor(innerWidth + horizontalPadding));
}

// The board's inner dimensions determine the ideal grid aspect ratio.
export function boardAspect(width: number, height: number, horizontalPadding: number, verticalPadding: number) {
  const innerWidth = width - horizontalPadding, innerHeight = height - verticalPadding;
  return innerWidth > 0 && innerHeight > 0 ? innerWidth / innerHeight : 1.7;
}

// A media-query change can precede the new layout on mobile browsers.
// A landscape board spans the viewport's safe width and cannot be taller
// than the viewport. Reject the previous portrait measurements.
export function landscapeLayoutReady(width: number, height: number, viewportWidth: number, viewportHeight: number) {
  return viewportWidth > viewportHeight && width >= viewportWidth * .7 &&
    width > height && height > 0 && height <= viewportHeight;
}

// Browser adapter around the pure geometry helpers above. Rotation owns no
// game state: it asks the session whether a landscape save already exists.
interface ViewportElements {
  readonly root: HTMLElement;
  readonly area: HTMLElement;
  readonly wrap: HTMLElement;
  readonly canvas: HTMLCanvasElement;
}
interface RotationActions {
  readonly hasSavedLandscape: () => boolean;
  readonly resetInput: () => void;
  readonly openMaze: () => void;
  readonly redraw: () => void;
}
export function createBoardViewport({ root, area, wrap, canvas }: ViewportElements) {
  const landscape = window.matchMedia('(orientation: landscape) and (min-width: 520px)');
  const portrait = window.matchMedia('(orientation: portrait)');
  let rotationPending = false;
  let rotationFrame: number | null = null;

  function padding() {
    const computed = window.getComputedStyle(wrap);
    return {
      horizontal: parseFloat(computed.paddingLeft) + parseFloat(computed.paddingRight),
      vertical: parseFloat(computed.paddingTop) + parseFloat(computed.paddingBottom),
    };
  }

  function shape() {
    const p = padding();
    return {
      horizontal: landscape.matches,
      aspect: boardAspect(area.clientWidth, area.clientHeight, p.horizontal, p.vertical),
    };
  }

  function fit(cols: number, rows: number) {
    const ratio = cols / rows;
    canvas.style.aspectRatio = String(ratio);
    let width = '';
    if ((landscape.matches || portrait.matches) && area.clientWidth && area.clientHeight) {
      const p = padding();
      width = fitBoardWidth(area.clientWidth, area.clientHeight, p.horizontal, p.vertical, ratio) + 'px';
    }
    if (wrap.style.width !== width) wrap.style.width = width;
  }

  function observe(actions: RotationActions) {
    function finishRotation() {
      if (!rotationPending) return;
      if (landscape.matches && !actions.hasSavedLandscape() &&
          !landscapeLayoutReady(area.clientWidth, area.clientHeight, window.innerWidth, window.innerHeight)) return;
      rotationPending = false;
      root.inert = false;
      if (rotationFrame !== null) cancelAnimationFrame(rotationFrame);
      rotationFrame = null;
      actions.openMaze();
    }
    landscape.addEventListener('change', () => {
      actions.resetInput();
      rotationPending = true;
      root.inert = true;
      // Existing saves resume immediately, but a fresh landscape must not
      // use stale portrait dimensions during WebKit's orientation change.
      if (!landscape.matches || actions.hasSavedLandscape()) finishRotation();
      else rotationFrame = requestAnimationFrame(() => { rotationFrame = null; finishRotation(); });
    });
    window.addEventListener('resize', finishRotation);
    const observer = new ResizeObserver(() => { finishRotation(); actions.redraw(); });
    observer.observe(area);
    observer.observe(canvas);
  }

  return { shape, fit, observe, get rotationPending() { return rotationPending; } };
}
