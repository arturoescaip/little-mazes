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
