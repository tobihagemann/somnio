import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOSS_MOVES, HANDLING, bundledModelRegistry, bundledSoundRegistry, movementBetween } from '@somnio/core';
import type { CueId, Point, ThingStanding } from '@somnio/core';
import type { Placement, SectorView, Thing, ThingVerb } from '@somnio/protocol';
import type { VoiceHandle } from '@/audio/soundEngine';
import { ClientWorld } from '@/client/clientWorld';
import { Movement, flameLevel, joinParts } from '@/scene/movements';
import { MOVING_SHADOW_LAYER } from '@/scene/sunSnapshots';
import { WorldScene } from '@/scene/worldScene';
import { interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { stubModelAssets } from './helpers/modelAssets';
import { patchedShader } from './helpers/patchedShader';
import { recordingRenderer } from './helpers/recordingRenderer';
import { clientEntity } from './helpers/worldFixture';
import { silentSink } from './helpers/silentSink';

const registry = bundledModelRegistry();
const FRAME = 1 / 60;

const movementOf = (from: string, to: string) => movementBetween(registry, from, to)!.movement;

/** A part that slides a meter along x while its movement of `seconds` runs, so where it stands says how far the movement has run. */
function slidingPart(seconds: number): { model: THREE.Object3D; clip: THREE.AnimationClip } {
  const part = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()), { name: 'Part' });
  return {
    model: new THREE.Object3D().add(part),
    clip: new THREE.AnimationClip('Move', seconds, [new THREE.VectorKeyframeTrack('Part.position', [0, seconds], [0, 0, 0, 1, 0, 0])]),
  };
}

interface LandOptions {
  things?: [id: string, modelId: string, doneModelId: string, verb?: ThingVerb][];
  /** What else the first thing changes. */
  also?: { id: string; modelId: string; doneModelId: string; after: number }[];
  room?: boolean;
  /** Where the land lies, and how its placements are turned. */
  origin?: Point;
  yaw?: number;
  reducedMotion?: boolean;
  /** Whether the movements' models are here. */
  loaded?: boolean;
}

/** The player beside the things of a land, each open to them, with what is drawn and heard as the seconds run. */
function land({
  things = [['bell', 'wake-bell', 'wake-bell-rung', 'ring']],
  also,
  room = false,
  origin = { x: 0, z: 0 },
  yaw = 0,
  reducedMotion = false,
  loaded = true,
}: LandOptions = {}) {
  const clock = { ms: 0 };
  const clips = new Map<THREE.Object3D, THREE.AnimationClip[]>();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const assets = stubModelAssets({
    object: (id) => Object.assign(new THREE.Mesh(box, new THREE.MeshStandardMaterial()), { name: id }),
    prototypeMeshes: () => [{ geometry: box, material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4() }],
    movement: (stem) => {
      if (!loaded) return undefined;
      const { model, clip } = slidingPart(registry.movements.find((movement) => movement.stem === stem)!.seconds);
      clips.set(model, [clip]);
      return model;
    },
    clipsFor: (root) => clips.get(root) ?? [],
  });
  const scene = new WorldScene(assets, registry, 16 / 9, reducedMotion, () => clock.ms);
  const heard: { cue: CueId; at: number; from: object; stopped: boolean }[] = [];
  const prewarmed: CueId[] = [];
  let seconds = 0;
  scene.setSoundSink(
    silentSink({
      movements: bundledSoundRegistry().movements,
      prewarm: (cues) => void prewarmed.push(...cues),
      handled: (cue, from, landsIn) => {
        const sound = { cue, at: seconds + landsIn, from, stopped: false };
        heard.push(sound);
        const voice: VoiceHandle = { status: 'playing', stop: () => void (sound.stopped = true), cutIn: () => {} };
        return voice;
      },
    }),
  );
  const records = {
    placements: [...things.map(([id, modelId]) => ({ id, modelId })), ...(also ?? []).map(({ id, modelId }) => ({ id, modelId }))].map(
      ({ id, modelId }, index): Placement => ({ id, modelId, x: 5 + 2 * index, z: 5, yaw, elevation: 0 }),
    ),
    things: things.map(([id, , doneModelId, verb], index): Thing => ({
      id,
      placement: id,
      group: id,
      doneModelId,
      ...(verb === undefined ? {} : { verb }),
      ...(index > 0 || also === undefined ? {} : { also: also.map((piece) => ({ placement: piece.id, doneModelId: piece.doneModelId, after: piece.after })) }),
    })),
  };
  const sector: SectorView = room ? interiorSector('Land', records) : outdoorSector('Land', origin, records);
  scene.addSector(sector);
  scene.placeEntity(clientEntity({ id: 'self', position: { x: 5, z: 6 } }));
  scene.placeEntity(clientEntity({ id: 'peer', kind: 'peer', position: { x: 4, z: 6 } }));
  const standings = new Map<string, ThingStanding>(things.map(([id, , , verb]) => [`thing:Land/${id}`, verb === undefined ? 'scenery' : 'open']));
  const stand = (id: string, standing: ThingStanding, live = true): void => {
    standings.set(`thing:Land/${id}`, standing);
    scene.showThings(new Map(standings), live);
  };
  scene.showThings(new Map(standings));
  const verbOf = (id: string): ThingVerb => things.find(([thing]) => thing === id)![3]!;
  const handle = (id: string, state: 'begun' | 'broken' | 'done', entityId = 'self'): void => {
    // The server says how the quest stands before it says the thing is done.
    if (state === 'done' && entityId === 'self') stand(id, 'done');
    scene.showHandling({ entityId, thingId: `thing:Land/${id}`, verb: verbOf(id), state });
  };
  const run = (length: number): void => {
    for (let frame = Math.round(length / FRAME); frame > 0; frame -= 1) {
      seconds += FRAME;
      clock.ms += FRAME * 1000;
      scene.tick(FRAME);
    }
  };
  /** The still models the view shows, and how far each movement it shows has run, as a share of it. */
  const drawn = (): (string | number)[] => {
    const seen: (string | number)[] = [];
    scene.placementNode('Land', records.placements[0]!.id)!.parent!.traverseVisible((object) => {
      if (!(object as THREE.Mesh).isMesh || !object.layers.isEnabled(0)) return;
      seen.push(object.name === 'Part' ? object.position.x : object.name);
    });
    return seen;
  };
  return { scene, clock, run, drawn, heard, prewarmed, handle, stand };
}

describe('a thing the player handles', () => {
  it('moves from as its hands take hold until past its being done, and stands as its done model after', () => {
    const { run, drawn, handle } = land();
    const { start, seconds } = movementOf('wake-bell', 'wake-bell-rung');
    handle('bell', 'begun');
    run(start - 0.05);
    expect(drawn()).toEqual(['wake-bell']);
    run(HANDLING.ring.seconds - start + 0.05);
    expect(drawn()).toEqual([expect.closeTo((HANDLING.ring.seconds - start) / seconds, 1)]);
    handle('bell', 'done');
    run(1);
    expect(drawn()).toEqual([expect.closeTo((HANDLING.ring.seconds + 1 - start) / seconds, 1)]);
    run(seconds);
    expect(drawn()).toEqual(['wake-bell-rung']);
  });

  it('keeps its last shadow until the sun has captured the model that takes its place', () => {
    const { scene, run, drawn, handle } = land();
    const renderer = recordingRenderer();
    const casting = (): boolean => {
      let casts = false;
      scene.scene.traverse((object) => (casts ||= object.name === 'Part' && object.layers.isEnabled(MOVING_SHADOW_LAYER)));
      return casts;
    };
    const frame = (): void => {
      run(FRAME);
      scene.drawSunSnapshots(renderer);
    };
    for (let frames = 0; frames < 24; frames += 1) frame();
    handle('bell', 'begun');
    run(1);
    handle('bell', 'done');
    run(3);
    expect([drawn(), casting()]).toEqual([['wake-bell-rung'], true]);
    for (let frames = 0; frames < 24; frames += 1) frame();
    expect(casting()).toBe(false);
  });

  it('runs back to how it stood within 0.4 s once broken off, its sound stopped and the ones to come not played', () => {
    const { run, drawn, heard, handle } = land({ things: [['well', 'sand-well-buried', 'sand-well-cleared', 'dig']] });
    handle('well', 'begun');
    run(2.6);
    const [far] = drawn() as number[];
    handle('well', 'broken');
    run(0.1);
    expect(drawn()[0]).toBeLessThan(far!);
    expect(drawn()[0]).toBeGreaterThan(0);
    run(0.32);
    expect(drawn()).toEqual(['sand-well-buried']);
    run(2);
    expect(heard.map(({ cue, stopped }) => [cue, stopped])).toEqual([['handle-dig', true]]);
  });

  it('holds its last pose while the server has not said yet that it is done', () => {
    const { run, drawn, handle } = land({ things: [['mirror', 'sun-mirror', 'sun-mirror-turned', 'turn']] });
    handle('mirror', 'begun');
    run(2.6);
    expect(drawn()).toEqual([1]);
    handle('mirror', 'done');
    run(FRAME);
    expect(drawn()).toEqual(['sun-mirror-turned']);
  });

  it('goes on in its movement while the player is at the next', () => {
    const { run, drawn, handle } = land({
      things: [
        ['bell', 'wake-bell', 'wake-bell-rung', 'ring'],
        ['other', 'wake-bell', 'wake-bell-rung', 'ring'],
      ],
    });
    handle('bell', 'begun');
    run(1);
    handle('bell', 'done');
    handle('other', 'begun');
    run(1);
    const [one, other] = (drawn() as number[]).toSorted((a, b) => b - a);
    expect(one! - other!).toBeCloseTo(1 / 3.55, 1);
    handle('other', 'broken');
    run(0.5);
    expect(drawn()).toContain('wake-bell');
    run(2);
    expect(drawn().toSorted()).toEqual(['wake-bell', 'wake-bell-rung']);
  });

  it.each([
    ['under reduced motion', { reducedMotion: true }],
    ['while its movement is still to come', { loaded: false }],
  ])('changes as it is done %s, and sounds all the same', (_label, options) => {
    const { run, drawn, heard, handle } = land(options);
    handle('bell', 'begun');
    run(0.9);
    expect(drawn()).toEqual(['wake-bell']);
    run(0.1);
    handle('bell', 'done');
    expect(drawn()).toEqual(['wake-bell-rung']);
    expect(heard.map(({ cue }) => cue)).toEqual(['handle-bell']);
  });

  it('stands as the quests say once the tab stalled in the middle, whichever way it went', () => {
    for (const done of [true, false]) {
      const { clock, run, drawn, handle } = land();
      handle('bell', 'begun');
      run(0.8);
      clock.ms += 5000;
      if (done) handle('bell', 'done');
      run(FRAME);
      expect(drawn()).toEqual([done ? 'wake-bell-rung' : 'wake-bell']);
    }
  });

  it('stands as it did at once as its quest is given up in the middle', () => {
    const { run, drawn, handle, stand } = land();
    handle('bell', 'begun');
    run(1);
    handle('bell', 'done');
    run(1);
    stand('bell', 'scenery');
    expect(drawn()).toEqual(['wake-bell']);
  });

  it('moves for the player alone: others see it stand, and hear what the hands do', () => {
    const { run, drawn, heard, handle } = land({ things: [['bush', 'thorn-bush', 'thorn-bush-cut', 'cut']] });
    handle('bush', 'begun', 'peer');
    run(1.2);
    handle('bush', 'done', 'peer');
    run(2);
    expect(drawn()).toEqual(['thorn-bush']);
    expect(heard).toEqual([{ cue: 'handle-cut', at: expect.closeTo(0.5, 2), from: { subject: 'peer' }, stopped: false }]);
    handle('bush', 'begun');
    run(1.2);
    handle('bush', 'done');
    run(2);
    expect(heard.slice(1).map(({ cue }) => cue)).toEqual(['handle-cut', 'handle-branch']);
  });

  it('is answered from the north 8 s after the ferry bell was rung, long done and still, and by nobody for the others', () => {
    const { run, heard, handle } = land({ things: [['ferry', 'ferry-bell', 'ferry-bell-rung', 'ring']] });
    const [rung, answer] = bundledSoundRegistry().movements['MoveFerryBell']!;
    expect(answer!.at - rung!.at).toBeCloseTo(8, 1);
    for (const entityId of ['peer', 'self']) {
      handle('ferry', 'begun', entityId);
      run(HANDLING.ring.seconds);
      handle('ferry', 'done', entityId);
      run(answer!.at);
    }
    expect(heard.map(({ cue }) => cue)).toEqual(['handle-ferry-bell', 'handle-ferry-bell', 'handle-bell-answer']);
    expect(heard[2]).toMatchObject({ from: { at: { x: 5, z: 5 - answer!.north } }, stopped: false });
    expect(heard[2]!.at - heard[1]!.at).toBeCloseTo(8, 1);
  });

  it('is answered though the tab stalled in between, which cuts only what sounds of the movement it ends', () => {
    const { clock, run, heard, handle, prewarmed } = land({ things: [['ferry', 'ferry-bell', 'ferry-bell-rung', 'ring']] });
    handle('ferry', 'begun');
    expect(prewarmed).toEqual(['handle-ferry-bell', 'handle-bell-answer']);
    clock.ms += 2000;
    run(HANDLING.ring.seconds);
    handle('ferry', 'done');
    run(bundledSoundRegistry().movements['MoveFerryBell']![1]!.at);
    expect(heard).toMatchObject([{ cue: 'handle-bell-answer', at: expect.closeTo(9, 1), stopped: false }]);
  });

  it('is answered no more once the tab hid in between', () => {
    const { scene, run, heard, handle } = land({ things: [['ferry', 'ferry-bell', 'ferry-bell-rung', 'ring']] });
    handle('ferry', 'begun');
    run(HANDLING.ring.seconds);
    handle('ferry', 'done');
    scene.silenceSoundInFlight();
    run(bundledSoundRegistry().movements['MoveFerryBell']![1]!.at);
    expect(heard.map(({ cue }) => cue)).toEqual(['handle-ferry-bell']);
  });

  it('is found done, unmoved and unheard, as the quests come', () => {
    const { run, drawn, heard, stand } = land();
    stand('bell', 'done', false);
    expect(drawn()).toEqual(['wake-bell-rung']);
    run(1);
    expect(heard).toEqual([]);
  });

  it('leaves nothing behind as its sector goes in the middle', () => {
    const { scene, run, handle } = land();
    handle('bell', 'begun');
    run(0.8);
    scene.removeSector('Land');
    run(1);
    handle('bell', 'broken');
    run(1);
    expect(scene.scene.getObjectByName('Part')).toBeUndefined();
  });
});

describe('what else a thing changes', () => {
  /** A sluice with a length of its ditch, which the water reaches `after` seconds from the beginning. */
  const sluice = (after: number): LandOptions => ({
    things: [['sluice', 'sluice-shut', 'sluice-open', 'open']],
    also: [{ id: 'ditch', modelId: 'sluice-ditch', doneModelId: 'sluice-ditch-wet', after }],
  });
  const FLOWS = movementOf('sluice-ditch', 'sluice-ditch-wet').seconds;

  it('moves at its own moment, past the thing being done, and stands as its done model after', () => {
    const { run, drawn, handle } = land(sluice(3.1));
    handle('sluice', 'begun');
    run(HANDLING.open.seconds);
    handle('sluice', 'done');
    run(0.6);
    expect(drawn()).toContain('sluice-ditch');
    run(0.1 + FLOWS / 2);
    expect(drawn()).toContainEqual(expect.closeTo(0.5, 1));
    expect(drawn()).not.toContain('sluice-ditch');
    run(1);
    expect(drawn().toSorted()).toEqual(['sluice-ditch-wet', 'sluice-open']);
  });

  it('changes at its own moment all at once while its movement is still to come, and shows no sooner', () => {
    const { run, drawn, handle } = land({ ...sluice(3.1), loaded: false });
    handle('sluice', 'begun');
    run(HANDLING.open.seconds);
    handle('sluice', 'done');
    run(0.65);
    expect(drawn().toSorted()).toEqual(['sluice-ditch', 'sluice-open']);
    run(0.1);
    expect(drawn().toSorted()).toEqual(['sluice-ditch-wet', 'sluice-open']);
  });

  it('runs back with the thing broken off, and is still to come where it had not begun', () => {
    for (const [after, moving] of [
      [1.5, 2],
      [3.1, 1],
    ] as const) {
      const { run, drawn, handle } = land(sluice(after));
      handle('sluice', 'begun');
      run(1.9);
      expect(drawn().filter((seen) => typeof seen === 'number')).toHaveLength(moving);
      handle('sluice', 'broken');
      run(0.45);
      expect(drawn().toSorted()).toEqual(['sluice-ditch', 'sluice-shut']);
      run(3);
      expect(drawn().toSorted()).toEqual(['sluice-ditch', 'sluice-shut']);
    }
  });

  it('changes with the thing under reduced motion, and is found changed as the quests come', () => {
    const still = land({ ...sluice(3.1), reducedMotion: true });
    still.handle('sluice', 'begun');
    still.run(HANDLING.open.seconds);
    still.handle('sluice', 'done');
    expect(still.drawn().toSorted()).toEqual(['sluice-ditch-wet', 'sluice-open']);
    const found = land(sluice(3.1));
    found.stand('sluice', 'done', false);
    expect(found.drawn().toSorted()).toEqual(['sluice-ditch-wet', 'sluice-open']);
  });

  it('stands as it did as the quest is given up before its moment came, or the tab stalled', () => {
    for (const given of [true, false]) {
      const { clock, run, drawn, handle, stand } = land(sluice(3.1));
      handle('sluice', 'begun');
      run(HANDLING.open.seconds);
      handle('sluice', 'done');
      run(0.2);
      if (given) stand('sluice', 'scenery');
      else clock.ms += 5000;
      run(FRAME);
      const stands = given ? ['sluice-ditch', 'sluice-shut'] : ['sluice-ditch-wet', 'sluice-open'];
      expect(drawn().toSorted()).toEqual(stands);
      run(2);
      expect(drawn().toSorted()).toEqual(stands);
    }
  });
});

describe('a lamp the player lights', () => {
  const halo = (scene: WorldScene): number => {
    let size = 0;
    scene.placementNode('Land', 'lamp')!.traverse((object) => {
      if ((object as THREE.Sprite).isSprite === true && object.visible && object.name === '') size = object.scale.x;
    });
    return size;
  };
  const pool = (scene: WorldScene): number => {
    let sum = 0;
    scene.scene.traverse((object) => (sum += (object as THREE.PointLight).isPointLight === true ? (object as THREE.PointLight).intensity : 0));
    return sum;
  };

  it('sets out and sounds as it is done, its halo and its light growing with the flame', () => {
    const { scene, run, drawn, heard, handle } = land({ room: true, things: [['lamp', 'nave-lamp', 'nave-lamp-lit', 'light']] });
    handle('lamp', 'begun');
    run(1.3);
    expect([drawn(), halo(scene), pool(scene), heard]).toEqual([['nave-lamp'], 0, 0, []]);
    handle('lamp', 'done');
    run(0.15);
    const caught = pool(scene);
    expect(caught).toBeGreaterThan(0);
    expect(heard.map(({ cue }) => cue)).toEqual(['handle-nave-lamp']);
    expect(heard[0]!.at).toBeCloseTo(1.3, 1);
    run(1);
    expect(drawn()).toEqual(['nave-lamp-lit']);
    expect(pool(scene)).toBeGreaterThan(1.5 * caught);
    expect(halo(scene)).toBeGreaterThan(0);
  });

  it('takes the light of another whose flame alone it shares, and moves nothing', () => {
    const { scene, run, drawn, handle } = land({ room: true, things: [['lamp', 'clay-room-lamp-bay', 'clay-room-lamp-bay-lit', 'light']] });
    handle('lamp', 'begun');
    run(1.2);
    handle('lamp', 'done');
    run(0.1);
    const caught = pool(scene);
    expect([drawn(), caught > 0]).toEqual([['clay-room-lamp-bay-lit'], true]);
    run(1.5);
    expect(pool(scene)).toBeGreaterThan(1.5 * caught);
  });

  it('goes out with its flame, not as it is said to be out', () => {
    const { scene, run, handle } = land({ room: true, things: [['lamp', 'false-lantern', 'false-lantern-out', 'douse']] });
    handle('lamp', 'begun');
    run(1.2);
    handle('lamp', 'done');
    run(0.02);
    expect(pool(scene)).toBeGreaterThan(0.5);
    run(0.4);
    expect([pool(scene), halo(scene)]).toEqual([0, 0]);
  });
});

describe('a gate that falls shut for the player', () => {
  /** Spots by the gate, counted from its middle. A body at the first is in its leaf's way only because the gate is turned, and one at the second is just out of it. */
  const IN_THE_WAY = { x: -1, z: 1.4 };
  const CLEAR = { x: -1, z: 1.7 };
  const AT = { x: 45, z: -15 };

  /** The gate standing open, turned, in a land away from the origin, with the player and a peer well out of its way. */
  const gate = () => {
    const at = land({ things: [['gate', 'thorn-pen-gate-open', 'thorn-pen-gate']], origin: { x: 40, z: -20 }, yaw: 14 });
    const move = (id: string, by: Point): void => at.scene.updatePosition(id, { x: AT.x + by.x, z: AT.z + by.z }, 0, undefined);
    move('self', { x: 0, z: 4 });
    move('peer', { x: 0, z: 5 });
    return { ...at, move };
  };

  it('swings to as their quests change, and slams with its sound', () => {
    const { run, drawn, heard, stand } = gate();
    stand('gate', 'done');
    run(0.62);
    expect(typeof drawn()[0]).toBe('number');
    expect(heard).toEqual([{ cue: 'handle-pen-gate', at: expect.closeTo(0.62, 2), from: { at: AT }, stopped: false }]);
    run(1);
    expect(drawn()).toEqual(['thorn-pen-gate']);
  });

  it.each(['self', 'peer'])('stands open while %s is where its leaf swings, and falls shut as soon as they are out of its way', (id) => {
    const { run, drawn, heard, stand, move } = gate();
    move(id, IN_THE_WAY);
    stand('gate', 'done');
    run(3);
    stand('gate', 'done', false);
    run(1);
    expect([drawn(), heard]).toEqual([['thorn-pen-gate-open'], []]);
    move(id, CLEAR);
    run(0.62);
    expect(typeof drawn()[0]).toBe('number');
    expect(heard).toEqual([{ cue: 'handle-pen-gate', at: expect.closeTo(4.62, 1), from: { at: AT }, stopped: false }]);
    run(1.5);
    expect(drawn()).toEqual(['thorn-pen-gate']);
  });

  it('stays open where the quest is given up while somebody is in its way', () => {
    const { run, drawn, heard, stand, move } = gate();
    move('self', IN_THE_WAY);
    stand('gate', 'done');
    run(0.5);
    stand('gate', 'scenery');
    move('self', CLEAR);
    run(2);
    expect([drawn(), heard]).toEqual([['thorn-pen-gate-open'], []]);
  });

  it('opens again at once where the quest is given up, whoever stands in it', () => {
    const { run, drawn, stand, move } = gate();
    stand('gate', 'done');
    run(2);
    move('peer', IN_THE_WAY);
    expect(drawn()).toEqual(['thorn-pen-gate']);
    stand('gate', 'scenery');
    expect(drawn()).toEqual(['thorn-pen-gate-open']);
  });

  it.each<[string, (scene: WorldScene) => void]>([
    ['the land is let go', (scene) => scene.removeSector('Land')],
    ['the player enters another space', (scene) => scene.enterSpace(new ClientWorld('EdariaInn', registry))],
  ])('is forgotten as %s while it waits', (_, leave) => {
    const { scene, run, heard, stand, move } = gate();
    move('self', IN_THE_WAY);
    stand('gate', 'done');
    run(0.5);
    leave(scene);
    scene.placeEntity(clientEntity({ id: 'self', position: { x: AT.x, z: AT.z + 4 } }));
    expect(() => run(3)).not.toThrow();
    expect(heard).toEqual([]);
  });

  it('shuts where the model it stands open as is unknown, whoever stands there', () => {
    const { run, drawn, stand } = land({ things: [['gate', 'gate-of-another-build', 'thorn-pen-gate']] });
    stand('gate', 'done');
    run(FRAME);
    expect(drawn()).toEqual(['thorn-pen-gate']);
  });

  it('is found shut as the quests come', () => {
    const { run, drawn, heard, stand, move } = gate();
    move('self', IN_THE_WAY);
    stand('gate', 'done', false);
    run(1);
    expect([drawn(), heard]).toEqual([['thorn-pen-gate'], []]);
  });
});

describe("a rock of a boss's chamber", () => {
  const { whole, cracked, down } = BOSS_MOVES.sunmane.charge.rocks;
  const rock = (modelId: string, overrides: Partial<Placement> = {}): Placement => ({ id: 'rock', modelId, x: 5, z: 5, yaw: 0, elevation: 0, ...overrides });
  const chamber = () => land({ room: true, things: [['rock', whole, whole]] });

  it('comes down where it will lie, in dust as it lands, and lies as its fallen model once it is over', () => {
    const { scene, run, drawn } = chamber();
    const dust: number[] = [];
    let at = 0;
    const { effects } = scene as unknown as { effects: { rockLands: () => void } };
    effects.rockLands = () => dust.push(at);
    scene.changePlacements('Land', [rock(down, { x: 5.2, yaw: 90 })]);
    const moving = scene.scene.getObjectByName('Part')!.parent!;
    expect([moving.position.x, moving.rotation.y]).toEqual([5.2, Math.PI / 2]);
    for (; at < 1.8; at += FRAME) run(FRAME);
    expect(dust).toEqual([expect.closeTo(0.72, 1)]);
    expect(typeof drawn()[0]).toBe('number');
    run(0.2);
    expect(drawn()).toEqual([down]);
  });

  it('shades the ground where its parts are as it moves, and where it stands once it is over', () => {
    const { scene, run } = chamber();
    /** Where along x each thing stands that the room's contact map is drawn with, once it is due. */
    const shaded = (): number[] => {
      const renderer = recordingRenderer();
      scene.drawContacts(renderer);
      const stands = new THREE.Matrix4();
      return (renderer.renders[0]?.drawn ?? []).map((mesh) => {
        (mesh as THREE.InstancedMesh).getMatrixAt(0, stands);
        return new THREE.Vector3().setFromMatrixPosition(stands).x;
      });
    };
    run(FRAME);
    expect(shaded()).toEqual([5]);
    scene.changePlacements('Land', [rock(down)]);
    run(0.95);
    expect(shaded()).toEqual([expect.closeTo(5.5, 1)]);
    run(0.1);
    expect(shaded()).toEqual([expect.closeTo(5.55, 1)]);
    run(1);
    expect(shaded()).toEqual([5]);
    run(1);
    expect(shaded()).toEqual([]);
  });

  it('comes down whole before it stands up again, where its fight ends in the middle', () => {
    const { scene, run, drawn } = chamber();
    scene.changePlacements('Land', [rock(down)]);
    run(0.5);
    scene.changePlacements('Land', [rock(whole)]);
    run(1);
    expect(drawn()).toEqual([expect.closeTo(1.5 / 1.9, 1)]);
    run(0.6);
    expect(drawn()).toEqual([expect.closeTo(0.2 / 1.2, 1)]);
    run(1.2);
    expect(drawn()).toEqual([whole]);
  });

  it('comes down at once out of a crack still under way', () => {
    const { scene, run, drawn } = chamber();
    scene.changePlacements('Land', [rock(cracked)]);
    run(0.3);
    scene.changePlacements('Land', [rock(down)]);
    run(0.19);
    expect(drawn()).toEqual([expect.closeTo(0.1, 1)]);
  });
});

describe('a movement', () => {
  const rule = { stem: 'MoveIt', from: 'a', to: 'b', start: 0, seconds: 1, contacts: [0] };

  /** A model of the joints named, each under the one before, and a point a meter along +x at the end of them. */
  function joints(...names: string[]): { model: THREE.Object3D; tip: THREE.Object3D } {
    const model = new THREE.Object3D();
    let last = model;
    for (const name of names) {
      const joint = Object.assign(new THREE.Object3D(), { name });
      last.add(joint);
      last = joint;
    }
    const tip = new THREE.Object3D();
    tip.position.x = 1;
    last.add(tip);
    return { model, tip };
  }
  const still = new THREE.AnimationClip('Move', 1, []);
  const at = new THREE.Vector3(10, 0, 20);
  const place = (point: THREE.Object3D): number[] => point.getWorldPosition(new THREE.Vector3()).toArray();

  it('draws the parts of each material as one mesh, each where it stood and moving as it did', () => {
    const [stone, cloth] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    const build = (): THREE.Object3D => {
      const part = (name: string, material: THREE.Material): THREE.Mesh => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), material), { name });
      const [base, lid, rag] = [part('Base', stone), part('Lid', stone), part('Rag', cloth)];
      lid.position.set(0, 2, 0);
      lid.scale.setScalar(0.5);
      rag.position.set(3, 0, 0);
      return new THREE.Object3D().add(base.add(lid), rag);
    };
    const clip = new THREE.AnimationClip('Move', 1, [
      new THREE.QuaternionKeyframeTrack('Base.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]),
      new THREE.VectorKeyframeTrack('Lid.scale', [0, 1], [0.5, 0.5, 0.5, 2, 2, 2]),
    ]);
    const corners = (movement: Movement): number[][] => {
      movement.node.updateMatrixWorld(true);
      const found: number[][] = [];
      movement.node.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (let index = 0; index < mesh.geometry.getAttribute('position').count; index += 1) {
          const corner = mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
          found.push([...corner.toArray()].map((value) => Math.round(value * 1e4) / 1e4 + 0));
        }
      });
      return found.toSorted((one, other) => one[0]! - other[0]! || one[1]! - other[1]! || one[2]! - other[2]!);
    };
    const [rigid, joined] = [build(), joinParts(build())].map((model) => new Movement(model, clip, rule, at, 30, {})) as [Movement, Movement];
    let meshes = 0;
    joined.node.traverse((object) => (meshes += (object as THREE.Mesh).isMesh ? 1 : 0));
    expect(meshes).toBe(2);
    for (const seconds of [0, 0.4, 1]) {
      rigid.pose(seconds);
      joined.pose(seconds);
      expect(corners(joined)).toEqual(corners(rigid));
    }
  });

  /** Sand heaping up from flat: three's own skinned normal would lie down with it, and go dark. */
  it('turns the normal of a stretched part as its surface turns', () => {
    const part = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()), { name: 'Sand' });
    const joined = joinParts(new THREE.Object3D().add(part)).children.find((child) => (child as THREE.Mesh).isMesh) as THREE.SkinnedMesh;
    const { vertexShader } = patchedShader(joined.material as THREE.Material, THREE.ShaderLib.standard);
    expect(vertexShader).toContain('cross( joined[ 1 ], joined[ 2 ] )');
    expect(vertexShader).not.toContain('skinMatrix * vec4( objectNormal, 0.0 )');
  });

  it('points what is taken at whoever takes it, and stands what stays as it was', () => {
    const [taken, left] = [joints('Turn_1'), joints('Turn', 'Back_2')];
    for (const { model } of [taken, left]) new Movement(model, still, { ...rule, turn: 'toward' }, at, 40, { dreamer: { x: 10, z: 18 } });
    expect(place(taken.tip)).toEqual([expect.closeTo(10), 0, expect.closeTo(19)]);
    const yaw = THREE.MathUtils.degToRad(40);
    expect(place(left.tip)).toEqual([expect.closeTo(10 + Math.cos(yaw)), 0, expect.closeTo(20 - Math.sin(yaw))]);
  });

  it('cracks a rock the way the charge ran', () => {
    const { model, tip } = joints('Turn');
    // Heading 0 runs south, toward +z.
    new Movement(model, still, { ...rule, turn: 'run' }, at, 90, { run: 0 });
    expect(place(tip)).toEqual([expect.closeTo(10), 0, expect.closeTo(21)]);
  });

  it('keeps a rock standing its own way while it falls another', () => {
    const { model, tip } = joints('BackHead');
    new Movement(model, still, { ...rule, turn: 'stands' }, at, -60, { stands: 90 });
    expect(place(tip)).toEqual([expect.closeTo(10), 0, expect.closeTo(19)]);
  });

  it("draws in as far as the dreamer's hand, and lets what is long trail round behind it", () => {
    const { model, tip } = joints('Turn', 'Reach', 'ReachBack', 'Trail0', 'Trail1', 'Trail2');
    const trail = { steps: 2, bearing: 0, share: 0.5 };
    new Movement(model, still, { ...rule, turn: 'toward', trail }, at, 0, { dreamer: { x: 11.25, z: 20 } });
    const [turn, reach, back, first, second, third] = ['Turn', 'Reach', 'ReachBack', 'Trail0', 'Trail1', 'Trail2'].map((name) => model.getObjectByName(name)!);
    expect([turn!.rotation.y, reach!.scale.x, back!.scale.x]).toEqual([expect.closeTo(0), expect.closeTo(1), expect.closeTo(1)]);
    // The hand lies along the bearing, so all of it has to come half a turn round, of which its joints take up half.
    expect([first, second, third].map((joint) => Math.abs(joint!.rotation.y))).toEqual([0, expect.closeTo(Math.PI / 4), expect.closeTo(Math.PI / 2)]);
    expect(tip.position.x).toBe(1);
  });

  it('burns between the levels of its light by its seconds', () => {
    const light = [
      [0, 0],
      [0.5, 1.2],
      [1, 1],
    ] as const;
    expect([0, 0.25, 0.5, 0.75, 1, 2].map((seconds) => flameLevel({ ...rule, light: [...light] }, seconds))).toEqual([
      0,
      expect.closeTo(0.6),
      expect.closeTo(1.2),
      expect.closeTo(1.1),
      1,
      1,
    ]);
  });
});
