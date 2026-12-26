/** The pictures `chrome.css` and `dreamerScreens.css` draw the frames, buttons, and rings of the pre-login screens with. */
export const FRAME_PICTURES = [
  '/assets/UI/Kit/banner.png',
  '/assets/UI/Kit/button-blue-down.png',
  '/assets/UI/Kit/button-blue.png',
  '/assets/UI/Kit/button-down.png',
  '/assets/UI/Kit/button-red-down.png',
  '/assets/UI/Kit/button-red.png',
  '/assets/UI/Kit/button.png',
  '/assets/UI/Kit/chip.png',
  '/assets/UI/Kit/close.png',
  '/assets/UI/Kit/divider.png',
  '/assets/UI/Kit/panel-thin-raised.png',
  '/assets/UI/Kit/panel-thin.png',
  '/assets/UI/Kit/panel.png',
  '/assets/UI/Kit/ring-gold.png',
  '/assets/UI/Kit/ring.png',
];

/** Held, or the browser may let go of a picture nothing shows yet and load it again as something does. */
const preloaded: HTMLImageElement[] = [];

/** Loads pictures ahead of what shows them, each a `srcset`. */
export function preloadPictures(srcsets: readonly string[]): void {
  for (const srcset of srcsets) {
    const picture = new Image();
    picture.srcset = srcset;
    preloaded.push(picture);
  }
}

/**
 * Asks for the frames before the models, which take every connection from the moment the shell is made:
 * on a slow line a card would else stand bare, its buttons mere words, until the models let one go.
 */
export function preloadFrames(): void {
  preloadPictures(FRAME_PICTURES);
}
