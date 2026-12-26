// Largest whole-CSS-pixel frame that fits its actual available board row.
// Padding is included in the frame; the canvas retains square cells.
// This is intentionally independent of device model and viewport chrome.
export function fitBoardWidth(availableWidth, availableHeight, horizontalPadding, verticalPadding, ratio) {
  const innerWidth = Math.max(0, Math.min(availableWidth - horizontalPadding, (availableHeight - verticalPadding) * ratio));
  return Math.max(1, Math.floor(innerWidth + horizontalPadding));
}
