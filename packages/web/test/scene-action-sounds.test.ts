import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import { bundledSoundRegistry } from '@somnio/core';
import type { ClientEntity } from '@/client';
import type { Drag } from '@/audio/dragVoices';
import type { VoiceHandle } from '@/audio/soundEngine';
import { DRAW_CONTACT_SECONDS, SHEATHE_CONTACT_SECONDS } from '@/scene/animation';
import type { CombatSound } from '@/scene/combatEffects';
import { WorldScene } from '@/scene/worldScene';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { stubModelAssets } from './helpers/modelAssets';
import { clientEntity, outfit } from './helpers/worldFixture';
import { silentSink } from './helpers/silentSink';

/**
 * The moments a dreamer's own actions sound: their people's voice on the beat of its clip, what their
 * hands hold as it leaves them or comes back, and the fallen dragged on a rope.
 */

const FRAME = 0.01;
const FALL_SECONDS = 1;
/** The clips the bodies play, by their seconds. */
const CLIP_SECONDS = {
  Idle: 1,
  Cheering: 40 / 24,
  Laugh: 2,
  Cry: 3,
  Melee_Block: 25 / 24,
  Hit_A: 1,
  Melee_1H_Attack_Slice_Horizontal: 1,
  Sheathe: 17 / 24,
  Draw: 15 / 24,
  Death_A: FALL_SECONDS,
  Throw: 1,
  Dualwield_Chop_Main: 14 / 24,
};
const CLIPS = Object.entries(CLIP_SECONDS).map(
  ([name, seconds]) => new THREE.AnimationClip(name, seconds, [new THREE.QuaternionKeyframeTrack('chest.quaternion', [0, seconds], [0, 0, 0, 1, 0, 0, 0, 1])]),
);

function body(): THREE.Object3D {
  const chest = Object.assign(new THREE.Bone(), { name: 'chest' });
  for (const name of ['handslotr', 'handslotl']) chest.add(Object.assign(new THREE.Bone(), { name }));
  return new THREE.Object3D().add(chest);
}

type Heard = { event: CombatSound; at: number; stopped: number | undefined };

/** The player and a peer three meters off in a meadow, and what is heard of the peer, each at the seconds run since. */
function meadow(overrides: Partial<ClientEntity> = {}, reducedMotion = false) {
  const clock = { ms: 0 };
  const assets = stubModelAssets({ character: body, clipsFor: () => CLIPS, hand: (baseId) => Object.assign(new THREE.Object3D(), { name: baseId }) });
  const scene = new WorldScene(assets, TEST_REGISTRY, 16 / 9, reducedMotion, () => clock.ms);
  scene.addSector(outdoorSector('Meadow', { x: 0, z: 0 }));
  scene.placeEntity(clientEntity({ position: { x: 5, z: 5 } }));
  const peerAt = (more: Partial<ClientEntity> = {}): ClientEntity =>
    clientEntity({ id: 'peer', kind: 'peer', position: { x: 8, z: 5 }, ...overrides, ...more });
  const ear = { audible: true, heard: [] as Heard[], dragged: [] as readonly Drag[] };
  let seconds = 0;
  scene.setSoundSink(
    silentSink({
      footsteps: bundledSoundRegistry().footsteps,
      sound: (event) => {
        const heard: Heard = { event, at: seconds, stopped: undefined };
        ear.heard.push(heard);
        const voice: VoiceHandle = { status: 'playing', stop: (fade) => (heard.stopped ??= fade), cutIn: () => {} };
        return voice;
      },
      dragged: (drags) => (ear.dragged = drags),
      audible: () => ear.audible,
    }),
  );
  scene.placeEntity(peerAt());
  const run = (length: number): void => {
    for (let frame = Math.round(length / FRAME); frame > 0; frame -= 1) {
      seconds += FRAME;
      clock.ms += FRAME * 1000;
      scene.tick(FRAME);
    }
  };
  run(FRAME);
  seconds = 0;
  const kinds = (): string[] => ear.heard.map(({ event }) => (event.kind === 'voice' ? event.voice : event.kind === 'hands' ? event.turn : event.kind));
  return { scene, clock, ear, run, kinds, peerAt };
}

const push = (scene: WorldScene): void => scene.showMove('push', 'peer', 'self', undefined, { x: 5, z: 5 });

describe('a dreamer’s voice', () => {
  it.each([
    ['cheer', 2 / 24, (scene: WorldScene) => scene.showEmote('peer', 'cheer')],
    ['laugh', 0.42, (scene: WorldScene) => scene.updatePosture('peer', { pose: 'laughing' })],
    ['cry', 0.75, (scene: WorldScene) => scene.updatePosture('peer', { pose: 'crying' })],
    ['push', 0.25, push],
  ] as const)('sounds a %s once, %f s into its clip, however long the action goes on', (voice, beat, act) => {
    const { scene, ear, run, kinds } = meadow();
    act(scene);
    run(7);
    expect(kinds()).toEqual([voice]);
    expect(ear.heard[0]!.event).toEqual({ kind: 'voice', voice, entityId: 'peer', landsIn: 0, fromStart: true });
    expect(ear.heard[0]!.at).toBeGreaterThanOrEqual(beat - 1e-9);
    expect(ear.heard[0]!.at).toBeLessThanOrEqual(beat + 2 * FRAME);
  });

  it('keeps Rally, which plays the cheer’s clip, and Brace, which plays the shove’s, to their own sounds', () => {
    const { scene, run, kinds } = meadow();
    scene.showAbility('peer', 'rally', undefined);
    run(1);
    scene.showAbility('peer', 'brace', undefined);
    run(1);
    expect(kinds().filter((kind) => kind !== 'ability')).toEqual([]);
  });

  it.each([
    ['stands up', (scene: WorldScene) => scene.updatePosture('peer', undefined)],
    ['takes another pose', (scene: WorldScene) => scene.updatePosture('peer', { pose: 'crying' })],
    ['flinches out of the laugh', push],
    ['leaves view', (scene: WorldScene) => scene.removeEntity('peer')],
  ])('goes quiet before its beat, and within 10 ms after it, as the dreamer %s', (_label, interrupt) => {
    const early = meadow();
    early.scene.updatePosture('peer', { pose: 'laughing' });
    early.run(0.3);
    interrupt(early.scene);
    early.run(3);
    expect(early.kinds()).not.toContain('laugh');

    const late = meadow();
    late.scene.updatePosture('peer', { pose: 'laughing' });
    late.run(0.6);
    expect(late.ear.heard[0]!.stopped).toBeUndefined();
    interrupt(late.scene);
    late.run(FRAME);
    expect(late.ear.heard[0]!.stopped).toBeLessThanOrEqual(0.01);
    late.run(3);
    expect(late.kinds().filter((kind) => kind === 'laugh')).toHaveLength(1);
  });

  it('says nothing for a dreamer who comes into view already laughing', () => {
    const { run, kinds } = meadow({ posture: { pose: 'laughing' } });
    run(5);
    expect(kinds()).toEqual([]);
  });

  it('says nothing of a laugh the tab hid during, taken while hidden, or stalled in', () => {
    const hid = meadow();
    hid.scene.updatePosture('peer', { pose: 'laughing' });
    hid.run(0.2);
    hid.scene.silenceSoundInFlight();
    hid.run(3);
    expect(hid.kinds()).toEqual([]);

    const hidden = meadow();
    hidden.ear.audible = false;
    hidden.scene.updatePosture('peer', { pose: 'laughing' });
    hidden.ear.audible = true;
    hidden.run(3);
    expect(hidden.kinds()).toEqual([]);

    const stalled = meadow();
    stalled.scene.updatePosture('peer', { pose: 'laughing' });
    stalled.run(0.2);
    stalled.clock.ms += 5000;
    stalled.run(3);
    expect(stalled.kinds()).toEqual([]);
  });
});

describe('a branch cut', () => {
  it.each([60, 120])('takes two chops at %i frames a second, the second landing before it comes away, and none after', (framesPerSecond) => {
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    onTestFinished(() => play.mockRestore());
    const { scene, clock } = meadow();
    scene.showHandling({ entityId: 'peer', thingId: 'thing:Meadow/bush', verb: 'cut', state: 'begun' });
    for (let frame = 0; frame < 3 * framesPerSecond; frame += 1) {
      clock.ms += 1000 / framesPerSecond;
      scene.tick(1 / framesPerSecond);
    }
    const chops = (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getClip().name === 'Dualwield_Chop_Main');
    expect(chops).toHaveLength(2);
  });
});

describe('what the hands hold', () => {
  const armed = { outfit: outfit({ mainHand: 'sword', offHand: 'shield' }) };

  it('sounds once for both hands as they empty and as they fill again', () => {
    const { scene, ear, run, kinds } = meadow(armed);
    scene.updatePosture('peer', { sheathed: true });
    run(1);
    scene.updatePosture('peer', {});
    run(1);
    expect(kinds()).toEqual(['sheathe', 'draw']);
    expect(ear.heard[0]!.at).toBeCloseTo(SHEATHE_CONTACT_SECONDS, 1);
    expect(ear.heard[1]!.at).toBeCloseTo(1 + DRAW_CONTACT_SECONDS, 1);
  });

  it('puts the hands away and takes them out again around a cheer', () => {
    const { scene, run, kinds } = meadow(armed);
    scene.showEmote('peer', 'cheer');
    run(4);
    expect(kinds()).toEqual(['sheathe', 'cheer', 'draw']);
  });

  it('turns round before the contact in silence, and after it sounds only as the hands fill again', () => {
    const early = meadow(armed);
    early.scene.updatePosture('peer', { sheathed: true });
    early.run(SHEATHE_CONTACT_SECONDS - 0.05);
    early.scene.updatePosture('peer', {});
    early.run(2);
    expect(early.kinds()).toEqual([]);

    const late = meadow(armed);
    late.scene.updatePosture('peer', { sheathed: true });
    late.run(SHEATHE_CONTACT_SECONDS + 0.05);
    late.scene.updatePosture('peer', {});
    late.run(2);
    expect(late.kinds()).toEqual(['sheathe', 'draw']);
  });

  it('changes at once in silence under reduced motion, as a pose is taken, and as a swing cuts the draw', () => {
    const still = meadow(armed, true);
    still.scene.updatePosture('peer', { sheathed: true });
    still.run(1);
    expect(still.kinds()).toEqual([]);

    const posed = meadow(armed);
    posed.scene.updatePosture('peer', { pose: 'kneeling' });
    posed.run(1);
    expect(posed.kinds()).toEqual([]);

    const drawn = meadow({ ...armed, posture: { sheathed: true } });
    drawn.scene.updatePosture('peer', {});
    drawn.scene.showBlow('peer', 'self', false);
    drawn.run(1);
    expect(drawn.kinds()).not.toContain('draw');
  });

  it('stays silent through a cheer’s whole sequence the tab hid during, and sounds the next', () => {
    const { scene, run, kinds } = meadow(armed);
    scene.showEmote('peer', 'cheer');
    run(0.1);
    scene.silenceSoundInFlight();
    run(4);
    expect(kinds()).toEqual([]);
    scene.showEmote('peer', 'cheer');
    run(4);
    expect(kinds()).toEqual(['sheathe', 'cheer', 'draw']);
  });

  it('sounds a cheer taken again over one the tab hid during', () => {
    const { scene, run, kinds } = meadow();
    scene.showEmote('peer', 'cheer');
    run(0.05);
    scene.silenceSoundInFlight();
    run(0.5);
    scene.showEmote('peer', 'cheer');
    run(3);
    expect(kinds()).toEqual(['cheer']);
  });

  it('is not heard from beyond hearing', () => {
    const { scene, run, kinds } = meadow({ ...armed, position: { x: 5, z: 26 } });
    scene.updatePosture('peer', { sheathed: true });
    run(1);
    expect(kinds()).toEqual([]);
  });
});

describe('the fallen on a rope', () => {
  it('sounds the rope once as it leaves the hand of the dreamer taking hold, and not for a hold told again, let go, or taken with no throw', () => {
    const { scene, ear, run, kinds } = meadow();
    scene.showHold('self', 'peer', true);
    expect(ear.heard.map(({ event }) => event)).toEqual([{ kind: 'ropeThrow', entityId: 'peer', landsIn: 0.25, fromStart: true }]);
    run(1);
    scene.showHold('self', 'peer');
    scene.showHold('self', undefined);
    run(1);
    expect(kinds()).toEqual(['ropeThrow']);

    const still = meadow({}, true);
    still.scene.showHold('self', 'peer', true);
    still.run(1);
    expect(still.kinds()).toEqual([]);
  });

  it('tells the sink of none beyond hearing, nor while no sound could start', () => {
    const far = meadow({ condition: 'fallen', position: { x: 5, z: 26 } });
    far.scene.showHold('peer', 'self');
    far.run(FRAME);
    expect(far.ear.dragged).toEqual([]);

    const near = meadow({ condition: 'fallen' });
    near.scene.showHold('peer', 'self');
    near.run(FRAME);
    expect(near.ear.dragged).toHaveLength(1);
    near.ear.audible = false;
    near.run(FRAME);
    expect(near.ear.dragged).toEqual([]);
  });

  it('tells the sink of a held body and its floor from when its fall has laid it down until it is let go or stands', () => {
    const { scene, ear, run } = meadow();
    scene.showHold('peer', 'self', true);
    scene.updateCondition('peer', 'fallen');
    run(FALL_SECONDS / 2);
    expect(ear.dragged).toEqual([]);
    run(FALL_SECONDS);
    expect(ear.dragged).toEqual([{ heldId: 'peer', surface: 'grass' }]);
    scene.showHold('peer', undefined);
    run(FRAME);
    expect(ear.dragged).toEqual([]);

    scene.showHold('peer', 'self');
    run(FRAME);
    expect(ear.dragged).toHaveLength(1);
    scene.updateCondition('peer', 'hale');
    run(FRAME);
    expect(ear.dragged).toEqual([]);
  });
});
