// Fail clearly if the app shell and controller disagree about a required DOM
// element. The checked overload ties the HTML tag to the returned DOM type.
export function requiredElement(id: string): HTMLElement;
export function requiredElement<K extends keyof HTMLElementTagNameMap>(id: string, tag: K): HTMLElementTagNameMap[K];
export function requiredElement(id: string, tag?: keyof HTMLElementTagNameMap): HTMLElement {
  const element = document.getElementById(id);
  if (!element || (tag && element.tagName.toLowerCase() !== tag)) {
    throw new Error('Missing or incorrect app element: ' + id);
  }
  return element;
}

export function requiredContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable: ' + canvas.id);
  return context;
}

export function closestButton(target: EventTarget | null): HTMLButtonElement | null {
  return target instanceof Element ? target.closest('button') : null;
}
