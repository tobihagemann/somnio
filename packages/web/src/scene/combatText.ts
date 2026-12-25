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
 * head, or clear over the name it shows (`CombatEffects`). No line ever stands under that origin, so
 * none covers the name.
 *
 * A line starts `out` to its side and arcs out `speed.across` a second and up `speed.up`, which
 * `gravity` (half the pull) bends down. So it peaks about 39 to 56 up and ends about 1 to 31 above where
 * it began, 40 to 67 further out, after `seconds`, fading over the last `fadeSeconds`.
 *
 * A critical one pops to `crit.peak` times its size in `crit.popSeconds`, settles at `crit.settle` by
 * `crit.settleSeconds`, and stands `crit.lift` up. A second one held there stands `line` and a half
 * higher, and past two, `crit.beside` to its side.
 *
 * Under reduced motion a line holds still and only fades, in the lowest of three places, a `line` apart,
 * at whose height no line still shows. Past the three it stands `stepAside` to its side.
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
  stepAside: 26,
  crit: { peak: 2, settle: 1.25, popSeconds: 0.05, settleSeconds: 0.2, lift: 16, jitter: 8, beside: 40 },
} as const;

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
  /** Whom it floats over, when it rose on the effects' clock, and the side it went to, 1 right or −1 left. */
  overId = '';
  born = 0;
  side: 1 | -1 = 1;
  crit = false;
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

/**
 * Where a new line starts and how it moves, from the lines still showing over the same body: it goes
 * to the side away from the newest of them. A critical one stands clear of the critical ones held there,
 * and any other under reduced motion clear of every line held there. A critical one may come to stand
 * over others held under reduced motion, and is drawn over them.
 */
export function placeCombatText(mesh: CombatTextMesh, showing: readonly CombatTextMesh[], reducedMotion: boolean, random: () => number = Math.random): void {
  const newest = showing.reduce<CombatTextMesh | undefined>((last, line) => (last === undefined || line.born >= last.born ? line : last), undefined);
  mesh.side = newest === undefined ? 1 : newest.side === 1 ? -1 : 1;
  const { out, speed, line, stepAside, crit } = COMBAT_TEXT;
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * random();
  mesh.speed.set(0, 0);
  if (mesh.crit) {
    const held = showing.filter((other) => other.crit).length;
    mesh.start.set((random() * 2 - 1) * crit.jitter + (held >= 2 ? mesh.side * crit.beside : 0), crit.lift + (held % 2) * line * 1.5);
    return;
  }
  if (reducedMotion) {
    const taken = (up: number): boolean => showing.some(({ start }) => start.y <= up + line / 2 && up + line / 2 < start.y + line);
    const free = [0, line, 2 * line].find((up) => !taken(up));
    mesh.start.set(free === undefined ? mesh.side * stepAside : 0, free ?? 0);
    return;
  }
  mesh.start.set(mesh.side * out, 0);
  mesh.speed.set(mesh.side * between(speed.across), between(speed.up));
}

/** Where a line stands `elapsed` seconds in, in overlay pixels from the lines' origin (`COMBAT_TEXT`), `y` up, written to `out`. */
export function combatTextOffset(mesh: CombatTextMesh, elapsed: number, reducedMotion: boolean, out: THREE.Vector2): THREE.Vector2 {
  out.copy(mesh.start);
  if (reducedMotion || mesh.crit) return out;
  return out.set(out.x + mesh.speed.x * elapsed, out.y + mesh.speed.y * elapsed - COMBAT_TEXT.gravity * elapsed * elapsed);
}
