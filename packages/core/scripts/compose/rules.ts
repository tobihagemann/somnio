import type { Point, Rect } from '../../src/geometry.ts';

/**
 * How each outdoor land is composed: its roads, the open ground it keeps, what it keeps clear
 * for the splash reel, and the models its clusters and loose props are drawn from. Every point is
 * in the outdoor space's coordinates, so a road is one line across the lands it crosses.
 */

export interface Road {
  id: string;
  materialId: string;
  /** Half the road's width. */
  radius: number;
  opacity: number;
  points: Point[];
}

export interface Circle extends Point {
  radius: number;
}

/** A line the generator keeps every placement's crown off, or in a wood its body, for `radius` either side. It is a route widened by `CORRIDOR`, or a line a splash figure walks. */
export interface KeepOut {
  points: Point[];
  radius: number;
}

/**
 * Pieces set end to end along a line, each turned along it: a hedge, a wall, a thicket. A piece that
 * would stand on ground kept clear, or in what was placed by hand, is left out, so a row opens where a
 * road passes through it.
 */
interface Row {
  /** Along them a piece's own +x points. */
  points: Point[];
  /** Drawn for each piece, never the same twice running where there is a choice. */
  models: string[];
  /** The share of each piece's length the next one overlaps. */
  overlap: number;
  /**
   * How many such lines stand side by side, each to the left of the one before as the line runs. Every other
   * one starts half a piece back, so its pieces close the joints of its neighbors.
   */
  lines?: number;
  /** How far apart they stand. */
  apart?: number;
  /** How far a piece may stand off the line, in meters, and how far it may be turned off it, in degrees. */
  stray?: { across: number; turn: number };
}

/** Ground filled with straight lines of pieces, every other line half a step on: standing wheat, hay as it was mown. Pieces keep off ground kept clear as a `Row`'s do. */
interface Plot {
  /** The corners of the ground the pieces' middles stand on. */
  outline: Point[];
  models: string[];
  /** Which way the lines run, as a placement's yaw. */
  yaw: number;
  /** From one piece of a line to the next, and from one line to the next. */
  step: number;
  apart: number;
  stray?: { across: number; turn: number };
}

interface LandBase {
  sector: string;
  seed: number;
  /**
   * The lands near it that were built after it. It is dressed as though they were not there, nor any trail that
   * crosses only them, so a new land beside it moves nothing of what was dressed before.
   */
  laterLands?: string[];
  /** Ground that stays open: no cluster and no loose prop. */
  clearings: Circle[];
  /** Worn patches of its earth on the ground. */
  worn: Circle[];
  /** The floor its worn patches and door paths are painted with, `DOOR_PATH`'s where unset. A road names its own. */
  earth?: string;
  /** Its hedges, walls, and thickets, and its ground set with lines of one thing. They are placed before the rest of its dressing. */
  rows?: Row[];
  plots?: Plot[];
}

interface TreedLand extends LandBase {
  /** Loose bushes and rocks per dressed 8 x 8 m window. In a wood they gather at the trees' feet, and are drawn per window of the whole sector. */
  propsPerWindow: number;
  trees: string[];
  bushes: string[];
  rocks: string[];
}

/** A land with clusters of trees strewn over it by chance. */
export interface ClusteredLand extends TreedLand {
  wood?: undefined;
  sown?: undefined;
  /** Clusters per dressed 8 x 8 m window, and how many trees each holds. */
  clustersPerWindow: number;
  clusterTrees: [min: number, max: number];
  clusterRadius: number;
}

/**
 * A land of trees grouped round floor that stays open, so they hide next to none of it from the camera.
 *
 * Its seed is found by trying seeds until the layout holds up, so it must be found again after a change
 * to anything a wood is composed from. `docs/sector-format.md` says how, and `compose-woods.test.ts`
 * holds the committed layouts to it.
 */
export interface WoodLand extends TreedLand {
  sown?: undefined;
  wood: {
    /** How many trees it keeps, in how many groups, and how far from its group's middle a tree may stand. */
    trees: number;
    groups: number;
    reach: number;
    /** Whether lighter grass marks its open floor, for a wood whose own floor grows turf. */
    glades: boolean;
    /** The ground it is planted on, short of a border set by hand; the whole land where unset. */
    within?: Rect;
  };
}

/** One kind of growth a sown land is strewn with. */
export interface Growth {
  models: string[];
  /** How many there are to 64 m² of the ground this growth may stand on, as far as `spacing` leaves room. */
  perWindow: number;
  /** How far apart two of them stand at the least. */
  spacing: number;
  /** How far off the ways its whole footprint stands. Below 0 it may reach that far into one. */
  offWay: number;
  /** How far from the nearest way it grows at the most; everywhere past `offWay` where unset. */
  within?: number;
  /** The models it grows at the foot of, no further than `reach` from one's footprint; anywhere where unset. */
  beside?: { models: string[]; reach: number };
  /** It grows in drifts about `meters` across that cover this share of its ground; evenly where unset. */
  drifts?: { meters: number; share: number };
  /** It is trees, each with a row in `TREE_SHAPES`, and none stands where it would hide the land's ways from the camera, as in a wood. */
  trees?: true;
}

/**
 * A land of low growth, a meadow or a field, with few trees or none. Its ways are every road and path
 * with its corridor, every spawn area, every clearing, doorway, and NPC. Each growth in turn is strewn over
 * what they leave, clear of everything that stands there. Only one whose `offWay` is below 0 reaches into a
 * way.
 */
export interface SownLand extends LandBase {
  wood?: undefined;
  sown: Growth[];
}

export type LandRules = ClusteredLand | WoodLand | SownLand;

/** The camera's bearing and pitch, as `ORTHO_RIG` in `packages/web/src/scene/cameraRig.ts` has them, so the composer knows what a tree hides. */
export const CAMERA = { yawDegrees: 35, pitchDegrees: 45 } as const;

/**
 * What a tree hides, in meters off its model: how high it stands, how far its crown reaches from the
 * middle of its trunk, and how high up the crown starts, where it first reaches past 0.4 m. The crown
 * of a tree with no branch that long never starts.
 */
export interface TreeShape {
  height: number;
  crownRadius: number;
  crownStart: number;
}

/** Every tree a wood or a meadow is planted with. */
export const TREE_SHAPES: Readonly<Record<string, TreeShape>> = {
  'autumn-pine-orange-large': { height: 3.25, crownRadius: 1.05, crownStart: 0.75 },
  'autumn-pine-orange-medium': { height: 2.55, crownRadius: 0.8, crownStart: 0.6 },
  'autumn-pine-yellow-large': { height: 3.25, crownRadius: 1.05, crownStart: 0.75 },
  'autumn-pine-yellow-medium': { height: 2.55, crownRadius: 0.8, crownStart: 0.6 },
  'bloom-tree-a': { height: 2.6, crownRadius: 1.5, crownStart: 0 },
  'bloom-tree-b': { height: 2.15, crownRadius: 1.65, crownStart: 0 },
  'bloom-tree-c': { height: 3.25, crownRadius: 1.65, crownStart: 0 },
  'bloom-tree-d': { height: 2.6, crownRadius: 1.15, crownStart: 0.8 },
  'liana-tree-a': { height: 3.9, crownRadius: 1.9, crownStart: 0 },
  'liana-tree-b': { height: 4.5, crownRadius: 2, crownStart: 0 },
  'liana-tree-c': { height: 5.05, crownRadius: 1.95, crownStart: 0 },
  'pine-tree': { height: 3, crownRadius: 0.65, crownStart: 0.8 },
  'tree-1-c': { height: 3.4, crownRadius: 1.55, crownStart: 0 },
  'tree-2-b': { height: 2.65, crownRadius: 0.9, crownStart: 1.25 },
  'tree-2-c': { height: 3, crownRadius: 1.1, crownStart: 1.5 },
  'tree-5-a': { height: 1.8, crownRadius: 0.55, crownStart: 0.55 },
  'tree-6-a': { height: 2.05, crownRadius: 0.55, crownStart: 0.85 },
  'tree-7-a': { height: 2.25, crownRadius: 0.75, crownStart: 0.75 },
  'tree-bare-1-a': { height: 1.25, crownRadius: 0.35, crownStart: Infinity },
  'tree-bare-1-b': { height: 1.45, crownRadius: 0.55, crownStart: 0.05 },
  'wood-apple-a': { height: 3.35, crownRadius: 2.1, crownStart: 0 },
  'wood-apple-b': { height: 2.75, crownRadius: 1.8, crownStart: 0 },
  'wood-apple-c': { height: 3.8, crownRadius: 2.4, crownStart: 0 },
  'wood-cherry-a': { height: 3.7, crownRadius: 2.55, crownStart: 0 },
  'wood-cherry-b': { height: 3.4, crownRadius: 2, crownStart: 0 },
  'wood-cherry-c': { height: 4.95, crownRadius: 2.8, crownStart: 0 },
};

/** The roads, in the order they paint: the dirt roads and trail first, then the town's cobbled streets over them. */
export const ROADS: Road[] = [
  {
    id: 'gen-road-north',
    materialId: 'dirt-path',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 20.48, z: 0 },
      { x: 20.2, z: -10 },
      { x: 21.2, z: -20 },
      { x: 20.6, z: -30.72 },
    ],
  },
  {
    id: 'gen-trail-north-wood',
    materialId: 'dirt-path',
    radius: 0.6,
    opacity: 0.85,
    points: [
      { x: 20.6, z: -30.72 },
      { x: 19.4, z: -36 },
      { x: 18.2, z: -41.5 },
      { x: 17.4, z: -44.6 },
    ],
  },
  {
    // From the south gate through the Poppy Meadow in one long bend, past Flammea's bed and the sign where the trail
    // to Early Summer leaves it.
    id: 'gen-road-south',
    materialId: 'dirt-path',
    radius: 1.15,
    opacity: 1,
    points: [
      { x: 20.6, z: 42.4 },
      { x: 20.9, z: 46 },
      { x: 20.3, z: 51 },
      { x: 18.5, z: 56.2 },
      { x: 17.1, z: 61 },
      { x: 17.3, z: 66 },
      { x: 19, z: 70.4 },
      { x: 21.2, z: 74 },
      { x: 22.5, z: 78.1 },
    ],
  },
  {
    // The south road's last stretch before the Savanna, on the Savanna's own earth.
    id: 'gen-road-savanna',
    materialId: 'red-earth',
    radius: 1.15,
    opacity: 1,
    points: [
      { x: 22.35, z: 77.6 },
      { x: 22.9, z: 80 },
      { x: 23, z: 81.92 },
    ],
  },
  {
    // From the sign in the Poppy Meadow into Early Summer, below the hollow oak, round the mown hay, and up to
    // Faenia at the hedge's gap. Its last stretch through the gap is painted by hand.
    id: 'gen-trail-early-summer',
    materialId: 'dirt-path',
    radius: 0.7,
    opacity: 0.95,
    points: [
      { x: 17.1, z: 61.2 },
      { x: 24, z: 62.5 },
      { x: 31, z: 61.4 },
      { x: 40.96, z: 61.6 },
      { x: 48, z: 64.7 },
      { x: 54.4, z: 67.6 },
      { x: 61.6, z: 68 },
      { x: 68.2, z: 64.6 },
      { x: 72.6, z: 58 },
      { x: 75, z: 52.6 },
      { x: 76.4, z: 49 },
      { x: 77.4, z: 46.2 },
      { x: 79.1, z: 43.2 },
    ],
  },
  {
    // From the Blossom Meadow's road down to the gap in Early Summer's hedge.
    id: 'gen-trail-early-summer-north',
    materialId: 'dirt-path',
    radius: 0.7,
    opacity: 0.95,
    points: [
      { x: 78.56, z: 21.4 },
      { x: 78.36, z: 25.2 },
      { x: 79.36, z: 28.8 },
      { x: 80.96, z: 31.6 },
      { x: 81.06, z: 35.4 },
      { x: 80.46, z: 38.6 },
      { x: 79.96, z: 40.9 },
    ],
  },
  {
    // In from the Savanna's road, on its earth.
    id: 'gen-road-wheat-fields-east',
    materialId: 'red-earth',
    radius: 0.9,
    opacity: 1,
    points: [
      { x: 0, z: 97.1 },
      { x: -4.4, z: 97.3 },
    ],
  },
  {
    // Past the lime tree and between the stooks to the yard of the threshing barn.
    id: 'gen-road-wheat-fields',
    materialId: 'dirt-path',
    radius: 0.9,
    opacity: 1,
    points: [
      { x: -4, z: 97.3 },
      { x: -10, z: 96.6 },
      { x: -14.4, z: 98.3 },
      { x: -17.2, z: 101.9 },
      { x: -19.4, z: 106.1 },
      { x: -22.6, z: 109.5 },
      { x: -27, z: 110.6 },
    ],
  },
  {
    // On from the Poppy Meadow's last stretch, past Venator at the first dry waterhole and round the great baobab,
    // between the hyenas' hunting grounds to the Desert.
    id: 'gen-road-desert',
    materialId: 'red-earth',
    radius: 1.15,
    opacity: 1,
    points: [
      { x: 23, z: 83.72 },
      { x: 23.2, z: 86.52 },
      { x: 23.5, z: 90.32 },
      { x: 24.1, z: 94.32 },
      { x: 23.9, z: 98.72 },
      { x: 22.9, z: 102.92 },
      { x: 22.2, z: 107.32 },
      { x: 21.6, z: 112.32 },
      { x: 20.4, z: 117.52 },
      { x: 20, z: 122.88 },
    ],
  },
  {
    // From the Wheat Fields' road round the foot of the baobab to the road south.
    id: 'gen-road-savanna-west',
    materialId: 'red-earth',
    radius: 0.9,
    opacity: 1,
    points: [
      { x: 1.5, z: 97.22 },
      { x: 4.4, z: 98.52 },
      { x: 7, z: 101.52 },
      { x: 10, z: 104.32 },
      { x: 14, z: 105.82 },
      { x: 18, z: 106.32 },
      { x: 22.3, z: 106.82 },
    ],
  },
  {
    // From the baobab east between the red cliffs to the mouth of the lions' cave.
    id: 'gen-road-lion-den',
    materialId: 'red-earth',
    radius: 0.9,
    opacity: 1,
    points: [
      { x: 24.1, z: 95.12 },
      { x: 26.2, z: 97.92 },
      { x: 29.6, z: 99.52 },
      { x: 34.8, z: 98.92 },
      { x: 40.96, z: 96.92 },
      { x: 45.4, z: 96.52 },
      { x: 49, z: 94.72 },
      { x: 51.5, z: 91.92 },
      { x: 52.2, z: 90.12 },
    ],
  },
  {
    // The old road on from the Savanna, past the buried caravan and between the wells to the Oasis. Only feet mark it, paler
    // than the sand round it, where its paving lies under.
    id: 'gen-road-oasis',
    materialId: 'pale-sand',
    radius: 1.15,
    opacity: 0.5,
    points: [
      { x: 19.9, z: 124.68 },
      { x: 19.4, z: 127.88 },
      { x: 17.8, z: 132.48 },
      { x: 17.4, z: 137.08 },
      { x: 19.4, z: 141.68 },
      { x: 23.4, z: 145.28 },
      { x: 28.4, z: 147.48 },
      { x: 34.6, z: 148.48 },
      { x: 40.96, z: 148.48 },
    ],
  },
  {
    // The old road south, which nobody has walked for long.
    id: 'gen-road-temple',
    materialId: 'pale-sand',
    radius: 1,
    opacity: 0.35,
    points: [
      { x: 19.4, z: 141.68 },
      { x: 20.9, z: 146.48 },
      { x: 20.8, z: 151.88 },
      { x: 20.1, z: 157.88 },
      { x: 20.2, z: 163.84 },
    ],
  },
  {
    // Through the Oasis between its two pools and out to the salt.
    id: 'gen-road-wastes',
    materialId: 'desert-sand',
    radius: 1.1,
    opacity: 0.6,
    points: [
      { x: 40.96, z: 148.48 },
      { x: 45.96, z: 148.78 },
      { x: 50.96, z: 148.58 },
      { x: 55.96, z: 148.58 },
      { x: 60.36, z: 149.68 },
      { x: 63.16, z: 152.88 },
      { x: 63.96, z: 157.28 },
      { x: 63.16, z: 160.88 },
      { x: 62.76, z: 163.84 },
    ],
  },
  {
    // The lane from the loft past the caravanserai's gate and round the Water House to the road.
    id: 'gen-road-oasis-houses',
    materialId: 'desert-sand',
    radius: 0.8,
    opacity: 0.55,
    points: [
      { x: 64.96, z: 134.18 },
      { x: 62.36, z: 135.08 },
      { x: 58.76, z: 135.48 },
      { x: 54.96, z: 135.58 },
      { x: 51.16, z: 136.48 },
      { x: 48.36, z: 139.48 },
      { x: 47.96, z: 143.48 },
      { x: 49.16, z: 147.28 },
    ],
  },
  {
    // The old road on from the Desert, past the temple and its water and down to the shore.
    id: 'gen-road-pirate-shore',
    materialId: 'desert-sand',
    radius: 1.1,
    opacity: 0.55,
    points: [
      { x: 20.2, z: 163.84 },
      { x: 20.9, z: 167.44 },
      { x: 23.2, z: 171.24 },
      { x: 25.4, z: 174.44 },
      { x: 26.6, z: 177.24 },
      { x: 27.8, z: 181.24 },
      { x: 28.8, z: 186.24 },
      { x: 28.4, z: 191.84 },
      { x: 26.4, z: 197.84 },
      { x: 25.2, z: 204.8 },
    ],
  },
  {
    // Over the salt from the Oasis, past the graves and out to the temple, trodden in the sand feet have carried along.
    id: 'gen-road-salt',
    materialId: 'pale-sand',
    radius: 0.85,
    opacity: 0.5,
    points: [
      { x: 62.76, z: 163.84 },
      { x: 63.46, z: 167.44 },
      { x: 63.16, z: 171.04 },
      { x: 60.96, z: 174.24 },
      { x: 57.16, z: 176.44 },
      { x: 51.96, z: 177.44 },
      { x: 46.56, z: 178.74 },
      { x: 40.96, z: 179.34 },
    ],
  },
  {
    // In from the salt to the old road before the temple.
    id: 'gen-road-temple-east',
    materialId: 'desert-sand',
    radius: 1.1,
    opacity: 0.55,
    points: [
      { x: 40.96, z: 179.34 },
      { x: 36, z: 179.04 },
      { x: 31, z: 178.24 },
      { x: 26.6, z: 177.24 },
    ],
  },
  {
    // Round the end of the water and over the side steps into the temple's court.
    id: 'gen-road-court',
    materialId: 'desert-sand',
    radius: 0.8,
    opacity: 0.55,
    points: [
      { x: 26.4, z: 177.24 },
      { x: 24.4, z: 178.24 },
      { x: 22.2, z: 178.44 },
      { x: 20.2, z: 179.74 },
      { x: 18.9, z: 180.84 },
    ],
  },
  {
    // On from the temple down to the shore, above the wreck and the wreckers, and through the gap in the rock.
    id: 'gen-road-coast',
    materialId: 'desert-sand',
    radius: 1.1,
    opacity: 0.55,
    points: [
      { x: 25.2, z: 204.8 },
      { x: 25.5, z: 208.2 },
      { x: 26.4, z: 211.8 },
      { x: 28.2, z: 214.8 },
      { x: 31.2, z: 216.4 },
      { x: 34.8, z: 216.2 },
      { x: 38, z: 215 },
      { x: 40.96, z: 213.6 },
    ],
  },
  {
    // The last dry path: from the gap past Litora to where Aestas' beach begins.
    id: 'gen-road-heart',
    materialId: 'pale-sand',
    radius: 0.8,
    opacity: 0.6,
    points: [
      { x: 40.96, z: 213.6 },
      { x: 43.56, z: 213.7 },
      { x: 46.36, z: 214.3 },
      { x: 48.76, z: 215.4 },
      { x: 50.76, z: 216.6 },
    ],
  },
  {
    id: 'gen-road-west',
    materialId: 'dirt-path',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 0, z: 20.48 },
      { x: -10, z: 20.9 },
      { x: -20, z: 19.9 },
      { x: -30.72, z: 20.4 },
      { x: -39, z: 20.4 },
    ],
  },
  {
    // From the Graveyard's road, round the north of its yard, into the Autumn Wood's glade.
    id: 'gen-road-autumn-wood',
    materialId: 'dirt-path',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: -34, z: 20.4 },
      { x: -34.5, z: 10 },
      { x: -36, z: 4.5 },
      { x: -60, z: 4 },
      { x: -63.67, z: 0 },
      { x: -64.32, z: -9.96 },
      { x: -65.32, z: -18.96 },
      { x: -69.32, z: -27.46 },
      { x: -71.12, z: -30.36 },
    ],
  },
  {
    id: 'gen-road-east',
    materialId: 'dirt-path',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 40.96, z: 20.48 },
      { x: 52, z: 20.1 },
      { x: 63, z: 21 },
      { x: 74, z: 20.3 },
      { x: 81.92, z: 20.6 },
      // Through Bee Fields along the lane its clover leaves open, on to the Orchards.
      { x: 93, z: 20.4 },
      { x: 104.1, z: 20.15 },
      { x: 117.9, z: 20.85 },
      { x: 122.88, z: 20.7 },
      // Down the Orchards' cart lane between the rows, bending south past the fruit stall, on to the Overgrown Ruin.
      { x: 129.5, z: 20.6 },
      { x: 132.4, z: 21.4 },
      { x: 149.5, z: 21.4 },
      { x: 152.2, z: 20.6 },
      { x: 163.84, z: 20.48 },
      // Down the Overgrown Ruin's old street to the Jungle's edge.
      { x: 204.8, z: 20.48 },
      // Swinging through the Jungle between its roots and giant leaves, then north out of it.
      { x: 206.08, z: 20.44 },
      { x: 207.4, z: 20.48 },
      { x: 209.31, z: 20.78 },
      { x: 211.3, z: 21.3 },
      { x: 212.61, z: 21.93 },
      { x: 213.9, z: 22.67 },
      { x: 215.2, z: 23.1 },
      { x: 216.53, z: 23.06 },
      { x: 217.87, z: 22.73 },
      { x: 219.1, z: 22.2 },
      { x: 220.75, z: 21.09 },
      { x: 221.9, z: 19.6 },
      { x: 222.01, z: 18.35 },
      { x: 221.77, z: 16.95 },
      { x: 221.7, z: 15.6 },
      { x: 222.17, z: 13.85 },
      { x: 222.9, z: 12.2 },
      { x: 223.95, z: 10.73 },
      { x: 224.7, z: 9.3 },
      { x: 224.36, z: 7.86 },
      { x: 223.6, z: 6.4 },
      { x: 222.61, z: 4.82 },
      { x: 221.7, z: 3.2 },
      { x: 221.38, z: 1.62 },
      { x: 221.2, z: 0 },
      // Up through Ver's Heart to the great bloom she rests on.
      { x: 220.78, z: -1.79 },
      { x: 220.5, z: -3.6 },
      { x: 220.61, z: -5.32 },
      { x: 221, z: -7 },
      { x: 221.81, z: -8.57 },
      { x: 222.6, z: -10.2 },
      { x: 222.86, z: -11.57 },
      { x: 222.95, z: -13.03 },
      { x: 222.9, z: -14.5 },
      { x: 222.65, z: -16 },
      { x: 222.24, z: -17.51 },
      { x: 221.9, z: -19 },
      { x: 221.71, z: -20.41 },
      { x: 221.57, z: -21.81 },
      { x: 221.44, z: -23.04 },
    ],
  },
  {
    // From the Ruin's old street north up its side street, through the gap in the toppled north walls, into Troll
    // Village, between the huts and over the east log bridge to the inner bank before the chieftain's hall.
    id: 'gen-road-troll-village',
    materialId: 'dirt-path',
    radius: 1,
    opacity: 1,
    points: [
      { x: 195.09, z: 20.48 },
      { x: 195.09, z: 6.5 },
      { x: 193.84, z: 2 },
      { x: 193.84, z: -0.5 },
      { x: 194.24, z: -7.96 },
      { x: 193.28, z: -14.96 },
      { x: 193.28, z: -25.16 },
      { x: 192.14, z: -26.56 },
    ],
  },
  {
    // From the Orchards' road north up the rows' west lane, past the comb-drying shed, to the west bridge over the thaw.
    id: 'gen-road-thaw-rivers',
    materialId: 'dirt-path',
    radius: 1,
    opacity: 1,
    points: [
      { x: 135.03, z: 21.4 },
      { x: 134.38, z: 15.63 },
      { x: 135.13, z: 0.88 },
      { x: 134.75, z: -16.56 },
    ],
  },
  {
    // Along the thaw's south bank, past the ferry bell, to the east bridge.
    id: 'gen-trail-thaw-south-bank',
    materialId: 'dirt-path',
    radius: 0.8,
    opacity: 0.9,
    points: [
      { x: 134.8, z: -14.36 },
      { x: 155.2, z: -14.36 },
      { x: 157.44, z: -16.56 },
    ],
  },
  {
    // From the south-bank trail east across into Troll Village, between the net menders' and the rush weavers' huts, to the village road.
    id: 'gen-trail-troll-village',
    materialId: 'dirt-path',
    radius: 0.8,
    opacity: 0.9,
    points: [
      { x: 155.2, z: -14.36 },
      { x: 163.84, z: -10.36 },
      { x: 175.84, z: -9.36 },
      { x: 186.84, z: -8.66 },
      { x: 193.94, z: -8.46 },
    ],
  },
  {
    // From the road beside Mellita north between the clover, past Lentus to the door of the Hive's mound.
    id: 'gen-trail-hive',
    materialId: 'dirt-path',
    radius: 0.7,
    opacity: 0.95,
    points: [
      { x: 107.92, z: 20.4 },
      { x: 107.92, z: 14 },
      { x: 107.32, z: 7 },
      { x: 106.32, z: 0 },
      { x: 104.52, z: -5.96 },
      { x: 103.92, z: -11.96 },
      { x: 104.72, z: -16.96 },
      { x: 105.12, z: -21.56 },
    ],
  },
  {
    // From Bee Fields' road south through the loose clover into Blossom Wood, to the woodcutter's clearing.
    id: 'gen-trail-blossom-wood',
    materialId: 'dirt-path',
    radius: 0.6,
    opacity: 0.85,
    points: [
      { x: 104.12, z: 20.4 },
      { x: 105.12, z: 26 },
      { x: 104.52, z: 31 },
      { x: 102.72, z: 36 },
      { x: 100.9, z: 40.96 },
      { x: 100.3, z: 45 },
      { x: 98.9, z: 49.6 },
      { x: 98, z: 53.2 },
    ],
  },
  {
    // The town's walks that run out into a street, from three homes and the Healers' Hall.
    id: 'gen-walk-turf-house',
    materialId: 'dirt-path',
    radius: 0.7,
    opacity: 0.9,
    points: [
      { x: 24.4, z: 6.0 },
      { x: 22.8, z: 7.0 },
      { x: 20.5, z: 7.4 },
    ],
  },
  {
    id: 'gen-walk-red-house',
    materialId: 'dirt-path',
    radius: 0.65,
    opacity: 0.9,
    points: [
      { x: 36.2, z: 17.6 },
      { x: 36.0, z: 19.4 },
    ],
  },
  {
    id: 'gen-walk-domed-house',
    materialId: 'dirt-path',
    radius: 0.7,
    opacity: 0.9,
    points: [
      { x: 14.9, z: 37.8 },
      { x: 16.6, z: 37.7 },
      { x: 19.4, z: 36.6 },
    ],
  },
  {
    id: 'gen-walk-healer-hall',
    materialId: 'sun-paving',
    radius: 0.6,
    opacity: 1,
    points: [
      { x: 12, z: 7.7 },
      { x: 15, z: 8 },
      { x: 19.4, z: 8.1 },
    ],
  },
  {
    // The town's streets, each from its gate and round the well to the signpost, where they meet under the paving of the square.
    id: 'gen-street-north',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 20.48, z: 0 },
      { x: 20.9, z: 5 },
      { x: 20.2, z: 10.5 },
      { x: 20.48, z: 16 },
      { x: 23.6, z: 18.6 },
      { x: 23.6, z: 21.6 },
    ],
  },
  {
    id: 'gen-street-south',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 23.6, z: 21.6 },
      { x: 20.6, z: 24.1 },
      { x: 20, z: 29.5 },
      { x: 20.8, z: 35 },
      { x: 20.48, z: 40.96 },
    ],
  },
  {
    id: 'gen-street-west',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 0, z: 20.48 },
      { x: 5, z: 20.7 },
      { x: 11, z: 20.1 },
      { x: 16, z: 20.48 },
      { x: 18.5, z: 23.3 },
      { x: 22.5, z: 23.5 },
      { x: 23.6, z: 21.6 },
    ],
  },
  {
    id: 'gen-street-east',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 23.6, z: 21.6 },
      { x: 24, z: 20.48 },
      { x: 29, z: 20 },
      { x: 35, z: 20.8 },
      { x: 40.96, z: 20.48 },
    ],
  },
];

/** How far past its own width every route keeps the crowns of generated placements, or in a wood their bodies. */
export const CORRIDOR = 1.5;

/** How a door path is painted; its points are routed. */
export const DOOR_PATH = { materialId: 'dirt-path', radius: 0.8, opacity: 0.9 } as const;

/** The town. Its floors, gardens, and walks are laid by hand, so no path is routed from its doors and nothing is strewn in it. */
export const TOWN = 'EdariaSquare';

/** A street lamp of the town: where its post stands, and the spot it lights, which the composer turns its arm toward. */
export interface Lamp {
  id: string;
  post: Point;
  lights: Point;
}

/** The model every lamp of `LAMPS` stands as. Its arm points along its own +x. */
export const LAMP_MODEL = 'town-lamp';

/**
 * Edaria's street lamps: one at each turn a dreamer has to find in the dark. Each post stands just off
 * the paving, its arm over the street or walk it lights. No arm points north-west, where the camera
 * would see the post before the lantern.
 */
export const LAMPS: Lamp[] = [
  // The north street halfway between the bounty board and the walk to the Healers' Hall, across from the tailor's.
  { id: 'gen-lamp-north', post: { x: 22.3, z: 11.1 }, lights: { x: 20.45, z: 11.1 } },
  // The old stone and the way to the inn, inside the west gate.
  { id: 'gen-lamp-west', post: { x: 5.6, z: 18.5 }, lights: { x: 5.6, z: 20.5 } },
  // Where the first walk leaves the square for the south-west, narrower.
  { id: 'gen-lamp-plaza', post: { x: 15.1, z: 22.55 }, lights: { x: 16.98, z: 21.87 } },
  // The south street between the four beds and the Fighters' yard.
  { id: 'gen-lamp-south', post: { x: 22.4, z: 29.6 }, lights: { x: 20.4, z: 29.6 } },
  // Where the lane to the Fighters' Hall and the Arena leaves the east street, past the long table.
  { id: 'gen-lamp-east', post: { x: 30, z: 22.7 }, lights: { x: 30, z: 20.7 } },
  // The last lamp of the first walk, at the turn to Tacita's tower.
  { id: 'gen-lamp-last', post: { x: 11.9, z: 30.3 }, lights: { x: 13.9, z: 30.3 } },
];

/**
 * The splash reel's outdoor figures, walking where `packages/web/src/splash/reel.ts` has them walk
 * and standing where it stands them. The reel's test proves its paths legal against the composed
 * lands, so this list and the reel must move together.
 */
export const SPLASH_KEEP_OUTS: KeepOut[] = [
  {
    radius: 1,
    points: [
      { x: 20, z: 1.6 },
      { x: 20.2, z: 8 },
      { x: 20, z: 13 },
      { x: 20.9, z: 15.6 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 41.5, z: 20.8 },
      { x: 36, z: 20.4 },
      { x: 30.5, z: 19.6 },
      { x: 27.4, z: 18.6 },
      { x: 25.6, z: 21.4 },
      { x: 24, z: 21.8 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 20.4, z: 36.2 },
      { x: 20.6, z: 27 },
      { x: 24, z: 22.6 },
      { x: 24.4, z: 19.6 },
      { x: 23.3, z: 17.2 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 20.2, z: 2.6 },
      { x: 19.5, z: 6 },
      { x: 17.4, z: 8.22 },
      { x: 12.9, z: 8.22 },
    ],
  },
  { radius: 1.5, points: [{ x: 22.6, z: 24.4 }] },
  {
    radius: 1,
    points: [
      { x: 25.8, z: -51.3 },
      { x: 24.7, z: -50.2 },
      { x: 24.9, z: -48.8 },
      { x: 25.69, z: -47.63 },
      { x: 22.82, z: -49.45 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 24.3, z: -51.6 },
      { x: 26.5, z: -49.47 },
      { x: 22.72, z: -50.15 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 23, z: -49.4 },
      { x: 23.4, z: -47.4 },
      { x: 24.55, z: -45.92 },
      { x: 22.33, z: -48.95 },
    ],
  },
  {
    radius: 1.2,
    points: [
      { x: 21.1, z: -51.9 },
      { x: 22.1, z: -49.7 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 20.6, z: -34.5 },
      { x: 18.6, z: -41.5 },
      { x: 19.4, z: -45 },
      { x: 20.6, z: -48.6 },
      { x: 21.59, z: -50.26 },
    ],
  },
];

const BLOOM_TREES = ['bloom-tree-a', 'bloom-tree-b', 'bloom-tree-c', 'bloom-tree-d'];
const ROSE_HEDGE = ['rose-hedge-a', 'rose-hedge-b', 'rose-hedge-c'];
const THORN_SCRUB = ['thorn-scrub-a', 'thorn-scrub-b', 'thorn-scrub-c'];
const STANDING_WHEAT = ['standing-wheat-a', 'standing-wheat-b', 'standing-wheat-c'];

const MEADOW = {
  clustersPerWindow: 2,
  clusterTrees: [1, 3] as [number, number],
  clusterRadius: 2.2,
  propsPerWindow: 6,
  trees: ['tree-1-a', 'tree-1-b', 'tree-3-a', 'tree-3-b', 'tree-5-a', 'tree-bare-1-a'],
  bushes: ['bush-2-b', 'bush-3-a', 'bush-4-a'],
  rocks: ['rock-1-a', 'rock-3-a'],
};

export const LANDS: LandRules[] = [
  {
    sector: 'BlossomMeadow',
    seed: 1864,
    laterLands: ['EarlySummer', 'PoppyMeadow'],
    clearings: [
      // Verna by the road, with her barrow.
      { x: 46.6, z: 16.6, radius: 2.4 },
      // Her heaps along both sides of it.
      { x: 49.56, z: 15.6, radius: 1.3 },
      { x: 57.36, z: 15.4, radius: 1.3 },
      { x: 65.16, z: 15.6, radius: 1.3 },
      { x: 50.76, z: 24.2, radius: 1.3 },
      { x: 72.76, z: 23.8, radius: 1.3 },
      // The ribbon pole and the ground of the dance.
      { x: 55.76, z: 24.9, radius: 2.9 },
      // The hares' hollows.
      { x: 60.36, z: 14.2, radius: 0.8 },
      { x: 75.56, z: 13.4, radius: 0.8 },
      { x: 64.36, z: 29.8, radius: 0.8 },
      { x: 75.4, z: 25.6, radius: 1.5 },
      { x: 56.16, z: 35.6, radius: 0.8 },
      // The way the petals drift: the swing, the flower cart, where they turn below the well, and the well.
      { x: 74.36, z: 16.4, radius: 2 },
      { x: 61.56, z: 24.6, radius: 1.6 },
      { x: 58.36, z: 34.4, radius: 1.6 },
      { x: 53.8, z: 36.9, radius: 1.6 },
      { x: 60, z: 30.4, radius: 2.4 },
    ],
    worn: [
      { x: 46.2, z: 18.4, radius: 1 },
      { x: 60.3, z: 29.1, radius: 0.9 },
    ],
    sown: [
      // As many as leave every way in sight.
      { models: BLOOM_TREES, perWindow: 14, spacing: 5, offWay: 0, trees: true },
      // Some of them in twos.
      { models: BLOOM_TREES, perWindow: 6, spacing: 10, offWay: 0, beside: { models: BLOOM_TREES, reach: 0.9 }, trees: true },
    ],
  },
  {
    sector: 'BlossomWood',
    seed: 34,
    laterLands: ['EarlySummer', 'PoppyMeadow', 'LionDen'],
    clearings: [
      // Lupinus's clearing, where the trail ends: his chopping block and the stacked wood.
      { x: 96.92, z: 56.36, radius: 3.5 },
      // His bed under the lean-to.
      { x: 102.02, z: 56.46, radius: 2.1 },
      // The way the tracks go, from the bed to where the shirt hangs.
      { x: 100.52, z: 58.96, radius: 0.9 },
      { x: 97.12, z: 61.46, radius: 0.9 },
      { x: 93.12, z: 62.76, radius: 0.9 },
      { x: 91.72, z: 65.56, radius: 0.9 },
      // The cherry that lies down, and room before each of its shoots.
      { x: 87.72, z: 55.76, radius: 1.9 },
      { x: 89.92, z: 55.66, radius: 1.9 },
      { x: 91.92, z: 55.56, radius: 1.7 },
      // The traps, and the ground before each, so that no crown leans over one.
      { x: 93.12, z: 60.36, radius: 2 },
      { x: 105.92, z: 60.76, radius: 2 },
      { x: 97.12, z: 70.66, radius: 2 },
      // The Burr's hollow in its ring of nettles.
      { x: 109.52, z: 57.96, radius: 2.3 },
    ],
    worn: [
      { x: 96.72, z: 57.46, radius: 1.2 },
      { x: 98.52, z: 56.16, radius: 0.9 },
      { x: 101.42, z: 57.26, radius: 0.8 },
    ],
    // Its moss and its glades are laid by hand, over the meadow's grass at its edge, and so are the trees in its middle,
    // where the stag walks and hardly any spot hides none of his ground.
    wood: { trees: 26, groups: 24, reach: 6, glades: false, within: { x: 81.92, z: 40.96, width: 34.5, depth: 40.96 } },
    propsPerWindow: 3.5,
    trees: ['wood-cherry-a', 'wood-cherry-b', 'wood-cherry-c', 'wood-apple-a', 'wood-apple-b', 'wood-apple-c', 'bloom-tree-b', 'bloom-tree-c'],
    bushes: ['wood-fern-a', 'wood-fern-b'],
    rocks: ['wood-stump-a', 'wood-stump-b', 'wood-stump-c', 'wood-fern-a', 'wood-fern-b'],
  },
  {
    sector: 'Jungle',
    seed: 505,
    clearings: [
      // Semita, with her camp under the lianas.
      { x: 208.4, z: 16.5, radius: 2.3 },
      // The waymarks, and the ground before each, so that no crown leans over one.
      { x: 210.7, z: 23.9, radius: 1.4 },
      { x: 219.7, z: 24.7, radius: 1.6 },
      { x: 224.5, z: 13.9, radius: 1.4 },
      { x: 219.3, z: 7.9, radius: 1.4 },
      // Her old waymarks, deep in their own trunks.
      { x: 212.9, z: 26.7, radius: 1.7 },
      { x: 218.4, z: 10.9, radius: 1.7 },
      { x: 213.3, z: 14.4, radius: 1.7 },
      // The great bud, and room to stand back from it as it opens.
      { x: 217.4, z: 17.2, radius: 2.7 },
      { x: 218.2, z: 19, radius: 2.2 },
      // The full cups.
      { x: 208.3, z: 13.7, radius: 1.4 },
      { x: 226.9, z: 18.1, radius: 1.5 },
      { x: 221.5, z: 26.5, radius: 1.5 },
      // The bower.
      { x: 229.7, z: 5.1, radius: 2 },
      { x: 227.9, z: 5.8, radius: 1.5 },
    ],
    worn: [],
    // Its rims in the east and the south are laid by hand.
    wood: { trees: 15, groups: 22, reach: 6, glades: true, within: { x: 204.8, z: 0, width: 27.2, depth: 33.2 } },
    propsPerWindow: 5,
    trees: ['liana-tree-a', 'liana-tree-b', 'liana-tree-c'],
    bushes: ['jungle-spray-a', 'jungle-spray-b', 'jungle-fan-b'],
    rocks: ['jungle-cup-a', 'jungle-cup-b', 'jungle-cup-c', 'jungle-fan-a', 'jungle-fan-c'],
  },
  {
    sector: 'BeeFields',
    seed: 1912,
    clearings: [
      // Mellita's table, and the bath behind it.
      { x: 112.7, z: 16.6, radius: 1.8 },
      { x: 115.73, z: 16.6, radius: 1.1 },
      // Her father's four hives along the road.
      { x: 94.3, z: 24.2, radius: 1.3 },
      { x: 97.2, z: 24, radius: 1.5 },
      { x: 100.2, z: 24.1, radius: 1.3 },
      // The baths south of the road.
      { x: 90.13, z: 23.4, radius: 1.1 },
      { x: 107.3, z: 24.2, radius: 1.1 },
      // The coat, and room to stand beside it.
      { x: 91.42, z: 16.6, radius: 1.8 },
      // The three hives that listen.
      { x: 87.92, z: 15.2, radius: 1.8 },
      { x: 113.12, z: 24, radius: 1.8 },
      { x: 118.72, z: 15.6, radius: 1.8 },
      // The old mantis's patch, in its ring of tall clover.
      { x: 108.42, z: 33.6, radius: 3.4 },
      // The corner of tall clover.
      { x: 119.4, z: 37.4, radius: 3 },
    ],
    worn: [
      { x: 110.6, z: 18.2, radius: 1 },
      { x: 108.42, z: 33.6, radius: 0.9 },
    ],
    plots: [
      // Clover as it was drilled, in lines from west to east as far as the road leaves room.
      {
        outline: [
          { x: 83.4, z: 1.4 },
          { x: 121.4, z: 1.4 },
          { x: 121.4, z: 16.2 },
          { x: 83.4, z: 16.2 },
        ],
        models: ['clover-bed-a', 'clover-bed-b'],
        yaw: 0,
        step: 3.45,
        apart: 2.2,
        stray: { across: 0.12, turn: 4 },
      },
    ],
    sown: [
      // South of the road it seeded itself.
      { models: ['clover-bed-c', 'clover-bed-d'], perWindow: 12, spacing: 2.6, offWay: -1.3, drifts: { meters: 9, share: 0.75 } },
      { models: ['clover-bed-e'], perWindow: 4, spacing: 2.6, offWay: -0.4, drifts: { meters: 9, share: 0.75 } },
    ],
  },
  {
    sector: 'AutumnWood',
    seed: 48617,
    clearings: [
      { x: -72.88, z: -32.96, radius: 4 },
      { x: -66.88, z: -7.96, radius: 3.5 },
    ],
    worn: [
      { x: -65.88, z: -16.96, radius: 1.4 },
      { x: -54.88, z: -23.46, radius: 1.1 },
    ],
    wood: { trees: 155, groups: 18, reach: 4.5, glades: false },
    propsPerWindow: 7,
    trees: [
      'autumn-pine-orange-large',
      'autumn-pine-orange-medium',
      'autumn-pine-yellow-large',
      'autumn-pine-yellow-medium',
      'tree-bare-1-a',
      'tree-bare-1-b',
      'pine-tree',
    ],
    bushes: ['bush-2-d'],
    rocks: ['rock-1-d', 'rock-3-a'],
  },
  {
    sector: 'Graveyard',
    seed: 1702,
    // The fenced yard, one circle a quarter, so nothing grows among the graves.
    clearings: [
      { x: -56.496, z: 14.352, radius: 7.4 },
      { x: -46.128, z: 14.352, radius: 7.4 },
      { x: -56.496, z: 24.72, radius: 7.4 },
      { x: -46.128, z: 24.72, radius: 7.4 },
    ],
    worn: [
      { x: -37.5, z: 22.6, radius: 1.1 },
      { x: -34.2, z: 18.3, radius: 0.9 },
    ],
    clustersPerWindow: 2,
    clusterTrees: [1, 3],
    clusterRadius: 2.4,
    propsPerWindow: 5,
    trees: ['tree-bare-1-a', 'tree-bare-1-b', 'pine-tree', 'tree-2-c'],
    bushes: ['bush-2-d', 'bush-4-a'],
    rocks: ['rock-1-a', 'rock-1-d', 'rock-3-a'],
  },
  {
    sector: 'NorthMeadow',
    seed: 1301,
    clearings: [
      { x: 12, z: -14, radius: 6 },
      { x: 29, z: -24, radius: 4 },
    ],
    worn: [{ x: 24, z: -12, radius: 1.3 }],
    ...MEADOW,
  },
  {
    sector: 'NorthWood',
    seed: 1401,
    clearings: [{ x: 17, z: -42.5, radius: 3 }],
    worn: [{ x: 17.6, z: -43.6, radius: 1.6 }],
    wood: { trees: 84, groups: 12, reach: 4.5, glades: true },
    propsPerWindow: 7,
    trees: ['tree-1-c', 'tree-2-b', 'tree-2-c', 'tree-6-a', 'tree-7-a', 'pine-tree', 'tree-5-a'],
    bushes: ['bush-2-b', 'bush-2-d', 'bush-4-a'],
    rocks: ['rock-1-a', 'rock-1-d', 'rock-3-a'],
  },
  {
    sector: 'WestMeadow',
    seed: 1601,
    clearings: [
      { x: -14, z: 12, radius: 6 },
      { x: -24, z: 30, radius: 4 },
    ],
    worn: [{ x: -8, z: 26, radius: 1.2 }],
    ...MEADOW,
  },
  {
    sector: 'EarlySummer',
    seed: 2101,
    laterLands: ['LionDen', 'Savanna'],
    // The trail at the hedge gap, the ground under the comb, and the rest behind the haycock in the corner.
    clearings: [
      { x: 79.36, z: 43.96, radius: 1.8 },
      { x: 60.56, z: 57.56, radius: 3.4 },
      { x: 76.16, z: 72.36, radius: 1.6 },
    ],
    // Where Faenia stands, and the hollow the swarm flies from.
    worn: [
      { x: 75.86, z: 47.16, radius: 1 },
      { x: 59.56, z: 56.96, radius: 1.1 },
    ],
    rows: [
      // The hedge toward Blossom Meadow, closed up to the gap at its east end.
      {
        points: [
          { x: 40.96, z: 42.36 },
          { x: 44.96, z: 43.66 },
          { x: 49.96, z: 42.46 },
          { x: 54.96, z: 44.06 },
          { x: 59.96, z: 42.56 },
          { x: 65.46, z: 44.26 },
          { x: 70.46, z: 42.86 },
          { x: 76.36, z: 43.66 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.14,
        stray: { across: 0.12, turn: 5 },
      },
      // The field's west hedge, open where the trail comes in from the poppies.
      {
        points: [
          { x: 42.66, z: 44.56 },
          { x: 42.46, z: 48.96 },
          { x: 43.66, z: 53.56 },
          { x: 42.86, z: 57.56 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.12,
        stray: { across: 0.15, turn: 6 },
      },
      {
        points: [
          { x: 42.66, z: 67.16 },
          { x: 43.86, z: 71.56 },
          { x: 42.66, z: 77.76 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.12,
        stray: { across: 0.15, turn: 6 },
      },
      // The hedge toward the Lion Den, which nobody passes, and up the edge of the wood as far as the werewolves' ground.
      {
        points: [
          { x: 41.26, z: 79.86 },
          { x: 45.46, z: 79.56 },
          { x: 49.96, z: 77.56 },
          { x: 54.96, z: 77.86 },
          { x: 58.96, z: 79.96 },
          { x: 63.96, z: 80.16 },
          { x: 68.56, z: 78.36 },
          { x: 72.96, z: 76.86 },
          { x: 77.36, z: 77.56 },
          { x: 80.36, z: 74.96 },
          { x: 79.96, z: 70.36 },
          { x: 80.86, z: 65.96 },
          { x: 80.16, z: 61.96 },
          { x: 80.86, z: 57.96 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.14,
        stray: { across: 0.12, turn: 5 },
      },
      // Where it has grown out behind itself, up to the land's edge, so whoever comes from the Lion Den or the wood is stopped by the hedge they see.
      {
        points: [
          { x: 40.96, z: 81.02 },
          { x: 80.96, z: 81.02 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.1,
        stray: { across: 0.05, turn: 2 },
      },
      {
        points: [
          { x: 81.02, z: 81.92 },
          { x: 81.02, z: 59.46 },
        ],
        models: ROSE_HEDGE,
        overlap: 0.1,
        stray: { across: 0.05, turn: 2 },
      },
    ],
    plots: [
      // Hay lying as it was mown, in rows that stop where the swarm drove Faenia off.
      {
        outline: [
          { x: 46.36, z: 59.96 },
          { x: 53.96, z: 61.36 },
          { x: 58.96, z: 62.06 },
          { x: 65.36, z: 62.96 },
          { x: 61.96, z: 65.76 },
          { x: 55.36, z: 65.36 },
          { x: 49.16, z: 63.46 },
        ],
        models: ['hay-swath'],
        yaw: 340,
        step: 3.7,
        apart: 1.55,
        stray: { across: 0.18, turn: 7 },
      },
      {
        outline: [
          { x: 67.36, z: 49.36 },
          { x: 73.96, z: 49.76 },
          { x: 72.56, z: 54.96 },
          { x: 68.36, z: 61.56 },
          { x: 66.36, z: 61.36 },
          { x: 66.56, z: 54.96 },
        ],
        models: ['hay-swath'],
        yaw: 24,
        step: 3.4,
        apart: 1.75,
        stray: { across: 0.12, turn: 5 },
      },
      {
        outline: [
          { x: 71.56, z: 63.56 },
          { x: 77.36, z: 57.76 },
          { x: 77.76, z: 70.56 },
          { x: 70.16, z: 70.36 },
        ],
        models: ['hay-swath'],
        yaw: 24,
        step: 3.4,
        apart: 1.75,
        stray: { across: 0.12, turn: 5 },
      },
    ],
    sown: [
      // Oxeyes and cornflowers in the hay still standing.
      { models: ['hay-flowers-a', 'hay-flowers-b'], perWindow: 24, spacing: 0.8, offWay: 0.1, drifts: { meters: 6, share: 0.45 } },
      { models: ['hay-flowers-a', 'hay-flowers-b'], perWindow: 2.5, spacing: 1.6, offWay: 0.1 },
    ],
  },
  {
    sector: 'PoppyMeadow',
    seed: 2201,
    laterLands: ['LionDen', 'Savanna'],
    // Round each bed with its bell, the three camps, the cairn, the sign, and the old lamp, and the ground of the loudest cricket.
    clearings: [
      { x: 24.9, z: 50.56, radius: 2.2 },
      { x: 26.2, z: 46.36, radius: 2.3 },
      { x: 37.9, z: 57.96, radius: 2.2 },
      { x: 16.2, z: 79.16, radius: 2.2 },
      { x: 24.5, z: 58.66, radius: 2.1 },
      { x: 13.7, z: 56.56, radius: 2.1 },
      { x: 24.9, z: 74.16, radius: 2.1 },
      { x: 8.7, z: 76.16, radius: 2 },
      { x: 19.6, z: 63.76, radius: 1.4 },
      { x: 33.1, z: 74.66, radius: 3.2 },
      { x: 25.5, z: 79.56, radius: 1.2 },
    ],
    // Where Flammea stands, and round the cold hearths.
    worn: [
      { x: 22.6, z: 51.16, radius: 1 },
      { x: 26.4, z: 46.96, radius: 0.8 },
      { x: 37.2, z: 58.26, radius: 0.8 },
      { x: 17, z: 78.96, radius: 0.8 },
    ],
    rows: [
      // Thorn scrub along the west, where the land ends.
      {
        points: [
          { x: 3.4, z: 41.56 },
          { x: 2.7, z: 48.96 },
          { x: 3.6, z: 56.96 },
          { x: 2.9, z: 64.96 },
          { x: 3.7, z: 72.96 },
          { x: 3, z: 81.36 },
        ],
        models: THORN_SCRUB,
        overlap: 0.34,
        lines: 2,
        apart: 1.5,
        stray: { across: 0.35, turn: 16 },
      },
      {
        points: [
          { x: 5.6, z: 51.56 },
          { x: 5.9, z: 54.96 },
        ],
        models: THORN_SCRUB,
        overlap: 0.3,
        stray: { across: 0.3, turn: 20 },
      },
      {
        points: [
          { x: 5.7, z: 68.36 },
          { x: 6.3, z: 72.56 },
        ],
        models: THORN_SCRUB,
        overlap: 0.3,
        stray: { across: 0.3, turn: 20 },
      },
      // Across the scrub's foot, where the savanna would run on behind it.
      {
        points: [
          { x: -0.85, z: 81.52 },
          { x: 2.8, z: 81.52 },
        ],
        models: ['thorn-scrub-c', 'thorn-scrub-b'],
        overlap: 0.4,
        stray: { across: 0.05, turn: 4 },
      },
    ],
    sown: [
      // Deep poppies, thickest along the ways, red to the horizon.
      { models: ['poppy-clump-c'], perWindow: 40, spacing: 1.1, offWay: 0, within: 2.2 },
      { models: ['poppy-clump-c'], perWindow: 30, spacing: 1.2, offWay: 2.2 },
      { models: ['poppy-clump-b'], perWindow: 20, spacing: 0.7, offWay: 0 },
      { models: ['poppy-clump-a'], perWindow: 16, spacing: 0.75, offWay: -0.5 },
    ],
  },
  {
    sector: 'WheatFields',
    seed: 2301,
    laterLands: ['Desert', 'Savanna'],
    // The lime tree's shade, the reaper's rest behind the tumbled wall, and the ground of the fattest rat.
    clearings: [
      { x: -20.16, z: 94.32, radius: 2.6 },
      { x: -11.26, z: 85.32, radius: 1.7 },
      { x: -30.96, z: 115.92, radius: 2.4 },
    ],
    // Where somebody mowed on past noon.
    worn: [{ x: -13.36, z: 94.12, radius: 0.8 }],
    rows: [
      // The stone wall along the north, tumbled at one place.
      {
        points: [
          { x: -18.56, z: 88.82 },
          { x: -12.26, z: 87.92 },
        ],
        models: ['field-wall'],
        overlap: 0.02,
        stray: { across: 0.03, turn: 2 },
      },
      {
        points: [
          { x: -10.21, z: 87.72 },
          { x: -0.06, z: 86.92 },
        ],
        models: ['field-wall'],
        overlap: 0.02,
        stray: { across: 0.03, turn: 2 },
      },
      // Standing wheat along every side that leads nowhere.
      {
        points: [
          { x: -9.56, z: 85.32 },
          { x: -5.96, z: 85.32 },
          { x: -0.36, z: 85.12 },
        ],
        models: STANDING_WHEAT,
        overlap: 0.2,
        lines: 3,
        apart: 0.95,
        stray: { across: 0.12, turn: 5 },
      },
      {
        points: [
          { x: -13.36, z: 85.72 },
          { x: -18.96, z: 86.32 },
          { x: -23.96, z: 86.52 },
          { x: -28.96, z: 87.12 },
          { x: -36.36, z: 86.92 },
        ],
        models: STANDING_WHEAT,
        overlap: 0.2,
        lines: 3,
        apart: -0.95,
        stray: { across: 0.12, turn: 5 },
      },
      {
        points: [
          { x: -36.16, z: 86.92 },
          { x: -36.56, z: 95.92 },
          { x: -36.16, z: 101.92 },
          { x: -37.16, z: 107.92 },
          { x: -36.56, z: 112.92 },
          { x: -37.26, z: 119.52 },
        ],
        models: STANDING_WHEAT,
        overlap: 0.2,
        lines: 3,
        apart: -0.95,
        stray: { across: 0.12, turn: 5 },
      },
      {
        points: [
          { x: -37.36, z: 119.52 },
          { x: -29.96, z: 120.32 },
          { x: -21.96, z: 119.32 },
          { x: -13.96, z: 120.32 },
          { x: -6.96, z: 119.12 },
          { x: -0.36, z: 119.82 },
        ],
        models: STANDING_WHEAT,
        overlap: 0.35,
        lines: 3,
        apart: -0.8,
        stray: { across: 0.12, turn: 5 },
      },
      {
        points: [
          { x: -14.36, z: 82.46 },
          { x: -8.06, z: 82.46 },
        ],
        models: STANDING_WHEAT,
        overlap: 0.2,
        stray: { across: 0.08, turn: 4 },
      },
    ],
    plots: [
      // Stooks standing in the rows they were cut in.
      {
        outline: [
          { x: -16.96, z: 90.52 },
          { x: -9.36, z: 90.12 },
          { x: -9.36, z: 94.52 },
          { x: -16.96, z: 95.32 },
        ],
        models: ['stook'],
        yaw: 15,
        step: 3,
        apart: 2.7,
        stray: { across: 0.1, turn: 6 },
      },
      {
        outline: [
          { x: -28.56, z: 97.52 },
          { x: -21.56, z: 97.52 },
          { x: -21.56, z: 100.72 },
          { x: -28.56, z: 100.72 },
        ],
        models: ['stook'],
        yaw: 15,
        step: 3,
        apart: 2.7,
        stray: { across: 0.1, turn: 6 },
      },
      {
        outline: [
          { x: -4.76, z: 99.52 },
          { x: -0.56, z: 99.52 },
          { x: -0.56, z: 111.92 },
          { x: -3.36, z: 111.92 },
        ],
        models: ['stook'],
        yaw: 15,
        step: 3,
        apart: 2.7,
        stray: { across: 0.1, turn: 6 },
      },
    ],
    sown: [
      // What the scythe left at the foot of the wheat, the wall, and the stooks.
      {
        models: ['wheat-tuft-a', 'wheat-tuft-b'],
        perWindow: 60,
        spacing: 0.5,
        offWay: 0.2,
        beside: { models: [...STANDING_WHEAT, 'stook', 'field-wall', 'field-wall-gap', 'field-wall-end'], reach: 0.8 },
        drifts: { meters: 3, share: 0.6 },
      },
    ],
  },
  {
    sector: 'Savanna',
    seed: 2401,
    laterLands: ['Desert', 'Oasis'],
    earth: 'red-earth',
    // Under the great tree, round the three waterholes and the pen with the run to its gate, the ground of the hyenas' mother, and round Venator.
    clearings: [
      { x: 14.6, z: 98.32, radius: 4.2 },
      { x: 15.4, z: 88.12, radius: 2.8 },
      { x: 14.6, z: 111.32, radius: 2.8 },
      { x: 25.4, z: 117.92, radius: 2.8 },
      { x: 29.2, z: 108.32, radius: 4.4 },
      { x: 29, z: 113.32, radius: 2.4 },
      { x: 5.4, z: 117.12, radius: 2.6 },
      { x: 20.7, z: 88.82, radius: 1.6 },
    ],
    // Where Venator stands.
    worn: [{ x: 20.7, z: 88.82, radius: 1 }],
    sown: [
      // Dry grass in groups, tall at the heart and grazed at the rim, at the foot of what gave it shade or a bank to lean on.
      {
        models: ['dry-grass-a', 'dry-grass-b'],
        perWindow: 60,
        spacing: 0.62,
        offWay: 0.1,
        beside: {
          models: [
            'umbrella-acacia-a',
            'umbrella-acacia-b',
            'termite-mound-a',
            'termite-mound-b',
            'thorn-bush',
            'thorn-bush-cut',
            'bleached-bough',
            'bleached-ribs',
          ],
          reach: 0.75,
        },
        drifts: { meters: 3, share: 0.62 },
      },
      // What no hoof has come by.
      { models: ['dry-grass-a', 'dry-grass-b'], perWindow: 110, spacing: 0.6, offWay: 0.2, drifts: { meters: 3, share: 0.23 } },
      {
        models: ['dry-grass-c'],
        perWindow: 60,
        spacing: 0.8,
        offWay: -0.1,
        beside: { models: ['dry-grass-a', 'dry-grass-b'], reach: 0.55 },
        drifts: { meters: 2.5, share: 0.45 },
      },
    ],
  },
  {
    sector: 'LionDen',
    seed: 2501,
    laterLands: ['Desert', 'Oasis'],
    earth: 'red-earth',
    // The yard before the cave, each heap of bones, the ground of the den's mother, and the paths between their grounds.
    clearings: [
      { x: 52.96, z: 93.92, radius: 4.6 },
      { x: 46.56, z: 100.72, radius: 1.9 },
      { x: 54.16, z: 98.32, radius: 1.9 },
      { x: 61.96, z: 94.62, radius: 1.9 },
      { x: 67.36, z: 91.32, radius: 3.2 },
      { x: 58.36, z: 98.92, radius: 1.2 },
      { x: 59.56, z: 100.92, radius: 1.2 },
      { x: 68.36, z: 95.92, radius: 1.2 },
      { x: 62.96, z: 107.32, radius: 1.2 },
    ],
    // Where Domitor stands.
    worn: [{ x: 48.36, z: 99.32, radius: 1 }],
    sown: [
      // Thorn at the foot of the red rock, where no hoof or paw treads it down.
      {
        models: ['den-thorn-a', 'den-thorn-b'],
        perWindow: 26,
        spacing: 1.1,
        offWay: 0.3,
        beside: { models: ['red-cliff-a', 'red-cliff-b', 'red-cliff-end', 'red-cliff-inner', 'red-cliff-outer'], reach: 1.5 },
        drifts: { meters: 4, share: 0.6 },
      },
      // And in thickets of a few in the grass.
      { models: ['den-thorn-a', 'den-thorn-b'], perWindow: 50, spacing: 0.95, offWay: 0.2, drifts: { meters: 2.6, share: 0.08 } },
    ],
  },
  {
    sector: 'Desert',
    seed: 3101,
    laterLands: ['SunkenTemple', 'Wastes'],
    // Round the caravan, the wells, the cairns, the bales, and the glass.
    clearings: [
      { x: 10.6, z: 134.48, radius: 4.4 },
      { x: 13.6, z: 138.08, radius: 2.2 },
      { x: 26, z: 129.88, radius: 2.2 },
      { x: 33, z: 140.68, radius: 2.4 },
      { x: 27.6, z: 157.88, radius: 2.4 },
      { x: 14.6, z: 149.88, radius: 2.4 },
      { x: 29.6, z: 135.28, radius: 1.8 },
      { x: 30.5, z: 151.28, radius: 1.8 },
      { x: 17, z: 155.08, radius: 1.8 },
      { x: 15.3, z: 139.48, radius: 1.4 },
      { x: 22.9, z: 143.18, radius: 1.4 },
      { x: 28.2, z: 144.48, radius: 1.4 },
      { x: 36.8, z: 151.28, radius: 1.4 },
      { x: 38, z: 136.48, radius: 1.2 },
      { x: 22.4, z: 134.68, radius: 1.2 },
      { x: 24, z: 162.08, radius: 1.2 },
      { x: 28.5, z: 131.28, radius: 1.6 },
      { x: 24, z: 131.18, radius: 1.6 },
    ],
    worn: [],
    rows: [
      // High dunes along the west, where the land ends: ridges across the wind, one behind the other.
      {
        points: [
          { x: 2.6, z: 165.88 },
          { x: 5.2, z: 159.88 },
          { x: 3, z: 153.88 },
          { x: 5, z: 147.38 },
          { x: 2.7, z: 140.88 },
          { x: 4.5, z: 134.28 },
          { x: 2.6, z: 127.88 },
          { x: 4.2, z: 120.88 },
        ],
        models: ['sand-dune-a'],
        overlap: 0.27,
        lines: 2,
        apart: 2.4,
        stray: { across: 0.35, turn: 11 },
      },
      // And what runs out before them.
      {
        points: [
          { x: 6.4, z: 163.88 },
          { x: 5.9, z: 159.88 },
          { x: 6.6, z: 156.28 },
        ],
        models: ['sand-dune-c', 'sand-dune-b'],
        overlap: 0.12,
        stray: { across: 0.5, turn: 22 },
      },
      {
        points: [
          { x: 5.6, z: 140.28 },
          { x: 6.2, z: 135.48 },
          { x: 5.4, z: 131.48 },
        ],
        models: ['sand-dune-b', 'sand-dune-c'],
        overlap: 0.12,
        stray: { across: 0.5, turn: 22 },
      },
    ],
    sown: [
      // Strap-leaf where the ground is quiet, and fennel that dried where it stood.
      { models: ['strap-leaf'], perWindow: 6, spacing: 3, offWay: 0.1, drifts: { meters: 7, share: 0.6 } },
      { models: ['dry-fennel'], perWindow: 2.4, spacing: 3, offWay: 0.1, drifts: { meters: 7, share: 0.5 } },
    ],
  },
  {
    sector: 'Oasis',
    seed: 3201,
    laterLands: ['SunkenTemple', 'Wastes'],
    earth: 'desert-sand',
    // The rest by the pool, the shade by the road, the torn awning, the grove, and the banks of the outer pool.
    clearings: [
      { x: 55.96, z: 145.68, radius: 3 },
      { x: 45.36, z: 144.48, radius: 2.2 },
      { x: 67.56, z: 159.48, radius: 2.2 },
      { x: 57.56, z: 139.88, radius: 5 },
      { x: 51.36, z: 156.88, radius: 6.4 },
      { x: 69.96, z: 151.48, radius: 4.6 },
    ],
    // Round the steps, before the gate, and in both shades.
    worn: [
      { x: 57.86, z: 143.88, radius: 1.2 },
      { x: 54.96, z: 135.68, radius: 1.3 },
      { x: 56.46, z: 146.48, radius: 1.4 },
      { x: 45.36, z: 145.08, radius: 1.3 },
    ],
    rows: [
      // Palm thicket and rock along the east, where the land ends.
      {
        points: [
          { x: 78.56, z: 165.88 },
          { x: 79.36, z: 159.88 },
          { x: 77.76, z: 156.28 },
          { x: 79.16, z: 151.88 },
          { x: 78.16, z: 146.88 },
          { x: 78.76, z: 141.88 },
          { x: 77.36, z: 136.88 },
          { x: 78.36, z: 131.88 },
          { x: 76.56, z: 127.88 },
        ],
        models: ['palm-thicket-a', 'palm-thicket-b'],
        overlap: 0.35,
        lines: 2,
        apart: -1.9,
        stray: { across: 0.4, turn: 22 },
      },
      // And on along the edge itself, up to the red cliffs of the Lion Den.
      {
        points: [
          { x: 80.46, z: 130.28 },
          { x: 80.46, z: 121.08 },
        ],
        models: ['palm-thicket-a', 'palm-thicket-b'],
        overlap: 0.12,
        stray: { across: 0.05, turn: 4 },
      },
    ],
    sown: [
      // Strap-leaf and dry fennel where no water comes.
      { models: ['strap-leaf', 'dry-fennel'], perWindow: 5, spacing: 2, offWay: 0.3, drifts: { meters: 6, share: 0.4 } },
    ],
  },
  {
    sector: 'SunkenTemple',
    seed: 4201,
    laterLands: ['PirateShore', 'AestasHeart'],
    earth: 'desert-sand',
    // The court, the water and its banks, the mirrors, and the plinth behind the temple.
    clearings: [
      { x: 16.3, z: 180.54, radius: 5.2 },
      { x: 13.3, z: 184.04, radius: 4.4 },
      { x: 22.3, z: 182.04, radius: 5 },
      { x: 23.5, z: 176.54, radius: 1.6 },
      { x: 17.6, z: 190.44, radius: 1.8 },
      { x: 10, z: 170.04, radius: 2.4 },
    ],
    // Round the last lamp.
    worn: [{ x: 15.5, z: 181.44, radius: 1.2 }],
    rows: [
      // The dunes along the west run on from the Desert.
      {
        points: [
          { x: 2.6, z: 204.24 },
          { x: 4.2, z: 199.84 },
          { x: 2.6, z: 194.84 },
          { x: 4, z: 188.34 },
          { x: 2.5, z: 181.84 },
          { x: 3.8, z: 175.24 },
          { x: 2.6, z: 168.84 },
          { x: 3.6, z: 161.84 },
        ],
        models: ['sand-dune-a'],
        overlap: 0.27,
        lines: 2,
        apart: 1.9,
        stray: { across: 0.35, turn: 11 },
      },
      // A colonnade before them, sinking.
      {
        points: [
          { x: 6.6, z: 202.44 },
          { x: 6.4, z: 172.24 },
        ],
        models: ['temple-column-a', 'temple-column-b', 'temple-column-c'],
        overlap: -1.2,
        stray: { across: 0.25, turn: 30 },
      },
    ],
    sown: [
      // Strap-leaf where the ground is quiet, and fennel that dried where it stood.
      { models: ['strap-leaf'], perWindow: 5, spacing: 3, offWay: 0.1, drifts: { meters: 7, share: 0.55 } },
      { models: ['dry-fennel'], perWindow: 2.4, spacing: 3, offWay: 0.1, drifts: { meters: 7, share: 0.5 } },
    ],
  },
  {
    sector: 'Wastes',
    seed: 4101,
    laterLands: ['PirateShore', 'AestasHeart'],
    earth: 'pale-sand',
    // Round the pillar, the graves, the cart, the boots by the lake, the grave of the first to lie down, the lakes, and the sand along the north and west.
    clearings: [
      { x: 65.56, z: 185.34, radius: 4.2 },
      { x: 56.96, z: 180.84, radius: 4.6 },
      { x: 56.76, z: 171.44, radius: 3.2 },
      { x: 70.76, z: 193.84, radius: 2.8 },
      { x: 65.66, z: 173.54, radius: 2.2 },
      { x: 71.36, z: 176.44, radius: 3.4 },
      { x: 47.56, z: 189.04, radius: 3 },
      { x: 42.16, z: 168.44, radius: 3 },
      { x: 69.56, z: 165.04, radius: 2.8 },
      { x: 75.16, z: 164.84, radius: 2.8 },
      { x: 53.56, z: 164.44, radius: 2.8 },
      { x: 41.96, z: 183.84, radius: 2 },
      { x: 41.96, z: 175.84, radius: 2 },
    ],
    // Where Salinus works.
    worn: [{ x: 56.96, z: 181.04, radius: 1.5 }],
    rows: [
      // Salt towers along the east, where the land ends.
      {
        points: [
          { x: 79.96, z: 168.44 },
          { x: 81.16, z: 172.34 },
          { x: 79.26, z: 177.84 },
          { x: 80.96, z: 182.84 },
          { x: 79.16, z: 189.34 },
          { x: 81.06, z: 194.34 },
          { x: 79.56, z: 199.34 },
          { x: 80.76, z: 204.24 },
        ],
        models: ['salt-tower-a', 'salt-tower-b', 'salt-tower-c'],
        overlap: 0.22,
        lines: 2,
        apart: -1.9,
        stray: { across: 0.45, turn: 40 },
      },
      // And along the south, so that nobody walks on to the sea from here.
      {
        points: [
          { x: 40.16, z: 203.84 },
          { x: 45.46, z: 202.44 },
          { x: 50.46, z: 203.94 },
          { x: 55.96, z: 202.34 },
          { x: 60.96, z: 203.94 },
          { x: 66.96, z: 202.54 },
          { x: 71.96, z: 203.84 },
          { x: 77.96, z: 202.84 },
        ],
        models: ['salt-tower-a', 'salt-tower-c', 'salt-tower-b'],
        overlap: 0.22,
        lines: 2,
        apart: 1.8,
        stray: { across: 0.4, turn: 40 },
      },
      // And two that stand further in, before them.
      {
        points: [
          { x: 44.76, z: 199.04 },
          { x: 49.76, z: 199.44 },
        ],
        models: ['salt-tower-c', 'salt-tower-a'],
        overlap: 0.1,
        stray: { across: 0.5, turn: 40 },
      },
      {
        points: [
          { x: 64.16, z: 198.84 },
          { x: 67.96, z: 198.24 },
          { x: 70.56, z: 199.04 },
        ],
        models: ['salt-tower-c', 'salt-tower-b'],
        overlap: 0.1,
        stray: { across: 0.6, turn: 40 },
      },
    ],
    sown: [
      // Plates of crust the heat has lifted, in fields where one has pushed up the next, off every way.
      { models: ['salt-crust-a', 'salt-crust-b'], perWindow: 26, spacing: 1.75, offWay: 0.2, drifts: { meters: 5, share: 0.3 } },
    ],
  },
  {
    sector: 'PirateShore',
    seed: 5101,
    earth: 'pale-sand',
    // Before the wreck's door and the hut's, round Nauta and his boats, the jetty, the false lanterns, the captain's lookout, and the sea.
    clearings: [
      { x: 17.1, z: 226.842, radius: 2.2 },
      { x: 31.2, z: 223.6, radius: 2 },
      { x: 19.6, z: 210, radius: 3 },
      { x: 29.6, z: 226.2, radius: 2 },
      { x: 21.8, z: 225.742, radius: 1.4 },
      { x: 33.6, z: 225.8, radius: 1.4 },
      { x: 9.6, z: 223.7, radius: 1.4 },
      { x: 36.2, z: 219.1, radius: 1.4 },
      { x: 11.6, z: 213, radius: 2.6 },
      { x: 2, z: 238.4, radius: 9.4 },
      { x: 8, z: 238.4, radius: 9.4 },
      { x: 14, z: 238.4, radius: 9.4 },
      { x: 20, z: 238.4, radius: 9.4 },
      { x: 26, z: 238.4, radius: 9.4 },
      { x: 32, z: 238.4, radius: 9.4 },
      { x: 38, z: 238.4, radius: 9.4 },
    ],
    worn: [],
    sown: [
      // Dune grass in the lee of the rock and the dunes, blown flat where nothing shelters it.
      {
        models: ['dune-grass-a', 'dune-grass-c'],
        perWindow: 110,
        spacing: 0.9,
        offWay: 0.1,
        beside: { models: ['sea-cliff-a', 'sea-cliff-b', 'sea-cliff-end', 'sand-dune-b', 'sand-dune-c', 'wreckers-hut'], reach: 1.1 },
        drifts: { meters: 4, share: 0.6 },
      },
      { models: ['dune-grass-b', 'dune-grass-c'], perWindow: 14, spacing: 1.3, offWay: 0.3, drifts: { meters: 5, share: 0.24 } },
    ],
  },
  {
    sector: 'AestasHeart',
    seed: 5201,
    earth: 'pale-sand',
    // Round Litora's place and the stakes, and the sea.
    clearings: [
      { x: 46.36, z: 211.2, radius: 2 },
      { x: 47.96, z: 218.3, radius: 0.9 },
      { x: 45.86, z: 217.5, radius: 0.9 },
      { x: 43.76, z: 216.8, radius: 0.9 },
      { x: 49.96, z: 219.2, radius: 0.9 },
      { x: 42.96, z: 238.4, radius: 9.4 },
      { x: 48.96, z: 238.4, radius: 9.4 },
      { x: 54.96, z: 238.4, radius: 9.4 },
      { x: 60.96, z: 238.4, radius: 9.4 },
      { x: 66.96, z: 238.4, radius: 9.4 },
      { x: 72.96, z: 238.4, radius: 9.4 },
      { x: 78.96, z: 238.4, radius: 9.4 },
    ],
    // Where Litora stands.
    worn: [{ x: 47.26, z: 211.9, radius: 1.1 }],
    sown: [
      // Dune grass under the cliffs, above the tide's reach, blown flat where nothing shelters it.
      {
        models: ['dune-grass-a', 'dune-grass-c'],
        perWindow: 160,
        spacing: 0.9,
        offWay: -0.2,
        beside: { models: ['pale-cliff-a', 'pale-cliff-b', 'pale-cliff-end', 'sun-frame', 'sea-stone'], reach: 1.2 },
      },
      { models: ['dune-grass-b', 'dune-grass-c'], perWindow: 26, spacing: 1.2, offWay: -0.1, drifts: { meters: 4, share: 0.5 } },
    ],
  },
];
