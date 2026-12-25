/**
 * The game's two fonts, the same on the page and in the text drawn on a canvas. Both load together or not at
 * all. There is no `@font-face` rule, since a font that arrived late would change the page while text already
 * drawn into a texture stayed in the browser's font.
 */

/** Names, headings, buttons, and what the world shouts. */
const TITLE_FONT = 'Grenze';
/** Everything read as text. */
const TEXT_FONT = 'Alegreya Sans';

type FontRole = 'title' | 'text';

/** The browser's own fonts, which also draw the letters the two lack. `chrome.css` names the same until the fonts are in. */
const FALLBACK_FAMILY = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** A role's family with the line box its text is laid out in, each in CSS pixels at a font size. */
export interface GameFont {
  /** The family list, as a CSS `font-family` and a canvas `font` take it. */
  readonly family: string;
  /** How far below the top of its line box the baseline sits. */
  baseline(fontSize: number): number;
  lineBoxHeight(fontSize: number): number;
}

/**
 * Both numbers were measured from rasterized ink rows at sizes 8 through 13, and no formula derives
 * them. The baseline sits exactly `fontSize` below the line box's top, and the box extends 3px below
 * that, where canvas's `fontBoundingBoxDescent` reports 2.
 */
const FALLBACK_FONT: GameFont = {
  family: FALLBACK_FAMILY,
  baseline: (fontSize) => fontSize,
  lineBoxHeight: (fontSize) => fontSize + 3,
};

/**
 * A line box that holds the ink of a loaded font: its accented capitals reach 0.9 of the font size
 * above the baseline and its descenders 0.2 below, measured from rasterized rows at sizes 8 through
 * 40, with a little to spare under them. The fonts' own boxes are up to 1.48 of the size, too tall to
 * center a name in.
 */
function loadedFont(name: string, { ascent, descent }: { ascent: number; descent: number }): GameFont {
  return {
    family: `'${name}', ${FALLBACK_FAMILY}`,
    baseline: (fontSize) => ascent * fontSize,
    lineBoxHeight: (fontSize) => (ascent + descent) * fontSize,
  };
}

const LOADED_FONTS: Readonly<Record<FontRole, GameFont>> = {
  title: loadedFont(TITLE_FONT, { ascent: 0.9, descent: 0.25 }),
  text: loadedFont(TEXT_FONT, { ascent: 0.9, descent: 0.25 }),
};

const FONT_FILES = [
  { family: TITLE_FONT, weight: '500', url: '/assets/UI/Fonts/grenze-500.woff2' },
  { family: TITLE_FONT, weight: '600', url: '/assets/UI/Fonts/grenze-600.woff2' },
  { family: TITLE_FONT, weight: '700', url: '/assets/UI/Fonts/grenze-700.woff2' },
  { family: TEXT_FONT, weight: '400', url: '/assets/UI/Fonts/alegreya-sans-400.woff2' },
  { family: TEXT_FONT, weight: '500', url: '/assets/UI/Fonts/alegreya-sans-500.woff2' },
  { family: TEXT_FONT, weight: '700', url: '/assets/UI/Fonts/alegreya-sans-700.woff2' },
] as const;

let loaded = false;

/** The font a role's text is in now. It changes once at most, before the shell is made. */
export function gameFont(role: FontRole): GameFont {
  return loaded ? LOADED_FONTS[role] : FALLBACK_FONT;
}

/**
 * Loads every file of both fonts and gives them to the page together, resolving once they are in,
 * one has failed, or `limitMs` has passed. In the last two cases none is ever added, not even one
 * that arrives later, so the page and the drawn text stay in the browser's fonts and never mix.
 * `undefined` where the browser has no `FontFace`, so nothing waits.
 */
export function loadGameFonts(limitMs = 3000): Promise<void> | undefined {
  if (typeof FontFace === 'undefined') return undefined;
  // Both fonts draw old-style figures by themselves, and a canvas has no property that asks for figures on the line.
  const faces = FONT_FILES.map(({ family, weight, url }) => new FontFace(family, `url(${url})`, { weight, featureSettings: '"lnum" 1' }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`not loaded within ${limitMs} ms`)), limitMs);
  });
  return Promise.race([Promise.all(faces.map((face) => face.load())), limit])
    .then(() => {
      for (const face of faces) document.fonts.add(face);
      loaded = true;
      for (const role of ['title', 'text'] as const) document.documentElement.style.setProperty(`--somnio-${role}-font`, gameFont(role).family);
    })
    .catch((error: unknown) => console.warn("the game's fonts are left out", error))
    .finally(() => clearTimeout(timer));
}
