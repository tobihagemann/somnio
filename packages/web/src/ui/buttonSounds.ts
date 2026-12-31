import type { BUTTON_CUES } from '@/audio/soundEngine';

/**
 * An item in the Character window is picked up rather than pushed, and has sounds of its own. An ability
 * not learned yet keeps its row in the book for its tip alone, and a press on it does nothing. Nor does
 * a mouse's plain press on the purse.
 */
const BUTTON = 'button:not(:disabled, [data-item], .tw__row--off, .hud--fine .hud-purse)';

/** The keys that push a focused button. */
const PUSHES = ['Enter', ' '];

/**
 * Sounds every button on the page as it goes down, and as it comes up again wherever the pointer then
 * is: a mouse's left button, a finger, a pen, or Enter and Space on a focused one. It listens on the
 * document, ahead of what a button does, so a button that opens or ends something still comes up first.
 */
export function soundButtons(play: (cue: (typeof BUTTON_CUES)[number]) => void, signal: AbortSignal): void {
  /** What holds a button down: a pointer by its id, or a key by its name. */
  const holding = new Set<number | string>();
  const press = (by: number | string, target: EventTarget | null): void => {
    if (!(target instanceof Element) || target.closest(BUTTON) === null) return;
    holding.add(by);
    play('ui-press');
  };
  const release = (by: number | string): void => {
    if (holding.delete(by)) play('ui-release');
  };
  const options = { capture: true, signal };
  document.addEventListener('pointerdown', (event) => event.button === 0 && press(event.pointerId, event.target), options);
  document.addEventListener('pointerup', (event) => release(event.pointerId), options);
  document.addEventListener('pointercancel', (event) => release(event.pointerId), options);
  document.addEventListener(
    'keydown',
    (event) => {
      if (PUSHES.includes(event.key) && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey) press(event.key, event.target);
    },
    options,
  );
  document.addEventListener('keyup', (event) => release(event.key), options);
  // A window that loses the focus may never see the press let go.
  window.addEventListener('blur', () => holding.clear(), { signal });
}
