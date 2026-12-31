import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { COIN, OUTDOOR_SPACE_ID, buildSpaceCollision, bundledModelRegistry, groundHeightAt, groundHeightUnder, seededSequence } from '@somnio/core';
import type { Point, SpaceCollision } from '@somnio/core';
import { CoinPile, coinMesh } from '@/scene/coinPiles';
import { BURST_ARC, THROW_ARC } from '@/scene/lootMarkers';
import { fadeOut } from '@/scene/fadeOut';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';

/** An amount of each size. */
const AMOUNTS = [10, 44, 120, 600];
/** Fine enough that a coin comes within a few millimeters of where it touches down. */
const STEP_SECONDS = 1 / 240;
const RIM_POINTS = 16;
const MOST_TIPPED_DEGREES = 13;
/** More than a coin climbs in one such step as it slides up the steepest mound, and less than the lowest stair. */
const MOST_CLIMBED_METERS = 0.03;

const registry = bundledModelRegistry();

function groundOf(...placed: { modelId: string; yaw: number }[]): SpaceCollision {
  const placements = placed.map(({ modelId, yaw }, index) => ({ id: `ground-${index}`, modelId, x: 10, z: 10, yaw, elevation: 0 }));
  return buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [outdoorSector('Field', { x: 0, z: 0 }, { placements })] }, registry);
}

/** Paving, grass, and sand all lie level. The mound is a steep one, and the steps rise 9 cm each. */
const GROUNDS: [string, SpaceCollision][] = [
  ['level ground', groundOf()],
  ['a mound', groundOf({ modelId: 'old-snow-a', yaw: 20 })],
  ['steps', groundOf({ modelId: 'temple-steps-a', yaw: 30 })],
  ['the corner of steps', groundOf({ modelId: 'temple-steps-corner', yaw: 65 })],
];

const coinModel = (): THREE.Object3D =>
  new THREE.Mesh(new THREE.CylinderGeometry(COIN.radius, COIN.radius, COIN.thickness, 16).translate(0, COIN.thickness / 2, 0));
const pouchModel = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4).translate(0, 0.2, 0));

function pileOn(collision: SpaceCollision, amount: number, seed: number, { x, z }: Point): { pile: CoinPile; coins: THREE.InstancedMesh } {
  const at = { x, z, height: groundHeightAt(collision, { x, z }) };
  const pile = new CoinPile(amount, seed, at, { coin: coinModel(), pouch: pouchModel() }, (point, radius) => groundHeightUnder(collision, point, radius));
  pile.root.position.set(at.x, at.height, at.z);
  return { pile, coins: pile.root.children[0] as THREE.InstancedMesh };
}

/** The matrix each coin is drawn with, in the world. */
function drawnCoins(pile: CoinPile, coins: THREE.InstancedMesh): THREE.Matrix4[] {
  pile.root.updateMatrixWorld(true);
  return Array.from({ length: coins.count }, (_, index) => {
    const matrix = new THREE.Matrix4();
    coins.getMatrixAt(index, matrix);
    return matrix.premultiply(coins.matrixWorld);
  });
}

/** How far the lowest point of a coin's underside, at its middle or round its rim, is drawn over the ground there. */
function overGround(collision: SpaceCollision, coin: THREE.Matrix4): number {
  const point = new THREE.Vector3();
  let lowest = Infinity;
  for (let index = 0; index <= RIM_POINTS; index += 1) {
    const angle = (index / RIM_POINTS) * Math.PI * 2;
    const radius = index === RIM_POINTS ? 0 : COIN.radius;
    point.set(radius * Math.sin(angle), 0, radius * Math.cos(angle)).applyMatrix4(coin);
    lowest = Math.min(lowest, point.y - groundHeightAt(collision, point));
  }
  return lowest;
}

const facing = (coin: THREE.Matrix4): THREE.Vector3 => new THREE.Vector3(0, 1, 0).transformDirection(coin);
const heightOf = (coin: THREE.Matrix4): number => coin.elements[13];

describe('a pile of coins', () => {
  it('lies on the ground under every coin, on level ground, on a mound, and over the edges of steps', () => {
    const sunk: unknown[] = [];
    /** The piles whose lowest coin lies clear of the ground. */
    const hanging: unknown[] = [];
    let looked = 0;
    const random = seededSequence(1);
    for (const [ground, collision] of GROUNDS) {
      for (const amount of AMOUNTS) {
        for (let seed = 0; seed < 40; seed += 1) {
          const { pile, coins } = pileOn(collision, amount, seed, { x: 8.5 + random() * 3, z: 8.5 + random() * 3 });
          const overs = drawnCoins(pile, coins).map((coin) => overGround(collision, coin));
          looked += overs.length;
          for (const over of overs) if (!(over >= 0.005)) sunk.push([ground, amount, seed, over]);
          if (!(Math.min(...overs) < 0.015)) hanging.push([ground, amount, seed, Math.min(...overs)]);
        }
      }
    }
    expect(sunk).toEqual([]);
    expect(looked).toBeGreaterThan(10_000);
    expect(hanging).toEqual([]);
  });

  it('comes down with every coin over the ground and within 13 degrees of its rest from its first touch on, none sliding over a step it could only jump, and lies as it was laid', () => {
    const wrong: unknown[] = [];
    let touched = 0;
    const random = seededSequence(2);
    for (const [ground, collision] of GROUNDS) {
      for (const amount of AMOUNTS) {
        for (const arc of [THROW_ARC.coins, BURST_ARC.coins]) {
          for (let seed = 0; seed < 6; seed += 1) {
            const { pile, coins } = pileOn(collision, amount, seed, { x: 9 + random() * 2, z: 9 + random() * 2 });
            const rests = drawnCoins(pile, coins);
            const from = new THREE.Vector3(1, 0.55, -0.6);
            /** Each coin's height a frame ago, whether it rose out of its flight's fall, and so has touched, and whether it falls. */
            const tracks = rests.map(() => ({ height: -Infinity, falls: false, down: false }));
            let elapsed = 0;
            while (pile.fly(elapsed, from, arc)) {
              drawnCoins(pile, coins).forEach((coin, index) => {
                const track = tracks[index]!;
                const height = heightOf(coin);
                if (track.down && Math.abs(height - track.height) > MOST_CLIMBED_METERS) wrong.push([ground, amount, seed, index, elapsed, 'jumped']);
                if (track.falls && height > track.height) track.down = true;
                track.falls = height < track.height;
                track.height = height;
                if (!track.down) return;
                const tipped = THREE.MathUtils.radToDeg(facing(coin).angleTo(facing(rests[index]!)));
                const over = overGround(collision, coin);
                if (!(tipped <= MOST_TIPPED_DEGREES && over >= 0.005)) wrong.push([ground, amount, seed, index, elapsed, tipped, over]);
              });
              elapsed += STEP_SECONDS;
              expect(elapsed).toBeLessThan(3);
            }
            touched += tracks.filter(({ down }) => down).length;
            drawnCoins(pile, coins).forEach((coin, index) => {
              if (!coin.equals(rests[index]!)) wrong.push([ground, amount, seed, index, 'moved']);
            });
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(touched).toBeGreaterThan(3_000);
  }, 60_000);

  it('is drawn the same each time from one seed, and otherwise from another', () => {
    const [, level] = GROUNDS[0]!;
    const matrices = (seed: number): number[] => [...pileOn(level, 44, seed, { x: 10, z: 10 }).coins.instanceMatrix.array];
    expect(matrices(7)).toEqual(matrices(7));
    expect(matrices(7)).not.toEqual(matrices(8));
  });

  it("reaches as far as its coins do, not as far as a turned coin's own box", () => {
    const { pile, coins } = pileOn(GROUNDS[0]![1], 120, 3, { x: 10, z: 10 });
    const point = new THREE.Vector3();
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(Math.SQRT1_2, 0, Math.SQRT1_2), new THREE.Vector3(0, 0, 1)]) {
      let farthest = -Infinity;
      for (const coin of drawnCoins(pile, coins)) {
        for (let degrees = 0; degrees < 360; degrees += 1) {
          const angle = THREE.MathUtils.degToRad(degrees);
          for (const y of [0, COIN.thickness]) {
            point.set(COIN.radius * Math.sin(angle), y, COIN.radius * Math.cos(angle)).applyMatrix4(coin);
            farthest = Math.max(farthest, point.sub(pile.root.position).dot(axis));
          }
        }
      }
      expect(pile.reachAlong(axis).to).toBeCloseTo(farthest, 4);
    }
  });

  it("reaches up to the top of a great many coins' pouch", () => {
    const pouch = pouchModel();
    const pile = new CoinPile(600, 1, { x: 0, z: 0, height: 0 }, { coin: coinModel(), pouch }, () => 0);
    expect(pile.root.children).toContain(pouch);
    expect(pile.reachAlong(new THREE.Vector3(0, 1, 0)).to).toBeCloseTo(new THREE.Box3().setFromObject(pouch).max.y, 6);
  });

  it('frees its instances alone, and shares what they are drawn from', () => {
    const coin = coinModel() as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const [geometry, material] = [vi.spyOn(coin.geometry, 'dispose'), vi.spyOn(coin.material, 'dispose')];
    const pile = new CoinPile(44, 1, { x: 0, z: 0, height: 0 }, { coin, pouch: undefined }, () => 0);
    const coins = pile.root.children[0] as THREE.InstancedMesh;
    expect([coins.geometry, coins.material]).toEqual([coin.geometry, coin.material]);
    const freed = vi.fn();
    coins.addEventListener('dispose', freed);
    pile.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(geometry).not.toHaveBeenCalled();
    expect(material).not.toHaveBeenCalled();
  });

  it('fades as one mesh, its shadow gone from halfway out', () => {
    const coins = coinMesh(coinModel());
    coins.castShadow = true;
    const { material } = coins;
    const fade = fadeOut(coins);
    fade.to(0.75);
    expect(coins.material).toMatchObject({ transparent: true, opacity: 0.25 });
    expect(coins.castShadow).toBe(false);
    expect(coins.instanceColor).not.toBeNull();
    fade.end(true);
    expect([coins.material === material, coins.castShadow]).toEqual([true, true]);
  });
});
