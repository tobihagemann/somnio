import { EQUIP_SLOTS, ROLES, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Hand, ItemPiece, OutfitPiece, Placement, Role } from '@somnio/protocol';
import registryJSON from '../data/ModelRegistry.json' with { type: 'json' };
import { SOMNIO_CONSTANTS } from './constants.ts';
import { centeredRect, rectContains, rectOutline, rectsOverlap } from './geometry.ts';
import type { Corner, Outline, Point, Rect, Size } from './geometry.ts';
import { cardinalStep, heading, headingVector } from './heading.ts';
import type { Heading } from './heading.ts';
import { BASE_ITEMS, SET_TIERS, TIERS, isBaseItemId, isBraceletSlot, isHand, isSetTier, isTier, isWardrobeBase, slotsFor } from './items.ts';
import type { BaseItemId, BraceletSlot, EquipSlot, Tier } from './items.ts';
import { isRole } from './progression.ts';
import { isMonsterKindId } from './monsterKinds.ts';
import type { MonsterKindId } from './monsterKinds.ts';
import { PEOPLES, isPeople } from './people.ts';
import type { People } from './people.ts';
import { registryReaders } from './registryReaders.ts';

/**
 * The model registry: character model ids to character model stems (each with its clip-presence
 * contract), each people to the body its dreamers are drawn in, the items a dreamer holds to the
 * stems drawn in their hands, the items that can drop, the trophies nightmares leave, and coins to the stems
 * drawn lying on the ground, armor and jewelry by tier and role line to the stems they lie and are worn as, the
 * pieces only NPCs wear to the stems they are worn as, and semantic object ids to prop stems with their collision geometry. It references only filename
 * stems, so one file describes the pack for the browser, the editor, the server's collision, and
 * the asset pipeline's gates.
 *
 * Object geometry is in model space: meters, the model's origin at its ground-footprint center,
 * +X east and +Z south at yaw 0.
 */

export interface ModelEntry {
  stem: string;
  expectedClips: string[];
}

export interface CharacterModelRule {
  id: string;
  model: ModelEntry;
  /** Where the model's `Idle` carries its one calm gesture, for a model whose loop has one. */
  idleGesture?: IdleGesture;
}

/**
 * The span of an `Idle` loop that holds its one calm gesture, as two frames of the loop at the pack's
 * 24 fps: the playhead passes `from` before anything of the gesture shows and `to` once it has settled
 * again. A body whose gesture is not due crossfades from `from` to `to` (`IDLE_SKIP_SECONDS` in the
 * client), two points where the breathing that runs under the gesture stands alike, so the gesture
 * comes now and then rather than on every loop.
 */
export interface IdleGesture {
  from: number;
  to: number;
}

/** Ground a body can stand on, `height` above the floor. A stair run is one surface per tread. */
export interface WalkSurface extends Rect {
  height: number;
}

/**
 * Soft ground that rises and falls under a body, such as a low dune, walked over wherever none of the model's
 * colliders stands. Its heights stand at the corners of a grid of square cells, counted from its north-west
 * corner, and between corners the height is interpolated (`moundHeightAt`). Its rim lies on the floor.
 */
export interface Mound {
  x: number;
  z: number;
  /** A cell's side. */
  cell: number;
  /** Each row's heights from the west, in whole centimeters. */
  rows: number[][];
}

/** How high the mound stands at a point of its model's space, 0 past its rim. */
export function moundHeightAt({ x, z, cell, rows }: Mound, at: Point): number {
  const across = (at.x - x) / cell;
  const down = (at.z - z) / cell;
  const [column, row] = [Math.floor(across), Math.floor(down)];
  const [northern, southern] = [rows[row], rows[row + 1]];
  if (northern?.[column + 1] === undefined || southern === undefined || column < 0) return 0;
  const [east, south] = [across - column, down - row];
  const north = northern[column]! + (northern[column + 1]! - northern[column]!) * east;
  const next = southern[column]! + (southern[column + 1]! - southern[column]!) * east;
  return (north + (next - north) * south) / 100;
}

/** How many points of a disc's rim are read for the highest ground under it, close enough that none between two stands more than a few millimeters higher. */
const RIM_POINTS = 16;

/** How high the mound stands at most under a level disc of `radius` about a point of its model's space: at the disc's middle, round its rim, and at the grid's corners under it. */
export function moundHeightUnder(mound: Mound, at: Point, radius: number): number {
  let height = moundHeightAt(mound, at);
  for (let index = 0; index < RIM_POINTS; index += 1) {
    const angle = (index / RIM_POINTS) * Math.PI * 2;
    height = Math.max(height, moundHeightAt(mound, { x: at.x + radius * Math.sin(angle), z: at.z + radius * Math.cos(angle) }));
  }
  const { x, z, cell, rows } = mound;
  for (let row = Math.max(0, Math.ceil((at.z - radius - z) / cell)); row < rows.length && z + row * cell <= at.z + radius; row += 1) {
    const heights = rows[row]!;
    for (let column = Math.max(0, Math.ceil((at.x - radius - x) / cell)); column < heights.length && x + column * cell <= at.x + radius; column += 1) {
      if (Math.hypot(x + column * cell - at.x, z + row * cell - at.z) <= radius) height = Math.max(height, heights[column]! / 100);
    }
  }
  return height;
}

/** The outlines a model blocks with at about one `elevation`. */
export interface ColliderLevel {
  elevation: number;
  colliders: Outline[];
}

/** Where a door sits on a model's wall: the point at the middle of the opening, the heading it opens toward, and the opening's width. */
export interface DoorAnchor {
  id: string;
  x: number;
  z: number;
  /** 0, 90, 180, or 270, so the trigger in front of the door is an axis-aligned model-space rect. */
  facing: number;
  width: number;
}

/** The sides of a seat model as its sitter sees them: the way they look, behind them, and at their left and their right. */
export const SEAT_SIDES = ['front', 'back', 'left', 'right'] as const;
export type SeatSide = (typeof SEAT_SIDES)[number];

/**
 * One place to sit on a model: the point a sitter's hips come over, the height of the sitting surface
 * above the model's ground, the way a sitter looks, and the sides of the model's footprint a sitter
 * comes in over, which nothing on the model stands in the way of.
 */
export interface SeatAnchor {
  x: number;
  z: number;
  y: number;
  /** On a seat of one or two places 0, 90, 180, or 270, the same for both. On a seat of more, which runs round something, each place's own way outward. */
  facing: number;
  /** The sides a sitter comes in over and goes out over, the same for every place of the model. On a seat of more than two places the front alone. */
  open: SeatSide[];
  /**
   * The quarter turns a sitter's body may take on the place, counted from `facing` toward the
   * sitter's left (heading up), each from 1 to 3 at most once; none for a seat that never turns. A
   * place of two never turns toward the other, where the legs have no room.
   */
  turns: number[];
}

/**
 * The kinds of light a prop carries. The client lights a flame (`candle`, `hearth`, `lamp`, `torch`) and
 * a `skylight`, light falling from the ceiling over the prop, each by its kind's own values. A `daylight`
 * is the hour's light through a window or a hatch, and brings its values along. Neither of the last two
 * shows a flame.
 */
export const LIGHT_KINDS = ['candle', 'hearth', 'lamp', 'torch', 'skylight', 'daylight'] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];

export type FlameKind = Exclude<LightKind, 'skylight' | 'daylight'>;

export type Flameholder = PropLight & { kind: FlameKind };

export function isFlame(light: PropLight | undefined): light is Flameholder {
  return light !== undefined && light.kind !== 'skylight' && light.kind !== 'daylight';
}

/** Where a prop's flame burns, or a skylight's or a daylight's light hangs, in model space, `y` above the model's ground. */
interface LightPoint {
  x: number;
  y: number;
  z: number;
}

/** The hour's light as one window or hatch lets it in: what it shines with by day, and how much of that is left at night. */
export interface Daylight extends LightPoint {
  kind: 'daylight';
  /** `#rrggbb`, by day. The night cools it by itself. */
  color: string;
  /** In three.js units, by day. */
  intensity: number;
  /** How far it reaches, in meters. */
  distance: number;
  /** The share of its intensity it keeps through the night, from 0 to 1. */
  night: number;
}

export type PropLight = Daylight | (LightPoint & { kind: Exclude<LightKind, 'daylight'> });

/**
 * What a model is to a body. A `solid` one stands in its way. A `soft` one is a plant or cloth it walks through,
 * and a `flat` one lies underfoot. An `aloft` one is hung or built where no body reaches it, over the head or
 * outside the room. A `ground` one carries it, whatever solid parts stand on it.
 */
export const SOLIDITIES = ['solid', 'soft', 'flat', 'aloft', 'ground'] as const;
export type Solidity = (typeof SOLIDITIES)[number];

export interface ObjectModelRule {
  id: string;
  model: ModelEntry;
  /** The measured ground bounds, centered on the model origin. */
  footprint: Size;
  /** The registry file leaves it out for a `solid` one. */
  solidity: Solidity;
  /** The ground its solid parts take up at a body's height, which blocks movement: at least one for a `solid` model, any number for a `ground` one, and none for any other. */
  colliders: Outline[];
  /** What blocks where a placement of a solid model is set into the ground or raised out of it, as cliffs are. Absent for one that blocks alike at any height. */
  levels?: ColliderLevel[];
  walkSurfaces: WalkSurface[];
  /** The rise of a model that is soft ground. Colliders beside it stop a body where it stands too high to climb. */
  mound?: Mound;
  /** How far a plant a body walks through leans away from it, as a share of what turf does. Absent for a model that stands as it is, and for every one that is not `soft`. */
  yields?: number;
  doors: DoorAnchor[];
  /** The places a dreamer sits on, which every placement of the model carries: one, two side by side across their one facing, or more in order round something. */
  seats?: SeatAnchor[];
  /** The way a signpost's board points, from the model's own front. */
  points?: Heading;
  /** The light the model carries, on every placement of it. A flame lights a room at any hour and the outdoors at night, and a skylight or a daylight lights a room alone. */
  light?: PropLight;
  /** Whether the model shows what is seen of its daylight itself, so it is drawn only while that light shines by day. Absent for any other. */
  byDay?: true;
  /** What is drawn in place of a blanket while somebody sleeps under it. */
  cover?: ModelCover;
  /** What the curtain of a bed stands as while somebody sleeps behind it. */
  drawn?: ModelDrawn;
}

/** The object model a curtain stands as while a body of the character model `sleeper` sleeps beside it. */
export interface ModelDrawn {
  sleeper: string;
  as: string;
}

/**
 * How a blanket goes with who sleeps under it. `stem` is a skinned model in the frame of the blanket's own. It
 * carries `COVER_CLIPS`, each as long as the same clip of the character model `sleeper`, and lies as the blanket
 * does where the first begins and the last ends.
 */
export interface ModelCover {
  sleeper: string;
  stem: string;
}

/** The clips a sleeper lies down, sleeps, and stands up by, which its cover carries too. */
export const COVER_CLIPS = ['Lie_Down', 'Lie_Idle', 'Lie_StandUp'] as const;

/**
 * What a movement is turned by as it is played: the dreamer it brings something to, the way a charge ran, or
 * the way the rock itself stands, whose fall goes another way than its own yaw.
 */
export const MOVEMENT_TURNS = ['toward', 'run', 'stands'] as const;
export type MovementTurn = (typeof MOVEMENT_TURNS)[number];

/** The clip every movement's model carries. */
export const MOVEMENT_CLIP = 'Move';

/** Two object models one thing stands as, before and after. */
export interface ModelChange {
  from: string;
  to: string;
}

/**
 * How a placement gets from one object model to another: a model of its own that starts as the first and
 * ends as the second, played once. Transcribed from the asset pack's table of movements, which its gate
 * holds this to. Every time in it but `light`'s counts from the beginning of the handling that brings the
 * change about, and in one that comes of itself from the change.
 */
export interface ModelMovement extends ModelChange {
  stem: string;
  /** When it sets out, in seconds. */
  start: number;
  /** How long it runs. */
  seconds: number;
  /** The moments something in it visibly strikes, lands, or comes loose, in order. */
  contacts: number[];
  turn?: MovementTurn;
  /**
   * How something long drawn in swings round to trail behind, in `steps` joints that together take up `share`
   * of the way round, lying toward `bearing` degrees before.
   */
  trail?: { steps: number; bearing: number; share: number };
  /** How bright the flame of one of the two burns meanwhile, 1 its usual: `[seconds, level]` from its own start to its end. */
  light?: (readonly [seconds: number, level: number])[];
  /** The changes that take its times and its light but move nothing, each between two models alike but for their flame. */
  lends?: ModelChange[];
}

/** The static model an item of the base `id` is drawn as. */
export interface ItemModelRule {
  id: BaseItemId;
  stem: string;
}

/**
 * How a dreamer on the move holds a thing, which says how much its weight calms their arms and breast: a knife or a
 * focus, a club or an axe, a blade, a staff, a shield.
 */
export const CARRIES = ['light', 'heavy', 'blade', 'staff', 'shield'] as const;
export type Carry = (typeof CARRIES)[number];

export interface HandModelRule extends ItemModelRule {
  carry: Carry;
}

/** The static model the trophy of the nightmare kind `id` lies on the ground as. */
export interface TrophyModelRule {
  id: MonsterKindId;
  stem: string;
}

/** The static models a coin pile lies on the ground as: one coin, drawn once for each coin of the poured shape its size takes (`POURED_PILES`), and the pouch beside a great many. */
export interface CoinModels {
  coin: string;
  pouch: string;
}

/** The regions of a dreamer's body, each a mesh of the body a worn piece hides while it covers it. */
export const BODY_REGIONS = ['BootL', 'BootR', 'Crown', 'Face', 'HandL', 'HandR', 'SleeveL', 'SleeveR', 'ThighL', 'ThighR', 'Torso'] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];

/** The body a people's dreamers are drawn in: a character model, at a scale per axis. */
export interface PeopleRule {
  people: People;
  model: string;
  scale: readonly [number, number, number];
}

/** The stems a piece is worn as: one for each wrist for a bracelet, else one fitted to a people, else one for every people. */
export interface WornStems {
  default?: string;
  peoples?: Partial<Record<People, string>>;
  wrists?: Readonly<Record<BraceletSlot, string>>;
}

/** What an armor or jewelry item of `base` rolled at `tier`, in `line` or the neutral design without one, draws: lying on the ground, and worn. */
export interface WardrobeRow {
  base: BaseItemId;
  tier: Tier;
  /** The role whose set the design is a piece of, absent for the neutral design. */
  line?: Role;
  ground: string;
  /** The body regions the piece hides while it is worn. */
  covers: BodyRegion[];
  /** The morph target of the body's hair the piece tucks, on a body that carries it. */
  hairFit?: string;
  wear: WornStems;
}

/** A piece only NPCs wear, an apron, a robe, or a tool held in a hand, which is no item: the slot it is worn in, and what it draws there. */
export interface NPCWearRow {
  id: string;
  slot: EquipSlot;
  /** The body regions the piece hides while it is worn. */
  covers: BodyRegion[];
  /** The morph target of the body's hair the piece tucks, on a body that carries it. */
  hairFit?: string;
  wear: Omit<WornStems, 'wrists'>;
}

export interface ModelRegistry {
  characterModels: CharacterModelRule[];
  /** The body each people's dreamers are drawn in, one per people. */
  peoples: PeopleRule[];
  /** What a hand holding an item draws: a model in the frame of the hand's `handslot` bone, its grip at the origin, hung there at identity. */
  handModels: HandModelRule[];
  /** How the peoples' bodies go above the hips with what the hands hold: parts of clips under the gaits' names, which the client joins with a body's own. Without it they go as with empty hands. */
  carryGaits?: ModelEntry;
  /** What a drop of an item draws: a model lying on the ground, its ground bounds centered on the origin, at the size a dreamer holds or wears it. */
  groundModels: ItemModelRule[];
  /** What a trophy draws, lying on the ground as a drop of an item does. */
  trophyModels: TrophyModelRule[];
  /** What a coin pile draws, the coin's origin the middle of its underside. Without it a pile draws its amount alone. */
  coinModels?: CoinModels;
  /** What armor and jewelry draw, one neutral row per base and tier and one per base and role at each of `SET_TIERS`. Each base's neutral tier-1 ground stem is its `groundModels` stem too. */
  wardrobe: WardrobeRow[];
  /** The pieces only NPCs wear, by id, each worn as a piece fitted to each people, else one for every people, as a wardrobe row is. */
  npcWear: NPCWearRow[];
  objectModels: ObjectModelRule[];
  /** How a placement gets from one object model to another, one for each such change at most. A change without one is shown at once. */
  movements: ModelMovement[];
}

/** Empty registry: every lookup resolves `undefined`, so the loader renders placeholders. */
export const PLACEHOLDER_REGISTRY: ModelRegistry = {
  characterModels: [],
  peoples: [],
  handModels: [],
  groundModels: [],
  trophyModels: [],
  wardrobe: [],
  npcWear: [],
  objectModels: [],
  movements: [],
};

/**
 * Validates the structural invariants the JSON shape cannot express: non-empty stems and ids, no duplicate ids,
 * characters expecting at least one clip, one body of a character model for every people, at a positive scale
 * on every axis, hand and ground models of known items, trophy models of known nightmare kinds, both coin models or none, a wardrobe that
 * is absent, empty, or whole, whose every piece resolves and whose tier-1 drops are the ground models, NPC-only
 * pieces of unique ids that resolve for every people, a tool held in a hand among them covering nothing and
 * tucking no hair, idle gestures of a model expecting `Idle` between two whole frames in order, positive sizes,
 * cardinal door facings, convex colliders, walk surfaces of one model that do not overlap, no geometry a
 * model's solidity rules out, valid seats, and lights of a known kind not below the ground. A model's seats
 * have from 1 to `maxSeatPlaces` places, each inside the footprint, not below the ground, open on at least one side,
 * and turning only by quarters from 1 to 3. One place or two look a cardinal way. Two share their facing and their
 * open sides, stand side by side across that facing, and never turn toward each other. More than two run round
 * something: each looks its own way outward, is open in front alone, and never turns. A movement leads from one known
 * object model to another, no two from the same one to the same other. Its contacts lie in order within it, and its
 * light starts and ends as the flames of the two models burn.
 */
export function parseModelRegistry(raw: unknown): ModelRegistry {
  const root = requireRecord(raw, 'registry');

  const characterModels = requireArray(root['characterModels'], 'registry.characterModels').map((element, index) => {
    const path = `registry.characterModels[${index}]`;
    const record = requireRecord(element, path);
    // Characters must expect at least one clip: a rigged model with an empty clip list would
    // pass the pipeline's clip-presence gate vacuously, which is the failure that gate exists
    // to catch.
    const model = parseModelEntry(record['model'], `${path}.model`, true);
    return {
      id: requireNonEmptyString(record['id'], `${path}.id`),
      model,
      ...(record['idleGesture'] === undefined ? {} : { idleGesture: parseIdleGesture(record['idleGesture'], `${path}.idleGesture`, model) }),
    };
  });
  requireUniqueIds(
    characterModels.map((rule) => rule.id),
    'registry.characterModels',
  );

  const peoples = parsePeoples(root['peoples'], characterModels);
  const handModels = parseHandModels(root['handModels']);
  const carryGaits = root['carryGaits'] === undefined ? undefined : parseModelEntry(root['carryGaits'], 'registry.carryGaits', true);
  const groundModels = parseStemRules(root['groundModels'], 'registry.groundModels', isBaseItemId, 'item');
  const trophyModels = parseStemRules(root['trophyModels'], 'registry.trophyModels', isMonsterKindId, 'nightmare kind');
  const coinModels = root['coinModels'] === undefined ? undefined : parseCoinModels(root['coinModels'], 'registry.coinModels');
  const wardrobe = parseWardrobe(root['wardrobe'], groundModels);
  const npcWear = parseNPCWear(root['npcWear']);

  const objectModels = requireArray(root['objectModels'], 'registry.objectModels').map((element, index) => {
    const path = `registry.objectModels[${index}]`;
    const record = requireRecord(element, path);
    const footprint = parseSize(record['footprint'], `${path}.footprint`);
    return {
      id: requireNonEmptyString(record['id'], `${path}.id`),
      model: parseModelEntry(record['model'], `${path}.model`, false),
      footprint,
      ...parseSolidity(record, path),
      doors: parseDoorAnchors(record['doors'], `${path}.doors`),
      ...(record['seats'] === undefined ? {} : { seats: parseSeatAnchors(record['seats'], `${path}.seats`, footprint) }),
      ...(record['points'] === undefined ? {} : { points: heading(requireNumber(record['points'], `${path}.points`)) }),
      ...(record['light'] === undefined ? {} : { light: parsePropLight(record['light'], `${path}.light`) }),
      ...(requireByDay(record, path) ? { byDay: true as const } : {}),
      ...(record['cover'] === undefined ? {} : { cover: parseCover(record['cover'], `${path}.cover`, characterModels) }),
      ...(record['drawn'] === undefined ? {} : { drawn: parseDrawn(record['drawn'], `${path}.drawn`, characterModels) }),
    };
  });
  requireUniqueIds(
    objectModels.map((rule) => rule.id),
    'registry.objectModels',
  );

  for (const [index, { drawn }] of objectModels.entries()) {
    if (drawn === undefined) continue;
    const shown = objectModels.find(({ id }) => id === drawn.as);
    if (shown === undefined) throw new ModelRegistryError(`registry.objectModels[${index}].drawn.as: no object model "${drawn.as}"`);
    if (shown.drawn !== undefined) throw new ModelRegistryError(`registry.objectModels[${index}].drawn.as: "${drawn.as}" is a curtain to be drawn itself`);
  }

  const movements = parseMovements(root['movements'], objectModels);

  return {
    characterModels,
    peoples,
    handModels,
    ...(carryGaits === undefined ? {} : { carryGaits }),
    groundModels,
    trophyModels,
    ...(coinModels === undefined ? {} : { coinModels }),
    wardrobe,
    npcWear,
    objectModels,
    movements,
  };
}

export function modelForCharacter(registry: ModelRegistry, id: string): ModelEntry | undefined {
  return registry.characterModels.find((rule) => rule.id === id)?.model;
}

/** The stem a hand holding an item of `baseId` draws, or `undefined` for an item no hand shows. */
export function handModelStem(registry: ModelRegistry, baseId: string): string | undefined {
  return registry.handModels.find((rule) => rule.id === baseId)?.stem;
}

/** How a hand holds an item of `baseId`, or `undefined` for an item no hand shows. */
export function carryOf(registry: ModelRegistry, baseId: string): Carry | undefined {
  return registry.handModels.find((rule) => rule.id === baseId)?.carry;
}

/** The stem a drop of an item of `baseId` lies on the ground as, or `undefined` for an item with no ground model. */
export function groundModelStem(registry: ModelRegistry, baseId: string): string | undefined {
  return registry.groundModels.find((rule) => rule.id === baseId)?.stem;
}

/** The character model the dreamers of `people` are drawn in, or `undefined` for a people with no body. */
export function peopleBody(registry: ModelRegistry, people: string): string | undefined {
  return registry.peoples.find((rule) => rule.people === people)?.model;
}

/** The people whose body the character model `characterModelId` is, or `undefined` for a model of its own, which no outfit dresses. */
export function bodyPeople(registry: ModelRegistry, characterModelId: string): People | undefined {
  return registry.peoples.find((rule) => rule.model === characterModelId)?.people;
}

/** The scale per axis the body of `people` is drawn at, or `undefined` for a people with no body. */
export function peopleScale(registry: ModelRegistry, people: string): readonly [number, number, number] | undefined {
  return registry.peoples.find((rule) => rule.people === people)?.scale;
}

/** What an item of `baseId` rolled at `tier` in `line`, or neutral without one, draws, or `undefined` for an item that is no armor or jewelry. */
export function wardrobeRow(registry: ModelRegistry, baseId: string, tier: number, line?: Role): WardrobeRow | undefined {
  return registry.wardrobe.find((row) => row.base === baseId && row.tier === tier && row.line === line);
}

/** The stem a drop of an item of `baseId` rolled at `tier`, in `line` or neutral, lies on the ground as: armor and jewelry its design, anything else its base's. */
export function lyingStem(registry: ModelRegistry, baseId: string, tier: number, line?: Role): string | undefined {
  return wardrobeRow(registry, baseId, tier, line)?.ground ?? groundModelStem(registry, baseId);
}

/** The stem the piece is worn as by a dreamer of `people` in `slot`: the wrist's for a bracelet slot, else the people's fit, else the one for every people. */
export function wornStem(row: WardrobeRow, people: People, slot: EquipSlot): string | undefined {
  if (isBraceletSlot(slot)) return row.wear.wrists?.[slot];
  return fittedStem(row.wear, people);
}

/** The stem the NPC-only piece is worn as by a body of `people`: the people's fit, else the one for every people. */
export function npcWearStem(row: NPCWearRow, people: People): string | undefined {
  return fittedStem(row.wear, people);
}

function fittedStem(wear: Omit<WornStems, 'wrists'>, people: People): string | undefined {
  return wear.peoples?.[people] ?? wear.default;
}

/**
 * What a piece of an outfit draws on a body of `people`: its row, of the wardrobe for an item and of
 * `npcWear` for an NPC-only piece worn in its row's slot, and the stem it is worn as, a tool's in a
 * hand the static model hung on the hand (`heldInHand`), or `undefined` for a piece the registry does
 * not draw.
 */
export function wornLook(registry: ModelRegistry, piece: OutfitPiece, people: People): { row: WardrobeRow | NPCWearRow; stem: string } | undefined {
  let row: WardrobeRow | NPCWearRow | undefined;
  let stem: string | undefined;
  if (piece.wearId !== undefined) {
    row = registry.npcWear.find((candidate) => candidate.id === piece.wearId && candidate.slot === piece.slot);
    stem = row === undefined ? undefined : npcWearStem(row, people);
  } else {
    row = wardrobeRow(registry, piece.baseId, piece.tier, piece.line);
    stem = row === undefined ? undefined : wornStem(row, people, piece.slot);
  }
  return row === undefined || stem === undefined ? undefined : { row, stem };
}

/** Whether `piece` hangs on a hand as a hand model rather than being worn on the body: an item in a hand slot. */
export function hangsOnHand(piece: OutfitPiece): piece is ItemPiece & { slot: Hand } {
  return piece.baseId !== undefined && heldInHand(piece);
}

/**
 * Whether `piece` is held in a hand rather than worn on the body: anything in a hand slot, an item
 * drawn as its hand model and an NPC's tool from `npcWear` drawn as the static model `wornLook` finds,
 * each hung on the hand's bone.
 */
export function heldInHand(piece: OutfitPiece): piece is OutfitPiece & { slot: Hand } {
  return isHand(piece.slot);
}

/** The stem the trophy of `monsterKind` lies on the ground as, or `undefined` for a kind whose trophy has no model. */
export function trophyModelStem(registry: ModelRegistry, monsterKind: string): string | undefined {
  return registry.trophyModels.find((rule) => rule.id === monsterKind)?.stem;
}

/** Whether a model stops a body or carries one, unlike what it walks through, over, or under. */
export function isObstacle({ solidity }: Pick<ObjectModelRule, 'solidity'>): boolean {
  return solidity === 'solid' || solidity === 'ground';
}

export function objectModel(registry: ModelRegistry, id: string): ObjectModelRule | undefined {
  return registry.objectModels.find((rule) => rule.id === id);
}

/**
 * How high a placement stands. A `ground` model stands on the ground whatever its record says: bodies
 * walk on it, and collision never lifts it.
 */
export function placementElevation(placement: Placement, rule: ObjectModelRule | undefined): number {
  return rule?.solidity === 'ground' ? 0 : placement.elevation;
}

/** The outlines a placement blocks with: those of the level nearest to its elevation, the floor's own among them, and none where it hangs over a body's head. */
export function placementColliders(placement: Placement, rule: ObjectModelRule): Outline[] {
  const elevation = placementElevation(placement, rule);
  if (elevation >= SOMNIO_CONSTANTS.bodyHeight) return [];
  let nearest: ColliderLevel = { elevation: 0, colliders: rule.colliders };
  for (const level of rule.levels ?? []) {
    if (Math.abs(level.elevation - elevation) < Math.abs(nearest.elevation - elevation)) nearest = level;
  }
  return nearest.colliders;
}

/** The ground a model takes up: what of it blocks, or its footprint where nothing does. */
export function groundOutlines({ colliders, footprint }: ObjectModelRule): Outline[] {
  return colliders.length > 0 ? colliders : [rectOutline(centeredRect(footprint))];
}

export function modelForObjectId(registry: ModelRegistry, id: string): ModelEntry | undefined {
  return objectModel(registry, id)?.model;
}

/** Every stem a placement of the model can draw: its own, those of the movements that lead away from it, its cover's, and those of the model it is drawn to. */
export function objectModelStems(registry: ModelRegistry, id: string): string[] {
  const entry = modelForObjectId(registry, id);
  if (entry === undefined) return [];
  const { cover, drawn } = objectModel(registry, id)!;
  return [
    entry.stem,
    ...registry.movements.filter(({ from }) => from === id).map(({ stem }) => stem),
    ...(cover === undefined ? [] : [cover.stem]),
    ...(drawn === undefined ? [] : objectModelStems(registry, drawn.as)),
  ];
}

/** How a placement gets from the object model `from` to `to`, and whether it only takes the movement's light, moving nothing. `undefined` for a change shown at once. */
export function movementBetween(registry: ModelRegistry, from: string, to: string): { movement: ModelMovement; lent: boolean } | undefined {
  const leads = (change: ModelChange): boolean => change.from === from && change.to === to;
  for (const movement of registry.movements) {
    if (leads(movement)) return { movement, lent: false };
    if (movement.lends?.some(leads) === true) return { movement, lent: true };
  }
  return undefined;
}

/** How a placement gets from `from` to `to` by the movement that leads the other way, played back. It lands as it ends. */
function movementBack(registry: ModelRegistry, from: string, to: string): { movement: ModelMovement; lent: false; backward: true } | undefined {
  const movement = registry.movements.find((forth) => forth.from === to && forth.to === from);
  return movement && { movement: { ...movement, start: 0, contacts: [movement.seconds] }, lent: false, backward: true };
}

/** How a bed's curtain gets from `from` to `to`: by the movement that leads there, or else by the one that leads the other way, played back. */
export function curtainMovement(registry: ModelRegistry, from: string, to: string): { movement: ModelMovement; lent: boolean; backward?: true } | undefined {
  return movementBetween(registry, from, to) ?? movementBack(registry, from, to);
}

/**
 * Every entry, character models first, then object models, then movements, then covers, then the gaits with full hands, then
 * hand, ground, wardrobe ground, trophy, and coin models, dropping duplicate stems. A hand, ground, trophy, or coin model expects no clip. A worn
 * piece is no entry: it loads when a dreamer first wears it.
 */
export function allModelEntries(registry: ModelRegistry): ModelEntry[] {
  const entries = [
    ...registry.characterModels.map((rule) => rule.model),
    ...registry.objectModels.map((rule) => rule.model),
    ...registry.movements.map(({ stem }) => ({ stem, expectedClips: [MOVEMENT_CLIP] })),
    ...registry.objectModels.flatMap(({ cover }) => (cover === undefined ? [] : [{ stem: cover.stem, expectedClips: [...COVER_CLIPS] }])),
    ...(registry.carryGaits === undefined ? [] : [registry.carryGaits]),
    ...[
      ...registry.handModels.map((rule) => rule.stem),
      ...registry.groundModels.map((rule) => rule.stem),
      ...registry.wardrobe.map((row) => row.ground),
      ...registry.trophyModels.map((rule) => rule.stem),
      ...(registry.coinModels === undefined ? [] : [registry.coinModels.coin, registry.coinModels.pouch]),
    ].map((stem) => ({ stem, expectedClips: [] })),
  ];
  const seen = new Set<string>();
  const unique: typeof entries = [];
  for (const entry of entries) {
    if (seen.has(entry.stem)) continue;
    seen.add(entry.stem);
    unique.push(entry);
  }
  return unique;
}

/** The clips `expected` names that `actual` lacks. */
export function missingClips(expected: readonly string[], actual: readonly string[]): string[] {
  const present = new Set(actual);
  return expected.filter((clip) => !present.has(clip));
}

function parseSize(raw: unknown, path: string): Size {
  const record = requireRecord(raw, path);
  return {
    width: requirePositiveNumber(record['width'], `${path}.width`),
    depth: requirePositiveNumber(record['depth'], `${path}.depth`),
  };
}

function parseRect(raw: unknown, path: string): Rect {
  const record = requireRecord(raw, path);
  return {
    x: requireNumber(record['x'], `${path}.x`),
    z: requireNumber(record['z'], `${path}.z`),
    ...parseSize(raw, path),
  };
}

/**
 * Overlapping surfaces of one model are rejected: steps cut into a plinth would otherwise resolve
 * to the plinth's height.
 */
function parseWalkSurfaces(raw: unknown, path: string): WalkSurface[] {
  if (raw === undefined) return [];
  const surfaces = requireArray(raw, path).map((element, index) => {
    const surfacePath = `${path}[${index}]`;
    return {
      ...parseRect(element, surfacePath),
      height: requirePositiveNumber(requireRecord(element, surfacePath)['height'], `${surfacePath}.height`),
    };
  });
  surfaces.forEach((surface, index) => {
    const other = surfaces.findIndex((candidate, candidateIndex) => candidateIndex < index && rectsOverlap(candidate, surface));
    if (other !== -1) throw new ModelRegistryError(`${path}[${index}]: overlaps ${path}[${other}]`);
  });
  return surfaces;
}

/** Reads what a model is to a body, with the geometry its `solidity` allows it and no other. */
function parseSolidity(
  record: Record<string, unknown>,
  path: string,
): Pick<ObjectModelRule, 'solidity' | 'colliders' | 'walkSurfaces'> & Partial<Pick<ObjectModelRule, 'levels' | 'mound' | 'yields'>> {
  const solidity = record['solidity'] === undefined ? 'solid' : requireOneOf(record['solidity'], SOLIDITIES, `${path}.solidity`);
  const colliders = parseColliders(record['colliders'], `${path}.colliders`);
  const levels = record['levels'] === undefined ? undefined : parseLevels(record['levels'], `${path}.levels`);
  const walkSurfaces = parseWalkSurfaces(record['walkSurfaces'], `${path}.walkSurfaces`);
  const mound = record['mound'] === undefined ? undefined : parseMound(record['mound'], `${path}.mound`);
  const yields = record['yields'] === undefined ? undefined : requirePositiveNumber(record['yields'], `${path}.yields`);
  if (solidity === 'solid' && colliders.length === 0) throw new ModelRegistryError(`${path}.colliders: a solid model needs at least one`);
  if (solidity !== 'solid' && solidity !== 'ground' && colliders.length > 0) throw new ModelRegistryError(`${path}.colliders: a ${solidity} model has none`);
  if (levels !== undefined && solidity !== 'solid') throw new ModelRegistryError(`${path}.levels: only a solid model has them`);
  const carries = walkSurfaces.length > 0 || mound !== undefined;
  if (solidity === 'ground' && !carries) throw new ModelRegistryError(`${path}.solidity: a ground model has walk surfaces or a mound`);
  if (solidity !== 'ground' && carries) throw new ModelRegistryError(`${path}.solidity: a model with walk surfaces or a mound is ground`);
  if (mound !== undefined && walkSurfaces.length > 0) throw new ModelRegistryError(`${path}.mound: stands beside walk surfaces`);
  if (yields !== undefined && solidity !== 'soft') throw new ModelRegistryError(`${path}.yields: only a soft model leans from a body`);
  if (yields !== undefined && yields > 1) throw new ModelRegistryError(`${path}.yields: must be at most 1`);
  return {
    solidity,
    colliders,
    ...(levels === undefined ? {} : { levels }),
    walkSurfaces,
    ...(mound === undefined ? {} : { mound }),
    ...(yields === undefined ? {} : { yields }),
  };
}

function parseLevels(raw: unknown, path: string): ColliderLevel[] {
  const levels = requireArray(raw, path).map((element, index) => {
    const levelPath = `${path}[${index}]`;
    const level = requireRecord(element, levelPath);
    return { elevation: requireNumber(level['elevation'], `${levelPath}.elevation`), colliders: parseColliders(level['colliders'], `${levelPath}.colliders`) };
  });
  const elevations = [0, ...levels.map(({ elevation }) => elevation)];
  const twice = elevations.findIndex((elevation, index) => elevations.indexOf(elevation) !== index);
  if (twice !== -1) throw new ModelRegistryError(`${path}[${twice - 1}].elevation: ${elevations[twice]!} is said already, 0 by the model's own colliders`);
  return levels;
}

/** The most corners an outline has, which draws a circle of 1 m across to within 2 cm. */
const MAX_OUTLINE_CORNERS = 12;

function parseColliders(raw: unknown, path: string): Outline[] {
  if (raw === undefined) return [];
  return requireArray(raw, path).map((element, index) => {
    const outlinePath = `${path}[${index}]`;
    return { corners: parseCorners(requireRecord(element, outlinePath)['corners'], `${outlinePath}.corners`) };
  });
}

/** Reads an outline's corners: convex, so it turns left at every one of them, seen from above with north up, and goes round once. */
function parseCorners(raw: unknown, path: string): Corner[] {
  const corners = requireArray(raw, path).map((corner, index): Corner => {
    const values = requireArray(corner, `${path}[${index}]`);
    if (values.length !== 2) throw new ModelRegistryError(`${path}[${index}]: expected [x, z]`);
    return [requireNumber(values[0], `${path}[${index}][0]`), requireNumber(values[1], `${path}[${index}][1]`)];
  });
  if (corners.length < 3 || corners.length > MAX_OUTLINE_CORNERS)
    throw new ModelRegistryError(`${path}: expected from 3 to ${MAX_OUTLINE_CORNERS} corners, got ${corners.length}`);
  const at = (index: number): Corner => corners[index % corners.length]!;
  const turns = corners.map((_, index) => leftOf(at(index + corners.length - 1), at(index), at(index + 1)));
  if (turns.every((turn) => turn < 0)) throw new ModelRegistryError(`${path}: must run counterclockwise, seen from above with north up`);
  const straight = turns.findIndex((turn) => turn <= 0);
  if (straight !== -1) throw new ModelRegistryError(`${path}[${straight}]: must turn left there, as every corner of a convex outline does`);
  const outside = corners.findIndex((_, side) => corners.some((corner) => leftOf(at(side), at(side + 1), corner) < 0));
  if (outside !== -1) throw new ModelRegistryError(`${path}: must go round once, without crossing itself`);
  return corners;
}

/** How far to the left of the line from `a` to `b` the corner lies, seen from above with north up, times the length of the line. */
function leftOf(a: Corner, b: Corner, corner: Corner): number {
  return (corner[0] - b[0]) * (b[1] - a[1]) - (corner[1] - b[1]) * (b[0] - a[0]);
}

/**
 * Reads a model's `mound`. A mound is no staircase, so it stands alone, its rim lies on the floor, and no two
 * corners side by side stand further apart in height than a body steps.
 */
function parseMound(raw: unknown, path: string): Mound {
  const record = requireRecord(raw, path);
  const rows = requireArray(record['rows'], `${path}.rows`).map((row, index) => {
    const heights = requireArray(row, `${path}.rows[${index}]`).map((height, column) => requireNumber(height, `${path}.rows[${index}][${column}]`));
    if (heights.some((height) => !Number.isInteger(height) || height < 0)) throw new ModelRegistryError(`${path}.rows[${index}]: must hold whole centimeters`);
    return heights;
  });
  const columns = rows[0]?.length ?? 0;
  if (rows.length < 3 || columns < 3 || rows.some((row) => row.length !== columns))
    throw new ModelRegistryError(`${path}.rows: must be a grid of at least 3 by 3`);
  rows.forEach((row, z) =>
    row.forEach((height, x) => {
      const rim = z === 0 || x === 0 || z === rows.length - 1 || x === columns - 1;
      if (rim && height !== 0) throw new ModelRegistryError(`${path}.rows[${z}]: its rim must lie on the floor`);
      const highest = SOMNIO_CONSTANTS.maxStepHeight * 100;
      if ([row[x + 1], rows[z + 1]?.[x]].some((next) => next !== undefined && Math.abs(next - height) > highest))
        throw new ModelRegistryError(`${path}.rows[${z}]: rises more than ${highest} cm from one corner to the next`);
    }),
  );
  return {
    x: requireNumber(record['x'], `${path}.x`),
    z: requireNumber(record['z'], `${path}.z`),
    cell: requirePositiveNumber(record['cell'], `${path}.cell`),
    rows,
  };
}

/** A table of static models by known id. Absent, nothing shows there. */
function parseStemRules<Id extends string>(raw: unknown, path: string, isKnown: (id: string) => id is Id, noun: string): { id: Id; stem: string }[] {
  if (raw === undefined) return [];
  const rules = requireArray(raw, path).map((element, index) => {
    const rulePath = `${path}[${index}]`;
    const record = requireRecord(element, rulePath);
    const id = requireNonEmptyString(record['id'], `${rulePath}.id`);
    if (!isKnown(id)) throw new ModelRegistryError(`${rulePath}.id: no ${noun} "${id}"`);
    return { id, stem: requireNonEmptyString(record['stem'], `${rulePath}.stem`) };
  });
  requireUniqueIds(
    rules.map((rule) => rule.id),
    path,
  );
  return rules;
}

function parseCoinModels(raw: unknown, path: string): CoinModels {
  const record = requireRecord(raw, path);
  return { coin: requireNonEmptyString(record['coin'], `${path}.coin`), pouch: requireNonEmptyString(record['pouch'], `${path}.pouch`) };
}

function parseHandModels(raw: unknown): HandModelRule[] {
  const rules = parseStemRules(raw, 'registry.handModels', isBaseItemId, 'item');
  return rules.map((rule, index) => ({
    ...rule,
    carry: requireOneOf((raw as { carry?: unknown }[])[index]!.carry, CARRIES, `registry.handModels[${index}].carry`),
  }));
}

function parsePeoples(raw: unknown, characterModels: readonly CharacterModelRule[]): PeopleRule[] {
  const peoples = requireArray(raw, 'registry.peoples').map((element, index) => {
    const path = `registry.peoples[${index}]`;
    const record = requireRecord(element, path);
    const people = requireNonEmptyString(record['people'], `${path}.people`);
    if (!isPeople(people)) throw new ModelRegistryError(`${path}.people: no people "${people}"`);
    const model = requireNonEmptyString(record['model'], `${path}.model`);
    if (!characterModels.some((rule) => rule.id === model)) throw new ModelRegistryError(`${path}.model: no character model "${model}"`);
    return { people, model, scale: parseScale(record['scale'], `${path}.scale`) };
  });
  requireUniqueIds(
    peoples.map((rule) => rule.people),
    'registry.peoples',
  );
  const missing = PEOPLES.find((people) => !peoples.some((rule) => rule.people === people));
  if (missing !== undefined) throw new ModelRegistryError(`registry.peoples: no body for "${missing}"`);
  return peoples;
}

function parseScale(raw: unknown, path: string): [number, number, number] {
  const axes = requireArray(raw, path);
  if (axes.length !== 3) throw new ModelRegistryError(`${path}: expected three axes`);
  return [requirePositiveNumber(axes[0], `${path}[0]`), requirePositiveNumber(axes[1], `${path}[1]`), requirePositiveNumber(axes[2], `${path}[2]`)];
}

const WARDROBE_BASES = (Object.keys(BASE_ITEMS) as BaseItemId[]).filter(isWardrobeBase);

/**
 * The wardrobe: none when absent or empty, else a neutral row for every armor and jewelry base at
 * every tier and a row for every base in each role's line at each of `SET_TIERS`, each piece resolving
 * for every people in every slot its base fits, and each base's neutral tier-1 drop its ground model,
 * the stem the asset pipeline's gates read it by.
 */
function parseWardrobe(raw: unknown, groundModels: readonly ItemModelRule[]): WardrobeRow[] {
  if (raw === undefined) return [];
  const rows = requireArray(raw, 'registry.wardrobe').map((element, index) => parseWardrobeRow(element, `registry.wardrobe[${index}]`));
  if (rows.length === 0) return rows;
  for (const base of WARDROBE_BASES) {
    for (const tier of TIERS) requireOneWardrobeRow(rows, base, tier, undefined);
    for (const tier of SET_TIERS) {
      for (const role of ROLES) requireOneWardrobeRow(rows, base, tier, role);
    }
    const ground = rows.find((row) => row.base === base && row.tier === 1 && row.line === undefined)!.ground;
    const alias = groundModels.find((rule) => rule.id === base)?.stem;
    if (alias !== ground) throw new ModelRegistryError(`registry.groundModels: ${base} must lie as its tier-1 wardrobe row, "${ground}"`);
  }
  return rows;
}

function requireOneWardrobeRow(rows: readonly WardrobeRow[], base: BaseItemId, tier: Tier, line: Role | undefined): void {
  const count = rows.filter((row) => row.base === base && row.tier === tier && row.line === line).length;
  const design = line === undefined ? base : `${line} ${base}`;
  if (count === 0) throw new ModelRegistryError(`registry.wardrobe: no row for ${design} at tier ${tier}`);
  if (count > 1) throw new ModelRegistryError(`registry.wardrobe: duplicate row for ${design} at tier ${tier}`);
}

function parseWardrobeRow(raw: unknown, path: string): WardrobeRow {
  const record = requireRecord(raw, path);
  const base = requireNonEmptyString(record['base'], `${path}.base`);
  if (!isBaseItemId(base) || !isWardrobeBase(base)) throw new ModelRegistryError(`${path}.base: no armor or jewelry "${base}"`);
  const tier = requireNumber(record['tier'], `${path}.tier`);
  if (!isTier(tier)) throw new ModelRegistryError(`${path}.tier: expected a tier from 1 to 5`);
  const line = record['line'] === undefined ? undefined : requireNonEmptyString(record['line'], `${path}.line`);
  if (line !== undefined && !isRole(line)) throw new ModelRegistryError(`${path}.line: no role "${line}"`);
  if (line !== undefined && !isSetTier(tier)) throw new ModelRegistryError(`${path}.line: no set piece is made at tier ${tier}`);
  const covers = parseCovers(record['covers'], `${path}.covers`);
  const wear = parseWornStems(record['wear'], `${path}.wear`);
  const wornPerWrist = wear.wrists !== undefined;
  if (BASE_ITEMS[base].slot === 'bracelet') {
    if (!wornPerWrist || wear.default !== undefined || wear.peoples !== undefined) {
      throw new ModelRegistryError(`${path}.wear: a bracelet is worn as a piece for each wrist alone`);
    }
  } else if (wornPerWrist) {
    throw new ModelRegistryError(`${path}.wear: only a bracelet is worn per wrist`);
  }
  const row: WardrobeRow = {
    base,
    tier,
    ...(line === undefined ? {} : { line }),
    ground: requireNonEmptyString(record['ground'], `${path}.ground`),
    covers,
    ...(record['hairFit'] === undefined ? {} : { hairFit: requireNonEmptyString(record['hairFit'], `${path}.hairFit`) }),
    wear,
  };
  for (const slot of slotsFor(base)) {
    for (const people of PEOPLES) {
      if (wornStem(row, people, slot) === undefined) throw new ModelRegistryError(`${path}.wear: no piece for ${people} in ${slot}`);
    }
  }
  return row;
}

/** The NPC-only pieces: none when absent, else each of a unique id, worn in one slot, and resolving for every people. */
function parseNPCWear(raw: unknown): NPCWearRow[] {
  if (raw === undefined) return [];
  const rows = requireArray(raw, 'registry.npcWear').map((element, index): NPCWearRow => {
    const path = `registry.npcWear[${index}]`;
    const record = requireRecord(element, path);
    const slot = requireOneOf(record['slot'], EQUIP_SLOTS, `${path}.slot`);
    const wear = parseWornStems(record['wear'], `${path}.wear`);
    if (wear.wrists !== undefined) throw new ModelRegistryError(`${path}.wear: only a bracelet is worn per wrist`);
    const row: NPCWearRow = {
      id: requireNonEmptyString(record['id'], `${path}.id`),
      slot,
      covers: parseCovers(record['covers'], `${path}.covers`),
      ...(record['hairFit'] === undefined ? {} : { hairFit: requireNonEmptyString(record['hairFit'], `${path}.hairFit`) }),
      wear,
    };
    if (isHand(slot) && (row.covers.length > 0 || row.hairFit !== undefined)) {
      throw new ModelRegistryError(`${path}: a tool in a hand is held there, so it covers nothing and tucks no hair`);
    }
    for (const people of PEOPLES) {
      if (npcWearStem(row, people) === undefined) throw new ModelRegistryError(`${path}.wear: no piece for ${people}`);
    }
    return row;
  });
  requireUniqueIds(
    rows.map((row) => row.id),
    'registry.npcWear',
  );
  return rows;
}

function parseCovers(raw: unknown, path: string): BodyRegion[] {
  return requireArray(raw, path).map((region, index) => {
    if (!BODY_REGIONS.includes(region as BodyRegion)) throw new ModelRegistryError(`${path}[${index}]: no body region "${String(region)}"`);
    return region as BodyRegion;
  });
}

function parseWornStems(raw: unknown, path: string): WornStems {
  const record = requireRecord(raw, path);
  const wear: WornStems = {};
  if (record['default'] !== undefined) wear.default = requireNonEmptyString(record['default'], `${path}.default`);
  if (record['peoples'] !== undefined) {
    const fits = requireRecord(record['peoples'], `${path}.peoples`);
    wear.peoples = {};
    for (const [people, stem] of Object.entries(fits)) {
      if (!isPeople(people)) throw new ModelRegistryError(`${path}.peoples: no people "${people}"`);
      wear.peoples[people] = requireNonEmptyString(stem, `${path}.peoples.${people}`);
    }
  }
  if (record['wrists'] !== undefined) {
    const wrists = requireRecord(record['wrists'], `${path}.wrists`);
    wear.wrists = {
      bracelet1: requireNonEmptyString(wrists['bracelet1'], `${path}.wrists.bracelet1`),
      bracelet2: requireNonEmptyString(wrists['bracelet2'], `${path}.wrists.bracelet2`),
    };
  }
  return wear;
}

function parseDoorAnchors(raw: unknown, path: string): DoorAnchor[] {
  if (raw === undefined) return [];
  const doors = requireArray(raw, path).map((element, index) => {
    const doorPath = `${path}[${index}]`;
    const record = requireRecord(element, doorPath);
    return {
      id: requireNonEmptyString(record['id'], `${doorPath}.id`),
      x: requireNumber(record['x'], `${doorPath}.x`),
      z: requireNumber(record['z'], `${doorPath}.z`),
      facing: requireCardinal(record['facing'], `${doorPath}.facing`),
      width: requirePositiveNumber(record['width'], `${doorPath}.width`),
    };
  });
  requireUniqueIds(
    doors.map((door) => door.id),
    path,
  );
  return doors;
}

/**
 * Two places must share a facing and their open sides, and stand apart across the facing, so each has an end of the model of its own to stand at.
 * More than two run round something, a well or a tree, in order: each looks its own way outward and is come to from in front.
 */
function parseSeatAnchors(raw: unknown, path: string, footprint: Size): SeatAnchor[] {
  const elements = requireArray(raw, path);
  if (elements.length === 0 || elements.length > SOMNIO_PROTOCOL_CONSTANTS.maxSeatPlaces) {
    throw new ModelRegistryError(`${path}: expected from 1 to ${SOMNIO_PROTOCOL_CONSTANTS.maxSeatPlaces} places`);
  }
  const ring = elements.length > 2;
  const bounds = centeredRect(footprint);
  const seats = elements.map((element, index) => {
    const seatPath = `${path}[${index}]`;
    const record = requireRecord(element, seatPath);
    const seat = {
      x: requireNumber(record['x'], `${seatPath}.x`),
      z: requireNumber(record['z'], `${seatPath}.z`),
      y: requireNumber(record['y'], `${seatPath}.y`),
      facing: ring ? requireHeading(record['facing'], `${seatPath}.facing`) : requireCardinal(record['facing'], `${seatPath}.facing`),
      open: parseSeatSides(record['open'], `${seatPath}.open`),
      turns: record['turns'] === undefined ? [] : parseSeatTurns(record['turns'], `${seatPath}.turns`),
    };
    if (seat.y < 0) throw new ModelRegistryError(`${seatPath}.y: expected a number not below the ground`);
    if (!rectContains(bounds, seat)) throw new ModelRegistryError(`${seatPath}: expected a point inside the footprint`);
    return seat;
  });
  if (ring) {
    seats.forEach((seat, index) => {
      if (seat.open.length !== 1 || seat.open[0] !== 'front')
        throw new ModelRegistryError(`${path}[${index}].open: expected the front alone on a seat of more than two places`);
      if (seat.turns.length > 0) throw new ModelRegistryError(`${path}[${index}].turns: expected no turn on a seat of more than two places`);
      const outward = headingVector(heading(seat.facing));
      if (seat.x * outward.x + seat.z * outward.z <= 0) throw new ModelRegistryError(`${path}[${index}].facing: expected a way outward`);
    });
    return seats;
  }
  const [first, second] = seats;
  if (first !== undefined && second !== undefined) {
    if (second.facing !== first.facing) throw new ModelRegistryError(`${path}[1].facing: expected the facing of ${path}[0]`);
    if (second.open.length !== first.open.length || second.open.some((side) => !first.open.includes(side))) {
      throw new ModelRegistryError(`${path}[1].open: expected the open sides of ${path}[0]`);
    }
    const across = first.facing % 180 === 0 ? 'x' : 'z';
    if (second[across] === first[across]) throw new ModelRegistryError(`${path}[1]: expected beside ${path}[0], across its facing`);
    seats.forEach((seat, index) => {
      const other = seats[1 - index]!;
      const inward = seat.turns.find((quarters) => {
        const toward = cardinalStep(seat.facing + quarters * 90);
        return toward.x * (other.x - seat.x) + toward.z * (other.z - seat.z) > 0;
      });
      if (inward !== undefined) throw new ModelRegistryError(`${path}[${index}].turns: expected no turn toward the other place, got ${inward}`);
    });
  }
  return seats;
}

/** Each quarter turn from 1 to 3, at most once. */
function parseSeatTurns(raw: unknown, path: string): number[] {
  const turns = requireArray(raw, path).map((value, index) => {
    const quarters = requireNumber(value, `${path}[${index}]`);
    if (![1, 2, 3].includes(quarters)) throw new ModelRegistryError(`${path}[${index}]: expected 1, 2, or 3`);
    return quarters;
  });
  if (new Set(turns).size !== turns.length) throw new ModelRegistryError(`${path}: expected each turn at most once`);
  return turns;
}

/** At least one side, each at most once. */
function parseSeatSides(raw: unknown, path: string): SeatSide[] {
  const sides = requireArray(raw, path).map((side, index) => requireOneOf(side, SEAT_SIDES, `${path}[${index}]`));
  if (sides.length === 0) throw new ModelRegistryError(`${path}: expected at least one side`);
  if (new Set(sides).size !== sides.length) throw new ModelRegistryError(`${path}: expected each side at most once`);
  return sides;
}

function parsePropLight(raw: unknown, path: string): PropLight {
  const record = requireRecord(raw, path);
  const kind = requireOneOf(record['kind'], LIGHT_KINDS, `${path}.kind`);
  const y = requireNumber(record['y'], `${path}.y`);
  if (y < 0) throw new ModelRegistryError(`${path}.y: expected a number not below the ground`);
  const point = { x: requireNumber(record['x'], `${path}.x`), y, z: requireNumber(record['z'], `${path}.z`) };
  if (kind !== 'daylight') return { ...point, kind };
  const color = requireNonEmptyString(record['color'], `${path}.color`);
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new ModelRegistryError(`${path}.color: expected a color as #rrggbb`);
  const night = requireNumber(record['night'], `${path}.night`);
  if (night < 0 || night > 1) throw new ModelRegistryError(`${path}.night: expected a share from 0 to 1`);
  return {
    ...point,
    kind,
    color,
    intensity: requirePositiveNumber(record['intensity'], `${path}.intensity`),
    distance: requirePositiveNumber(record['distance'], `${path}.distance`),
    night,
  };
}

/** Whether the model shows its daylight itself, which it needs one for. */
function requireByDay(record: Record<string, unknown>, path: string): boolean {
  if (!requireMark(record['byDay'], `${path}.byDay`)) return false;
  const light = record['light'];
  if (light === undefined || requireRecord(light, `${path}.light`)['kind'] !== 'daylight') {
    throw new ModelRegistryError(`${path}.byDay: the model carries no daylight to go by`);
  }
  return true;
}

function parseCover(raw: unknown, path: string, characterModels: readonly CharacterModelRule[]): ModelCover {
  const record = requireRecord(raw, path);
  return { sleeper: requireSleeper(record, path, characterModels), stem: requireNonEmptyString(record['stem'], `${path}.stem`) };
}

function parseDrawn(raw: unknown, path: string, characterModels: readonly CharacterModelRule[]): ModelDrawn {
  const record = requireRecord(raw, path);
  return { sleeper: requireSleeper(record, path, characterModels), as: requireNonEmptyString(record['as'], `${path}.as`) };
}

/** The character model a bed's things go by, which lies down and stands up again. */
function requireSleeper(record: Record<string, unknown>, path: string, characterModels: readonly CharacterModelRule[]): string {
  const sleeper = requireNonEmptyString(record['sleeper'], `${path}.sleeper`);
  const model = characterModels.find(({ id }) => id === sleeper)?.model;
  if (model === undefined) throw new ModelRegistryError(`${path}.sleeper: unknown character model "${sleeper}"`);
  const missing = missingClips(COVER_CLIPS, model.expectedClips);
  if (missing.length > 0) throw new ModelRegistryError(`${path}.sleeper: expected "${sleeper}" to carry ${missing.join(', ')}`);
  return sleeper;
}

/** The movements: none when absent, else no two that lead from the same model to the same other, the changes they lend to included. */
function parseMovements(raw: unknown, objectModels: readonly ObjectModelRule[]): ModelMovement[] {
  if (raw === undefined) return [];
  const burns = (id: string): boolean => isFlame(objectModels.find((rule) => rule.id === id)?.light);
  const movements = requireArray(raw, 'registry.movements').map((element, index): ModelMovement => {
    const path = `registry.movements[${index}]`;
    const record = requireRecord(element, path);
    const change = parseChange(record, path, objectModels);
    const start = requireNumber(record['start'], `${path}.start`);
    if (start < 0) throw new ModelRegistryError(`${path}.start: expected no moment before the beginning`);
    const seconds = requirePositiveNumber(record['seconds'], `${path}.seconds`);
    const contacts = requireArray(record['contacts'], `${path}.contacts`).map((at, contact) => requireNumber(at, `${path}.contacts[${contact}]`));
    if (contacts.length === 0) throw new ModelRegistryError(`${path}.contacts: expected a contact`);
    if (contacts.some((at, contact) => at < (contacts[contact - 1] ?? start) || at > start + seconds)) {
      throw new ModelRegistryError(`${path}.contacts: expected them in order, within the movement`);
    }
    const lends = record['lends'] === undefined ? undefined : requireArray(record['lends'], `${path}.lends`);
    const light = record['light'] === undefined ? undefined : parseMovementLight(record['light'], `${path}.light`, seconds);
    const changes = [change, ...(lends ?? []).map((lent, at) => parseChange(lent, `${path}.lends[${at}]`, objectModels))];
    for (const { from, to } of changes) {
      const [first, last] = [light?.[0]![1] ?? 0, light?.at(-1)![1] ?? 0];
      if (burns(from) !== burns(to) ? first !== Number(burns(from)) || last !== Number(burns(to)) : light !== undefined) {
        throw new ModelRegistryError(`${path}.light: expected it to go from how "${from}" burns to how "${to}" does`);
      }
    }
    return {
      stem: requireNonEmptyString(record['stem'], `${path}.stem`),
      ...change,
      start,
      seconds,
      contacts,
      ...(record['turn'] === undefined ? {} : { turn: requireOneOf(record['turn'], MOVEMENT_TURNS, `${path}.turn`) }),
      ...(record['trail'] === undefined ? {} : { trail: parseTrail(record['trail'], `${path}.trail`) }),
      ...(light === undefined ? {} : { light }),
      ...(lends === undefined ? {} : { lends: changes.slice(1) }),
    };
  });
  requireUniqueIds(
    movements.map(({ stem }) => stem),
    'registry.movements',
  );
  requireUniqueIds(
    movements.flatMap((movement) => [movement, ...(movement.lends ?? [])]).map(({ from, to }) => `${from} to ${to}`),
    'registry.movements',
  );
  return movements;
}

function parseChange(raw: unknown, path: string, objectModels: readonly ObjectModelRule[]): ModelChange {
  const record = requireRecord(raw, path);
  const [from, to] = ['from', 'to'].map((end) => {
    const id = requireNonEmptyString(record[end], `${path}.${end}`);
    if (!objectModels.some((rule) => rule.id === id)) throw new ModelRegistryError(`${path}.${end}: no object model "${id}"`);
    return id;
  }) as [string, string];
  if (from === to) throw new ModelRegistryError(`${path}.to: expected another model than it leads from`);
  return { from, to };
}

function parseTrail(raw: unknown, path: string): NonNullable<ModelMovement['trail']> {
  const record = requireRecord(raw, path);
  const steps = requirePositiveNumber(record['steps'], `${path}.steps`);
  if (!Number.isInteger(steps)) throw new ModelRegistryError(`${path}.steps: expected a whole number`);
  return { steps, bearing: requireNumber(record['bearing'], `${path}.bearing`), share: requirePositiveNumber(record['share'], `${path}.share`) };
}

/** Levels not below 0, each at a later second than the one before, from the movement's start to its end. */
function parseMovementLight(raw: unknown, path: string, seconds: number): NonNullable<ModelMovement['light']> {
  const light = requireArray(raw, path).map((element, index) => {
    const [at, level] = requireArray(element, `${path}[${index}]`);
    return [requireNumber(at, `${path}[${index}][0]`), requireNumber(level, `${path}[${index}][1]`)] as const;
  });
  if (light[0]?.[0] !== 0 || light.at(-1)![0] !== seconds) throw new ModelRegistryError(`${path}: expected it from the movement's start to its end`);
  if (light.some(([at, level], index) => level < 0 || (index > 0 && at <= light[index - 1]![0]))) {
    throw new ModelRegistryError(`${path}: expected levels not below 0, each later than the one before`);
  }
  return light;
}

function parseIdleGesture(raw: unknown, path: string, model: ModelEntry): IdleGesture {
  const record = requireRecord(raw, path);
  if (!model.expectedClips.includes('Idle')) throw new ModelRegistryError(`${path}: the model expects no Idle to carry a gesture`);
  const from = requireNumber(record['from'], `${path}.from`);
  const to = requireNumber(record['to'], `${path}.to`);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) {
    throw new ModelRegistryError(`${path}: expected two whole frames, from before to`);
  }
  return { from, to };
}

function parseModelEntry(raw: unknown, path: string, requireClips: boolean): ModelEntry {
  const record = requireRecord(raw, path);
  const stem = requireNonEmptyString(record['stem'], `${path}.stem`);
  const expectedClips = requireArray(record['expectedClips'], `${path}.expectedClips`).map((clip, index) =>
    requireNonEmptyString(clip, `${path}.expectedClips[${index}]`),
  );
  if (requireClips && expectedClips.length === 0) {
    throw new ModelRegistryError(`${path}.expectedClips: a character model must expect a clip`);
  }
  return { stem, expectedClips };
}

export class ModelRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelRegistryError';
  }
}

const { requireRecord, requireArray, requireNonEmptyString, requireUniqueIds, requireOneOf, requireMark } = registryReaders(ModelRegistryError);

function requireNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ModelRegistryError(`${path}: expected a number`);
  }
  return value;
}

function requirePositiveNumber(value: unknown, path: string): number {
  const number = requireNumber(value, path);
  if (number <= 0) throw new ModelRegistryError(`${path}: expected a positive number`);
  return number;
}

function requireHeading(value: unknown, path: string): number {
  const facing = requireNumber(value, path);
  if (facing < 0 || facing >= 360) throw new ModelRegistryError(`${path}: expected a heading from 0 to below 360`);
  return facing;
}

function requireCardinal(value: unknown, path: string): number {
  const facing = requireNumber(value, path);
  if (![0, 90, 180, 270].includes(facing)) throw new ModelRegistryError(`${path}: expected 0, 90, 180, or 270`);
  return facing;
}

/**
 * The committed registry.
 *
 * Degrades to `PLACEHOLDER_REGISTRY` on a corrupt file rather than throwing: an unresolvable model
 * renders a placeholder, which is a visible but playable degradation, whereas a throw here would
 * take down the whole client over one bad id.
 */
export function bundledModelRegistry(): ModelRegistry {
  try {
    return parseModelRegistry(registryJSON);
  } catch (error) {
    console.error('model registry is unreadable; falling back to placeholders', error);
    return PLACEHOLDER_REGISTRY;
  }
}
