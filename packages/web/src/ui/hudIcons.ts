import type { AbilityId, EffectId, TalentId } from '@somnio/core';
import type { Spec } from '@somnio/protocol';
import { element } from './dom';

/**
 * The HUD's glyphs, white silhouettes in the weight of Kenney's CC0 icons. Some are those icons, in
 * the asset pack's `UI/`, where `Scripts/bundle-web-assets.sh` names each one. Where Kenney has
 * nothing that fits, one is drawn here on a 24-unit grid instead: the menu's, the chat, the
 * Moonstone, Cleave, Radiance, Dream-Bolt, the talents that teach no ability, the paths' abilities,
 * passives, and talents, a fallen dreamer, the elites' traits, the bosses' fight states, and Royal
 * Jelly, the emotes, Stand up, Sheathe, Draw, the moves on another dreamer, Follow, Stop following,
 * and a finger's next target and pickup. Each is a CSS mask (`.hud-glyph` in `hud.css`),
 * so it takes the ink of the control it sits on. Items and what a dreamer can do are drawn as
 * pictures, not glyphs (`itemIcons.ts`, `abilityPictures.ts`).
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

/** The masks `knockOut` has made, so each mask's id is its own. */
let knockOuts = 0;

/**
 * `shapes` with the black shapes in `holes` knocked out of them, for a gap even-odd filling cannot
 * cut: round a shape laid over another, or across a shape drawn whole.
 */
function knockOut(shapes: string, holes: string): string {
  const id = `k${knockOuts++}`;
  return `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="-6" y="-6" width="36" height="36"><rect x="-6" y="-6" width="36" height="36" fill="#fff"/>${holes}</mask></defs><g mask="url(#${id})">${shapes}</g>`;
}

/** A figure's head, a filled disc. */
function head(cx: number, cy: number): string {
  return `<circle cx="${cx}" cy="${cy}" r="2.5"/>`;
}

/** The weight of a figure's limbs, a little lighter than an icon's strokes so a whole body fits the square. */
const LIMB = 2.2;

/**
 * A critical strike's burst, a star of eight points `r` across from its middle to a point, which the
 * critical strike talents mark on what they deepen.
 */
function burst(cx: number, cy: number, r: number): string {
  const points = Array.from({ length: 16 }, (_, index) => {
    const reach = index % 2 === 0 ? r : r * 0.42;
    const angle = (index * Math.PI) / 8 - Math.PI / 2;
    return `${(cx + Math.cos(angle) * reach).toFixed(2)} ${(cy + Math.sin(angle) * reach).toFixed(2)}`;
  });
  return `<path d="M${points.join('L')}z"/>`;
}

/** The Moonstone, Mend's glyph, drawn whole on the grid, which a talent deepening a mend draws smaller. */
const MOONSTONE =
  '<path d="M12 2c5.8 0 9 4.6 9 10.4C21 18 17.2 22 12 22s-9-4-9-9.6C3 6.6 6.2 2 12 2zM10.95 8.4A4.8 4.8 0 1 0 15.48 14.93 4 4 0 0 1 10.95 8.4z"/>';

/** Two figures walking one behind the other, with `between` drawn in the gap between them. */
function twoWalking(between: string): HUDGlyph {
  const walker = (x: number): string => head(x, 4.5) + line(`M${x} 7.5v6.5M${x} 14l-2.5 6M${x} 14l2.5 6M${x} 10l-2.5 3M${x} 10l2.5 3`, LIMB);
  return drawn(walker(5.5) + walker(18.5) + between);
}

/** Two swords crossed, Flurry's glyph, which a talent deepening a flurry draws smaller. */
function crossedSwords(): string {
  return (
    knockOut(
      '<path d="M10.79 15.89L19.39 7.3L21 3L16.7 4.61L8.11 13.21z"/>' +
        line('M12.28 17.38L6.62 11.72M9.45 14.55L4.55 19.45', 2.4) +
        '<circle cx="3.5" cy="20.5" r="1.74"/>',
      '<path d="M15.89 13.21L7.3 4.61L3 3L4.61 7.3L13.21 15.89z" fill="#000" stroke="#000" stroke-width="2.6"/><path d="M17.38 11.72L11.72 17.38" fill="none" stroke="#000" stroke-width="5"/><path d="M14.55 14.55L19.45 19.45" fill="none" stroke="#000" stroke-width="5"/><circle cx="20.5" cy="20.5" r="3.04" fill="#000"/>',
    ) +
    '<path d="M15.89 13.21L7.3 4.61L3 3L4.61 7.3L13.21 15.89z"/>' +
    line('M17.38 11.72L11.72 17.38M14.55 14.55L19.45 19.45', 2.4) +
    '<circle cx="20.5" cy="20.5" r="1.74"/>'
  );
}

export const HUD_ICONS = {
  /** A speech balloon with its tail on the lower left and three dots cut out. */
  chat: drawn(
    '<path d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-4.6 3.8a.6.6 0 0 1-1-.46V18H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM9.1 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0zM13.6 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0zM18.1 10.5a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0z"/>',
  ),
  /** A dreamer with another behind them. */
  players: drawn(
    '<circle cx="8.6" cy="7.6" r="3.7"/><path d="M1.6 20c0-4.7 2.9-7.4 7-7.4s7 2.7 7 7.4z"/><path d="M15.1 11a3.3 3.3 0 1 0-1-6.1a5.3 5.3 0 0 1 1 6.1zM15.3 12.6c1.5 1.7 2.3 4 2.3 7.4h4.9c0-4.7-2.6-7.6-7.2-7.4z"/>',
  ),
  /** A tunic, for what the player wears. */
  character: drawn('<path d="M8 3L1.8 6.2l2 5.5 3.2-1.2V21h10V10.5l3.2 1.2 2-5.5L16 3c-.7 1.8-2.2 2.7-4 2.7S8.7 4.8 8 3z"/>'),
  /** An open book, the quest log. */
  quests: drawn('<path d="M11 6.2C8.8 4.7 5.9 4.2 2 4.3v14c3.9-.1 6.8.4 9 1.9zM13 6.2c2.2-1.5 5.1-2 9-1.9v14c-3.9-.1-6.8.4-9 1.9z"/>'),
  /** A gear. */
  settings: drawn(
    '<path d="M10.08 4.85L10.28 1.74L13.72 1.74L13.92 4.85L15.7 5.59L18.04 3.53L20.47 5.96L18.41 8.3L19.15 10.08L22.26 10.28L22.26 13.72L19.15 13.92L18.41 15.7L20.47 18.04L18.04 20.47L15.7 18.41L13.92 19.15L13.72 22.26L10.28 22.26L10.08 19.15L8.3 18.41L5.96 20.47L3.53 18.04L5.59 15.7L4.85 13.92L1.74 13.72L1.74 10.28L4.85 10.08L5.59 8.3L3.53 5.96L5.96 3.53L8.3 5.59zM12 8.4a3.6 3.6 0 1 0 0 7.2a3.6 3.6 0 1 0 0-7.2z"/>',
  ),
  menu: packed('/assets/UI/icon-menu.png', GAME_ICONS_SIZE),
  close: packed('/assets/UI/icon-close.png', GAME_ICONS_SIZE),
  /** Three talents of a tree grown from one root, the Talents window. */
  talents: drawn(
    line('M12 20V6M12 13L5.5 8.5M12 13l6.5-4.5', 2.3) +
      '<circle cx="12" cy="4.6" r="2.7"/><circle cx="4.6" cy="7.8" r="2.7"/><circle cx="19.4" cy="7.8" r="2.7"/><path d="M12 15.6l3.7 3.7L12 23l-3.7-3.7z"/>',
  ),
  /** The target's ring with an arrowhead beside it pointing on to the next. */
  nextTarget: drawn(line('M9 6.5a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM17 7.5l4.5 4.5-4.5 4.5')),
  /** A tied sack with an arrow cut out of it pointing up, off the ground. */
  pickup: drawn(
    '<path d="M9 3h6l-2 4h-2zM10 7.5h4c4 2 6.5 6 6.5 9.5 0 3-2 4.5-4.5 4.5h-8C5.5 21.5 3.5 20 3.5 17c0-3.5 2.5-7.5 6.5-9.5zM12 10.5l3.5 3.5h-2.2v4.5h-2.6V14H8.5z"/>',
  ),
  attack: packed('/assets/UI/icon-sword.png'),
  /** The Moonstone: a smooth stone with a crescent cut into it. */
  mend: drawn(MOONSTONE),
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
  /** A shield's outline, for Guard. */
  guard: drawn(line('M12 2.6l7.6 2.8v5.8c0 4.9-3.2 8.7-7.6 10.4-4.4-1.7-7.6-5.5-7.6-10.4V5.4z', 2.6)),
  /** Two arrows chasing each other round, for Balance Recovery. */
  balanceRecovery: drawn(line('M4 12a8 8 0 0 1 13.7-5.6M20 12a8 8 0 0 1-13.7 5.6M18 2v4.7h-4.7M6 22v-4.7h4.7', 2.5)),
  /** A heart's outline, for Toughening. */
  toughening: drawn(line('M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z', 2.6)),
  /** Two sweeps, one following the other, for Follow-Through. */
  followThrough: drawn(line('M3.5 20C3.5 10 9 4.5 18 4M10 20.5c0-6 3.5-9.5 10.5-10', 2.7)),
  /** Two chevrons pressing on, for Momentum. */
  momentum: drawn(line('M4 5l7 7-7 7M12.5 5l7 7-7 7')),
  /** An eye whose pupil is a critical strike's burst, for Keen Eye. */
  keenEye: drawn(line('M1.5 12C5 6.6 8.4 5 12 5s7 1.6 10.5 7c-3.5 5.4-6.9 7-10.5 7s-7-1.6-10.5-7z', 2.2) + burst(12, 12, 4.6)),
  /** Mend's Moonstone with a critical strike's burst welling up beside it, for Welling Light. */
  wellingLight: drawn('<g transform="translate(9 15) scale(0.68) translate(-12 -12)">' + MOONSTONE + '</g>' + burst(18.3, 5.7, 5.2)),
  /** A ring round a dot, for True Aim. */
  trueAim: drawn(line('M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 1 1 0-17z', 2.2) + '<circle cx="12" cy="12" r="3.2"/>'),
  /** An arrow sinking into two waves, for Depth. */
  depth: drawn(line('M12 2v9M8 7.5l4 4 4-4M3 15.5c3 2 6 2 9 0 3 2 6 2 9 0M3 20.5c3 2 6 2 9 0 3 2 6 2 9 0', 2.2)),
  /** A drop's outline with a gleam inside it, for Spirit Deepening. */
  spiritDeepening: drawn(line('M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5zM9 15a3 3 0 0 0 3 3', 2.4)),
  /** Three breaths of air curling at their ends, for Drawn Breath. */
  drawnBreath: drawn(line('M2.5 8.5h11a3 3 0 1 0-3-3M2.5 12.5h16a3 3 0 1 1-3 3M2.5 16.5h7a2.5 2.5 0 1 1-2.5 2.5', 2.2)),
  /** A heart held over an open hand, for Giving Hands. */
  givingHands: drawn(
    '<path d="M12 12.5C7.5 9.5 5.8 8 5.8 5.7c0-3.6 4.7-4.2 6.2-.9 1.5-3.3 6.2-2.7 6.2.9 0 2.3-1.7 3.8-6.2 6.8z"/>' +
      line('M2.5 14.5c3 0 4.5 3.5 9.5 3.5s6.5-3.5 9.5-3.5M6 21.5h12', 2.2),
  ),
  /** A star of four points falling into a bowl, for Gathered Dreams. */
  gatheredDreams: drawn(
    '<path d="M12 1l1.485 4.015 4.015 1.485-4.015 1.485-1.485 4.015-1.485-4.015-4.015-1.485 4.015-1.485z"/>' + line('M3 12.5a9 8.5 0 0 0 18 0M12 14.5v2', 2.5),
  ),
  /** A point with three arcs of sound coming to it, for Listening. */
  listening: drawn('<circle cx="5" cy="12" r="2.5"/>' + line('M10 7.5a7 7 0 0 1 0 9M14.2 4.5a11 11 0 0 1 0 15M18.4 2a15 15 0 0 1 0 20', 2.2)),
  /** Dream-Bolt's streaks striking into a ring that holds a critical strike's burst, for No Escape. */
  noEscape: drawn(
    line('M15.5 2a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13z', 2.2) + burst(15.5, 8.5, 3.9) + line('M2.5 21.5l7-7M2.8 15.4l4.2-4.2M8.6 21.2l4.2-4.2', 2.4),
  ),
  /** Three shields side by side, the middle one in front, for Shield Wall. */
  shieldWall: drawn(
    knockOut(
      '<path d="M5 6l4.7 2.1v4.34c0 3.64-1.97 6.58-4.7 7.84-2.73-1.26-4.7-4.2-4.7-7.84V8.1z"/><path d="M19 6l4.7 2.1v4.34c0 3.64-1.97 6.58-4.7 7.84-2.73-1.26-4.7-4.2-4.7-7.84V8.1z"/>',
      '<path d="M12 2.5l6.3 2.77v5.74c0 4.81-2.65 8.7-6.3 10.36-3.65-1.67-6.3-5.55-6.3-10.36V5.28z" fill="#000" stroke="#000" stroke-width="2.8"/>',
    ) + '<path d="M12 2.5l6.3 2.77v5.74c0 4.81-2.65 8.7-6.3 10.36-3.65-1.67-6.3-5.55-6.3-10.36V5.28z"/>',
  ),
  /** An anchor, for Stand Fast. */
  standFast: drawn(
    line('M9.8 4.4a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0 -4.4 0z', 2.2) +
      line('M12 6.8V21M7.5 10h9M3.6 14.6c.4 4.3 4 6.9 8.4 6.9s8-2.6 8.4-6.9', 2.6) +
      line('M5.89 15.41L3.6 13.8L1.62 15.78M22.38 15.78L20.4 13.8L18.11 15.41', 2.4),
  ),
  /** A shield with an arrow pushing out from each side, for Broad Wall. */
  broadWall: drawn(
    '<path d="M12 4.5l4.5 2.32v4.8c0 4.03-1.89 7.28-4.5 8.68-2.61-1.4-4.5-4.65-4.5-8.68V6.82z"/>' +
      line('M5.6 12H1.8M3.83 9.99L1.6 12L3.83 14.01M18.4 12h3.8M20.17 14.01L22.4 12L20.17 9.99', 2.4),
  ),
  /** Challenge's ! with sound ringing out both sides, for Carrying Voice. */
  carryingVoice: drawn(
    line('M12 3.6v9.8', 3.6) +
      '<circle cx="12" cy="19.2" r="2.2"/>' +
      line('M7.2 8Q4.8 12 7.2 16M3.8 5Q0 12 3.8 19M16.8 8q2.4 4 0 8M20.2 5Q24 12 20.2 19', 2.2),
  ),
  /** Brace's shield with streaks of speed behind it, for Sure Step. */
  sureStep: drawn(
    '<g transform="translate(14.6 12) scale(0.8) translate(-12 -12)"><path d="M12 2l8.5 3v6.2c0 5.2-3.57 9.4-8.5 11.2-4.93-1.8-8.5-6-8.5-11.2V5z"/></g>' +
      line('M1.5 8h3.5M1 12h4M1.5 16h3.5', 2.2),
  ),
  /** Brace's shield with a drop of Spirit cut into it, for Dig In. */
  digIn: drawn(
    knockOut(
      '<path d="M12 2l8.5 3v6.2c0 5.2-3.57 9.4-8.5 11.2-4.93-1.8-8.5-6-8.5-11.2V5z"/>',
      '<g transform="translate(12 12.6) scale(0.44) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z" fill="#000" stroke="#000" stroke-width="0"/></g>',
    ),
  ),
  /** An arrow glancing off a shield and coming straight back, for Riposte. */
  riposte: drawn(
    '<path d="M18 4l4.5 2.4v4.96c0 4.16-1.89 7.52-4.5 8.96-2.61-1.44-4.5-4.8-4.5-8.96V6.4z"/>' +
      line('M2 4.6 12.2 11.4M12.2 12.6 3.6 19M3.5 16.34L3 19.5L6.2 19.67', 2.4),
  ),
  /** A dreamer with arms spread out in front of a smaller one, for Stand Between. */
  standBetween: drawn(
    head(9, 4.5) +
      line('M9 7.5v7.5M9 15l-3 6M9 15l3 6M9 10.5H2.5M9 10.5h6.5', 2.2) +
      '<circle cx="20.4" cy="10" r="2"/>' +
      line('M20.4 12.5v4.2M20.4 16.7l-2 4.5M20.4 16.7l2 4.5', 1.9),
  ),
  /** A shield cracked through, still standing, for Last Stand. */
  lastStand: drawn(
    knockOut(
      '<path d="M12 2.5l8.25 2.92v6.04c0 5.07-3.46 9.16-8.25 10.92-4.78-1.75-8.25-5.85-8.25-10.92V5.42z"/>',
      '<path d="M12.8 1.6 10.4 7.6l3.4 3.4-2.6 4.4 1.6 3.6" fill="none" stroke="#000" stroke-width="1.8"/>',
    ),
  ),
  /** A shield with two chevrons rising inside it, for Rousing Wall. */
  rousingWall: drawn(
    knockOut(
      '<path d="M12 2.5l8.25 2.92v6.04c0 5.07-3.46 9.16-8.25 10.92-4.78-1.75-8.25-5.85-8.25-10.92V5.42z"/>',
      '<path d="M8 12.4l4-3.4 4 3.4M8.6 17.4l3.4-2.9 3.4 2.9" fill="none" stroke="#000" stroke-width="2.4"/>',
    ),
  ),
  /** Two swords crossed, for Flurry. */
  flurry: drawn(crossedSwords()),
  /** Two swords upright side by side, the second smaller, for Second Blade. */
  secondBlade: drawn(
    '<path d="M9.4 15.03L9.4 5.68L7.5 1.5L5.6 5.68L5.6 15.03z"/>' +
      line('M11.5 15.03L3.5 15.03M7.5 15.03L7.5 20.51', 2.4) +
      '<circle cx="7.5" cy="22" r="1.74"/><path d="M18.7 16.39L18.7 9.24L17 5.5L15.3 9.24L15.3 16.39z"/>' +
      line('M20.5 16.39L13.5 16.39M17 16.39L17 20.51', 2.4) +
      '<circle cx="17" cy="22" r="1.74"/>',
  ),
  /** Two arrows side by side, one up and one down, for Alternating Hands. */
  alternatingHands: drawn(line('M7.5 21V4.2M9.78 5.53L7.5 3L5.22 5.53M16.5 3v16.8M14.22 18.47L16.5 21L18.78 18.47', 2.6)),
  /** Lunge's arrow with streaks of speed behind it, for Running Start. */
  runningStart: drawn(
    '<g transform="translate(14.4 12) scale(0.82) translate(-12 -12)">' +
      line('M3.5 17.5C5 12 9 9.6 14.5 9.6', 3.2) +
      '<path d="M14 4.6l7 5-7 5z"/></g>' +
      line('M1.5 8h3.5M1 12h4M1.5 16h3.5', 2.2),
  ),
  /** A whirlwind, for Whirling Cleave. */
  whirlingCleave: drawn(line('M2.5 4.5Q12 6.6 21.5 4.5M4.6 9.4Q12 11.2 19.4 9.4M7 14.2q5 1.4 10 0M9.4 18.8q2.8 1 5.4 0M11.6 22.4h1.6', 2.6)),
  /** Three arrows meeting at one point, for Single-Minded. */
  singleMinded: drawn(
    '<circle cx="19.5" cy="12" r="3"/>' +
      line('M2 12h11.4M12.37 14.01L14.6 12L12.37 9.99M3 3.5l10 6M11.46 10.87L14.4 10.3L13.52 7.43M3 20.5l10-6M13.52 16.57L14.4 13.7L11.46 13.13', 2.2),
  ),
  /** Two links of a chain, for Unbroken. */
  unbroken: drawn(
    '<rect x="2.5" y="12.3" width="12.5" height="6.8" rx="3.4" fill="none" stroke-width="2.6" transform="rotate(-45 8.75 15.7)"/><rect x="9" y="4.9" width="12.5" height="6.8" rx="3.4" fill="none" stroke-width="2.6" transform="rotate(-45 15.25 8.3)"/>',
  ),
  /** A dreamer stepped aside, a dashed outline where they stood, for Sidestep. */
  sidestep: drawn(
    '<g stroke-dasharray="1.5 1.6">' +
      line('M4.2 5a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0 -4.6 0zM6.5 8v8M6.5 16l-3 5.5M6.5 16l3 5.5M6.5 10.5l-3.5 3M6.5 10.5l3.5 3', 1.6) +
      '</g><circle cx="17.5" cy="4" r="2.5"/>' +
      line('M17.5 7v8M17.5 15l-3 6M17.5 15l3 6M17.5 10l-4 3M17.5 10l4 3', 2.2),
  ),
  /** A clock with an arrow running back round it, for Borrowed Time. */
  borrowedTime: drawn(line('M4.6 8.2A8.6 8.6 0 1 1 3.4 13.5M2.2 10.83L3.4 13.8L6.23 12.3', 2.4) + line('M12 12.5V8.4M12 12.5l3 2', 2.2)),
  /** Two swords striking down on the same point, for Finishing Blows. */
  finishingBlows: drawn(
    '<path d="M4.22 8.4L7.74 15L11 17.5L10.74 13.4L7.22 6.8z"/>' +
      line('M2.85 9.13L8.59 6.07M5.72 7.6L3.7 3.81', 2.4) +
      '<circle cx="3" cy="2.5" r="1.74"/><path d="M16.78 6.8L13.26 13.4L13 17.5L16.26 15L19.78 8.4z"/>' +
      line('M15.41 6.07L21.15 9.13M18.28 7.6L20.3 3.81', 2.4) +
      '<circle cx="21" cy="2.5" r="1.74"/>' +
      line('M12 20.4v2M8.4 20.6l-1.6 1.4M15.6 20.6l1.6 1.4', 2),
  ),
  /** Flurry's crossed swords under a critical strike's burst, for Heat of Battle. */
  heatOfBattle: drawn('<g transform="translate(12 13.8) scale(0.86) translate(-12 -12)">' + crossedSwords() + '</g>' + burst(12, 3.9, 3.7)),
  /** A crescent linked to two others, as a share sign, for Shared Light. */
  sharedLight: drawn(
    knockOut('<circle cx="7" cy="12" r="5.5"/>', '<circle cx="9.8" cy="10.4" r="4.6" fill="#000"/>') +
      '<circle cx="19" cy="4.8" r="2.8"/><circle cx="19" cy="19.2" r="2.8"/>' +
      line('M12 9.2 16.4 6.4M12 14.8l4.4 2.8', 2.2),
  ),
  /** A heart filled only up to half, for Mercy. */
  mercy: drawn(
    line('M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z', 2.4) +
      knockOut(
        '<path d="M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z"/>',
        '<rect x="0" y="0" width="24" height="12.6" fill="#000"/>',
      ),
  ),
  /** Mend's Moonstone with its light reaching out, for Far Light. */
  farLight: drawn(
    '<g transform="translate(7.4 12) scale(0.62) translate(-12 -12)"><path d="M12 2c5.8 0 9 4.6 9 10.4C21 18 17.2 22 12 22s-9-4-9-9.6C3 6.6 6.2 2 12 2zM10.95 8.4A4.8 4.8 0 1 0 15.48 14.93 4 4 0 0 1 10.95 8.4z"/></g>' +
      line('M15.8 8.2q2.1 3.8 0 7.6M19.4 5.2q3.8 6.8 0 13.6', 2.2),
  ),
  /** A low sun on the horizon, its rays still out, for Afterglow. */
  afterglow: drawn(
    knockOut('<circle cx="12" cy="17.6" r="7"/>', '<rect x="0" y="17.6" width="24" height="8" fill="#000"/>') +
      line('M12 3.4v3.4M5 6.4l2 2M19 6.4l-2 2M1.6 13.4h2.6M19.8 13.4h2.6', 2.2) +
      line('M1.5 20.6h21', 2.4),
  ),
  /** A dreamer walking, with Deep Mend's heart beside them, for Unhurried. */
  unhurried: drawn(
    head(7, 4) +
      line('M7 7.5v7M7 14.5l-3.5 6.5M7 14.5l2.5 6.5M7 9.5l-3.5 3.5M7 9.5l3.5 3', 2.2) +
      '<g transform="translate(17.6 9) scale(0.46) translate(-12 -12)"><path d="M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z"/></g>',
  ),
  /** Deep Mend's heart with streaks of speed behind it, for Swift Light. */
  swiftLight: drawn(
    '<g transform="translate(14.4 12) scale(0.8) translate(-12 -12)"><path d="M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z"/></g>' +
      line('M1.5 8h3.5M1 12h4M1.5 16h3.5', 2.2),
  ),
  /** A heart held inside a shield's outline, for Overflow. */
  overflow: drawn(
    line('M12 2.4l8.25 2.94v6.08c0 5.1-3.46 9.21-8.25 10.98-4.78-1.76-8.25-5.88-8.25-10.98V5.34z', 2.4) +
      '<g transform="translate(12 12.4) scale(0.42) translate(-12 -12)"><path d="M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z"/></g>',
  ),
  /** A fallen dreamer with two chevrons lifting above, for Swift Return. */
  swiftReturn: drawn(
    '<circle cx="4.6" cy="18.5" r="2.4"/><path d="M8.6 16.5h11a2 2 0 0 1 0 4h-11a2 2 0 0 1 0-4z"/>' + line('M7 8.6 12 4.2l5 4.4M7 13.4 12 9l5 4.4', 2.6),
  ),
  /** Shared Light's crescent linked to four, for Full Moon. */
  fullMoon: drawn(
    knockOut('<circle cx="12" cy="12" r="4.2"/>', '<circle cx="14" cy="10.6" r="3.4" fill="#000"/>') +
      '<circle cx="3.8" cy="3.8" r="2.3"/><circle cx="20.2" cy="3.8" r="2.3"/><circle cx="3.8" cy="20.2" r="2.3"/><circle cx="20.2" cy="20.2" r="2.3"/>' +
      line('M8.6 8.6 5.8 5.8M15.4 8.6l2.8-2.8M8.6 15.4l-2.8 2.8M15.4 15.4l2.8 2.8', 2.2),
  ),
  /** A pool on the ground with light rising from it, for Pool of Light. */
  poolOfLight: drawn(line('M2.5 18.6a9.5 3.4 0 1 0 19 0a9.5 3.4 0 1 0-19 0', 2.2) + line('M12 2.5v11M7 6v7.6M17 6v7.6', 2.4)),
  /** A crescent striking, a burst where it lands, for Moonstrike. */
  moonstrike: drawn(
    knockOut('<circle cx="9" cy="12" r="8.6"/>', '<circle cx="13.4" cy="10.6" r="7.2" fill="#000"/>') +
      '<path d="M18.6 8.8L19.31 11.49L21.71 10.09L20.31 12.49L23 13.2L20.31 13.91L21.71 16.31L19.31 14.91L18.6 17.6L17.89 14.91L15.49 16.31L16.89 13.91L14.2 13.2L16.89 12.49L15.49 10.09L17.89 11.49z"/>',
  ),
  /** A sword whose blade curves like a crescent, for Moonlit Edge. */
  moonlitEdge: drawn(
    '<path d="M6.4 16.2C6.4 9.4 11.2 3.6 21 2 15.2 5.6 11.4 10.4 10 17.4z"/>' +
      line('M3.6 15 11.4 18.4M6.6 17.8 3.8 21.6', 2.4) +
      '<circle cx="3.4" cy="22" r="1.5"/>',
  ),
  /** A crescent with its light fanning out in three beams, for Wide Moonlight. */
  wideMoonlight: drawn(
    knockOut('<circle cx="5.4" cy="12" r="4.4"/>', '<circle cx="7.6" cy="10.4" r="3.6" fill="#000"/>') +
      line('M11.6 9.4 21.4 4.6M12 12h9.8M11.6 14.6l9.8 4.8', 2.2),
  ),
  /** A crescent rising over the horizon, an arrow pointing up, for Rising Moon. */
  risingMoon: drawn(
    knockOut(
      knockOut('<circle cx="9.6" cy="14.6" r="6.4"/>', '<circle cx="12.4" cy="12.2" r="5.2" fill="#000"/>'),
      '<rect x="0" y="16.4" width="24" height="10" fill="#000"/>',
    ) + line('M1.5 19.4h21M19.6 14.4V4.4M21.88 5.73L19.6 3.2L17.32 5.73', 2.4),
  ),
  /** A wide sweep over three in front, for Shining Arc. */
  shiningArc: drawn(
    '<path d="M1.8 13Q12-5 22.2 13 12 3.4 1.8 13z"/><circle cx="5" cy="19.4" r="2.1"/><circle cx="12" cy="20.4" r="2.1"/><circle cx="19" cy="19.4" r="2.1"/>',
  ),
  /** A shield with a crescent cut into it, for Silver Skin. */
  silverSkin: drawn(
    knockOut(
      '<path d="M12 2.5l8.25 2.92v6.04c0 5.07-3.46 9.16-8.25 10.92-4.78-1.75-8.25-5.85-8.25-10.92V5.42z"/>',
      '<circle cx="11.2" cy="10.6" r="4.6" fill="#000"/><circle cx="13.4" cy="9.1" r="3.9" fill="#fff"/>',
    ),
  ),
  /** A heart with a racing pulse across it, for Strength in Need. */
  strengthInNeed: drawn(
    knockOut(
      line('M12 20.5C5 15.5 3 12 3 8.7 3 5.9 5 4 7.4 4 9.4 4 11 5 12 7c1-2 2.6-3 4.6-3C19 4 21 5.9 21 8.7c0 3.3-2 6.8-9 11.8z', 2.2),
      '<path d="M1 12.4h6l2-3.6 3 7 2.4-5 1.4 1.6H23" fill="none" stroke="#000" stroke-width="5.4"/>',
    ) + line('M1.4 12.4h5.4l2-3.6 3 7 2.4-5 1.4 1.6h7', 2.2),
  ),
  /** Renewal's hourglass with a plus, for Renewing Blows. */
  renewingBlows: drawn(
    '<g transform="translate(9.4 13) scale(0.8) translate(-12 -12)">' +
      line('M5.5 3h13M5.5 21h13') +
      line('M7.5 3.5c0 4.6 4.5 5.8 4.5 8.5s-4.5 3.9-4.5 8.5M16.5 3.5c0 4.6-4.5 5.8-4.5 8.5s4.5 3.9 4.5 8.5', 2.6) +
      '<path d="M9 19.6c.6-1.8 2-2.8 3-3.4 1 .6 2.4 1.6 3 3.4z"/></g>' +
      line('M19.4 1.2000000000000002v6.4M16.2 4.4h6.4', 2.6),
  ),
  /** A candle burned down low, for Last Light. */
  lastLight: drawn(
    '<path d="M12 2.8c2.3 2.6 3.6 4.6 3.6 6.6a3.6 3.6 0 0 1-7.2 0c0-2 1.3-4 3.6-6.6z"/>' +
      line('M12 13.6v1.2', 1.6) +
      '<path d="M7.6 16q2.2 1 4.4 0t4.4 0V22H7.6z"/>',
  ),
  /** Moonstrike's crescent under three counted swings, for Heavy Moon. */
  heavyMoon: drawn(
    '<g transform="translate(12 15.4) scale(0.76) translate(-12 -12)">' +
      knockOut('<circle cx="9" cy="12" r="8.6"/>', '<circle cx="13.4" cy="10.6" r="7.2" fill="#000"/>') +
      '<path d="M18.6 8.8L19.31 11.49L21.71 10.09L20.31 12.49L23 13.2L20.31 13.91L21.71 16.31L19.31 14.91L18.6 17.6L17.89 14.91L15.49 16.31L16.89 13.91L14.2 13.2L16.89 12.49L15.49 10.09L17.89 11.49z"/></g><circle cx="6.4" cy="2.8" r="1.8"/><circle cx="12" cy="2.8" r="1.8"/><circle cx="17.6" cy="2.8" r="1.8"/>',
  ),
  /** A critical strike's burst flaring round a crescent cut out of its heart, for Moonflare. */
  moonflare: drawn(knockOut(burst(12, 12, 11.5), '<circle cx="11.2" cy="12.6" r="4.2" fill="#000"/><circle cx="13.3" cy="11.2" r="3.5" fill="#fff"/>')),
  /** A slow spiral, for Creeping Dark. */
  creepingDark: drawn(
    line(
      'M10.8 12L10.75 11.9L10.71 11.79L10.68 11.67L10.66 11.55L10.65 11.43L10.65 11.29L10.67 11.16L10.7 11.02L10.74 10.89L10.8 10.75L10.87 10.62L10.95 10.49L11.05 10.36L11.17 10.24L11.29 10.13L11.43 10.03L11.58 9.94L11.74 9.86L11.91 9.79L12.09 9.74L12.28 9.7L12.47 9.68L12.67 9.67L12.88 9.68L13.08 9.71L13.29 9.76L13.49 9.83L13.7 9.91L13.9 10.02L14.09 10.14L14.27 10.29L14.45 10.45L14.61 10.62L14.77 10.82L14.9 11.03L15.02 11.25L15.13 11.49L15.21 11.73L15.27 11.99L15.32 12.26L15.34 12.54L15.34 12.81L15.31 13.1L15.26 13.38L15.18 13.66L15.09 13.94L14.96 14.22L14.81 14.48L14.64 14.74L14.45 14.98L14.23 15.21L13.99 15.43L13.73 15.63L13.45 15.8L13.16 15.96L12.85 16.09L12.52 16.2L12.18 16.28L11.84 16.33L11.48 16.36L11.12 16.36L10.76 16.32L10.4 16.26L10.04 16.16L9.69 16.04L9.34 15.88L9 15.7L8.68 15.48L8.37 15.24L8.08 14.97L7.8 14.67L7.56 14.35L7.33 14.01L7.14 13.64L6.97 13.26L6.83 12.86L6.72 12.45L6.65 12.02L6.62 11.59L6.61 11.15L6.65 10.7L6.72 10.26L6.83 9.82L6.97 9.39L7.15 8.96L7.37 8.55L7.62 8.16L7.91 7.78L8.23 7.42L8.58 7.09L8.96 6.78L9.36 6.51L9.79 6.26L10.25 6.05L10.72 5.88L11.21 5.75L11.71 5.65L12.23 5.59L12.75 5.58L13.27 5.61L13.8 5.68L14.32 5.79L14.83 5.95L15.33 6.15L15.82 6.4L16.3 6.68L16.75 7.01L17.17 7.37L17.57 7.77L17.94 8.2L18.27 8.66L18.57 9.16L18.82 9.68L19.04 10.22L19.21 10.78L19.34 11.36L19.42 11.96L19.45 12.56L19.44 13.16L19.37 13.77L19.26 14.37L19.09 14.97L18.88 15.55L18.61 16.12L18.3 16.67L17.95 17.2L17.55 17.7L17.1 18.17L16.62 18.6L16.1 19L15.55 19.35L14.97 19.67L14.35 19.93L13.72 20.15L13.07 20.31L12.4 20.42L11.72 20.48L11.03 20.48L10.34 20.43L9.65 20.32L8.97 20.15L8.31 19.93L7.65 19.66L7.02 19.33L6.42 18.94L5.84 18.51L5.3 18.03L4.79 17.5L4.33 16.93L3.91 16.33L3.54 15.68L3.22 15.01L2.95 14.3L2.75 13.58L2.6 12.83L2.51 12.07L2.48 11.31L2.51 10.54L2.61 9.76L2.77 9',
      2.4,
    ),
  ),
  /** A dream star cut out of a dark disc, for Nightfall. */
  nightfall: drawn(
    knockOut(
      '<circle cx="12" cy="12" r="9.8"/>',
      '<path d="M12 4.8L13.53 10.47L19.2 12L13.53 13.53L12 19.2L10.47 13.53L4.8 12L10.47 10.47z" fill="#000" stroke="#000" stroke-width="0.2"/>',
    ),
  ),
  /** An eye struck through, for Unseen Hand. */
  unseenHand: drawn(
    knockOut(
      line('M1.5 12C4.5 6.6 8 4.6 12 4.6s7.5 2 10.5 7.4C19.5 17.4 16 19.4 12 19.4S4.5 17.4 1.5 12z', 2.2) + '<circle cx="12" cy="12" r="3.4"/>',
      '<path d="M3.6 21.6 20.4 2.4" fill="none" stroke="#000" stroke-width="5"/>',
    ) + line('M3.6 21.6 20.4 2.4', 2.4),
  ),
  /** Two dark spots joined by a winding trail, for Wandering Dark. */
  wanderingDark: drawn(
    '<circle cx="4.4" cy="19.4" r="2.8"/><circle cx="19.6" cy="4.6" r="2.8"/><path d="M7.4 18c4.6-.8 1.4-6.4 5.6-7.2s3.4-3.8 3.8-4.8" fill="none" stroke-width="2.2" stroke-dasharray="2 2"/>',
  ),
  /** A dream star with its bolt forking in two, for Split Bolt. */
  splitBolt: drawn(
    '<path d="M4.6 8L5.45 11.15L8.6 12L5.45 12.85L4.6 16L3.75 12.85L0.6 12L3.75 11.15z"/>' +
      line('M9 12h3.4L20 5M20.49 7.18L20.8 4.2L17.8 4.2M12.4 12l7.6 7M17.8 19.8L20.8 19.8L20.49 16.82', 2.2),
  ),
  /** A snowflake, for Cold Grasp. */
  coldGrasp: drawn(
    line(
      'M12 12L12 2.4M14.14 7.8L12 6L9.86 7.8M12 12L20.31 7.2M16.71 11.76L17.2 9L14.57 8.04M12 12L20.31 16.8M14.57 15.96L17.2 15L16.71 12.24M12 12L12 21.6M9.86 16.2L12 18L14.14 16.2M12 12L3.69 16.8M7.29 12.24L6.8 15L9.43 15.96M12 12L3.69 7.2M9.43 8.04L6.8 9L7.29 11.76',
      2.1,
    ),
  ),
  /** A gift tied with a bow, for Gift of the Dark. */
  giftOfTheDark: drawn(
    knockOut('<path d="M4.2 11.6h15.6v10H4.2zM3 7.6h18v2.6H3z"/>', '<path d="M12 7v15" fill="none" stroke="#000" stroke-width="2.2"/>') +
      line('M12 7.2C10.4 3.4 6.6 3 6.8 5.4s3.6 1.8 5.2 1.8M12 7.2c1.6-3.8 5.4-4.2 5.2-1.8s-3.6 1.8-5.2 1.8', 1.9),
  ),
  /** A drop of Spirit shared out into three, for Shared Secret. */
  sharedSecret: drawn(
    '<g transform="translate(12 6.8) scale(0.56) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z"/></g><g transform="translate(4.6 18.6) scale(0.3) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z"/></g><g transform="translate(12 20.4) scale(0.3) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z"/></g><g transform="translate(19.4 18.6) scale(0.3) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z"/></g>',
  ),
  /** A crescent inside an arrow coming round again, for Long Night. */
  longNight: drawn(
    knockOut('<circle cx="12" cy="12" r="4.8"/>', '<circle cx="14.2" cy="10.2" r="3.9" fill="#000"/>') +
      line('M19.2 6.8A9 9 0 1 0 21 12M19.99 9.38L19.6 6.2L16.48 6.92', 2.4),
  ),
  /** A crescent with a lightning bolt, for Sudden Night. */
  suddenNight: drawn(
    knockOut('<circle cx="9.4" cy="10" r="7.6"/>', '<circle cx="13" cy="7.4" r="6.2" fill="#000"/>') +
      '<path d="M17.6 9.4 13.6 15.8h3l-2 6.6 6-8.2h-3l2-4.8z"/>',
  ),
  /** The Shade: its finned hood, two eyes, and its scarf streaming out, for Call Shade. */
  callShade: drawn(
    '<path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
      line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
      line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2),
  ),
  /** The Shade under an arrow curving back, for Recall Shade. */
  recallShade: drawn(
    '<g transform="translate(15.6 15.4) scale(0.7) translate(-12 -12)"><path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
      line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
      line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2) +
      '</g>' +
      line('M15.8 4.6C12.4 1.4 6.8 1.8 4 7.6M2.51 5.59L3.6 8.6L6.48 7.2', 2.4),
  ),
  /** Ward's ring with the Shade's hood inside, for Shared Ward. */
  sharedWard: drawn(
    line('M12 2.2L20.49 7.1L20.49 16.9L12 21.8L3.51 16.9L3.51 7.1z', 2.6) +
      '<path d="M7.2 13.4a4.4 4.4 0 1 0 8.8 0a4.4 4.4 0 1 0 -8.8 0zM9.31 13.75a0.79 1.32 0 1 0 1.58 0a0.79 1.32 0 1 0 -1.58 0zM12.3 13.75a0.79 1.32 0 1 0 1.58 0a0.79 1.32 0 1 0 -1.58 0z"/><path d="M9.62 9.88C10.28 7.9 12.7 6.8 15.78 6.58C14.24 7.68 13.58 8.78 14.24 9.97Z"/>',
  ),
  /** A pin driven into the ground, for Parting Grip. */
  partingGrip: drawn(
    '<g transform="translate(0 -1.4) rotate(28 12 12)"><path d="M8.2 1.6h7.6a1.4 1.4 0 0 1 0 2.8H8.2a1.4 1.4 0 0 1 0-2.8zM9.6 4.4h4.8l.6 6 3.6 3.2H5.4L9 10.4z"/>' +
      line('M12 13.6v8.6', 2.2) +
      '</g>' +
      line('M2 21.6h9M15.4 21.6H22', 2.2),
  ),
  /** The Shade with a drop of Spirit beside it, for Giving Shade. */
  givingShade: drawn(
    '<g transform="translate(8.6 12.6) scale(0.8) translate(-12 -12)"><path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
      line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
      line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2) +
      '</g><g transform="translate(20 7) scale(0.36) translate(-12 -12)"><path d="M12 2.5C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12.5z"/></g>',
  ),
  /** The Shade with angry brows, for Defiant Shade. */
  defiantShade: drawn(
    knockOut(
      '<path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
        line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
        line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2),
      '<path d="M6.2 8l3.9 2M15.8 8l-3.9 2" fill="none" stroke="#000" stroke-width="1.9"/>',
    ),
  ),
  /** The Shade landing at the end of a leap, for Leaping Shade. */
  leapingShade: drawn(
    '<g transform="translate(17.4 16) scale(0.58) translate(-12 -12)"><path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
      line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
      line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2) +
      '</g><path d="M2 21C3.4 6 9 2.6 13.4 7.6" fill="none" stroke-width="2.2" stroke-dasharray="2 2"/>' +
      line('M11.08 7.93L14 8.6L14.37 5.62', 2.2),
  ),
  /** The Shade's hood with a burst ringing out from it, for Last Farewell. */
  lastFarewell: drawn(
    '<path d="M6 13a6 6 0 1 0 12 0a6 6 0 1 0 -12 0zM8.88 13.48a1.08 1.8 0 1 0 2.16 0a1.08 1.8 0 1 0 -2.16 0zM12.96 13.48a1.08 1.8 0 1 0 2.16 0a1.08 1.8 0 1 0 -2.16 0z"/><path d="M9.3 8.2C10.2 5.5 13.5 4 17.7 3.7C15.6 5.2 14.7 6.7 15.6 8.32Z"/>' +
      line('M3.6 5Q-.2 12 3.6 19M20.4 5q3.8 7 0 14', 2.2),
  ),
  /** The Shade taking an arrow, its dreamer behind it, for In Your Place. */
  inYourPlace: drawn(
    line('M1.5 12.6h3.4M3.67 14.34L5.6 12.6L3.67 10.86', 2.2) +
      '<path d="M6.4 13a5 5 0 1 0 10 0a5 5 0 1 0 -10 0zM8.8 13.4a0.9 1.5 0 1 0 1.8 0a0.9 1.5 0 1 0 -1.8 0zM12.2 13.4a0.9 1.5 0 1 0 1.8 0a0.9 1.5 0 1 0 -1.8 0z"/><path d="M9.15 9C9.9 6.75 12.65 5.5 16.15 5.25C14.4 6.5 13.65 7.75 14.4 9.1Z"/><circle cx="20.4" cy="5.6" r="2.1"/>' +
      line('M20.4 8.4v6.4M20.4 14.8l-1.9 5.6M20.4 14.8l1.9 5.6M20.4 10.4l-2 2.8M20.4 10.4l2 2.8', 1.9),
  ),
  /** A dream star over the Shade, for One Mind. */
  oneMind: drawn(
    '<g transform="translate(10 14) scale(0.84) translate(-12 -12)"><path d="M4.2 11.4a6.8 6.8 0 1 0 13.6 0a6.8 6.8 0 1 0 -13.6 0zM7.46 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0zM12.09 11.94a1.22 2.04 0 1 0 2.45 0a1.22 2.04 0 1 0 -2.45 0z"/><path d="M7.94 5.96C8.96 2.9 12.7 1.2 17.46 0.86C15.08 2.56 14.06 4.26 15.08 6.1Z"/><path d="M3.6 23.2c.8-2.6 3-3.8 7.4-3.8s6.6 1.2 7.4 3.8z"/>' +
      line('M7.4 19.2h7.4c2.6 0 4.6-1.4 6.4-3.8', 2.4) +
      line('M16.6 19.2c2.4.6 4.6.2 6.2-1.4', 2) +
      '</g><path d="M20.4 0.4L21.21 3.39L24.2 4.2L21.21 5.01L20.4 8L19.59 5.01L16.6 4.2L19.59 3.39z"/>',
  ),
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
  /** Three claw marks with a drop falling from them, for a boss with a Taste of Blood. */
  blood: drawn(
    line('M4 3Q8 8 7 14M10.5 2.5Q14 8 12.5 15M17 3.5Q20 8 18.5 13', 2.4) + '<path d="M12 16.5c-1.4 2-2.4 3-2.4 4.2a2.4 2.4 0 0 0 4.8 0c0-1.2-1-2.2-2.4-4.2z"/>',
  ),
  /** A stem with two leaves, for a boss Overgrown while its Thornlings stand. */
  overgrown: drawn(line('M10.5 22Q10.5 12 15 3M10.5 16.5Q2 16.5 2.5 8Q11.5 8.5 10.5 16.5zM12 11Q12.5 3 21.5 2.5Q21.5 10.5 12 11z', 2.2)),
  /** Two chevrons sinking, for a boss Spent and slumped. */
  spent: drawn(line('M3.5 5l8.5 7 8.5-7M3.5 12l8.5 7 8.5-7', 2.6)),
  /** A figure pitching forward off one foot, the other kicked up behind, for a dreamer Stumbling. */
  stumbling: drawn(
    head(18, 6) + line('M16 8.5 10.5 13.5M10.5 13.5 4.5 11M10.5 13.5l1.5 4.5-2 3.5M15 9.5l4.5 3.5M15 9.5l-1 5.5', LIMB) + line('M2.5 21.5h19', 2),
  ),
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

/** Each ability's glyph, for the talent that teaches it and the effect it puts on. Every surface draws the ability's picture instead (`abilityPictures.ts`). */
const ABILITY_GLYPHS: Record<AbilityId, HUDGlyph> = {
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
  'shield-wall': HUD_ICONS.shieldWall,
  flurry: HUD_ICONS.flurry,
  'shared-light': HUD_ICONS.sharedLight,
  moonstrike: HUD_ICONS.moonstrike,
  'creeping-dark': HUD_ICONS.creepingDark,
  'call-shade': HUD_ICONS.callShade,
  'recall-shade': HUD_ICONS.recallShade,
};

/**
 * Each talent's glyph: one of its own, which the Talents window draws, or the glyph of the ability it
 * teaches, where the window draws the ability's picture instead.
 */
export const TALENT_GLYPHS: Record<TalentId, HUDGlyph> = {
  strike: HUD_ICONS.attack,
  guard: HUD_ICONS.guard,
  'balance-recovery': HUD_ICONS.balanceRecovery,
  toughening: HUD_ICONS.toughening,
  lunge: ABILITY_GLYPHS.lunge,
  brace: ABILITY_GLYPHS.brace,
  rally: ABILITY_GLYPHS.rally,
  cleave: ABILITY_GLYPHS.cleave,
  challenge: ABILITY_GLYPHS.challenge,
  'follow-through': HUD_ICONS.followThrough,
  'keen-eye': HUD_ICONS.keenEye,
  momentum: HUD_ICONS.momentum,
  'true-aim': HUD_ICONS.trueAim,
  touch: HUD_ICONS.mend,
  depth: HUD_ICONS.depth,
  renewal: ABILITY_GLYPHS.renewal,
  'healer-spirit-deepening': HUD_ICONS.spiritDeepening,
  'drawing-back': HUD_ICONS.raise,
  radiance: ABILITY_GLYPHS.radiance,
  'drawn-breath': HUD_ICONS.drawnBreath,
  'giving-hands': HUD_ICONS.givingHands,
  'deep-mend': ABILITY_GLYPHS['deep-mend'],
  calm: ABILITY_GLYPHS.calm,
  'welling-light': HUD_ICONS.wellingLight,
  ward: ABILITY_GLYPHS.ward,
  'dream-bolt': ABILITY_GLYPHS['dream-bolt'],
  'gathered-dreams': HUD_ICONS.gatheredDreams,
  listening: HUD_ICONS.listening,
  weaken: ABILITY_GLYPHS.weaken,
  'sense-the-fallen': HUD_ICONS.fallen,
  'mystic-spirit-deepening': HUD_ICONS.spiritDeepening,
  bind: ABILITY_GLYPHS.bind,
  veil: ABILITY_GLYPHS.veil,
  'no-escape': HUD_ICONS.noEscape,
  'broad-wall': HUD_ICONS.broadWall,
  'carrying-voice': HUD_ICONS.carryingVoice,
  'sure-step': HUD_ICONS.sureStep,
  'dig-in': HUD_ICONS.digIn,
  riposte: HUD_ICONS.riposte,
  'stand-between': HUD_ICONS.standBetween,
  'last-stand': HUD_ICONS.lastStand,
  'rousing-wall': HUD_ICONS.rousingWall,
  'alternating-hands': HUD_ICONS.alternatingHands,
  'running-start': HUD_ICONS.runningStart,
  'whirling-cleave': HUD_ICONS.whirlingCleave,
  'single-minded': HUD_ICONS.singleMinded,
  unbroken: HUD_ICONS.unbroken,
  sidestep: HUD_ICONS.sidestep,
  'heat-of-battle': HUD_ICONS.heatOfBattle,
  'borrowed-time': HUD_ICONS.borrowedTime,
  'finishing-blows': HUD_ICONS.finishingBlows,
  'far-light': HUD_ICONS.farLight,
  afterglow: HUD_ICONS.afterglow,
  unhurried: HUD_ICONS.unhurried,
  'swift-light': HUD_ICONS.swiftLight,
  overflow: HUD_ICONS.overflow,
  'swift-return': HUD_ICONS.swiftReturn,
  'full-moon': HUD_ICONS.fullMoon,
  'pool-of-light': HUD_ICONS.poolOfLight,
  'wide-moonlight': HUD_ICONS.wideMoonlight,
  'rising-moon': HUD_ICONS.risingMoon,
  'shining-arc': HUD_ICONS.shiningArc,
  'silver-skin': HUD_ICONS.silverSkin,
  'strength-in-need': HUD_ICONS.strengthInNeed,
  'renewing-blows': HUD_ICONS.renewingBlows,
  moonflare: HUD_ICONS.moonflare,
  'last-light': HUD_ICONS.lastLight,
  'heavy-moon': HUD_ICONS.heavyMoon,
  'unseen-hand': HUD_ICONS.unseenHand,
  'wandering-dark': HUD_ICONS.wanderingDark,
  'split-bolt': HUD_ICONS.splitBolt,
  'cold-grasp': HUD_ICONS.coldGrasp,
  'gift-of-the-dark': HUD_ICONS.giftOfTheDark,
  'shared-secret': HUD_ICONS.sharedSecret,
  'long-night': HUD_ICONS.longNight,
  'sudden-night': HUD_ICONS.suddenNight,
  'shared-ward': HUD_ICONS.sharedWard,
  'parting-grip': HUD_ICONS.partingGrip,
  'giving-shade': HUD_ICONS.givingShade,
  'defiant-shade': HUD_ICONS.defiantShade,
  'leaping-shade': HUD_ICONS.leapingShade,
  'last-farewell': HUD_ICONS.lastFarewell,
  'in-your-place': HUD_ICONS.inYourPlace,
  'one-mind': HUD_ICONS.oneMind,
};

/** Each path's passive's glyph, where its signature pieces show. The Shadecaller's path has no passive. */
export const PASSIVE_GLYPHS: Partial<Record<Spec, HUDGlyph>> = {
  'fighter-tank': HUD_ICONS.standFast,
  'fighter-blades': HUD_ICONS.secondBlade,
  'healer-mender': HUD_ICONS.mercy,
  'healer-warden': HUD_ICONS.moonlitEdge,
  'mystic-shadow': HUD_ICONS.nightfall,
};

/**
 * Each effect's glyph, which the unit frames draw for one that no ability puts on (`effectPicture`): the
 * glyph of the ability or the talent that puts it on its holder, of the elite's trait it is, of the
 * boss's fight state or boon, or of the stumble a short swing makes.
 */
export const EFFECT_GLYPHS: Record<EffectId, HUDGlyph> = {
  braced: HUD_ICONS.brace,
  challenged: HUD_ICONS.challenge,
  rallied: HUD_ICONS.rally,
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
  'blood-1': HUD_ICONS.blood,
  'blood-2': HUD_ICONS.blood,
  'blood-3': HUD_ICONS.blood,
  'blood-4': HUD_ICONS.blood,
  'royal-jelly': HUD_ICONS.royalJelly,
  'shield-walled': ABILITY_GLYPHS['shield-wall'],
  flurrying: ABILITY_GLYPHS.flurry,
  'borrowed-time': TALENT_GLYPHS['borrowed-time'],
  overflow: TALENT_GLYPHS.overflow,
  'creeping-dark': ABILITY_GLYPHS['creeping-dark'],
  'cold-grasp': TALENT_GLYPHS['cold-grasp'],
  stumbling: HUD_ICONS.stumbling,
};

/** A glyph as an element, decorative by construction: the accessible name lives on the control. */
export function glyph(art: HUDGlyph): HTMLElement {
  const node = element('span', { className: 'fantasy-icon hud-glyph', attributes: { 'aria-hidden': 'true' } });
  node.style.setProperty('--hud-glyph', art.image);
  node.style.setProperty('--hud-glyph-size', art.size);
  return node;
}
