/** The least that a phone's on-screen keyboard takes of the page's height, in px. iOS is reported to leave a smaller offset behind once the keyboard has gone. */
const KEYBOARD_FROM = 60;

/** What an on-screen keyboard leaves of the page in view, in px: how much of its foot is out of view, and how tall the part in view is. */
export interface KeyboardInset {
  hiddenFoot: number;
  seenHeight: number;
}

/**
 * Tells `onChange` what an on-screen keyboard leaves of `page`, which fills the page, as the keyboard
 * comes, moves, and goes (`undefined`). The keyboard shrinks the visual viewport alone, and a browser
 * may scroll that down over the page as well, which brings the page's foot into view over the keyboard.
 * A page zoomed in shows less of itself too, so what the keyboard takes is told at the viewport's own
 * scale. Nothing is ever told where the browser has no visual viewport. It ends when `signal` aborts.
 */
export function followKeyboard(page: HTMLElement, onChange: (inset: KeyboardInset | undefined) => void, signal: AbortSignal): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  let up = false;
  const follow = (): void => {
    const { height, bottom } = page.getBoundingClientRect();
    const wasUp = up;
    up = height - viewport.height * viewport.scale >= KEYBOARD_FROM;
    if (up) onChange({ hiddenFoot: Math.max(0, bottom - viewport.offsetTop - viewport.height), seenHeight: viewport.height });
    else if (wasUp) onChange(undefined);
  };
  for (const type of ['resize', 'scroll'] as const) viewport.addEventListener(type, follow, { signal });
}
