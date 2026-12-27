/**
 * The floating combat text, World of Warcraft's: the player's own harm and heals over whom they
 * landed on, and what the player takes and is given over themselves, each a number or a word that
 * fountains out to one side and fades, a critical one popping larger and staying put. What each
 * frame says is the rule here (`blowText`, `mendText`, `landedText`), and how it is drawn the meshes
 * `combatTextMesh` makes, which the combat effects pool and move on their own clock.
 */
import * as THREE from 'three';
import type { BlowMessage, LandedMessage, MendMessage } from '@somnio/protocol';
import { t, wholeNumber } from '@/i18n';
import type { ScreenRect } from './bubbleLayout';
import { outlinedTextSize, overlayMaterial, paintOutlinedText } from './overlayArt';

/** What the attacker's and the target's own copy of a `blow` says landed. */
export type BlowTold = Pick<BlowMessage, 'amount' | 'absorbed' | 'crit' | 'avoided'>;

/** What the Healer's and the mended dreamer's own copy of a `mend` says it gave. */
export type MendTold = Pick<MendMessage, 'amount' | 'crit' | 'overheal'>;

/**
 * The color a line takes: a swing's white, an ability's yellow, the player's own critical harm in
 * gold, a heal's green, harm taken in red, harm taken with no blow (a boss's move) in purple, and a
 * word's white.
 */
export type CombatTone = 'swing' | 'ability' | 'crit' | 'heal' | 'taken' | 'spell' | 'word';

export const COMBAT_TEXT_COLORS: Record<CombatTone, string> = {
  swing: '#FFFFFF',
  ability: '#FFFF00',
  crit: '#FFD100',
  heal: '#1AFF1A',
  taken: '#FF1A1A',
  spell: '#C94DD9',
  word: '#FFFFFF',
};

/** A word in place of a number: how a blow missed, a shield that took it all, and Health Low. */
type CombatWord = 'miss' | 'evade' | 'dodge' | 'parry' | 'block' | 'absorbed' | 'healthLow';

/** What a line says: a word, or an amount with its sign and what a shield took or a heal gave past full Health. */
export type CombatSaid = { word: CombatWord } | { amount: number; sign: '' | '+' | '−'; absorbed?: number; overheal?: number };

export interface CombatText {
  said: CombatSaid;
  tone: CombatTone;
  crit: boolean;
}

/** "Health Low" in the red of harm taken, over the player as their Health falls through a fifth. */
export const HEALTH_LOW_TEXT: CombatText = { said: { word: 'healthLow' }, tone: 'taken', crit: false };

/** "Evade" over a nightmare walking home that evaded what the player sent it. */
export const EVADE_TEXT: CombatText = word('evade');

function word(said: CombatWord): CombatText {
  return { said: { word: said }, tone: 'word', crit: false };
}

/** Harm that landed: its amount with what a shield took, or "Absorbed" where a shield took it all. */
function harmText(told: { amount?: number; absorbed?: number; crit?: true }, tone: CombatTone, sign: '' | '−'): CombatText | undefined {
  if (told.amount === undefined) return undefined;
  if (told.amount === 0) return told.absorbed === undefined ? undefined : word('absorbed');
  return { said: { amount: told.amount, sign, ...(told.absorbed === undefined ? {} : { absorbed: told.absorbed }) }, tone, crit: told.crit === true };
}

/** A heal that gave something: its amount, with what it would have given past full Health. One that gave nothing says nothing. */
function healText(told: { amount?: number; overheal?: number; crit?: true }): CombatText | undefined {
  if (told.amount === undefined || told.amount === 0) return undefined;
  return {
    said: { amount: told.amount, sign: '+', ...(told.overheal === undefined ? {} : { overheal: told.overheal }) },
    tone: 'heal',
    crit: told.crit === true,
  };
}

/**
 * What the player reads of a blow, over its target, or `undefined` where they read nothing: their
 * own blow's harm, white for a swing and yellow for an ability's (`byAbility`), gold where critical,
 * "Miss", or "Evade" where a nightmare walking home evaded it, and a nightmare's blow at them in red,
 * or how it missed them. Another's blow at another says nothing, as only the two are told what landed.
 */
export function blowText(
  attackerId: string,
  targetId: string,
  hit: boolean,
  evaded: boolean,
  told: BlowTold | undefined,
  playerId: string | undefined,
  byAbility: boolean,
): CombatText | undefined {
  if (playerId === undefined) return undefined;
  if (attackerId === playerId) {
    if (!hit) return word(evaded ? 'evade' : 'miss');
    return told === undefined ? undefined : harmText(told, told.crit === true ? 'crit' : byAbility ? 'ability' : 'swing', '');
  }
  if (targetId !== playerId) return undefined;
  if (!hit) return word(told?.avoided ?? 'miss');
  return told === undefined ? undefined : harmText(told, 'taken', '−');
}

/** What a mend's own copy says, over whom it mended: green, with a plus. Only the Healer's and the mended dreamer's copies carry it. */
export function mendText(told: MendTold | undefined): CombatText | undefined {
  return told === undefined ? undefined : healText(told);
}

/**
 * What a `landed` frame says, over whom it landed on: a heal in green, harm the player did in an
 * ability's yellow or gold where critical, and harm they took, a boss's move or a share they took
 * for another, in purple, since no blow carried it.
 */
export function landedText(landed: LandedMessage, playerId: string | undefined): CombatText | undefined {
  if (landed.kind === 'heal') return healText(landed);
  if (landed.targetId === playerId) return harmText(landed, 'spell', '−');
  return harmText(landed, landed.crit === true ? 'crit' : 'ability', '');
}

const WORDS: Record<CombatWord, () => string> = {
  miss: () => t('Miss'),
  evade: () => t('Evade'),
  dodge: () => t('Dodge'),
  parry: () => t('Parry'),
  block: () => t('Block'),
  absorbed: () => t('Absorbed'),
  healthLow: () => t('Health Low'),
};

/** A line as the player's language says it: "Dodge", "26", "+22 (8 overheal)", "−6 (5 absorbed)". */
export function sayCombatText(said: CombatSaid): string {
  if ('word' in said) return WORDS[said.word]();
  const amount = `${said.sign}${wholeNumber(said.amount)}`;
  if (said.absorbed !== undefined) return t('%1$@ (%2$@ absorbed)', amount, wholeNumber(said.absorbed));
  if (said.overheal !== undefined) return t('%1$@ (%2$@ overheal)', amount, wholeNumber(said.overheal));
  return amount;
}

/**
 * How the lines move, in overlay pixels and seconds, from their origin over a body: the top of its
 * head, or clear over the name it shows (`CombatEffects`). None comes under that origin before it is
 * well to its side and fading, so the name stays readable.
 *
 * A line always starts over its own body, so the player sees whose it is: `out` to its side, and arcs
 * out `speed.across` a second and up `speed.up`, which `gravity` (half the pull) bends down. On its
 * first arc it peaks about 39 to 56 up and ends about 1 to 31 above where it began, 40 to 67 further out, after `seconds`,
 * fading over the last `fadeSeconds`.
 *
 * Where that arc would cover a line still showing, it flies another as smooth, wider, flatter, or
 * nearly straight up (`ARCS`). In a thick fight lines cross for a moment rather than leave their body.
 *
 * A critical one pops to `crit.peak` times its size in `crit.popSeconds`, settles at `crit.settle` by
 * `crit.settleSeconds`, and stands still at a spot of its own round the head, drawn anew for each: up to
 * `crit.aside` to either side and between `crit.up` over the origin, clear of the lines still showing
 * where one of `crit.tries` is.
 *
 * Under reduced motion a line holds still and only fades, one that is not critical some `line`s higher
 * or `beside` the head where another shows (`STILL_PLACES`).
 *
 * `letters` is the part of a line's height its letters fill, their edge included, in shares from its foot.
 */
export const COMBAT_TEXT = {
  fontSize: 22,
  edge: 2.5,
  seconds: 1.9,
  fadeSeconds: 0.6,
  out: 6,
  speed: { across: [21, 35], up: [82, 98] },
  gravity: 43,
  line: 21,
  beside: 40,
  letters: { foot: 0.18, top: 0.82 },
  crit: { peak: 2, settle: 1.25, popSeconds: 0.05, settleSeconds: 0.2, aside: 34, up: [8, 58], tries: 16 },
} as const;

/** The arcs a line may fly, in overlay pixels a second added to the speeds drawn for it, the first one clear being taken. */
const ARCS: readonly Readonly<{ across: number; up: number }>[] = [
  { across: 0, up: 0 },
  { across: 18, up: 0 },
  { across: 0, up: 18 },
  { across: -24, up: 26 },
  { across: 18, up: 18 },
  { across: 34, up: 0 },
  { across: 34, up: -22 },
  { across: 18, up: -20 },
  { across: -24, up: 4 },
];

/** How far apart the spots tried for a critical line lie, in shares of the space round the head: the steps of the R2 sequence, which fill it evenly. */
const SPOT_STEP = { aside: 0.7549, up: 0.5698 } as const;

/** Where a line that is not critical may stand under reduced motion: how far to its side, and how many rows up. */
const STILL_PLACES: readonly Readonly<{ out: number; row: number }>[] = [
  { out: 0, row: 0 },
  { out: 0, row: 1 },
  { out: 0, row: 2 },
  { out: COMBAT_TEXT.beside, row: 0 },
  { out: COMBAT_TEXT.beside, row: 1 },
  { out: 0, row: 3 },
];

/** The share of the smaller of two lines that may be covered and both still be read. */
const MAY_COVER = 0.1;
/** How often along their paths two lines are compared. */
const PATH_STEP_SECONDS = 0.05;
/** How long a line is there to be read: until it is half faded. */
const READ_SECONDS = COMBAT_TEXT.seconds - COMBAT_TEXT.fadeSeconds / 2;
/** How long a line that flies may take to come clear of the others over its own body, which it leaves where they did. */
const LEAVE_SECONDS = 0.3;

/** How many lines show at once: past it the oldest is taken again. */
export const COMBAT_TEXT_POOL_SIZE = 16;

/**
 * Each line's canvas, in overlay pixels: as wide as the longest line read ("−12,345 (1,234
 * absorbiert)"), a longer one drawn smaller to fit, and texture pixels to an overlay pixel, enough for
 * a critical line's settled size on the reference. It keeps no mipmaps, since a line is never drawn
 * much smaller than it is painted.
 */
const CANVAS = { width: 288, rasterScale: 4 } as const;

/** A line's height at its own size, in overlay pixels, in the font the game draws in. */
function combatTextHeight(): number {
  return outlinedTextSize('0', COMBAT_TEXT).height;
}

/** A line of the floating text: a plane with its foot at its origin, painted on a canvas of its own. */
export class CombatTextMesh extends THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  /** Its height in overlay pixels at its own size. */
  readonly heightPixels = combatTextHeight();
  /** Whom it floats over, when it rose on the effects' clock, and the side it went to or stands on, 1 right or −1 left. */
  overId = '';
  born = 0;
  side: 1 | -1 = 1;
  crit = false;
  /** Where the lines' origin over its body stands on the screen, in overlay pixels, `y` up. */
  readonly origin = new THREE.Vector2();
  /** Where it starts from the lines' origin (`COMBAT_TEXT`), and how fast it moves, in overlay pixels, `y` up. */
  readonly start = new THREE.Vector2();
  readonly speed = new THREE.Vector2();
  /** The overlay pixels across the canvas the line takes. */
  widthPixels = 1;
  /** What it says and in which color, as last painted. */
  text = '';
  color = '';
  private readonly context: CanvasRenderingContext2D | null;

  constructor(geometry: THREE.PlaneGeometry, material: THREE.MeshBasicMaterial) {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS.width * CANVAS.rasterScale;
    canvas.height = combatTextHeight() * CANVAS.rasterScale;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const own = material.clone();
    own.map = texture;
    super(geometry, own);
    this.context = canvas.getContext('2d');
  }

  /** Paints `text` in `color` at the canvas's left, and shows only as much of the canvas as it takes. */
  paint(text: string, color: string): void {
    this.text = text;
    this.color = color;
    const style = { ...COMBAT_TEXT, ink: color };
    const size = outlinedTextSize(text, style);
    const fit = Math.min(1, CANVAS.width / size.width);
    this.widthPixels = Math.min(size.width, CANVAS.width);
    const texture = this.material.map!;
    texture.repeat.set(this.widthPixels / CANVAS.width, 1);
    texture.needsUpdate = true;
    const context = this.context;
    if (context === null) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    context.setTransform(CANVAS.rasterScale * fit, 0, 0, CANVAS.rasterScale, 0, 0);
    paintOutlinedText(context, text, style, size.width, this.heightPixels);
  }
}

/**
 * A pool's maker of lines: each a plane of one shared geometry and its own clone of one material,
 * drawn over everything in the world with no depth test, so no body or prop hides a number, and a
 * kind's program compiles once.
 */
export function combatTextMeshes(orientation: THREE.Quaternion): () => CombatTextMesh {
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const material = overlayMaterial(null);
  material.depthTest = false;
  return () => {
    const mesh = new CombatTextMesh(geometry, material);
    mesh.quaternion.copy(orientation);
    return mesh;
  };
}

/** A line's size `elapsed` seconds in, in times its painted size: a critical one pops and settles, or under reduced motion stands at its settled size. */
export function combatTextScale(crit: boolean, elapsed: number, reducedMotion: boolean): number {
  const { peak, settle, popSeconds, settleSeconds } = COMBAT_TEXT.crit;
  if (!crit) return 1;
  if (reducedMotion || elapsed >= settleSeconds) return settle;
  if (elapsed < popSeconds) return 1 + (peak - 1) * (elapsed / popSeconds);
  return peak + (settle - peak) * ((elapsed - popSeconds) / (settleSeconds - popSeconds));
}

/** A line's opacity `elapsed` seconds in: whole, then fading out over its last `fadeSeconds`. */
export function combatTextOpacity(elapsed: number): number {
  const { seconds, fadeSeconds } = COMBAT_TEXT;
  return THREE.MathUtils.clamp((seconds - elapsed) / fadeSeconds, 0, 1);
}

/** One way a line may go: its side, where it starts from the lines' origin, and how fast it moves, in overlay pixels, `y` up. */
interface Way {
  side: 1 | -1;
  start: readonly [number, number];
  speed: readonly [number, number];
}

/**
 * Where a painted line starts and how it moves: by the first of its ways (`waysOf`) that covers none of
 * the lines still `showing` over any body, or, where every one covers a line, by the one that covers least.
 */
export function placeCombatText(mesh: CombatTextMesh, showing: readonly CombatTextMesh[], reducedMotion: boolean): void {
  const newest = showing.reduce<CombatTextMesh | undefined>(
    (last, line) => (line.overId === mesh.overId && (last === undefined || line.born >= last.born) ? line : last),
    undefined,
  );
  const take = ({ side, start, speed }: Way): void => {
    mesh.side = side;
    mesh.start.set(...start);
    mesh.speed.set(...speed);
  };
  const ways = waysOf(mesh.crit, newest?.side === 1 ? -1 : 1, reducedMotion);
  let best = ways[0]!;
  let least = Infinity;
  for (const way of ways) {
    take(way);
    const covered = showing.reduce((sum, other) => sum + coveredSeconds(mesh, other, reducedMotion), 0);
    if (covered < least) [best, least] = [way, covered];
    if (covered === 0) break;
  }
  take(best);
}

/**
 * The ways a line may go, the likeliest first, always from its own body. A critical one stands at one of
 * the spots round the head. Any other flies one of the `ARCS`, or under reduced motion stands at one of the
 * `STILL_PLACES`, all of them on its `own` side before any on the other.
 */
function waysOf(crit: boolean, own: 1 | -1, reducedMotion: boolean): Way[] {
  const { out, speed, line, crit: spots } = COMBAT_TEXT;
  const within = ([low, high]: readonly [number, number], share: number): number => low + (high - low) * share;
  if (crit) {
    const [aside, up] = [Math.random(), Math.random()];
    return Array.from({ length: spots.tries }, (_, index) => {
      const x = within([-spots.aside, spots.aside], (aside + index * SPOT_STEP.aside) % 1);
      return { side: x < 0 ? -1 : 1, start: [x, within(spots.up, (up + index * SPOT_STEP.up) % 1)], speed: [0, 0] };
    });
  }
  const sides = [own, own === 1 ? -1 : 1] as const;
  if (reducedMotion) return sides.flatMap((side) => STILL_PLACES.map((place): Way => ({ side, start: [side * place.out, place.row * line], speed: [0, 0] })));
  const across = within(speed.across, Math.random());
  const up = within(speed.up, Math.random());
  return sides.flatMap((side) => ARCS.map((arc): Way => ({ side, start: [side * out, 0], speed: [side * (across + arc.across), up + arc.up] })));
}

/** For how long a new line and one still showing cover each other past `MAY_COVER` while both can be read, weighed by how much. */
function coveredSeconds(mesh: CombatTextMesh, other: CombatTextMesh, reducedMotion: boolean): number {
  const age = mesh.born - other.born;
  let covered = 0;
  const leaves = !mesh.crit && !reducedMotion && other.overId === mesh.overId;
  for (let elapsed = leaves ? LEAVE_SECONDS : 0; elapsed + age < READ_SECONDS; elapsed += PATH_STEP_SECONDS) {
    const [ink, otherInk] = [inkBox(mesh, elapsed, reducedMotion), inkBox(other, elapsed + age, reducedMotion)];
    const width = Math.min(ink.right, otherInk.right) - Math.max(ink.left, otherInk.left);
    const height = Math.min(ink.top, otherInk.top) - Math.max(ink.bottom, otherInk.bottom);
    if (width <= 0 || height <= 0) continue;
    const share = (width * height) / Math.min(boxArea(ink), boxArea(otherInk));
    if (share > MAY_COVER) covered += share * PATH_STEP_SECONDS;
  }
  return covered;
}

const inkOffset = new THREE.Vector2();

/** What a line's letters fill of the screen `elapsed` seconds in, in overlay pixels, a critical one at its settled size, as its pop is over at once. */
function inkBox(mesh: CombatTextMesh, elapsed: number, reducedMotion: boolean): ScreenRect {
  const { x, y } = combatTextOffset(mesh, elapsed, reducedMotion, inkOffset).add(mesh.origin);
  const size = mesh.crit ? COMBAT_TEXT.crit.settle : 1;
  const half = (mesh.widthPixels * size) / 2;
  const height = mesh.heightPixels * size;
  return { left: x - half, right: x + half, bottom: y + height * COMBAT_TEXT.letters.foot, top: y + height * COMBAT_TEXT.letters.top };
}

function boxArea({ left, right, bottom, top }: ScreenRect): number {
  return (right - left) * (top - bottom);
}

/** Where a line stands `elapsed` seconds in, in overlay pixels from the lines' origin (`COMBAT_TEXT`), `y` up, written to `out`. */
export function combatTextOffset(mesh: CombatTextMesh, elapsed: number, reducedMotion: boolean, out: THREE.Vector2): THREE.Vector2 {
  out.copy(mesh.start);
  if (reducedMotion || mesh.crit) return out;
  return out.set(out.x + mesh.speed.x * elapsed, out.y + mesh.speed.y * elapsed - COMBAT_TEXT.gravity * elapsed * elapsed);
}
