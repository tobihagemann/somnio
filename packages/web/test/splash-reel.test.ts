import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COMBAT,
  EDGE_TOLERANCE,
  MOVE_SUBSTEP,
  NIGHTMARE_AWARENESS,
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  buildSpaceCollision,
  buildWorld,
  baseItem,
  bundledModelRegistry,
  canStand,
  closestOnSegment,
  conditionOf,
  distance,
  groundHeightAt,
  isLegalMove,
  levelStats,
  PEOPLES,
  npcBodies,
  peopleBody,
  peopleScale,
  raiseReach,
  rectContains,
  sectorRect,
  spawnArea,
} from '@somnio/core';
import type { Point, Rect } from '@somnio/core';
import type { Outfit } from '@somnio/protocol';
import { ORTHO_RIG, clampedScale, worldMovement } from '@/scene/cameraRig';
import { HEALTH_COLORS, barFill, renderHealthBar } from '@/scene/nameplates';
import { OVERLAY_METERS_PER_PIXEL, PLAQUE_FEET_GAP, overlayMagnification } from '@/scene/overlayArt';
import { committedSectors } from '@/splash/sectors';
import {
  DIP_SECONDS,
  PRE_LOGIN_CARD,
  SPLASH_REEL,
  WORDMARK_BAND_INSET,
  pathPoint,
  pathSeconds,
  shotFraming,
  shotSweep,
  shotWorldSeconds,
  stageReel,
} from '@/splash/reel';
import type { StagedActor, StagedShot, Viewport } from '@/splash/reel';
import type { ViewSweep } from '@/scene/worldScene';
import { SECTOR_FIXTURES_DIRECTORY } from '../../core/test/support/sectorFixture.ts';

/**
 * The reel against the committed world it is staged from. Edit a sector fixture and a scripted
 * path may run into a new wall, or a framing may show the void past a moved edge: this is where
 * either fails, rather than on a deployed page.
 */

const registry = bundledModelRegistry();
const sectors = committedSectors();
const world = buildWorld(sectors, registry);
const reel = stageReel(SPLASH_REEL, sectors, registry);

const pitch = (ORTHO_RIG.pitchDegrees * Math.PI) / 180;
const right = worldMovement(1, 0);
const down = worldMovement(0, 1);

/** Windows from 900 wide to a 4K screen's 3840, at least 640 high, between 4:3 and 21:9: the framing holds in every one. */
const VIEWPORTS: Viewport[] = [900, 1024, 1440, 1920, 2560, 3200, 3840].flatMap((width) =>
  [640, 768, 900, 1080, 1200, 1440, 1600, 2160, Math.ceil((width * 9) / 21), Math.floor((width * 3) / 4)]
    .filter((height, index, all) => all.indexOf(height) === index)
    .filter((height) => height >= 640 && width / height >= 4 / 3 - 1e-9 && width / height <= 21 / 9 + 1e-9)
    .map((height) => ({ width, height })),
);

/** How finely a shot's framing is sampled against its sweep. */
const SWEEP_STEP_SECONDS = 0.05;

/** The shot following Aurel round his corner, its camera pulling back meanwhile, so its scale eases along both legs. */
const pullingBack: StagedShot = (() => {
  const shot = reel.find(({ id }) => id === 'follow-dreamer')!;
  if (shot.camera.kind !== 'subject') throw new Error('follow-dreamer follows a subject');
  return { ...shot, camera: { ...shot.camera, scale: { from: 5, to: 7 } } };
})();

/** How far `point` lies off the nearest leg of `sweep`, past the stray that leg allows: at most 0 where the sweep holds it. */
function offSweep(point: Point, sweep: ViewSweep): number {
  return Math.min(...sweep.legs.map((leg) => distance(point, closestOnSegment(point, { a: leg.from, b: leg.to })) - leg.stray));
}

/** The moments a shot's framing passes through: its start, its end, and every quarter second between. */
function moments(shot: StagedShot): number[] {
  const steps = Math.round(shot.seconds / 0.25);
  return Array.from({ length: steps + 1 }, (_, index) => (index * shot.seconds) / steps);
}

/** Where a point is drawn, in CSS pixels from the viewport's top left. */
function drawnAt(point: Point, height: number, focus: Point, scale: number, viewport: Viewport): { x: number; y: number } {
  const offset = { x: point.x - focus.x, z: point.z - focus.z };
  const across = offset.x * right.dx + offset.z * right.dz;
  const below = (offset.x * down.dx + offset.z * down.dz) * Math.sin(pitch) - height * Math.cos(pitch);
  const pixelsPerMeter = viewport.height / 2 / scale;
  return { x: viewport.width / 2 + across * pixelsPerMeter, y: viewport.height / 2 + below * pixelsPerMeter };
}

/** The ground the camera shows: the view's corners carried down onto the floor. */
function footprint(focus: Point, scale: number, viewport: Viewport): Point[] {
  const across = scale * (viewport.width / viewport.height);
  const along = scale / Math.sin(pitch);
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sideways, lengthways]) => ({
    x: focus.x + sideways! * across * right.dx + lengthways! * along * down.dx,
    z: focus.z + sideways! * across * right.dz + lengthways! * along * down.dz,
  }));
}

const outdoorRects = sectors.filter((sector) => sector.kind === 'outdoor').map(sectorRect);
const insideOutdoors = (point: Point): boolean => outdoorRects.some((rect) => rectContains(rect, point, EDGE_TOLERANCE));

/** The union's concave corners: where three of the four quarters round a sector corner are ground. */
const reflexCorners: Point[] = outdoorRects
  .flatMap((rect: Rect) => [
    { x: rect.x, z: rect.z },
    { x: rect.x + rect.width, z: rect.z },
    { x: rect.x, z: rect.z + rect.depth },
    { x: rect.x + rect.width, z: rect.z + rect.depth },
  ])
  .filter((corner) => {
    const step = 0.01;
    const quarters = [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ].filter(([dx, dz]) => outdoorRects.some((rect) => rectContains(rect, { x: corner.x + dx! * step, z: corner.z + dz! * step })));
    return quarters.length === 3;
  });

function strictlyInside(polygon: readonly Point[], point: Point): boolean {
  return polygon.every((from, index) => {
    const to = polygon[(index + 1) % polygon.length]!;
    return (to.x - from.x) * (point.z - from.z) - (to.z - from.z) * (point.x - from.x) > 1e-9;
  });
}

/** Points every 0.25 m along the polygon's edges, its corners included. */
function edgeSamples(polygon: readonly Point[]): Point[] {
  return polygon.flatMap((from, index) => {
    const to = polygon[(index + 1) % polygon.length]!;
    const count = Math.max(1, Math.ceil(distance(from, to) / 0.25));
    return Array.from({ length: count }, (_, step) => ({ x: from.x + ((to.x - from.x) * step) / count, z: from.z + ((to.z - from.z) * step) / count }));
  });
}

/** The figures a shot is about: its subject and every actor its beats name. */
function namedFigures(shot: StagedShot): string[] {
  const named = new Set<string>();
  if (shot.camera.kind === 'subject' && typeof shot.camera.subject === 'string') named.add(shot.camera.subject);
  for (const beat of shot.beats) {
    switch (beat.kind) {
      case 'blow':
        named.add(beat.attacker).add(beat.target);
        break;
      case 'condition':
        named.add(beat.id);
        break;
      case 'raise':
        named.add(beat.target);
        break;
      case 'speech':
        named.add(beat.speaker);
        break;
    }
  }
  return [...named];
}

/** Each dreamer a shot's NPC greets, from the moment the greeting is said. */
function greeted(shot: StagedShot): { listener: StagedActor; npc: StagedActor; at: number }[] {
  return SPLASH_REEL.find((each) => each.id === shot.id)!.beats.flatMap((beat) =>
    beat.kind === 'greeting'
      ? [
          {
            listener: shot.actors.find((actor) => actor.kind === 'peer' && actor.name === beat.listener)!,
            npc: shot.actors.find((actor) => actor.id === beat.npc)!,
            at: beat.at,
          },
        ]
      : [],
  );
}

/** How tall a figure is taken to stand, for its head to clear what covers the screen too; a dreamer stands as tall as their people. */
const FIGURE_HEIGHT = 1.6;

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Where a figure is drawn, in CSS pixels: as wide as its body or the Health bar that may hang under
 * its feet, whichever is wider, from its head down to the bar's foot, or its feet for an NPC, who has
 * none. The reel names nobody, since it points at no one. The bar hangs in the screen's plane, sized in
 * meters like every overlay, and magnified as the scene magnifies it to stay readable.
 */
function drawnBox(actor: StagedActor, seconds: number, focus: Point, scale: number, viewport: Viewport): Box {
  const bar = actor.kind === 'npc' ? undefined : renderHealthBar({ fill: barFill(1), color: HEALTH_COLORS.hale });
  const pixelsPerMeter = viewport.height / 2 / scale;
  const magnification = overlayMagnification(scale, viewport.height);
  const [wide = 1, tall = 1, deep = 1] = actor.people === undefined ? [] : peopleScale(registry, actor.people)!;
  const halfWidth = Math.max(actor.radius * Math.max(wide, deep), ((bar?.widthPixels ?? 0) * OVERLAY_METERS_PER_PIXEL * magnification) / 2) * pixelsPerMeter;
  const feet = drawnAt(pathPoint(actor, seconds), 0, focus, scale, viewport);
  const head = drawnAt(pathPoint(actor, seconds), FIGURE_HEIGHT * tall, focus, scale, viewport);
  return {
    left: feet.x - halfWidth,
    right: feet.x + halfWidth,
    top: head.y,
    bottom: feet.y + (bar === undefined ? 0 : bar.heightPixels * OVERLAY_METERS_PER_PIXEL + PLAQUE_FEET_GAP) * magnification * pixelsPerMeter,
  };
}

function onScreen(box: Box, viewport: Viewport): boolean {
  return box.left >= 0 && box.right <= viewport.width && box.top >= 0 && box.bottom <= viewport.height;
}

/**
 * Whether a box reaches into the card's column, from the top of the wordmark band down to the card's
 * foot, where no framed figure may be drawn. The wordmark is narrower than the card.
 */
function covered(box: Box, viewport: Viewport): boolean {
  const middle = { x: viewport.width / 2, y: viewport.height / 2 };
  return (
    box.right > middle.x - PRE_LOGIN_CARD.width / 2 &&
    box.left < middle.x + PRE_LOGIN_CARD.width / 2 &&
    box.bottom > WORDMARK_BAND_INSET &&
    box.top < middle.y + PRE_LOGIN_CARD.height / 2
  );
}

describe('the splash reel', () => {
  it('plays its shots in the fixed order', () => {
    expect(reel.map((shot) => shot.id)).toEqual([
      'town',
      'follow-dreamer',
      'npc-greeting',
      'speech',
      'follow-nightmare',
      'combat',
      'raise',
      'inn',
      'library',
      'time-lapse',
    ]);
  });

  it.each(reel.map((shot) => [shot.id, shot] as const))('holds %s for 6 to 8 seconds, in daylight unless it is the time-lapse', (id, shot) => {
    expect(shot.seconds).toBeGreaterThanOrEqual(6);
    expect(shot.seconds).toBeLessThanOrEqual(8);
    if (id === 'time-lapse') {
      expect(shot.hour).toEqual({ from: 16, to: 34 });
    } else {
      expect(shot.hour).toBeGreaterThanOrEqual(9);
      expect(shot.hour).toBeLessThanOrEqual(15);
    }
  });

  /** A sector the server ships but the splash leaves out would show as void where the live world has ground. */
  it('stages every committed sector', () => {
    const committed = readdirSync(SECTOR_FIXTURES_DIRECTORY).filter((file) => file.endsWith('.somnio-sector'));
    expect(sectors.map((sector) => `${sector.name}.somnio-sector`).sort()).toEqual(committed.sort());
  });

  it('stages each shot in a space the world builds, opening with nothing carried', () => {
    expect(reel[0]!.actors.some((actor) => actor.carried)).toBe(false);
    for (const shot of reel) expect(world.spaces.has(shot.space), shot.id).toBe(true);
  });

  it.each(reel.map((shot) => [shot.id, shot] as const))('walks every figure of %s along legal ground at height 0', (_id, shot) => {
    const space = world.spaces.get(shot.space)!;
    const collision = buildSpaceCollision(space, registry);
    const npcs = npcBodies(space);
    for (const actor of shot.actors) {
      if (actor.kind === 'npc') {
        if (actor.posture?.pose !== 'seated') expect(groundHeightAt(collision, actor.start), `${actor.id} stands on the ground`).toBe(0);
        continue;
      }
      if (!actor.carried) expect(canStand(collision, actor.start, npcs), `${actor.id} stands at its start`).toBe(true);
      let from = actor.start;
      for (const to of actor.path) {
        expect(isLegalMove(collision, from, to, actor.radius, npcs), `${actor.id} walks to (${to.x}, ${to.z})`).toBe(true);
        const count = Math.max(1, Math.ceil(distance(from, to) / MOVE_SUBSTEP));
        for (let step = 0; step <= count; step += 1) {
          const sample = { x: from.x + ((to.x - from.x) * step) / count, z: from.z + ((to.z - from.z) * step) / count };
          expect(groundHeightAt(collision, sample), `${actor.id} keeps to the ground`).toBe(0);
        }
        from = to;
      }
    }
  });

  it('starts every nightmare inside its spawn area', () => {
    const northWood = sectors.find((sector) => sector.name === 'NorthWood')!;
    const area = spawnArea(northWood, northWood.monsterSpawns[0]!);
    for (const shot of reel) {
      for (const actor of shot.actors) {
        if (actor.kind === 'monster' && !actor.carried) expect(rectContains(area, actor.start), actor.id).toBe(true);
      }
    }
  });

  /** Where a carried figure stands at the cut must not depend on how the frames fell, and one lying fallen stays down. */
  it('carries a figure over from where the shot before leaves it', () => {
    reel.forEach((shot, index) => {
      const before = reel[index - 1];
      const stillThere = before?.space === shot.space ? before.actors.map((actor) => actor.id) : [];
      for (const actor of shot.actors.filter((candidate) => !candidate.carried && candidate.kind !== 'npc'))
        expect(stillThere, `${shot.id} places ${actor.id} anew`).not.toContain(actor.id);
      for (const actor of shot.actors.filter((candidate) => candidate.carried)) {
        const previous = before?.actors.find((candidate) => candidate.id === actor.id);
        expect(previous, `${shot.id} carries ${actor.id}`).toBeDefined();
        expect(before!.space).toBe(shot.space);
        expect(actor.start).toEqual(pathPoint(previous!, before!.seconds));
        if (actor.condition === 'fallen') expect(actor.path).toEqual([]);
      }
    });
  });

  it.each(reel.filter((shot) => shot.space === OUTDOOR_SPACE_ID).map((shot) => [shot.id, shot] as const))(
    'never shows the void past the outer sectors in %s',
    (_id, shot) => {
      for (const viewport of VIEWPORTS) {
        for (const seconds of moments(shot)) {
          const { focus, scale } = shotFraming(shot, seconds, viewport);
          const ground = footprint(focus, scale, viewport);
          const where = `${viewport.width}x${viewport.height} at ${seconds}s`;
          expect(edgeSamples(ground).every(insideOutdoors), where).toBe(true);
          expect(
            reflexCorners.some((corner) => strictlyInside(ground, corner)),
            where,
          ).toBe(false);
        }
      }
    },
  );

  it.each([
    ...reel.filter((shot) => shot.space === OUTDOOR_SPACE_ID).map((shot) => [shot.id, shot] as const),
    ['follow-dreamer pulling back', pullingBack] as const,
  ])("sweeps every focus and scale the camera passes through in %s, round its subject's corners and as its scale eases", (_id, shot) => {
    for (const viewport of VIEWPORTS) {
      const sweep = shotSweep(shot, viewport);
      for (let step = 0; step * SWEEP_STEP_SECONDS <= shot.seconds; step++) {
        const { focus, scale } = shotFraming(shot, step * SWEEP_STEP_SECONDS, viewport);
        const where = `${viewport.width}x${viewport.height} at ${step * SWEEP_STEP_SECONDS}s`;
        expect(offSweep(focus, sweep), where).toBeLessThanOrEqual(1e-9);
        expect(scale, where).toBeLessThanOrEqual(sweep.scale);
      }
    }
  });

  it.each(reel.map((shot) => [shot.id, shot] as const))(
    'draws every figure %s is about, and every dreamer standing in a followed shot, whole on screen, its plate included, clear of the card and the wordmark',
    (_id, shot) => {
      const named = namedFigures(shot);
      const blows = shot.beats.filter((beat) => beat.kind === 'blow');
      /** A nightmare counts while it fights: one at rest beyond its notice, or home again, may stand behind the card in a narrow window. */
      const resting = (id: string, seconds: number): boolean => {
        const fought = blows.filter((blow) => blow.attacker === id || blow.target === id).map((blow) => blow.at);
        return shot.actors.find((actor) => actor.id === id)!.kind === 'monster' && fought.length > 0 && (seconds < fought[0]! || seconds > fought.at(-1)!);
      };
      for (const viewport of VIEWPORTS) {
        for (const seconds of moments(shot)) {
          const { focus, scale } = shotFraming(shot, seconds, viewport);
          // A shot that follows a subject also frames every dreamer once they stand, the dreamer an NPC greets among them.
          const standing =
            shot.camera.kind === 'subject'
              ? shot.actors.filter((actor) => actor.kind === 'peer' && seconds >= pathSeconds(actor)).map((actor) => actor.id)
              : [];
          const figures = [...new Set([...named, ...standing])].filter((id) => !resting(id, seconds));
          for (const id of figures) {
            const box = drawnBox(
              shot.actors.find((candidate) => candidate.id === id)!,
              seconds,
              focus,
              scale,
              viewport,
            );
            const where = `${id} in ${viewport.width}x${viewport.height} at ${seconds}s`;
            expect(onScreen(box, viewport), `${where} is on screen`).toBe(true);
            expect(covered(box, viewport), where).toBe(false);
          }
        }
      }
    },
  );

  /** A window too narrow to hold a shot beside the card still frames it, under the card where the strip beside it holds nobody, at a scale the scene draws at, so the subject lands where the framing puts it. */
  it.each(reel.map((shot) => [shot.id, shot] as const))('frames %s finitely on a window narrower than every tested viewport', (_id, shot) => {
    for (const width of [400, 439, 440, 441, 600, 700, 899]) {
      for (const height of [420, 640, 900]) {
        for (const seconds of moments(shot)) {
          const { focus, scale } = shotFraming(shot, seconds, { width, height });
          const where = `${width}x${height} at ${seconds}s`;
          expect([focus.x, focus.z, scale].every(Number.isFinite), where).toBe(true);
          expect(scale, where).toBe(clampedScale(scale));
          if (shot.camera.kind === 'subject') {
            const camera = shot.camera;
            const subject =
              typeof camera.subject === 'string'
                ? pathPoint(
                    shot.actors.find((actor) => actor.id === camera.subject)!,
                    seconds,
                  )
                : camera.subject;
            const at = drawnAt(subject, 0, focus, scale, { width, height });
            if (width < 620 && height > PRE_LOGIN_CARD.height) {
              expect(at.x, `${where} draws the subject in the middle under the card`).toBeCloseTo(width / 2, 3);
              expect(at.y, where).toBeGreaterThan((height + PRE_LOGIN_CARD.height) / 2);
              expect(at.y, where).toBeLessThan(height);
              continue;
            }
            if (width <= PRE_LOGIN_CARD.width) expect(scale, `${where} pulls back as far as it goes`).toBe(ORTHO_RIG.maxScale);
            const across = (PRE_LOGIN_CARD.width / 2 + width / 2) / 2;
            expect(at.x, `${where} draws the subject beside the card`).toBeCloseTo(width / 2 + (camera.side === 'right' ? across : -across), 3);
            expect(at.y, `${where} draws the subject at its drop`).toBeCloseTo(height / 2 + (camera.drop * height) / 2, 3);
          }
        }
      }
    }
  });

  it("draws every dreamer in their people's body and an outfit, all four peoples across the reel", () => {
    const dreamers = reel.flatMap((shot) => shot.actors.filter((actor) => actor.kind === 'peer'));
    for (const actor of dreamers) {
      expect(actor.people, actor.id).toBeDefined();
      expect(actor.characterModelId, actor.id).toBe(peopleBody(registry, actor.people!));
      expect(actor.outfit?.length, actor.id).toBeGreaterThan(0);
    }
    expect(new Set(dreamers.map((actor) => actor.people))).toEqual(new Set(PEOPLES));
  });

  it("stages an NPC in a people's body as its people, in what its sector has it wear, and one in a model of its own as neither", () => {
    const outfit: Outfit = [{ slot: 'chest', wearId: 'apron' }];
    const dressed = sectors.map((sector) =>
      sector.name === 'EdariaFighterHall'
        ? { ...sector, npcs: sector.npcs.map((npc) => (npc.id === 'pugnax' ? { ...npc, characterModelId: peopleBody(registry, 'sopors')!, outfit } : npc)) }
        : sector,
    );
    const pugnax = (staged: StagedShot[]): StagedActor[] =>
      staged.flatMap((shot) => shot.actors.filter((actor) => actor.id === 'npc:EdariaFighterHall/pugnax'));
    expect(pugnax(stageReel(SPLASH_REEL, dressed, registry)).map(({ people, outfit }) => [people, outfit])).toEqual([['sopors', outfit]]);
    expect(pugnax(reel).map(({ people, outfit }) => [people, outfit])).toEqual([[undefined, undefined]]);
  });

  it('moves no scripted dreamer at the walk gait', () => {
    for (const shot of reel) {
      for (const actor of shot.actors.filter((candidate) => candidate.kind === 'peer')) expect(actor.gait, `${shot.id}: ${actor.id}`).not.toBe('walk');
    }
  });

  it('greets each dreamer once they stop within speaking distance', () => {
    for (const shot of reel) {
      for (const { listener, npc, at } of greeted(shot)) {
        expect(pathSeconds(listener), `${shot.id}: ${listener.id} stops first`).toBeLessThanOrEqual(at);
        expect(at, `${shot.id}: the greeting comes before the dip`).toBeLessThan(shot.seconds - DIP_SECONDS);
        expect(distance(pathPoint(listener, at), npc.start), `${shot.id}: ${listener.id} stands near ${npc.id}`).toBeLessThanOrEqual(
          SOMNIO_CONSTANTS.speakingDistance,
        );
      }
    }
    for (const id of ['inn', 'library']) expect(greeted(reel.find((shot) => shot.id === id)!), id).toHaveLength(1);
  });

  /** The reel runs round from its last shot into its first with no dip, so whoever stood in the picture as it opens would pop up in it. */
  it('has the first shot come out of the last, its walkers out of every picture and on their way in', () => {
    const [first, last] = [reel[0]!, reel.at(-1)!];
    const npcs = (shot: StagedShot): string[] => shot.actors.filter((actor) => actor.kind === 'npc').map((actor) => actor.id);
    expect([last.space, npcs(last)]).toEqual([first.space, npcs(first)]);
    expect(shotWorldSeconds(last, last.seconds) % 86_400).toBe(shotWorldSeconds(first, 0));
    const walkers = first.actors.filter((actor) => actor.kind !== 'npc');
    expect(walkers.length).toBeGreaterThan(0);
    for (const viewport of [...VIEWPORTS, { width: 500, height: 900 }, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
      const where = `${viewport.width}x${viewport.height}`;
      const opening = shotFraming(first, 0, viewport);
      const closing = shotFraming(last, last.seconds, viewport);
      expect(closing.scale, where).toBeCloseTo(opening.scale, 9);
      expect(distance(closing.focus, opening.focus), where).toBeLessThan(1e-9);
      for (const walker of walkers) {
        const box = drawnBox(walker, 0, opening.focus, opening.scale, viewport);
        expect(box.right < 0 || box.left > viewport.width || box.bottom < 0 || box.top > viewport.height, `${walker.id} starts out of ${where}`).toBe(true);
      }
    }
  });

  it('has every walker of the first shot in the picture for its last two seconds', () => {
    const first = reel[0]!;
    for (const viewport of VIEWPORTS) {
      for (const seconds of moments(first).filter((moment) => moment >= first.seconds - 2)) {
        const { focus, scale } = shotFraming(first, seconds, viewport);
        for (const walker of first.actors.filter((actor) => actor.kind !== 'npc')) {
          const where = `${walker.id} in ${viewport.width}x${viewport.height} at ${seconds}s`;
          expect(onScreen(drawnBox(walker, seconds, focus, scale, viewport), viewport), where).toBe(true);
        }
      }
    }
  });

  it("keeps the town's dreamers moving for most of the shot, Odo at a run", () => {
    const town = reel.find((shot) => shot.id === 'town')!;
    const dreamers = town.actors.filter((actor) => actor.kind === 'peer');
    for (const actor of dreamers) expect(pathSeconds(actor), actor.id).toBeGreaterThan(town.seconds / 2);
    expect(dreamers.find((actor) => actor.name === 'Odo')?.gait).toBe('run');
  });

  it('seats every NPC of a room who sits there on their seat, and sits the ones on the ground down', () => {
    const inn = reel.find((shot) => shot.id === 'inn')!;
    const casus = inn.actors.find((actor) => actor.id === 'npc:EdariaInn/casus')!;
    const seat = inn.seats.find((placed) => distance(placed.point, casus.start) < 0.05)!;
    expect([casus.posture, casus.facing]).toEqual([{ pose: 'seated', seat: seat.ref }, seat.facing]);
    const novus = reel[0]!.actors.find((actor) => actor.id === 'npc:EdariaSquare/novus')!;
    expect(novus.posture).toEqual({ pose: 'sitting', facing: novus.facing });
  });
});

/** The fight as the server would run it: whom the wolves notice and when, how they come, strike, and go, and what it costs. */
describe("the reel's fight", () => {
  const combat = reel.find((shot) => shot.id === 'combat')!;
  const raise = reel.find((shot) => shot.id === 'raise')!;
  const wolves = combat.actors.filter((actor) => actor.kind === 'monster');
  const dreamer = (shot: StagedShot, name: string): StagedActor => shot.actors.find((actor) => actor.name === name)!;
  const aurel = dreamer(combat, 'Aurel');
  const kind = wolves[0]!.monster!;
  const setsOff = (wolf: StagedActor): number => wolf.path[0]!.from!;
  const leader = wolves.toSorted((one, other) => setsOff(one) - setsOff(other))[0]!;
  const blowsOf = (id: string) => combat.beats.flatMap((beat) => (beat.kind === 'blow' && beat.attacker === id ? [beat] : []));
  const conditions = (shot: StagedShot, id: string) => shot.beats.flatMap((beat) => (beat.kind === 'condition' && beat.id === id ? [beat] : []));
  const fallsAt = (id: string): number => conditions(combat, id).find((beat) => beat.condition === 'fallen')?.at ?? Number.POSITIVE_INFINITY;
  const apart = (one: StagedActor, other: StagedActor, seconds: number): number => distance(pathPoint(one, seconds), pathPoint(other, seconds));
  const reach = kind.radius + SOMNIO_CONSTANTS.playerRadius + COMBAT.reachSlack;

  it('has the leader notice the dreamer within its aggro radius and the pack follow a second later, at their chase speed', () => {
    expect(apart(leader, aurel, setsOff(leader))).toBeLessThanOrEqual(kind.aggroRadius);
    for (const wolf of wolves) {
      expect(wolf.metersPerSecond).toBe(kind.chaseMetersPerSecond);
      for (let seconds = 0; seconds < setsOff(leader) - 0.1; seconds += 0.05)
        expect(apart(wolf, aurel, seconds), `${wolf.id} at ${seconds}s`).toBeGreaterThan(kind.aggroRadius);
      if (wolf === leader) continue;
      expect(apart(wolf, leader, 0)).toBeLessThanOrEqual(NIGHTMARE_AWARENESS.radiusMeters);
      expect(setsOff(wolf)).toBeCloseTo(setsOff(leader) + NIGHTMARE_AWARENESS.delaySeconds, 9);
    }
  });

  it('has each wolf strike in reach, no sooner than its strike seconds after its last, and only while both stand', () => {
    for (const wolf of wolves) {
      const strikes = blowsOf(wolf.id);
      expect(strikes.length, wolf.id).toBeGreaterThan(1);
      strikes.forEach((strike, index) => {
        expect(apart(wolf, aurel, strike.at), `${wolf.id} at ${strike.at}s`).toBeLessThanOrEqual(reach);
        expect(strike.at).toBeLessThanOrEqual(Math.min(fallsAt(wolf.id), fallsAt(aurel.id)));
        if (index > 0) expect(strike.at - strikes[index - 1]!.at).toBeCloseTo(kind.strikeSeconds, 9);
      });
    }
  });

  it('has every blow cost what it costs in the game, of which one wolf falls and then the dreamer', () => {
    const sabre = { ...baseItem('sabre').weapon! };
    const swings = blowsOf(aurel.id);
    swings.forEach((swing, index) => {
      const target = wolves.find((wolf) => wolf.id === swing.target)!;
      expect(apart(target, aurel, swing.at)).toBeLessThanOrEqual(reach);
      if (index > 0) expect(swing.at - swings[index - 1]!.at).toBeGreaterThanOrEqual(sabre.seconds - 1e-9);
    });
    const told = (id: string, landed: readonly { at: number }[], health: number, max: number, harm: number) => {
      let condition = combat.actors.find((actor) => actor.id === id)!.condition;
      expect(conditionOf(health, max)).toBe(condition);
      return landed.flatMap(({ at }, index) => {
        const next = conditionOf(Math.max(health - (index + 1) * harm, 0), max);
        if (next === condition) return [];
        condition = next;
        return [{ at, condition }];
      });
    };
    const said = (id: string) => conditions(combat, id).map(({ at, condition }) => ({ at, condition }));
    const landed = (id: string) => combat.beats.flatMap((beat) => (beat.kind === 'blow' && beat.target === id && beat.hit ? [beat] : []));
    const harm = sabre.damage * (1 + COMBAT.rarityDamage.rare);
    expect(said(leader.id)).toEqual(told(leader.id, landed(leader.id), kind.health, kind.health, harm));
    expect(said(leader.id).at(-1)?.condition).toBe('fallen');
    // A dreamer of the wolves' level, who came wounded.
    const max = COMBAT.basePool + levelStats(kind.level).healthMax;
    expect(said(aurel.id)).toEqual(told(aurel.id, landed(aurel.id), 65, max, kind.damage));
    expect(said(aurel.id).at(-1)?.condition).toBe('fallen');
  });

  it('has what is left of the pack run home before the Healer comes near, and no wolf at home notice her', () => {
    const mira = dreamer(combat, 'Mira');
    for (const wolf of wolves.filter((each) => each !== leader)) {
      const leaves = wolf.path.at(-1)!.from!;
      const { x, z } = wolf.path.at(-1)!;
      expect(leaves).toBeGreaterThanOrEqual(fallsAt(aurel.id));
      expect({ x, z }).toEqual(wolf.start);
      expect(
        pathPoint(
          raise.actors.find((actor) => actor.id === wolf.id)!,
          Number.POSITIVE_INFINITY,
        ),
      ).toEqual(wolf.start);
      for (let seconds = 0; seconds <= leaves; seconds += 0.05)
        expect(apart(wolf, mira, seconds), `${wolf.id} at ${seconds}s`).toBeGreaterThan(kind.aggroRadius);
      expect(distance(wolf.start, pathPoint(dreamer(raise, 'Mira'), Number.POSITIVE_INFINITY))).toBeGreaterThan(kind.aggroRadius);
    }
  });

  it('raises the dreamer in the time a lone Healer in touch takes, to the health a raise gives', () => {
    const [begins, ends] = raise.beats.flatMap((beat) => (beat.kind === 'raise' ? [beat] : []));
    const mira = dreamer(raise, 'Mira');
    expect(begins!.raise).toEqual({ progress: 0, seconds: COMBAT.raise.seconds });
    expect(ends!.at - begins!.at).toBeCloseTo(COMBAT.raise.seconds, 9);
    expect(pathSeconds(mira)).toBeLessThanOrEqual(begins!.at);
    expect(apart(mira, dreamer(raise, 'Aurel'), begins!.at)).toBeLessThanOrEqual(raiseReach([]));
    const max = COMBAT.basePool + levelStats(kind.level).healthMax;
    expect(conditions(raise, aurel.id).map(({ at, condition }) => [at, condition])).toEqual([
      [ends!.at, conditionOf(Math.ceil(max * COMBAT.raise.healthFraction), max)],
    ]);
  });
});
