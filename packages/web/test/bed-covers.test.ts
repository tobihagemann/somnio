import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  COVER_CLIPS,
  QUESTS,
  bundledModelRegistry,
  bundledSoundRegistry,
  heading,
  movementBetween,
  objectModel,
  sectorPointInSpace,
  sectorView,
} from '@somnio/core';
import type { CueId, ModelRegistry, Point } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { MOVING_SHADOW_LAYER } from '@/scene/sunSnapshots';
import { WorldScene } from '@/scene/worldScene';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';
import { recordingRenderer } from './helpers/recordingRenderer';
import { silentSink } from './helpers/silentSink';
import { clientEntity } from './helpers/worldFixture';

const FRAME = 1 / 60;
const TROLL = 'moss-troll';
const [DOWN, IDLE, UP] = COVER_CLIPS;
/** How long the sleeper and its blanket take to each clip. */
const SECONDS: Record<string, number> = { Idle: 4, Walking_A: 1, HitReact: 1, [DOWN]: 3, [IDLE]: 2, [UP]: 1 };
/** Where each clip has the blanket's mark at its beginning and its end: at 0 as it lies with nobody under it. */
const DRAWN: Record<string, [number, number]> = { [DOWN]: [0, 3], [IDLE]: [3, 3], [UP]: [3, 0] };

const bundled = bundledModelRegistry();
const box = bundled.objectModels.find(({ id }) => id === 'turf-bed')!;
const registry: ModelRegistry = {
  ...bundled,
  objectModels: [
    ...bundled.objectModels,
    { ...box, id: 'blanket', model: { stem: 'Blanket', expectedClips: [] }, cover: { sleeper: TROLL, stem: 'MoveBlanket' } },
  ],
};

/** How the curtain of the turf bed is drawn. */
const CURTAIN = movementBetween(bundled, 'bed-curtain-open', 'bed-curtain')!.movement;

/** A land with a bed: the models and placements of its blanket and its curtain, and where its sleeper lies. */
interface Bedroom {
  registry: ModelRegistry;
  view: SectorView;
  blanket: { modelId: string; id: string };
  curtain: string;
  bed: Point;
}

/** A land at `origin` with a blanket at (5, 5) in it and a curtain before its bed. */
const landAt = (origin: Point): Bedroom => ({
  registry,
  view: outdoorSector('Land', origin, {
    placements: [
      { id: 'blanket-1', modelId: 'blanket', x: 5, z: 5, yaw: 0, elevation: 0 },
      { id: 'curtain-1', modelId: 'bed-curtain-open', x: 5, z: 3.3, yaw: 0, elevation: 0 },
    ],
  }),
  blanket: { modelId: 'blanket', id: 'blanket-1' },
  curtain: 'curtain-1',
  bed: { x: origin.x + 5, z: origin.z + 5 },
});
const LAND = landAt({ x: 0, z: 0 });

/** Troll Village as it ships, and the bed a quest has a troll led to there. */
function trollVillage(): Bedroom {
  const view = sectorView(loadSectorFixtures().find(({ name }) => name === 'TrollVillage')!);
  const placed = (modelId: string): string => view.placements.find((placement) => placement.modelId === modelId)!.id;
  const objective = QUESTS['bring-him-to-bed'].objectives[0]!;
  const bed = sectorPointInSpace(view, (objective.kind === 'lead' ? objective.bed : undefined)!);
  return { registry: bundled, view, blanket: { modelId: 'turf-quilt', id: placed('turf-quilt') }, curtain: placed('bed-curtain-open'), bed };
}

/** A troll in a land with a bed, `away` meters off its blanket. */
function bedroom({ away = 0, characterModelId = TROLL, room = LAND, reducedMotion = false } = {}) {
  const clips = new Map<THREE.Object3D, THREE.AnimationClip[]>();
  const assets = stubModelAssets({
    character: () => {
      const body = new THREE.Object3D().add(Object.assign(new THREE.Bone(), { name: 'root' }));
      clips.set(
        body,
        Object.entries(SECONDS).map(([name, seconds]) => new THREE.AnimationClip(name, seconds, [])),
      );
      return body;
    },
    object: (id) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), { name: id }),
    prototypeMeshes: () => [{ geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4() }],
    movement: (stem) => {
      if (stem === CURTAIN.stem) {
        const reeds = Object.assign(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), { name: 'reeds' });
        const curtain = Object.assign(new THREE.Object3D(), { name: stem }).add(reeds);
        clips.set(curtain, [
          new THREE.AnimationClip('Move', CURTAIN.seconds, [new THREE.VectorKeyframeTrack('reeds.position', [0, CURTAIN.seconds], [0, 0, 0, 1, 0, 0])]),
        ]);
        return curtain;
      }
      const cover = Object.assign(new THREE.Object3D(), { name: stem }).add(Object.assign(new THREE.Object3D(), { name: 'mark' }));
      clips.set(
        cover,
        Object.entries(DRAWN).map(
          ([name, [from, to]]) =>
            new THREE.AnimationClip(name, SECONDS[name], [new THREE.VectorKeyframeTrack('mark.position', [0, SECONDS[name]!], [from, 0, 0, to, 0, 0])]),
        ),
      );
      return cover;
    },
    clipsFor: (root) => clips.get(root) ?? [],
  });
  const clock = { ms: 0 };
  const { view, bed } = room;
  const scene = new WorldScene(assets, room.registry, 16 / 9, reducedMotion, () => clock.ms);
  const heard: { cue: CueId; at: number; from: object }[] = [];
  scene.setSoundSink(
    silentSink({
      movements: bundledSoundRegistry().movements,
      handled: (cue, from, landsIn) => void heard.push({ cue, at: clock.ms / 1000 + landsIn, from }),
    }),
  );
  scene.addSector(view);
  scene.placeEntity(clientEntity({ id: 'self', position: { x: bed.x, z: bed.z + 2 } }));
  const troll = (posture?: { pose: 'lying' }, id = 'monster:1'): void =>
    scene.placeEntity(clientEntity({ id, kind: 'monster', name: TROLL, characterModelId, position: { x: bed.x + away, z: bed.z }, posture }));
  const run = (seconds: number): void => {
    for (let frame = Math.round(seconds / FRAME); frame > 0; frame -= 1) {
      clock.ms += FRAME * 1000;
      scene.tick(FRAME);
    }
  };
  /** Which of the blanket and its cover the view shows, and how far the cover is drawn over the sleeper. */
  const shown = (): (string | number)[] => {
    const seen: (string | number)[] = [];
    scene.placementNode(view.name, room.blanket.id)!.parent!.traverseVisible((object) => {
      if (!object.layers.isEnabled(0)) return;
      if (object.name === room.blanket.modelId) seen.push('blanket');
      if (object.name === 'mark') seen.push(object.position.x);
    });
    return seen;
  };
  /** The curtain's model the view shows, or how far its movement has drawn it, from 0 open to 1 shut. */
  const curtain = (): (string | number)[] => {
    const seen: (string | number)[] = [];
    scene.placementNode(view.name, room.curtain)!.parent!.traverseVisible((object) => {
      if (!object.layers.isEnabled(0)) return;
      if (object.name.startsWith('bed-curtain')) seen.push(object.name);
      if (object.name === 'reeds') seen.push(object.position.x);
    });
    return seen;
  };
  const sleeper = () => entityStateOf(scene, 'monster:1').action!;
  /** The share of its clips for the bed the sleeper's body is drawn at. */
  const lies = (): number => {
    const { mixer } = entityStateOf(scene, 'monster:1');
    const own = clips.get(mixer!.getRoot() as THREE.Object3D)!.filter(({ name }) => COVER_CLIPS.some((clip) => clip === name));
    return own.reduce((share, clip) => share + (mixer!.existingAction(clip)?.getEffectiveWeight() ?? 0), 0);
  };
  return { scene, clock, run, shown, curtain, troll, sleeper, lies, heard };
}

describe('the blanket of a bed', () => {
  it('lies there until somebody goes to bed under it, is drawn at the moment of their own clip, and lies there again once they are up', () => {
    const { scene, run, shown, troll, sleeper } = bedroom();
    troll();
    run(1);
    expect(shown()).toEqual(['blanket']);
    scene.updatePosture('monster:1', { pose: 'lying' });
    run(2);
    expect(sleeper().getClip().name).toBe(DOWN);
    expect(shown()).toEqual([expect.closeTo(sleeper().time, 5)]);
    run(5);
    expect(sleeper().getClip().name).toBe(IDLE);
    expect(shown()).toEqual([expect.closeTo(3, 5)]);
    scene.updatePosture('monster:1', {});
    run(0.6);
    expect(sleeper().getClip().name).toBe(UP);
    expect(shown()).toEqual([expect.closeTo(3 - 3 * sleeper().time, 5)]);
    run(1);
    expect(shown()).toEqual(['blanket']);
  });

  it('lies over one come upon asleep from the first frame', () => {
    const { run, shown, troll } = bedroom();
    troll({ pose: 'lying' });
    run(FRAME);
    expect(shown()).toEqual([expect.closeTo(3, 5)]);
  });

  it('covers the troll led to the turf bed of Troll Village, whose curtain shuts behind him', () => {
    const room = trollVillage();
    expect(objectModel(bundled, 'turf-quilt')!.cover).toEqual({ sleeper: TROLL, stem: 'MoveTurfQuilt' });
    const { run, shown, curtain, troll } = bedroom({ room });
    run(FRAME);
    expect([shown(), curtain()]).toEqual([['blanket'], ['bed-curtain-open']]);
    troll({ pose: 'lying' });
    run(FRAME);
    expect([shown(), curtain()]).toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
  });

  it('lies there again as its sleeper leaves the view', () => {
    const { scene, run, shown, troll } = bedroom();
    troll({ pose: 'lying' });
    run(FRAME);
    scene.removeEntity('monster:1');
    run(FRAME);
    expect(shown()).toEqual(['blanket']);
  });

  it('covers the sleeper in a land drawn anew round them, and lies there in one drawn anew once they are gone', () => {
    const { scene, run, shown, curtain, troll } = bedroom();
    troll({ pose: 'lying' });
    run(FRAME);
    scene.addSector(LAND.view);
    run(FRAME);
    expect([shown(), curtain()], 'built again at once').toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
    scene.removeSector('Land');
    run(1);
    scene.addSector(LAND.view);
    run(FRAME);
    expect([shown(), curtain()], 'come back to').toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
    scene.removeSector('Land');
    run(FRAME);
    scene.removeEntity('monster:1');
    scene.addSector(LAND.view);
    run(FRAME);
    expect([shown(), curtain()], 'with nobody in it').toEqual([['blanket'], ['bed-curtain-open']]);
  });

  it('goes to one of two sleepers, and to the other once that one is up, the curtain shut until neither sleeps', () => {
    const { scene, run, shown, curtain, troll } = bedroom();
    troll({ pose: 'lying' }, 'monster:1');
    troll({ pose: 'lying' }, 'monster:2');
    run(FRAME);
    expect([shown(), curtain()]).toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
    scene.updatePosture('monster:1', {});
    run(0.5);
    expect(curtain()).toEqual(['bed-curtain']);
    run(1.5);
    expect([shown(), curtain()]).toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
    scene.updatePosture('monster:2', {});
    run(CURTAIN.seconds + 0.5);
    expect([shown(), curtain()]).toEqual([['blanket'], ['bed-curtain-open']]);
  });

  it('keeps the shadow of its cover only until the sun has captured its own', () => {
    const { scene, run, shown, troll } = bedroom();
    const renderer = recordingRenderer();
    const casting = (): boolean => {
      let casts = false;
      scene.scene.traverse((object) => (casts ||= object.name === 'mark' && object.layers.isEnabled(MOVING_SHADOW_LAYER)));
      return casts;
    };
    const frames = (count: number): void => {
      for (let frame = 0; frame < count; frame += 1) {
        run(FRAME);
        scene.drawSunSnapshots(renderer);
      }
    };
    troll({ pose: 'lying' });
    frames(24);
    scene.removeEntity('monster:1');
    frames(1);
    expect([shown(), casting()]).toEqual([['blanket'], true]);
    frames(24);
    expect(casting()).toBe(false);
  });

  it('stays over a sleeper a leap lands on, who sleeps on', () => {
    const { scene, run, shown, curtain, troll, sleeper } = bedroom();
    troll({ pose: 'lying' });
    run(1);
    scene.placeEntity(clientEntity({ id: 'fighter', kind: 'peer', position: { x: 5, z: 5.6 } }));
    scene.showAbility('fighter', 'lunge', 'monster:1');
    const { jolt } = entityStateOf(scene, 'monster:1');
    for (let frames = 0; frames < 2 / FRAME; frames += 1) {
      run(FRAME);
      expect(sleeper().getClip().name).toBe(IDLE);
      expect(Math.hypot(...jolt.position, jolt.rotation.x, jolt.rotation.z)).toBe(0);
    }
    expect([shown(), curtain()]).toEqual([[expect.closeTo(3, 5)], ['bed-curtain']]);
  });

  it('stays over one a bolt thrown before they lay down lands on', () => {
    const { scene, run, shown, curtain, troll, sleeper } = bedroom();
    troll();
    scene.placeEntity(clientEntity({ id: 'mystic', kind: 'peer', position: { x: 5, z: 10 } }));
    run(1);
    scene.showAbility('mystic', 'dream-bolt', 'monster:1');
    run(0.1);
    scene.updatePosture('monster:1', { pose: 'lying' });
    const { jolt } = entityStateOf(scene, 'monster:1');
    for (let frames = 0; frames < 2 / FRAME; frames += 1) {
      run(FRAME);
      expect(sleeper().getClip().name).toBe(DOWN);
      expect(Math.hypot(...jolt.position, jolt.rotation.x, jolt.rotation.z)).toBe(0);
    }
    expect(shown()).toEqual([expect.closeTo(sleeper().time, 5)]);
    expect(curtain()).toEqual([expect.closeTo(2 / CURTAIN.seconds, 1)]);
  });

  it('lies there again at once where its sleeper, told up in a hidden tab, is found walking home', () => {
    const { scene, run, shown, curtain, troll, sleeper, lies } = bedroom();
    troll({ pose: 'lying' });
    run(1);
    expect(lies()).toBe(1);
    scene.updatePosture('monster:1', {});
    scene.updatePosition('monster:1', { x: 5, z: 8 }, heading(0), heading(0));
    run(FRAME);
    expect(sleeper().getClip().name).toBe('Walking_A');
    const { node } = entityStateOf(scene, 'monster:1');
    expect(lies(), 'nothing of it lies any more').toBe(0);
    expect([node.position.x, node.position.z], 'drawn where it walks').toEqual([5, 8]);
    expect([shown(), curtain()]).toEqual([['blanket'], ['bed-curtain-open']]);
  });

  it.each([
    ['one that lies further off', { away: 2 }],
    ['one it was not made for', { characterModelId: 'troll-raider' }],
  ])('stays where it is for %s', (_, options) => {
    const { run, shown, troll } = bedroom(options);
    troll({ pose: 'lying' });
    run(1);
    expect(shown()).toEqual(['blanket']);
  });
});

describe('the curtain of a bed', () => {
  it('is drawn as somebody lies down behind it, and drawn back as they stand up again', () => {
    const { scene, run, curtain, troll } = bedroom();
    troll();
    run(1);
    expect(curtain()).toEqual(['bed-curtain-open']);
    scene.updatePosture('monster:1', { pose: 'lying' });
    run(1);
    expect(curtain()).toEqual([expect.closeTo(1 / CURTAIN.seconds, 1)]);
    run(CURTAIN.seconds);
    expect(curtain()).toEqual(['bed-curtain']);
    scene.updatePosture('monster:1', {});
    run(0.5);
    expect(curtain()).toEqual([expect.closeTo(1 - 0.5 / CURTAIN.seconds, 1)]);
    run(CURTAIN.seconds);
    expect(curtain()).toEqual(['bed-curtain-open']);
  });

  it('hangs drawn before one come upon asleep, and open once they are gone, without a sound', () => {
    const { scene, run, curtain, troll, heard } = bedroom();
    troll({ pose: 'lying' });
    run(FRAME);
    expect(curtain()).toEqual(['bed-curtain']);
    scene.removeEntity('monster:1');
    run(FRAME);
    expect(curtain()).toEqual(['bed-curtain-open']);
    run(CURTAIN.seconds);
    expect(heard).toEqual([]);
  });

  it('hangs drawn at once, and is heard only once, in a land drawn anew while somebody still lies down', () => {
    const { scene, run, curtain, troll, heard } = bedroom();
    troll();
    scene.updatePosture('monster:1', { pose: 'lying' });
    run(2);
    scene.addSector(LAND.view);
    run(FRAME);
    expect(curtain()).toEqual(['bed-curtain']);
    run(1);
    expect(heard.map(({ cue }) => cue)).toEqual(['handle-curtain']);
  });

  it('hangs open at once where one who just lay down behind it is gone', () => {
    const { scene, run, curtain, troll } = bedroom();
    troll();
    scene.updatePosture('monster:1', { pose: 'lying' });
    run(1);
    scene.removeEntity('monster:1');
    for (let frames = 0; frames < 5; frames += 1) {
      run(FRAME);
      expect(curtain()).toEqual(['bed-curtain-open']);
    }
  });

  it.each([
    ['as it runs shut and as it runs open again', false, 1.76],
    ['at once both ways where nothing moves', true, 0.1],
  ])('is heard where it hangs, %s', (_, reducedMotion, opensAfter) => {
    const room = landAt({ x: 40, z: -20 });
    const from = {
      at: sectorPointInSpace(
        room.view,
        room.view.placements.find(({ id }) => id === room.curtain)!,
      ),
    };
    const { scene, clock, run, troll, heard } = bedroom({ reducedMotion, room });
    troll();
    run(1);
    const lay = clock.ms / 1000;
    scene.updatePosture('monster:1', { pose: 'lying' });
    run(6);
    const rose = clock.ms / 1000;
    scene.updatePosture('monster:1', {});
    run(6);
    expect(heard).toEqual([
      { cue: 'handle-curtain', at: expect.closeTo(lay + 0.1, 1), from },
      { cue: 'handle-curtain', at: expect.closeTo(rose + opensAfter, 1), from },
    ]);
  });

  it('stays open for one it was not made for', () => {
    const { run, curtain, troll } = bedroom({ characterModelId: 'troll-raider' });
    troll({ pose: 'lying' });
    run(1);
    expect(curtain()).toEqual(['bed-curtain-open']);
  });
});
