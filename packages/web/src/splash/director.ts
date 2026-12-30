import { headingFromVector, neighborSectors, sectorView, speechReadSeconds } from '@somnio/core';
import type { Heading, ModelRegistry, Point } from '@somnio/core';
import type { Condition } from '@somnio/protocol';
import type { WorldScene } from '@/scene/worldScene';
import { wrapSpeech } from '@/scene/speechBubbleText';
import type { SpeechMeasurer } from '@/scene/speechBubbleText';
import { DIP_SECONDS, SPLASH_REEL, pathPoint, pathTurns, shotFraming, shotSweep, shotWorldSeconds, stageReel } from './reel';
import type { SplashShot, StagedActor, StagedShot, Viewport } from './reel';
import { committedSectors } from './sectors';

/** What the director draws through: the scene, minus everything a session alone needs. */
export type SplashSurface = Pick<
  WorldScene,
  | 'showSplash'
  | 'addSector'
  | 'placeEntity'
  | 'removeEntity'
  | 'updatePosition'
  | 'updateGait'
  | 'updateCondition'
  | 'showBlow'
  | 'showRaising'
  | 'showSpeechBubble'
  | 'setClock'
  | 'frameShot'
  | 'isSettled'
  | 'awaitsModels'
  | 'framesSector'
  | 'holdBeside'
>;

export interface SplashDirectorOptions {
  reducedMotion: boolean;
  /**
   * Whether a session is attached. The reel stops at the join, a little before the pre-login
   * screens give way, so it never frames or lights the world being joined.
   */
  attached: () => boolean;
  /** Overridable so a test can drive a small reel of its own. */
  reel?: readonly SplashShot[];
}

/** Where an actor of the shot on screen stands and how, as last drawn. */
interface ActorState {
  position: Point;
  facing: Heading;
  condition: Condition;
}

/** The longest a shot is held in the dark waiting to settle once its models are here, so a field that never arrives cannot stop the reel. */
export const SETTLE_LIMIT_SECONDS = 3;

/**
 * Plays the splash reel on the scene behind the pre-login screens: each shot staged from the
 * committed sectors, its figures walked along their paths and its beats fired on time, joined to
 * the next by a dip to dark. A last shot in the first one's space runs into it with no dip, since a
 * reel that ends there ends in its first shot's hour and framing. A space is staged with only the sectors drawn that its shots frame, up to
 * the next shot in another space. The sectors touching those are held beside them undrawn. A shot
 * stays in the dark until the models of what it frames are here. It then waits until the scene has painted
 * the ground it frames, grown its scatter, and dressed its dreamers, so nothing builds up on screen. The
 * first shot in a space waits for its own sectors alone, while those of the shots after it are painted as
 * it plays.
 *
 * `waiting` wants a start and `running` plays. `halted` follows an attached session, `halt`, or any
 * throw, and stays still until `restart`. A splash failure must never stand between a player and the
 * login card, so a throw leaves the empty splash rather than being retried each frame.
 */
export class SplashDirector {
  private readonly surface: SplashSurface;
  private readonly registry: ModelRegistry;
  private readonly measure: SpeechMeasurer;
  private readonly reducedMotion: boolean;
  private readonly attached: () => boolean;
  private readonly reel: readonly SplashShot[];
  private state: 'waiting' | 'running' | 'halted' = 'waiting';
  private shots: StagedShot[] = [];
  private index = 0;
  private seconds = 0;
  private firedBeats = 0;
  private dip = 0;
  /** `rising` toward the cut at the shot's end, `falling` after it. */
  private dipPhase: 'rising' | 'falling' | undefined;
  /** How long the shot staged has waited to settle, or `undefined` once it has. */
  private settling: number | undefined;
  private space: string | undefined;
  /** The shot that staged the space on screen. */
  private spaceStart = 0;
  /** The names of the sectors each shot in the space on screen frames, by the shot's index. */
  private readonly framed = new Map<number, readonly string[]>();
  /** The sectors of the space on screen that the scene draws, and those it holds undrawn beside them. */
  private readonly drawn = new Set<string>();
  private readonly beside = new Set<string>();
  private readonly actors = new Map<string, ActorState>();
  private viewport: Viewport = { width: 1, height: 1 };

  constructor(surface: SplashSurface, registry: ModelRegistry, measure: SpeechMeasurer, options: SplashDirectorOptions) {
    this.surface = surface;
    this.registry = registry;
    this.measure = measure;
    this.reducedMotion = options.reducedMotion;
    this.attached = options.attached;
    this.reel = options.reel ?? SPLASH_REEL;
  }

  /** How dark the dip lies over the world, 0 to 1. */
  get dipOpacity(): number {
    return this.state === 'running' ? this.dip : 0;
  }

  get currentShotId(): string | undefined {
    return this.state === 'running' ? this.shots[this.index]?.id : undefined;
  }

  /**
   * The CSS-pixel viewport each shot is framed against. A viewport that shows more of the space on
   * screen has the scene draw the sectors it now frames.
   */
  setViewport(width: number, height: number): void {
    this.viewport = { width, height };
    if (!this.halted() && this.state === 'running') this.guarded(() => this.drawFramed());
  }

  /** Called every frame once the models are warm. */
  update(seconds: number): void {
    if (this.halted()) return;
    this.guarded(() => {
      if (this.state === 'waiting') this.start();
      else this.tick(seconds);
    });
  }

  /** The scene was reset to the splash: the reel plays again from its first shot. */
  restart(): void {
    this.state = 'waiting';
  }

  /** Something else draws the scene: the reel stands still until `restart`. */
  halt(): void {
    this.state = 'halted';
  }

  /**
   * Plays the shot on screen again from its start, out of the dark unless motion is reduced. A
   * hidden tab paused the reel, while the bubbles and the raise ring kept running on wall time, so
   * the shot it left would no longer agree with itself.
   */
  replayShot(): void {
    // A hidden tab draws no frames, so a session can attach without a frame to halt the reel.
    if (this.halted() || this.state !== 'running') return;
    this.guarded(() => {
      const shot = this.shots[this.index]!;
      for (const actor of shot.actors) {
        const state = this.actors.get(actor.id)!;
        if (state.condition !== actor.condition) this.surface.updateCondition(actor.id, actor.condition);
        // A body that lay fallen as the shot opened has not moved since.
        if (actor.condition !== 'fallen') this.surface.updatePosition(actor.id, actor.start, actor.facing, undefined);
        this.actors.set(actor.id, { position: actor.start, facing: actor.facing, condition: actor.condition });
      }
      const raised = new Set(shot.beats.flatMap((beat) => (beat.kind === 'raise' ? [beat.target] : [])));
      for (const target of raised) this.surface.showRaising(target, undefined);
      this.seconds = 0;
      this.firedBeats = 0;
      // A world still settling stays dark under reduced motion too, until `tick` finds it settled.
      this.dip = this.reducedMotion && this.settling === undefined ? 0 : 1;
      this.dipPhase = this.reducedMotion ? undefined : 'falling';
      this.direct(shot);
    });
  }

  /** Whether the reel stands halted, halting it first once a session has attached. */
  private halted(): boolean {
    if (this.attached()) this.state = 'halted';
    return this.state === 'halted';
  }

  private guarded(run: () => void): void {
    try {
      run();
    } catch (error) {
      console.error('The splash reel stopped.', error);
      this.state = 'halted';
      this.dip = 0;
      this.dipPhase = undefined;
      try {
        this.surface.showSplash();
      } catch {
        // The empty splash is already the fallback; there is nothing further to fall back to.
      }
    }
  }

  private start(): void {
    this.shots = stageReel(this.reel, committedSectors(), this.registry);
    this.dip = 0;
    this.dipPhase = undefined;
    // The scene has been reset since the last staging, so nothing staged before is still on it.
    this.space = undefined;
    this.actors.clear();
    this.state = 'running';
    this.stage(0);
    if (this.settling !== undefined && !this.surface.isSettled(this.framed.get(0))) {
      this.dip = 1;
      this.dipPhase = this.reducedMotion ? undefined : 'falling';
    } else {
      this.settling = undefined;
    }
  }

  private stage(index: number): void {
    const shot = this.shots[index]!;
    this.index = index;
    this.seconds = 0;
    this.firedBeats = 0;
    if (shot.space !== this.space) {
      this.space = shot.space;
      this.spaceStart = index;
      this.surface.showSplash(this.spaceShots().flatMap((each) => this.shots[each]!.seats));
      this.drawn.clear();
      this.beside.clear();
      this.drawFramed();
      this.settling = 0;
      this.actors.clear();
    } else {
      for (const id of [...this.actors.keys()]) {
        if (shot.actors.some((actor) => actor.id === id)) continue;
        this.surface.removeEntity(id);
        this.actors.delete(id);
      }
    }
    for (const actor of shot.actors) {
      if (!this.actors.has(actor.id)) this.place(actor);
      else if (actor.carried) this.surface.updateGait(actor.id, actor.gait);
      else if (actor.kind !== 'npc') this.place(actor);
    }
    if (this.settling === undefined && !this.surface.isSettled(this.framed.get(index))) this.settling = 0;
    this.direct(shot);
  }

  /**
   * Has the scene draw every sector a shot in the space on screen frames, framed against the viewport,
   * and hold the sectors touching those beside them undrawn, so the grounds drawn blend into them and
   * their scatter keeps clear of them as though the whole space were drawn. A sector drawn already stays.
   */
  private drawFramed(): void {
    const staged = this.shots[this.spaceStart]!;
    const views = staged.sectors.map(sectorView);
    this.framed.clear();
    for (const index of this.spaceShots()) {
      const sweep = shotSweep(this.shots[index]!, this.viewport);
      this.framed.set(
        index,
        views.filter((view) => this.surface.framesSector(view, sweep)).map((view) => view.name),
      );
    }
    const framed = new Set([...this.framed.values()].flat());
    const space = { id: staged.space, sectors: views };
    for (const name of framed) {
      for (const neighbor of neighborSectors(space, name)) {
        if (framed.has(neighbor.name) || this.beside.has(neighbor.name)) continue;
        this.surface.holdBeside(neighbor);
        this.beside.add(neighbor.name);
      }
    }
    for (const view of views) {
      if (!framed.has(view.name) || this.drawn.has(view.name)) continue;
      this.surface.addSector(view, staged.outdoorDoorIds.get(view.name));
      this.drawn.add(view.name);
      this.beside.delete(view.name);
    }
  }

  /** The indices of the shots in the space on screen, from the one that staged it to the last before the reel cuts to another space, round its end too. */
  private spaceShots(): number[] {
    const indices: number[] = [];
    for (let index = this.spaceStart; this.shots[index]!.space === this.space; index = (index + 1) % this.shots.length) {
      if (indices.includes(index)) break;
      indices.push(index);
    }
    return indices;
  }

  private place(actor: StagedActor): void {
    this.surface.placeEntity({
      id: actor.id,
      kind: actor.kind,
      characterModelId: actor.characterModelId,
      name: actor.name,
      radius: actor.radius,
      position: actor.start,
      facing: actor.facing,
      gait: actor.gait,
      condition: actor.condition,
      level: undefined,
      service: undefined,
      people: actor.people,
      outfit: actor.outfit,
      posture: actor.posture,
      rank: undefined,
      trait: undefined,
    });
    this.actors.set(actor.id, { position: actor.start, facing: actor.facing, condition: actor.condition });
  }

  private tick(delta: number): void {
    const shot = this.shots[this.index]!;
    if (this.settling !== undefined) {
      if (!this.surface.awaitsModels(this.framed.get(this.index))) this.settling += delta;
      if (!this.surface.isSettled(this.framed.get(this.index)) && this.settling < SETTLE_LIMIT_SECONDS) {
        this.direct(shot);
        return;
      }
      this.settling = undefined;
      if (this.reducedMotion) this.dip = 0;
    }
    this.seconds += delta;
    this.fireBeats(shot);
    this.walk(shot);
    if (this.reducedMotion) {
      this.direct(shot);
      return;
    }
    const half = DIP_SECONDS / 2;
    if (this.dipPhase === 'falling') {
      this.dip = Math.max(1 - this.seconds / half, 0);
      if (this.dip === 0) this.dipPhase = undefined;
    } else if (this.runsIntoFirst()) {
      if (this.seconds >= shot.seconds) {
        this.stage(0);
        return;
      }
    } else if (this.seconds >= shot.seconds - half) {
      this.dipPhase = 'rising';
      this.dip = Math.min((this.seconds - (shot.seconds - half)) / half, 1);
    }
    if (this.dip === 1 && this.dipPhase === 'rising') {
      this.stage((this.index + 1) % this.shots.length);
      this.dipPhase = 'falling';
      return;
    }
    this.direct(shot);
  }

  /** Whether the shot on screen is the reel's last and runs into its first with no dip. */
  private runsIntoFirst(): boolean {
    return this.index === this.shots.length - 1 && this.shots[0]!.space === this.space;
  }

  private fireBeats(shot: StagedShot): void {
    while (this.firedBeats < shot.beats.length && shot.beats[this.firedBeats]!.at <= this.seconds) {
      const beat = shot.beats[this.firedBeats]!;
      this.firedBeats += 1;
      switch (beat.kind) {
        case 'blow':
          this.surface.showBlow(beat.attacker, beat.target, beat.hit);
          break;
        case 'condition':
          this.surface.updateCondition(beat.id, beat.condition);
          this.actors.get(beat.id)!.condition = beat.condition;
          break;
        case 'raise':
          this.surface.showRaising(beat.target, beat.raise);
          break;
        case 'speech': {
          const text = beat.text();
          this.surface.showSpeechBubble({
            entityId: beat.speaker,
            source: this.actors.get(beat.speaker)!.position,
            lines: wrapSpeech(text, (line) => this.measure(line, beat.speech)),
            lifetimeMs: speechReadSeconds(text) * 1000,
            kind: beat.speech,
            clarity: 1,
          });
          break;
        }
      }
    }
  }

  /** Each standing figure to where its path has it now, facing the way it goes, or whom it turns to once it stands. */
  private walk(shot: StagedShot): void {
    for (const actor of shot.actors) {
      const state = this.actors.get(actor.id)!;
      if (state.condition === 'fallen') continue;
      const position = pathPoint(actor, this.seconds);
      const step = { x: position.x - state.position.x, z: position.z - state.position.z };
      const moved = step.x !== 0 || step.z !== 0;
      const toward = actor.faces === undefined || this.seconds < (pathTurns(actor)[0] ?? 0) ? undefined : this.actors.get(actor.faces)?.position;
      const facing = moved
        ? headingFromVector(step.x, step.z)
        : toward === undefined
          ? state.facing
          : headingFromVector(toward.x - position.x, toward.z - position.z);
      if (!moved && facing === state.facing) continue;
      this.surface.updatePosition(actor.id, position, facing, moved ? facing : undefined);
      state.position = position;
      state.facing = facing;
    }
  }

  /** Frames the shot and lights it. A still camera under reduced motion keeps the shot's opening framing. */
  private direct(shot: StagedShot): void {
    const seconds = this.reducedMotion ? 0 : this.seconds;
    const framing = shotFraming(shot, seconds, this.viewport);
    this.surface.frameShot(framing.focus, framing.scale);
    this.surface.setClock(shotWorldSeconds(shot, this.seconds));
  }
}
