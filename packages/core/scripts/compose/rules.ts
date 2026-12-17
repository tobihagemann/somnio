import type { Point } from '../../src/geometry.ts';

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

/** A line the generator keeps every placement's crown off, for `radius` either side. It is a route widened by `CORRIDOR`, or a line a splash figure walks. */
export interface KeepOut {
  points: Point[];
  radius: number;
}

export interface LandRules {
  sector: string;
  seed: number;
  /** Ground that stays open: no cluster and no loose prop. */
  clearings: Circle[];
  /** Worn patches of dirt on the ground. */
  worn: Circle[];
  /** Clusters per dressed 8 x 8 m window, and how many trees each holds. */
  clustersPerWindow: number;
  clusterTrees: [min: number, max: number];
  clusterRadius: number;
  /** Loose bushes and rocks per dressed 8 x 8 m window. */
  propsPerWindow: number;
  trees: string[];
  bushes: string[];
  rocks: string[];
}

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
    id: 'gen-road-south',
    materialId: 'dirt-path',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 20.48, z: 40.96 },
      { x: 20.9, z: 51 },
      { x: 19.8, z: 61 },
      { x: 20.3, z: 71.68 },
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
      // Winding through the Jungle between its roots and giant leaves, then north out of it.
      { x: 210.9, z: 20.48 },
      { x: 215.6, z: 23.8 },
      { x: 222.16, z: 20.36 },
      { x: 221.08, z: 14.61 },
      { x: 225.6, z: 9.3 },
      { x: 221.44, z: 5.5 },
      { x: 221.44, z: 0 },
      // Up through Ver's Heart to the great bloom she rests on.
      { x: 220.12, z: -5.36 },
      { x: 223.62, z: -10.71 },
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
    // From the south-bank trail down to the old ford.
    id: 'gen-trail-thaw-ford',
    materialId: 'dirt-path',
    radius: 0.8,
    opacity: 0.9,
    points: [
      { x: 147.2, z: -14.36 },
      { x: 147.2, z: -16.56 },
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
    // From the south edge of Bee Fields into Blossom Wood, to the woodcutter's clearing.
    id: 'gen-trail-blossom-wood',
    materialId: 'dirt-path',
    radius: 0.6,
    opacity: 0.85,
    points: [
      { x: 100.9, z: 40 },
      { x: 100.3, z: 45 },
      { x: 98.9, z: 49.6 },
      { x: 98, z: 53.2 },
    ],
  },
  {
    id: 'gen-street-north-south',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 20.48, z: 0 },
      { x: 20.48, z: 40.96 },
    ],
  },
  {
    id: 'gen-street-west-east',
    materialId: 'cobble-town',
    radius: 1.6,
    opacity: 1,
    points: [
      { x: 0, z: 20.48 },
      { x: 40.96, z: 20.48 },
    ],
  },
];

/** The town's cobbled streets. */
export const STREETS = ROADS.filter((road) => road.materialId === 'cobble-town');

/** How far past its own width every route keeps the crowns of generated placements. */
export const CORRIDOR = 1.5;

/** How a door path, an opening path, and a link are painted; their points are routed. */
export const DOOR_PATH = { materialId: 'dirt-path', radius: 0.8, opacity: 0.9 } as const;

export interface Opening {
  id: string;
  inside: Point;
}

/** The town's compound openings no door path runs through, each with a point just inside its yard. */
export const OPENINGS: Opening[] = [
  { id: 'gen-opening-nw-south', inside: { x: 9.28, z: 13.4 } },
  { id: 'gen-opening-sw-north', inside: { x: 9.28, z: 27.6 } },
];

export interface Link {
  id: string;
  /** The door whose arrival point the path starts at. */
  from: string;
  /** The door whose path it ends on. */
  to: string;
}

/** The town's compounds whose two door paths do not meet. */
export const LINKS: Link[] = [
  { id: 'gen-link-ne', from: 'to-edariashop', to: 'to-edarialibrary' },
  { id: 'gen-link-se', from: 'to-edariaarena', to: 'to-edariafighterhall' },
];

/** The square round the well, paved. */
export const PLAZA = { id: 'gen-plaza', materialId: 'cobble-town', center: { x: 20.48, z: 20.48 }, radius: 3.6 } as const;

/**
 * The splash reel's outdoor figures, walking where `packages/web/src/splash/reel.ts` has them walk
 * and standing where it stands them. The reel's test proves its paths legal against the composed
 * lands, so this list and the reel must move together.
 */
export const SPLASH_KEEP_OUTS: KeepOut[] = [
  {
    radius: 1,
    points: [
      { x: 9, z: 20.5 },
      { x: 16, z: 20.5 },
      { x: 17.6, z: 23 },
      { x: 17.6, z: 27 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 23.5, z: 14 },
      { x: 23.5, z: 17 },
      { x: 26, z: 18.5 },
      { x: 31, z: 18.5 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 29.5, z: 22.6 },
      { x: 23, z: 22.6 },
      { x: 18, z: 22.6 },
      { x: 13, z: 21 },
    ],
  },
  {
    radius: 1,
    points: [
      { x: 22.5, z: 19 },
      { x: 22.5, z: 9.3 },
      { x: 30, z: 9.3 },
    ],
  },
  { radius: 1.5, points: [{ x: 21.8, z: 22.8 }] },
  {
    radius: 1,
    points: [
      { x: 24, z: -52.5 },
      { x: 26.5, z: -51 },
      { x: 24.5, z: -49.5 },
      { x: 25.77, z: -47.79 },
      { x: 23.5, z: -50 },
    ],
  },
  { radius: 1.2, points: [{ x: 25, z: -48.1 }] },
  {
    radius: 1,
    points: [
      { x: 22.5, z: -45 },
      { x: 25.65, z: -48.13 },
    ],
  },
];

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
    seed: 1801,
    // Open ground round the dry well and round Verna by the road.
    clearings: [
      { x: 59.96, z: 30.5, radius: 2.6 },
      { x: 45.6, z: 17, radius: 2.6 },
    ],
    worn: [
      { x: 46.2, z: 18.4, radius: 1 },
      { x: 60.3, z: 29.1, radius: 0.9 },
    ],
    clustersPerWindow: 1.6,
    clusterTrees: [1, 3],
    clusterRadius: 2.4,
    propsPerWindow: 6,
    trees: ['bloom-tree-a', 'bloom-tree-b', 'bloom-tree-c', 'bloom-tree-d'],
    bushes: ['hawthorn-c'],
    rocks: ['petal-drift-a', 'petal-drift-b', 'petal-drift-c'],
  },
  {
    sector: 'BlossomWood',
    seed: 1901,
    // Open ground round Lupinus's chopping block, where the trail ends.
    clearings: [{ x: 97.12, z: 56.36, radius: 3.6 }],
    worn: [
      { x: 96.7, z: 57.2, radius: 1.2 },
      { x: 98.2, z: 55.4, radius: 0.8 },
    ],
    clustersPerWindow: 2.2,
    clusterTrees: [2, 3],
    clusterRadius: 2.6,
    propsPerWindow: 5,
    trees: ['wood-cherry-a', 'wood-cherry-b', 'wood-cherry-c', 'wood-apple-a', 'wood-apple-b', 'wood-apple-c'],
    bushes: ['wood-fern-a', 'wood-fern-b'],
    rocks: ['wood-stump-a', 'wood-stump-b', 'wood-stump-c', 'wood-fern-a', 'wood-fern-b'],
  },
  {
    sector: 'AutumnWood',
    seed: 1101,
    clearings: [
      { x: -72.88, z: -32.96, radius: 4 },
      { x: -66.88, z: -7.96, radius: 3.5 },
    ],
    worn: [
      { x: -65.88, z: -16.96, radius: 1.4 },
      { x: -54.88, z: -23.46, radius: 1.1 },
    ],
    clustersPerWindow: 2.5,
    clusterTrees: [2, 4],
    clusterRadius: 2.6,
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
    sector: 'EdariaSquare',
    seed: 1201,
    clearings: [],
    worn: [
      { x: 18.2, z: 8, radius: 1.2 },
      { x: 23, z: 32.5, radius: 1.3 },
      { x: 8, z: 22.5, radius: 1 },
    ],
    clustersPerWindow: 2,
    clusterTrees: [1, 2],
    clusterRadius: 1.6,
    propsPerWindow: 6,
    trees: ['tree-1-a', 'tree-3-a', 'tree-5-a'],
    bushes: ['bush-2-b', 'bush-3-a'],
    rocks: ['rock-1-a'],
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
    clustersPerWindow: 2.5,
    clusterTrees: [2, 4],
    clusterRadius: 2.6,
    propsPerWindow: 7,
    trees: ['tree-1-c', 'tree-2-b', 'tree-2-c', 'tree-6-a', 'tree-7-a', 'pine-tree', 'tree-5-a'],
    bushes: ['bush-2-b', 'bush-2-d', 'bush-4-a'],
    rocks: ['rock-1-a', 'rock-1-d', 'rock-3-a'],
  },
  {
    sector: 'SouthMeadow',
    seed: 1501,
    clearings: [
      { x: 12, z: 56, radius: 6 },
      { x: 29, z: 63, radius: 4 },
    ],
    worn: [{ x: 16, z: 47, radius: 1.2 }],
    ...MEADOW,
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
];
