import { PEOPLES, SOMNIO_CONSTANTS, clamp, heading, isPeople, outdoorDoorIds, peopleBody, sectorView } from '@somnio/core';
import type { Heading, ModelRegistry, People, Point } from '@somnio/core';
import { sameOutfit } from '@somnio/protocol';
import type { CharacterSummaryMessage, Outfit } from '@somnio/protocol';
import { ORTHO_RIG, worldMovement } from '@/scene/cameraRig';
import type { PageRect } from '@/scene/portraits';
import type { StageFraming } from '@/scene/stageFraming';
import type { WorldScene } from '@/scene/worldScene';
import { SETTLE_LIMIT_SECONDS } from './director';
import { DIP_SECONDS } from './reel';
import type { Viewport } from './reel';
import { committedSectors } from './sectors';

/** What the stage draws through: the scene, minus everything a session alone needs. */
export type DreamerStageSurface = Pick<
  WorldScene,
  'showSplash' | 'addSector' | 'placeEntity' | 'removeEntity' | 'relocate' | 'setClock' | 'frameStage' | 'isSettled' | 'awaitsModels'
>;

export interface DreamerStageOptions {
  reducedMotion: boolean;
  /** Whether a session is attached. The stage draws nothing from there on, and stays dark over the join. */
  attached: () => boolean;
}

/** Whom the stage can stand before the camera: a dreamer of the account, by their character's id, or a people to make a new one of. */
export type StageBody = { dreamer: string } | { people: People };

/** What the screens over the stage show, in CSS pixels of the canvas. */
export interface StageView {
  dreamers: readonly CharacterSummaryMessage[];
  chosen: StageBody | undefined;
  /** How far the player has turned the chosen body from the way they stand, in degrees. */
  turnDegrees: number;
  viewport: Viewport;
  /** What the panel and the buttons leave free, in whose middle the body stands; the last one again where the screen has none. */
  room: PageRect | undefined;
}

const LIBRARY = 'EdariaLibrary';
/** An evening's hour, so the candles light the room. */
const STAGE_WORLD_SECONDS = 21 * 3600;
const FACING: Heading = 30;

/**
 * How the Library is framed where the window leaves the body room: `middle` is the ground under it, and
 * `width` and `tall` are what it takes of the picture, in meters, the widest shoulders and the tallest
 * hat included.
 */
interface StageSet extends StageFraming {
  middle: Point;
  width: number;
  tall: number;
  /** The nearest the near plane may come, short of the low wall at the camera's side of the room. */
  nearest: number;
}

const STAGE: StageSet = {
  pitchDegrees: 8,
  focus: { x: 2.54, y: 0.5, z: 4.88 },
  halfHeight: 0.63,
  near: 48.6,
  lights: [
    { x: 3.3, y: 1.9, z: 6.12, color: 0xffe0b4, intensity: 8, reach: 4.2 },
    { x: 1.2, y: 1.2, z: 6.02, color: 0xffc890, intensity: 2.2, reach: 3.4 },
    { x: 1.8, y: 1.7, z: 3.92, color: 0xffd9a0, intensity: 4, reach: 3 },
  ],
  middle: { x: 2.4, z: 4.97 },
  width: 0.95,
  tall: 0.9,
  nearest: 48.05,
};

/**
 * Where whoever is not shown waits: beyond the south wall, nearer the camera than the stage's near
 * plane, so no window is wide enough to show them and no light of the stage throws their shadow into it.
 */
const waitingPlace = (index: number): Point => ({ x: 7 + index, z: 12 });

/** The entity a body of the stage is, which no server names. */
function entityOf(body: StageBody): string {
  return 'people' in body ? `stage:people:${body.people}` : `stage:dreamer:${body.dreamer}`;
}

/**
 * Stands the account's dreamers and the four peoples in the Library behind the screens that choose,
 * make, and delete a dreamer: the chosen one before the camera, a dreamer in what they wear. All of them
 * are placed as the stage is set, so changing between them only changes places. The stage is dark until
 * the models of all of them and of the room are here, and then until they are dressed and the room is
 * painted, for at most `SETTLE_LIMIT_SECONDS` more. It is dark again
 * from the moment a session attaches, since the join takes its camera and its lights away.
 *
 * A failure must never stand between a player and their dreamers, so a throw leaves the empty splash
 * behind the screens, which work without the stage.
 */
export class DreamerStage {
  private readonly surface: DreamerStageSurface;
  private readonly registry: ModelRegistry;
  private readonly reducedMotion: boolean;
  private readonly attached: () => boolean;
  private state: 'off' | 'set' | 'failed' = 'off';
  /** How long the stage has waited to settle, or `undefined` once it has. */
  private settling: number | undefined;
  private dip = 0;
  /** The dreamers standing in the room, by their characters' ids, each as the list told of them when they were placed. */
  private readonly standing = new Map<string, CharacterSummaryMessage>();
  /** The list they were gathered from. */
  private gathered: readonly CharacterSummaryMessage[] | undefined;
  private shown: string | undefined;
  private turnedTo: Heading = FACING;
  private room: PageRect | undefined;

  constructor(surface: DreamerStageSurface, registry: ModelRegistry, options: DreamerStageOptions) {
    this.surface = surface;
    this.registry = registry;
    this.reducedMotion = options.reducedMotion;
    this.attached = options.attached;
  }

  /** Whether the stage has the scene, from its first frame until `leave`, over the join too. */
  get on(): boolean {
    return this.state !== 'off';
  }

  /** How dark the dip lies over the stage, 0 to 1. */
  get dipOpacity(): number {
    if (this.state === 'off') return 0;
    return this.attached() ? 1 : this.dip;
  }

  /** The scene was reset to the splash, or the reel takes it back. */
  leave(): void {
    this.state = 'off';
    this.settling = undefined;
    this.gathered = undefined;
    this.standing.clear();
    this.shown = undefined;
  }

  /** The entity a body is, once it is placed. */
  placedOf(body: StageBody): string | undefined {
    return this.state === 'set' && ('people' in body || this.standing.has(body.dreamer)) ? entityOf(body) : undefined;
  }

  /** Called every frame a screen over the stage shows, once the models are warm. */
  update(seconds: number, view: StageView): void {
    if (this.attached() || this.state === 'failed') return;
    this.guarded(() => {
      if (this.state === 'off') this.start();
      this.gather(view.dreamers);
      this.arrange(view);
      this.settle(seconds);
    });
  }

  private guarded(run: () => void): void {
    try {
      run();
    } catch (error) {
      console.error('The Library could not be shown.', error);
      this.leave();
      this.state = 'failed';
      this.dip = 0;
      try {
        this.surface.showSplash();
      } catch {
        // The empty splash is already the fallback; there is nothing further to fall back to.
      }
    }
  }

  private start(): void {
    const sectors = committedSectors();
    const library = sectors.find((sector) => sector.name === LIBRARY);
    if (library === undefined) throw new Error(`no sector ${LIBRARY}`);
    this.surface.showSplash();
    this.surface.addSector(sectorView(library), outdoorDoorIds(library, sectors));
    for (const [index, people] of PEOPLES.entries()) this.place(entityOf({ people }), people, [], waitingPlace(index));
    this.state = 'set';
  }

  /** Stands every dreamer of the list in the room as it says they look, and no other dreamer. */
  private gather(dreamers: readonly CharacterSummaryMessage[]): void {
    if (dreamers === this.gathered) return;
    this.gathered = dreamers;
    for (const [id, stood] of this.standing) {
      if (dreamers.some((dreamer) => dreamer.id === id && dreamer.people === stood.people && sameOutfit(dreamer.outfit, stood.outfit))) continue;
      this.surface.removeEntity(entityOf({ dreamer: id }));
      this.standing.delete(id);
    }
    for (const dreamer of dreamers) {
      const { id, people, outfit } = dreamer;
      if (this.standing.has(id)) continue;
      this.place(entityOf({ dreamer: id }), people, outfit, waitingPlace(PEOPLES.length));
      this.standing.set(id, dreamer);
      this.shown = undefined;
    }
  }

  private place(id: string, people: string, outfit: Outfit, position: Point): void {
    this.surface.placeEntity({
      id,
      kind: 'peer',
      characterModelId: peopleBody(this.registry, people) ?? '',
      name: '',
      radius: SOMNIO_CONSTANTS.playerRadius,
      position,
      facing: FACING,
      gait: 'walk',
      condition: 'hale',
      level: undefined,
      service: undefined,
      people: isPeople(people) ? people : undefined,
      outfit,
      posture: undefined,
      rank: undefined,
      trait: undefined,
      named: undefined,
    });
    this.settling ??= 0;
  }

  /** Has whoever is chosen stand before the camera, and the rest wait out of the picture. */
  private arrange({ chosen, turnDegrees, viewport, room }: StageView): void {
    const shown = chosen === undefined ? undefined : entityOf(chosen);
    if (shown !== this.shown) {
      this.shown = shown;
      const everyone = [...PEOPLES.map((people) => entityOf({ people })), ...[...this.standing.keys()].map((dreamer) => entityOf({ dreamer }))];
      for (const [index, id] of everyone.entries()) this.surface.relocate(id, id === shown ? STAGE.middle : waitingPlace(index), FACING);
      this.turnedTo = FACING;
    }
    const turnedTo = heading(FACING + turnDegrees);
    if (shown !== undefined && turnedTo !== this.turnedTo) {
      this.turnedTo = turnedTo;
      this.surface.relocate(shown, STAGE.middle, turnedTo);
    }
    // A room not laid out yet measures nothing.
    if (room !== undefined && room.width > 0 && room.height > 0) this.room = room;
    this.surface.frameStage(framed(STAGE, viewport, this.room ?? { left: 0, top: 0, ...viewport }));
    this.surface.setClock(STAGE_WORLD_SECONDS);
  }

  private settle(seconds: number): void {
    if (this.settling !== undefined) {
      this.dip = 1;
      if (!this.surface.awaitsModels()) this.settling += seconds;
      if (!this.surface.isSettled() && this.settling < SETTLE_LIMIT_SECONDS) return;
      this.settling = undefined;
      if (this.reducedMotion) this.dip = 0;
      return;
    }
    this.dip = Math.max(this.dip - seconds / (DIP_SECONDS / 2), 0);
  }
}

/**
 * The framing for a window: the body stands across the middle of the room left to it, further off where
 * it would not fit, and with its feet no lower than the room's bottom edge.
 */
function framed({ focus, middle, width, tall, nearest, ...framing }: StageSet, viewport: Viewport, room: PageRect): StageFraming {
  const pitch = (framing.pitchDegrees * Math.PI) / 180;
  const feet = Math.min(feetOnCanvas({ ...framing, focus }, middle, viewport.height), room.top + room.height);
  const pixelsPerMeter = Math.min(viewport.height / (2 * framing.halfHeight), room.width / width, (feet - room.top) / tall);
  const halfHeight = viewport.height / (2 * pixelsPerMeter);
  const across = worldMovement(1, 0);
  const aside = (room.left + room.width / 2 - viewport.width / 2) / pixelsPerMeter;
  const shift = (middle.x - focus.x) * across.dx + (middle.z - focus.z) * across.dz - aside;
  const nearer = nearerBy(focus, middle);
  const below = (feet - viewport.height / 2) / pixelsPerMeter;
  const y = (below - nearer * Math.sin(pitch)) / Math.cos(pitch);
  // Where the floor leaves the picture at its foot, so the edge the near plane cuts it at shows as rarely as the wall allows.
  const floorEnds = ((halfHeight - y * Math.cos(pitch)) / Math.sin(pitch)) * Math.cos(pitch) - y * Math.sin(pitch);
  return {
    ...framing,
    halfHeight,
    focus: { x: focus.x + across.dx * shift, y, z: focus.z + across.dz * shift },
    near: clamp(ORTHO_RIG.cameraDistance - floorEnds, nearest, framing.near),
  };
}

/** How far down the canvas the ground at `point` is drawn, in CSS pixels. */
function feetOnCanvas({ focus, halfHeight, pitchDegrees }: Omit<StageFraming, 'lights'>, point: Point, viewportHeight: number): number {
  const pitch = (pitchDegrees * Math.PI) / 180;
  const below = focus.y * Math.cos(pitch) + nearerBy(focus, point) * Math.sin(pitch);
  return (viewportHeight / 2) * (1 + below / halfHeight);
}

/** How much nearer the camera `point` lies than `focus`, across the ground. */
function nearerBy(focus: Point, point: Point): number {
  const toward = worldMovement(0, 1);
  return (point.x - focus.x) * toward.dx + (point.z - focus.z) * toward.dz;
}
