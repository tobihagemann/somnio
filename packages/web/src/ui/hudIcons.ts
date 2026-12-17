import type { AbilityId, EffectId } from '@somnio/core';
import { element } from './dom';

/**
 * The HUD's glyphs, white silhouettes in the weight of Kenney's CC0 icons. Most are those icons, in
 * the asset pack's `UI/`, where `Scripts/bundle-web-assets.sh` names each one. Where Kenney has
 * nothing that fits (the chat, the Moonstone, Cleave, Radiance, Dream-Bolt, a fallen dreamer, the
 * elites' traits, the bosses' fight states and Royal Jelly, the emotes, Stand up, Sheathe, Draw, the moves on another dreamer, Follow, Stop
 * following, and a finger's next target and pickup) one is drawn here on a 24-unit grid instead. Each is a CSS mask
 * (`.hud-glyph` in `hud.css`), so it takes the ink of the control it sits on. Items are drawn as
 * pictures, not glyphs (`itemIcons.ts`).
 */
export interface HUDGlyph {
  /** The mask image, a CSS `url()`. */
  image: string;
  /** The mask's size in its box, which evens out how much of its square each source draws in. */
  size: string;
}

/** Kenney's "Game Icons" draw in the middle 64% of their square, "Board Game Icons" and the glyphs drawn here in about 84%. */
const GAME_ICONS_SIZE = '130%';

function packed(url: string, size = '100%'): HUDGlyph {
  return { image: `url('${url}')`, size };
}

/** A glyph drawn here: SVG shapes in white, filled even-odd so a shape inside another cuts a hole. */
function drawn(shapes: string): HUDGlyph {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#fff" fill-rule="evenodd" stroke="#fff" stroke-width="0" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
  return { image: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, size: '100%' };
}

/** A line drawn at the weight of a Kenney icon's strokes. */
function line(path: string, width = 2.8): string {
  return `<path d="${path}" fill="none" stroke-width="${width}"/>`;
}

/** A figure's head, a filled disc. */
function head(cx: number, cy: number): string {
  return `<circle cx="${cx}" cy="${cy}" r="2.5"/>`;
}

/** The weight of a figure's limbs, a little lighter than an icon's strokes so a whole body fits the square. */
const LIMB = 2.2;

/** Two figures walking one behind the other, with `between` drawn in the gap between them. */
function twoWalking(between: string): HUDGlyph {
  const walker = (x: number): string => head(x, 4.5) + line(`M${x} 7.5v6.5M${x} 14l-2.5 6M${x} 14l2.5 6M${x} 10l-2.5 3M${x} 10l2.5 3`, LIMB);
  return drawn(walker(5.5) + walker(18.5) + between);
}

export const HUD_ICONS = {
  /** A speech balloon with its tail on the lower left and three dots cut out. */
  chat: drawn(
    '<path d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-4.6 3.8a.6.6 0 0 1-1-.46V18H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM9.1 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0zM13.6 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0zM18.1 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0z"/>',
  ),
  players: packed('/assets/UI/icon-players.png', GAME_ICONS_SIZE),
  /** One dreamer, the player's own, beside the Players' two. */
  character: packed('/assets/UI/icon-character.png', GAME_ICONS_SIZE),
  /** An open book, the quest log. */
  quests: packed('/assets/UI/icon-quests.png'),
  settings: packed('/assets/UI/icon-settings.png', GAME_ICONS_SIZE),
  menu: packed('/assets/UI/icon-menu.png', GAME_ICONS_SIZE),
  close: packed('/assets/UI/icon-close.png', GAME_ICONS_SIZE),
  run: packed('/assets/UI/icon-run.png', GAME_ICONS_SIZE),
  /** The target's ring, as the gaze lock's button shows it while the gaze is free. */
  gazeFree: drawn(line('M12 5.5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13z')),
  /** The ring with four ticks pointing in, the reticle a locked gaze marks the target with. */
  gazeLocked: drawn(line('M12 5.5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13zM12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4')),
  /** The target's ring with an arrowhead beside it pointing on to the next. */
  nextTarget: drawn(line('M9 6.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM17 7.5l4.5 4.5-4.5 4.5')),
  /** A tied sack with an arrow cut out of it pointing up, off the ground. */
  pickup: drawn(
    '<path d="M9 3h6l-2 4h-2zM10 7.5h4c4 2 6.5 6 6.5 9.5 0 3-2 4.5-4.5 4.5h-8C5.5 21.5 3.5 20 3.5 17c0-3.5 2.5-7.5 6.5-9.5zM12 10.5l3.5 3.5h-2.2v4.5h-2.6V14H8.5z"/>',
  ),
  attack: packed('/assets/UI/icon-sword.png'),
  /** The Moonstone: a smooth stone with a crescent cut into it. */
  mend: drawn('<path d="M12 2c5.8 0 9 4.6 9 10.4C21 18 17.2 22 12 22s-9-4-9-9.6C3 6.6 6.2 2 12 2zM10.95 8.4A4.8 4.8 0 1 0 15.48 14.93 4 4 0 0 1 10.95 8.4z"/>'),
  /** A figure drawn back up off the ground. */
  raise: packed('/assets/UI/icon-raise.png'),
  /** Two blade sweeps, one over the other, across everything in front. */
  cleave: drawn('<path d="M1.5 15Q12-5 22.5 15 12 4 1.5 15zM5.5 20Q12 7 18.5 20 12 13 5.5 20z"/>'),
  challenge: packed('/assets/UI/icon-challenge.png', GAME_ICONS_SIZE),
  brace: packed('/assets/UI/icon-brace.png'),
  lunge: packed('/assets/UI/icon-lunge.png'),
  rally: packed('/assets/UI/icon-rally.png'),
  deepMend: packed('/assets/UI/icon-deep-mend.png'),
  renewal: packed('/assets/UI/icon-renewal.png'),
  /** A four-pointed burst of light with shorter rays between its points. */
  radiance: drawn(
    '<path d="M12 1.5l2.1 8.4 8.4 2.1-8.4 2.1-2.1 8.4-2.1-8.4L1.5 12l8.4-2.1z"/>' +
      line('M17.3 6.7l1.9-1.9M17.3 17.3l1.9 1.9M6.7 17.3l-1.9 1.9M6.7 6.7 4.8 4.8', 2.6),
  ),
  calm: packed('/assets/UI/icon-calm.png'),
  ward: packed('/assets/UI/icon-ward.png'),
  weaken: packed('/assets/UI/icon-weaken.png'),
  bind: packed('/assets/UI/icon-bind.png'),
  /** A bolt with its head a star of four points and three streaks trailing behind it. */
  dreamBolt: drawn(
    '<path d="M17 1.5l1.6 3.9 3.9 1.6-3.9 1.6-1.6 3.9-1.6-3.9-3.9-1.6 3.9-1.6z"/>' + line('M2.5 21.5l9.6-9.6M2.8 15.2l5.6-5.6M8.8 21.2l5.6-5.6', 2.6),
  ),
  veil: packed('/assets/UI/icon-veil.png', GAME_ICONS_SIZE),
  /** A faceted stone with a crack running down it, for an elite's Stony. */
  stony: drawn('<path d="M7.5 3h8.5l5.5 6.5-2 9L12 21.5 4 18 2.5 9.5zM11.4 4.6l1.7 4.3-2.4 3.1 2.8 4.6-1.2.6-3.2-5.1 2.3-3z"/>'),
  /** A shield's outline round an arrow that comes back on itself, for an elite's shield that grows back. */
  shielded: drawn(
    line('M12 2.6l7.6 2.8v5.8c0 4.9-3.2 8.7-7.6 10.4-4.4-1.7-7.6-5.5-7.6-10.4V5.4z', 2.4) +
      line('M15 11.6a3.1 3.1 0 1 1-1-2.6', 2.2) +
      '<path d="M15.9 6.6l.3 4.2-4-1.1z"/>',
  ),
  /** A drop of honey with a gleam inside it, for Royal Jelly. */
  royalJelly: drawn(line('M12 2C9 8 4.5 11 4.5 15.5a7.5 7.5 0 0 0 15 0C19.5 11 15 8 12 2zM8.8 14.5v1q0 3.2 3.2 3.2', 2.4)),
  /** An unfilled comb cell with a minus in it, for a boss gone Hungry. */
  hungry: drawn(line('M12 2l8.7 5v10L12 22l-8.7-5V7zM8 12h8', 2.4)),
  /** An unfilled comb cell with a plus in it, for a boss Gorged on what its nurses fed it. */
  gorged: drawn(line('M12 2l8.7 5v10L12 22l-8.7-5V7zM12 8v8M8 12h8', 2.4)),
  /** A stem with two leaves, for a boss Overgrown while its Thornlings stand. */
  overgrown: drawn(line('M10.5 22Q10.5 12 15 3M10.5 16.5Q2 16.5 2.5 8Q11.5 8.5 10.5 16.5zM12 11Q12.5 3 21.5 2.5Q21.5 10.5 12 11z', 2.2)),
  /** Two chevrons sinking, for a boss Spent and slumped. */
  spent: drawn(line('M3.5 5l8.5 7 8.5-7M3.5 12l8.5 7 8.5-7', 2.6)),
  /** A dreamer lying fallen on the ground. */
  fallen: drawn('<path d="M7 12.5a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 1 1 5.5 0zM11 10h9a2.5 2.5 0 0 1 0 5h-9a2.5 2.5 0 0 1 0-5z"/>' + line('M2 19.5h20', 2.2)),
  /** An open hand, its fingers spread, for the emotes. */
  emotes: drawn(line('M8 4v8M5 14a7 7 0 0 0 14 0v-3M11 3v9M14 4v8M17 6v6', LIMB)),
  /** A raised hand with two strokes of motion beside it. */
  wave: drawn(
    line('M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4a1.5 1.5 0 0 1 3 0v7M14 10V5a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-12 4l-2-4a1.5 1.5 0 0 1 2.5-1.5L8 14', LIMB) +
      line('M3 5c1-2 2-3 4-3M20 3c1 1 1.6 2 1.8 3.5', 1.8),
  ),
  /** A figure with both arms thrown up. */
  cheer: drawn(head(12, 4.5) + line('M12 8v7M12 15l-3 6M12 15l3 6M12 10 6 4M12 10l6-6', LIMB)),
  /** A figure bent forward at the hips, its head low, over the ground. */
  bow: drawn(head(6, 8.5) + line('M8.5 9.5 15 11.5M15 11.5l-1 4.5v5M15 11.5l2 4.5v5M10 10.5l-.5 5M3 22h18', LIMB)),
  /** A figure with its hand raised to its brow. */
  salute: drawn(head(12, 5) + line('M12 8v7M12 15l-3 6M12 15l3 6M12 10l-4 3M12 10l3.5-1-1-5', LIMB)),
  /** A figure with its arm held out level, an arrowhead beyond the hand. */
  point: drawn(head(7, 5) + line('M7 8v7M7 15l-2.5 6M7 15l2.5 6M7 10l-2.5 3.5M7 10h10', LIMB) + line('M17 7.5 21 10l-4 2.5', 1.8)),
  /** A face with its eyes screwed shut and its mouth wide open. */
  laugh: drawn(
    line('M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 1 1 0-19z', LIMB) +
      line('M7 9.5l2-1.5 2 1.5M13 9.5l2-1.5 2 1.5', 1.8) +
      '<path d="M6.5 13h11a5.5 5.5 0 0 1-11 0z"/>',
  ),
  /** A face with its mouth turned down and a tear falling from one eye. */
  cry: drawn(
    line('M12 2.5a9.5 9.5 0 1 1 0 19 9.5 9.5 0 1 1 0-19z', LIMB) +
      line('M7 9h3M14 9h3M8.5 17a4 4 0 0 1 7 0', 1.8) +
      '<path d="M8.5 11.5l1.4 2.6a1.6 1.6 0 1 1-2.8 0z"/>',
  ),
  /** A figure dancing, one arm flung up and one knee lifted, beside a note. */
  dance: drawn(
    head(11, 4) +
      line('M11 7l1 7M12 14l-4 2-1 5M12 14l4 6M11 9 6 6M11.5 9.5 17 7l2-4', LIMB) +
      line('M19 13v5M19 13l3-1', 1.6) +
      '<circle cx="18" cy="18.5" r="1.4"/>',
  ),
  /** A figure down on one knee over the ground. */
  kneel: drawn(head(10, 4) + line('M10 7v7M10 14h6l1 6M10 14l-1 5.5H5M10 9.5l4 3M2 21.5h20', LIMB)),
  /** A figure sitting on the ground, knees up. */
  sit: drawn(head(9, 4.5) + line('M9 8v6h6v7M9 10l5 2M4 21h16', LIMB)),
  /** A figure standing, arms at its sides. */
  stand: drawn(head(12, 4) + line('M12 7v8M12 15l-3 6M12 15l3 6M12 10l-4 3M12 10l4 3', LIMB)),
  /** A figure lying on the ground, asleep. */
  lie: drawn(head(4.5, 14) + line('M7 15h13M12 15l2-3M2 19h20', LIMB) + line('M17 5h3l-3 4h3M13 8h2l-2 2.5h2', 1.6)),
  /** A figure held straight over its hands. */
  pushups: drawn(head(5, 9) + line('M7.5 10.5 21 15M9 11v6M21 15v2M2 19h20', LIMB)),
  /** A figure curled up off the ground, knees bent. */
  situps: drawn(head(8, 7) + line('M9 9.5 12 16h7l-3-4M12 16l-2-4M2 19h20', LIMB)),
  /** A blade going down into its sheath. */
  sheathe: drawn(line('M12 2v12M9 11l3 3 3-3M7 16h10M9 16v5h6v-5', LIMB)),
  /** A blade coming up out of the hand. */
  draw: drawn(line('M12 21V8M9 11l3-3 3 3M7 5h10M12 5V2', LIMB)),
  /** Two arrows passing each other, one each way. */
  swap: drawn(line('M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4', LIMB)),
  /** A figure thrusting its arm forward, an arrow driving away from it. */
  push: drawn(head(7, 6) + line('M7 9v6M7 11l5 1M7 15l-2 5M7 15l3 5M14 12h7M18 9l3 3-3 3', LIMB)),
  /** A figure walking off, its arm reaching back to a body lying behind it. */
  drag: drawn(head(17, 5) + line('M17 8v6M17 14l-2 6M17 14l2 6M17 10l-6 4M3 19h6M3 19l2-2', LIMB) + '<circle cx="10" cy="17" r="1.6"/>'),
  /** A line with its two ends pulling apart. */
  letGo: drawn(line('M5 12h14M8 8l-4 4 4 4M16 8l4 4-4 4', LIMB)),
  /** Two figures walking one behind the other, an arrowhead between them pointing on. */
  follow: twoWalking(line('M10.5 9l2.5 2.5-2.5 2.5', LIMB)),
  /** The two figures with a bar standing between them. */
  stopFollowing: twoWalking(line('M12 7v10', LIMB)),
} as const satisfies Record<string, HUDGlyph>;

/** Each ability's glyph on its belt slot. */
export const ABILITY_GLYPHS: Record<AbilityId, HUDGlyph> = {
  cleave: HUD_ICONS.cleave,
  challenge: HUD_ICONS.challenge,
  brace: HUD_ICONS.brace,
  lunge: HUD_ICONS.lunge,
  rally: HUD_ICONS.rally,
  'deep-mend': HUD_ICONS.deepMend,
  renewal: HUD_ICONS.renewal,
  radiance: HUD_ICONS.radiance,
  calm: HUD_ICONS.calm,
  ward: HUD_ICONS.ward,
  weaken: HUD_ICONS.weaken,
  bind: HUD_ICONS.bind,
  'dream-bolt': HUD_ICONS.dreamBolt,
  veil: HUD_ICONS.veil,
};

/** Each effect's glyph on the unit frames: the glyph of the ability that puts it on its holder, of the elite's trait it is, or of the boss's fight state or boon. */
export const EFFECT_GLYPHS: Record<EffectId, HUDGlyph> = {
  braced: HUD_ICONS.brace,
  challenged: HUD_ICONS.challenge,
  renewing: HUD_ICONS.renewal,
  calmed: HUD_ICONS.calm,
  warded: HUD_ICONS.ward,
  weakened: HUD_ICONS.weaken,
  bound: HUD_ICONS.bind,
  veiled: HUD_ICONS.veil,
  stony: HUD_ICONS.stony,
  shielded: HUD_ICONS.shielded,
  spent: HUD_ICONS.spent,
  hungry: HUD_ICONS.hungry,
  'gorged-1': HUD_ICONS.gorged,
  'gorged-2': HUD_ICONS.gorged,
  'gorged-3': HUD_ICONS.gorged,
  'gorged-4': HUD_ICONS.gorged,
  overgrown: HUD_ICONS.overgrown,
  'royal-jelly': HUD_ICONS.royalJelly,
};

/** A glyph as an element, decorative by construction: the accessible name lives on the control. */
export function glyph(art: HUDGlyph): HTMLElement {
  const node = element('span', { className: 'fantasy-icon hud-glyph', attributes: { 'aria-hidden': 'true' } });
  showGlyph(node, art);
  return node;
}

/** Draws another glyph in an element `glyph` made, in place. */
export function showGlyph(node: HTMLElement, art: HUDGlyph): void {
  node.style.setProperty('--hud-glyph', art.image);
  node.style.setProperty('--hud-glyph-size', art.size);
}
