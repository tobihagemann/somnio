import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bundledModelRegistry } from '@somnio/core';
import type { BaseItemId } from '@somnio/core';
import type { Outfit } from '@somnio/protocol';
import { CLIP_TRANSITION_DURATION, DRAW_CONTACT_SECONDS, SHEATHE_CONTACT_SECONDS } from '@/scene/animation';
import { EMPTY_HANDS, JoinedGaits, joinGait } from '@/scene/carryGaits';
import type { CarryGaits } from '@/scene/carryGaits';
import { WorldScene } from '@/scene/worldScene';
import { clientEntity } from './helpers/worldFixture';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';

/** A dreamer goes with what their hands hold: the parts for the pair of hands, on the legs of the body's own gait. */

const FRAME = 1 / 60;
const HOME = { x: 10, z: 10 };
const GAITS = ['Walking_A', 'Running_A', 'Sneaking', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right'];
const LEGS = ['hips', 'upperlegl', 'upperlegr'];
const SECONDS = 0.5;

const turned = (degrees: number): number[] => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(degrees)).toArray();

/** A turn that swings by `degrees` over the loop, about `from`. */
const swinging = (bone: string, degrees: number, from = 0): THREE.KeyframeTrack =>
  new THREE.QuaternionKeyframeTrack(
    `${bone}.quaternion`,
    [0, SECONDS / 2, SECONDS],
    [...turned(from - degrees), ...turned(from + degrees), ...turned(from - degrees)],
  );

/** How far each pair of hands holds the right arm forward, by which a test tells which one a body goes by. */
const PAIRS = { 'blade+': 10, 'heavy+': 20, 'light+': 30, '+shield': 40, 'blade+shield': 50, '+light': 60, 'blade+blade': 70, 'heavy+staff': 80 };

const CARRY_GAITS: CarryGaits = {
  clips: GAITS.map(
    (name) =>
      new THREE.AnimationClip(
        name,
        SECONDS,
        Object.values(PAIRS).map((at, index) => swinging(`upperarmr_${index}`, 2, at)),
      ),
  ),
  pairs: Object.fromEntries(Object.keys(PAIRS).map((pair, index) => [pair, [`upperarmr_${index}`]])),
};

const CLIPS = [
  new THREE.AnimationClip(
    'Idle',
    1,
    [...LEGS, 'upperarmr'].map((bone) => swinging(bone, 0)),
  ),
  ...['Sheathe', 'Draw'].map((name) => new THREE.AnimationClip(name, name === 'Draw' ? 15 / 24 : 17 / 24, [swinging('spine', 0)])),
  ...GAITS.map((name) => new THREE.AnimationClip(name, SECONDS, [...LEGS.map((bone, index) => swinging(bone, 20 + index)), swinging('upperarmr', 45, -20)])),
];

function body(): THREE.Object3D {
  const bones = Object.fromEntries(
    ['hips', 'spine', 'upperarmr', 'handslotr', 'handslotl', 'upperlegl', 'upperlegr'].map((name) => [name, Object.assign(new THREE.Bone(), { name })]),
  );
  bones['hips']!.add(bones['spine']!, bones['upperlegl']!, bones['upperlegr']!);
  bones['spine']!.add(bones['upperarmr']!, bones['handslotl']!);
  bones['upperarmr']!.add(bones['handslotr']!);
  return new THREE.Object3D().add(bones['hips']!);
}

const outfit = (main?: BaseItemId, off?: BaseItemId): Outfit => [
  ...(main === undefined ? [] : [{ slot: 'mainHand' as const, baseId: main, tier: 1 as const }]),
  ...(off === undefined ? [] : [{ slot: 'offHand' as const, baseId: off, tier: 1 as const }]),
];

function withDreamer(held: Outfit, carryGaits: () => CarryGaits | undefined = () => CARRY_GAITS): WorldScene {
  const world = new WorldScene(
    stubModelAssets({ character: () => body(), hand: () => new THREE.Object3D(), clipsFor: () => CLIPS, carryGaits }),
    bundledModelRegistry(),
    1,
    false,
    () => 0,
  );
  world.placeEntity(
    clientEntity({ id: 'peer', kind: 'peer', people: 'vigils', characterModelId: 'dreamer-vigils', position: HOME, gait: 'run', outfit: held }),
  );
  world.tick(FRAME);
  return world;
}

/** Moves the dreamer on for a frame along `travel`, facing north. */
function step(world: WorldScene, travel = 0): void {
  const { x, z } = entityStateOf(world, 'peer').position;
  const toward = THREE.MathUtils.degToRad(travel);
  world.updatePosition('peer', { x: x + Math.sin(toward) * 0.02, z: z + Math.cos(toward) * 0.02 }, 0, travel);
  world.tick(FRAME);
}

/** The pair of hands the clip a body rises into was joined for. */
function pairOf(world: WorldScene): string {
  const { action } = entityStateOf(world, 'peer');
  const arm = action!.getClip().tracks.find(({ name }) => name === 'upperarmr.quaternion')!;
  return Object.keys(PAIRS).find((_, index) => CARRY_GAITS.clips.some(({ tracks }) => tracks[index]!.values === arm.values)) ?? EMPTY_HANDS;
}

const turnOf = (world: WorldScene, bone: string): THREE.Quaternion => entityStateOf(world, 'peer').modelHolder.getObjectByName(bone)!.quaternion.clone();

describe('a gait joined with the parts for a pair of hands', () => {
  const [gait, turns] = [CLIPS.find(({ name }) => name === 'Running_A')!, CARRY_GAITS.clips.find(({ name }) => name === 'Running_A')!];

  it("keeps the gait's very own tracks but on the bones of the parts, and its name and length, which its footsteps and its pace go by", () => {
    const joined = joinGait(gait, turns, ['upperarmr_3']);
    expect([joined.name, joined.duration]).toEqual([gait.name, gait.duration]);
    for (const track of gait.tracks) expect(joined.tracks.includes(track)).toBe(track.name !== 'upperarmr.quaternion');
    const arm = joined.tracks.filter(({ name }) => name === 'upperarmr.quaternion');
    expect(arm).toHaveLength(1);
    expect(arm[0]!.values).toBe(turns.tracks[3]!.values);
  });

  it('refuses a part the pack does not carry', () => {
    expect(() => joinGait(gait, turns, ['upperarmr_99'])).toThrow(/turns no upperarmr_99/);
  });

  it('is made once for every body of a model, and leaves empty hands and other clips as they are', () => {
    const joined = new JoinedGaits();
    expect(joined.with(gait, 'blade+', CARRY_GAITS)).toBe(joined.with(gait, 'blade+', CARRY_GAITS));
    expect(joined.with(gait, 'blade+', CARRY_GAITS)).not.toBe(joined.with(gait, 'heavy+', CARRY_GAITS));
    expect(joined.with(gait, EMPTY_HANDS, CARRY_GAITS)).toBe(gait);
    expect(joined.with(CLIPS[0]!, 'blade+', CARRY_GAITS)).toBe(CLIPS[0]);
  });
});

describe('what the hands of a dreamer on the move hold', () => {
  it.each<[string, Outfit, string]>([
    ['nothing', outfit(), EMPTY_HANDS],
    ['a sword', outfit('sword'), 'blade+'],
    ['a war axe', outfit('war-axe'), 'heavy+'],
    ['a dagger', outfit('dagger'), 'light+'],
    ['a shield alone', outfit(undefined, 'shield'), '+shield'],
    ['a saber and a skull shield', outfit('sabre', 'skull-shield'), 'blade+shield'],
    ['a moonstone alone', outfit(undefined, 'moonstone'), '+light'],
    ['two blades', outfit('sword', 'sabre'), 'blade+blade'],
    ['a mace and a staff', outfit('mace', 'skull-staff'), 'heavy+staff'],
  ])('%s says how they go', (_, held, pair) => {
    const world = withDreamer(held);
    for (const travel of [0, 180, 90, 270]) {
      step(world, travel);
      expect(pairOf(world)).toBe(pair);
    }
  });

  it('counts for nothing put away', () => {
    const world = withDreamer(outfit('mace'));
    world.updatePosture('peer', { sheathed: true });
    for (let k = 0; k < 60; k++) step(world);
    expect(pairOf(world)).toBe(EMPTY_HANDS);
  });

  it('is followed as soon as the parts are here', () => {
    const here: CarryGaits[] = [];
    const world = withDreamer(outfit('mace'), () => here[0]);
    step(world);
    expect(pairOf(world)).toBe(EMPTY_HANDS);
    here.push(CARRY_GAITS);
    step(world);
    expect(pairOf(world)).toBe('heavy+');
  });
});

describe('a change of what the hands hold on the way', () => {
  /** Goes on for a while beside a dreamer who changes nothing, and answers the arm's largest turn in a frame. */
  function beside(world: WorldScene, travel: number, frames: number): number {
    const same = withDreamer(outfit('sword'));
    for (const each of [world, same]) {
      each.updateGait('peer', 'jog');
      for (let k = 0; k < 20; k++) step(each, travel);
    }
    change(world);
    let last = turnOf(world, 'upperarmr');
    let most = 0;
    for (let k = 0; k < frames; k++) {
      if (k === 4) change(world, outfit('sword'));
      if (k === 7) change(world);
      step(world, travel);
      step(same, travel);
      for (const leg of LEGS) expect(turnOf(world, leg).angleTo(turnOf(same, leg))).toBeLessThan(1e-3);
      const arm = turnOf(world, 'upperarmr');
      most = Math.max(most, arm.angleTo(last));
      last = arm;
    }
    return THREE.MathUtils.radToDeg(most);
  }
  const change = (world: WorldScene, held = outfit('mace')): void => world.updateOutfit('peer', held);

  it.each([0, 180, 90])('leaves the legs where they were, and fades the arm over, however soon it is changed back, going toward %i degrees', (travel) => {
    const world = withDreamer(outfit('sword'));
    // The two hold the arm 10 degrees apart, which it may cover over the fade, beside its own swing of 8 degrees a loop.
    expect(beside(world, travel, 40)).toBeLessThan((10 * FRAME) / CLIP_TRANSITION_DURATION + 1);
    expect(pairOf(world)).toBe('heavy+');
    expect(entityStateOf(world, 'peer').mixer!.stats.actions.inUse).toBe(1);
  });

  it('comes at the contact as the hands put it away and draw it again', () => {
    const world = withDreamer(outfit('mace'));
    step(world);
    const framesUntil = (pair: string): number => {
      let frames = 0;
      while (pairOf(world) !== pair && frames < 60) {
        step(world);
        frames += 1;
      }
      return frames;
    };
    world.updatePosture('peer', { sheathed: true });
    expect(framesUntil(EMPTY_HANDS) * FRAME).toBeCloseTo(SHEATHE_CONTACT_SECONDS, 1);
    for (let k = 0; k < 40; k++) step(world);
    world.updatePosture('peer', {});
    expect(framesUntil('heavy+') * FRAME).toBeCloseTo(DRAW_CONTACT_SECONDS, 1);
  });
});
