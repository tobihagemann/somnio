import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MONSTER_KINDS, bundledModelRegistry } from '@somnio/core';
import { WorldScene } from '@/scene/worldScene';
import { CLIP_FRAMES_PER_SECOND, IDLE_GESTURE_EVERY_SECONDS, IDLE_SKIP_SECONDS, loopShare } from '@/scene/animation';
import { clientEntity } from './helpers/worldFixture';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';

/**
 * How a nightmare's loops are drawn among others of its kind: each starting at its own share of the
 * loop, so a flight of them never moves in step, and the calm gesture its `Idle` carries coming now
 * and then rather than on every loop.
 */

const REGISTRY = bundledModelRegistry();
const SPRITE = 'nettle-sprite';
/** The Nettle Sprite's `Idle` at the pack's length, 120 frames. */
const LOOP_SECONDS = 120 / CLIP_FRAMES_PER_SECOND;
const SPAN = REGISTRY.characterModels.find(({ id }) => id === SPRITE)!.idleGesture!;
const FROM = SPAN.from / CLIP_FRAMES_PER_SECOND;
const TO = SPAN.to / CLIP_FRAMES_PER_SECOND;
/** The loop a body plays while its gesture is not due: the whole of it but the span the gesture fills. */
const PLAYED_SECONDS = LOOP_SECONDS - (TO - FROM);
const FRAME = 1 / 60;
/** How far the `crest` rises before the gesture counts as shown, past the rounding of the weights a crossfade blends by. */
const SHOWN = 1e-9;

/**
 * An `Idle` that carries the loop's own time on the `clock` bone, so where the body is drawn in its
 * loop reads off it, and lifts the `crest` bone a meter at the middle of the gesture, from a frame
 * after a crossfade that skips the gesture has ended to the frame the gesture's span does.
 */
function idle(): THREE.AnimationClip {
  const quiet = FROM + IDLE_SKIP_SECONDS + FRAME;
  const middle = (quiet + TO) / 2;
  return new THREE.AnimationClip('Idle', LOOP_SECONDS, [
    new THREE.VectorKeyframeTrack('clock.position', [0, LOOP_SECONDS], [0, 0, 0, LOOP_SECONDS, 0, 0]),
    new THREE.VectorKeyframeTrack('crest.position', [0, quiet, middle, TO, LOOP_SECONDS], [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
  ]);
}

/** A skinned box on a root bone that carries the `clock` and the `crest`. */
function body(): THREE.Object3D {
  const root = Object.assign(new THREE.Bone(), { name: 'root' });
  for (const name of ['clock', 'crest']) root.add(Object.assign(new THREE.Bone(), { name }));
  const geometry = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array<number>(count * 4).fill(0), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      Array.from({ length: count * 4 }, (_, index) => (index % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(root);
  mesh.bind(new THREE.Skeleton([root]));
  return new THREE.Object3D().add(mesh);
}

function scene(): WorldScene {
  const clips = [idle()];
  return new WorldScene(stubModelAssets({ character: () => body(), clipsFor: () => clips }), REGISTRY, 1, false, () => 0);
}

function sprite(id: string, kind: 'monster' | 'npc' = 'monster'): ReturnType<typeof clientEntity> {
  return clientEntity({ id, kind, name: 'nettle-sprite', characterModelId: SPRITE, position: { x: 10, z: 10 } });
}

function withSprite(id: string): WorldScene {
  const world = scene();
  world.placeEntity(sprite(id));
  return world;
}

/** Where in its loop a body is drawn, by the `clock` bone, as every clip drawing it weighs it. */
function drawnAt(world: WorldScene, id: string): number {
  return entityStateOf(world, id).modelHolder.getObjectByName('clock')!.position.x;
}

function crest(world: WorldScene, id: string): number {
  return entityStateOf(world, id).modelHolder.getObjectByName('crest')!.position.y;
}

/** Where the `index`-th sprite starts its loop: its share of the loop played without the gesture, past the gesture where it falls after the gesture's start. */
function startOf(index: number): number {
  const time = loopShare(index) * PLAYED_SECONDS;
  return time > FROM ? time + TO - FROM : time;
}

/** The mean-centered correlation of two series. */
function correlation(a: readonly number[], b: readonly number[]): number {
  const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [ma, mb] = [mean(a), mean(b)];
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let index = 0; index < a.length; index++) {
    ab += (a[index]! - ma) * (b[index]! - mb);
    aa += (a[index]! - ma) ** 2;
    bb += (b[index]! - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

/** The seconds after placement at which a body's gesture starts to show, over `seconds`. */
function gestureStarts(world: WorldScene, id: string, seconds: number): number[] {
  const starts: number[] = [];
  let was = false;
  for (let frame = 1; frame * FRAME <= seconds; frame++) {
    world.tick(FRAME);
    const showing = crest(world, id) > SHOWN;
    if (showing && !was) starts.push(frame * FRAME);
    was = showing;
  }
  return starts;
}

describe("a nightmare's loops", () => {
  it.each([2, 3, 4, 5, 6, 7, 8])('start a flight of %i Nettle Sprites each at its own share of the loop, past the gesture, never two in step', (count) => {
    const world = scene();
    const ids = Array.from({ length: count }, (_, index) => `monster:${index + 1}`);
    for (const id of ids) world.placeEntity(sprite(id));
    world.tick(FRAME);
    ids.forEach((id, index) => expect(drawnAt(world, id), id).toBeCloseTo(startOf(index) + FRAME, 6));

    // Over one loop as it plays, each sprite's place in it, round the loop.
    const series = ids.map((): number[] => []);
    for (let frame = 0; frame * FRAME < PLAYED_SECONDS + 2 * IDLE_SKIP_SECONDS; frame++) {
      world.tick(FRAME);
      ids.forEach((id, index) => series[index]!.push(Math.sin((2 * Math.PI * drawnAt(world, id)) / LOOP_SECONDS)));
    }
    for (let a = 0; a < count; a++)
      for (let b = a + 1; b < count; b++) expect(correlation(series[a]!, series[b]!), `${ids[a]} and ${ids[b]}`).toBeLessThan(0.9);
  });

  it('gives a sprite placed after another left the lowest share none of the others holds', () => {
    const world = scene();
    for (const id of ['monster:1', 'monster:2', 'monster:3']) world.placeEntity(sprite(id));
    world.removeEntity('monster:2');
    world.placeEntity(sprite('monster:4'));
    world.tick(FRAME);

    expect(drawnAt(world, 'monster:4')).toBeCloseTo(startOf(1) + FRAME, 6);
  });

  it("starts an NPC's loop from its beginning", () => {
    const world = scene();
    world.placeEntity(sprite('npc:Glade/first', 'npc'));
    world.placeEntity(sprite('npc:Glade/second', 'npc'));
    world.tick(FRAME);

    expect([drawnAt(world, 'npc:Glade/first'), drawnAt(world, 'npc:Glade/second')]).toEqual([expect.closeTo(FRAME, 6), expect.closeTo(FRAME, 6)]);
  });
});

describe('the calm gesture an Idle carries', () => {
  it('is skipped until it is due, then plays once, the next due between 10 and 30 s after', () => {
    const starts = gestureStarts(withSprite('monster:1'), 'monster:1', 120);

    expect(starts.length).toBeGreaterThanOrEqual(3);
    // Due once the time drawn has passed, and shown once the loop next reaches the gesture.
    expect(starts[0]).toBeGreaterThanOrEqual(IDLE_GESTURE_EVERY_SECONDS.min);
    for (const [index, start] of starts.slice(1).entries()) {
      const gap = start - starts[index]!;
      expect(gap).toBeGreaterThanOrEqual(IDLE_GESTURE_EVERY_SECONDS.min);
      expect(gap).toBeLessThanOrEqual(IDLE_GESTURE_EVERY_SECONDS.max + LOOP_SECONDS);
    }
  });

  it('is crossfaded past over IDLE_SKIP_SECONDS, from where it starts to where it ends, the loop going on from there', () => {
    const world = withSprite('monster:1');
    let frames = 0;
    while (drawnAt(world, 'monster:1') < FROM) {
      world.tick(FRAME);
      frames += 1;
    }
    const past = frames * FRAME - FROM;
    let crossfade = 0;
    for (; crossfade * FRAME < IDLE_SKIP_SECONDS - 1e-9; crossfade++) {
      expect(crest(world, 'monster:1')).toBeLessThan(SHOWN);
      world.tick(FRAME);
    }

    expect(drawnAt(world, 'monster:1')).toBeCloseTo(TO + past + crossfade * FRAME, 6);
    expect(crest(world, 'monster:1')).toBeLessThan(SHOWN);
  });

  it('takes up the same few actions at every skip, however long the body idles', () => {
    const world = withSprite('monster:1');
    const mixer = entityStateOf(world, 'monster:1').mixer!;
    const canonical = entityStateOf(world, 'monster:1').action;
    const takenUp: THREE.AnimationAction[] = [];
    let skips = 0;
    let before = drawnAt(world, 'monster:1');
    for (let frame = 0; frame * FRAME < 120; frame++) {
      world.tick(FRAME);
      const at = drawnAt(world, 'monster:1');
      if (before < FROM && at >= FROM) {
        skips += 1;
        takenUp.push(entityStateOf(world, 'monster:1').action!);
      }
      before = at;
    }

    expect(skips).toBeGreaterThan(20);
    // The Idle's own action and one copy take turns, the own action taken up again at every other skip.
    expect(new Set(takenUp.filter((action) => action !== canonical)).size).toBe(1);
    expect(takenUp.filter((action) => action === canonical).length).toBeGreaterThanOrEqual(Math.floor(skips / 2));
    expect(mixer.stats.actions.total).toBe(2);
  });

  it("is due after a time drawn from the body's own sequence: the same for the same body, apart for another", () => {
    const one = gestureStarts(withSprite('monster:1'), 'monster:1', 90);
    const again = gestureStarts(withSprite('monster:1'), 'monster:1', 90);
    const other = gestureStarts(withSprite('monster:2'), 'monster:2', 90);

    expect(again).toEqual(one);
    expect(other).not.toEqual(one);
  });
});

describe('a nightmare far out of view', () => {
  /** A focus so far off that the sprite at (10, 10) stands well beyond what the view could show. */
  const AWAY = { x: 400, z: 400 };
  const NEAR = { x: 10, z: 10 };
  const SCALE = 7;
  /** Long enough to cross a gesture's span, its skip, and a loop's end. */
  const SECONDS = 12;

  function framed(focus: { x: number; z: number }): WorldScene {
    const world = withSprite('monster:1');
    world.frameShot(focus, SCALE);
    return world;
  }

  it('moves its loop on without posing it, and is drawn where its loop stands from the frame the view comes to it', () => {
    const watched = framed(NEAR);
    const away = framed(AWAY);
    for (let frame = 0; frame * FRAME < SECONDS; frame++) {
      watched.tick(FRAME);
      away.tick(FRAME);
      expect(drawnAt(away, 'monster:1')).toBe(0);
      expect(crest(away, 'monster:1')).toBe(0);
      expect(entityStateOf(away, 'monster:1').mixer!.time).toBe(entityStateOf(watched, 'monster:1').mixer!.time);
    }
    expect(drawnAt(watched, 'monster:1')).toBeGreaterThan(0);

    away.frameShot(NEAR, SCALE);
    for (let frame = 0; frame < 30; frame++) {
      watched.tick(FRAME);
      away.tick(FRAME);
      expect(drawnAt(away, 'monster:1')).toBe(drawnAt(watched, 'monster:1'));
      expect(crest(away, 'monster:1')).toBe(crest(watched, 'monster:1'));
    }
  });

  it('is posed while it is the target', () => {
    const watched = framed(NEAR);
    const away = framed(AWAY);
    away.showSelection('monster:1', { locked: true, acting: false });
    for (let frame = 0; frame < 60; frame++) {
      watched.tick(FRAME);
      away.tick(FRAME);
    }
    expect(drawnAt(away, 'monster:1')).toBe(drawnAt(watched, 'monster:1'));
    expect(drawnAt(away, 'monster:1')).toBeGreaterThan(0);
  });

  it('is posed while it is a boss', () => {
    const world = scene();
    world.placeEntity(
      clientEntity({ id: 'monster:1', kind: 'monster', name: 'hive-queen', characterModelId: MONSTER_KINDS['hive-queen'].characterModelId, position: NEAR }),
    );
    world.frameShot(AWAY, SCALE);
    for (let frame = 0; frame < 60; frame++) world.tick(FRAME);
    expect(drawnAt(world, 'monster:1')).toBeGreaterThan(0);
  });
});
