/**
 * The placements of the drawn sectors on their way from one model to another: when each movement sets
 * out, what stands in for it before and after, and how it lands, runs back, or is cut short.
 */
import * as THREE from 'three';
import { MOVEMENT_CLIP, isFlame, objectModel, placementElevation } from '@somnio/core';
import type { ModelMovement, ModelRegistry } from '@somnio/core';
import type { Placement, SectorView } from '@somnio/protocol';
import type { FadeOccluders } from './fadeOccluders';
import type { ModelAssets } from './modelAssets';
import { Movement, flameLevel } from './movements';
import type { MovementAim } from './movements';
import { disposeSubtree } from './ownedResources';
import { MOVING_SHADOW_LAYER, enableShadows } from './sunSnapshots';
import type { SunSnapshots } from './sunSnapshots';

/** The longest a movement broken off takes back to its beginning. */
const MOVE_BACK_SECONDS = 0.4;
/** How often the ground's shade follows what moves in a room. */
const MOVE_SHADE_SECONDS = 0.05;

/** The change of a further placement of a thing whose movement is not here: it stands as the other model from its moment on. */
export const CHANGE_AT_ONCE: ModelMovement = { stem: '', from: '', to: '', start: 0, seconds: 0, contacts: [0] };

/** A drawn sector, as far as what moves in it goes by it. */
export interface MovingSector {
  readonly view: SectorView;
  /** Holds what is drawn of its placements. */
  readonly group: THREE.Object3D;
  /** The view's placements as drawn, in record order. */
  readonly placements: readonly MovingPlacement[];
}

/** A placement as drawn: its node, the model under it, and the flame it carries. */
interface MovingPlacement {
  readonly node: THREE.Object3D;
  readonly placement: Placement;
  readonly body: THREE.Object3D | undefined;
  /** Whether `body` is not the model. */
  readonly isPlaceholder: boolean;
  /** How bright its flame burns, 1 its usual; `undefined` for one with none. */
  readonly emitter: { burns: number } | undefined;
}

/**
 * A placement on its way from one model to another, drawn as the movement between them (`ModelMovement`).
 * The placement itself changes as the server says, its body hidden while the movement plays.
 */
export interface PlacementMove {
  readonly drawn: MovingSector;
  readonly index: number;
  readonly rule: ModelMovement;
  /** The object model it leads to. */
  readonly to: string;
  /** Whether the movement leads the other way and is played back. */
  readonly backward: boolean;
  /** What it is drawn as; `undefined` where nothing moves: two models alike but for their flame, or a further change of a thing with no movement here (`CHANGE_AT_ONCE`). */
  readonly movement: Movement | undefined;
  /** The node that stood there as it began, kept until it ends: a see-through spot goes by what it covered. */
  readonly stood: THREE.Object3D;
  /** When it sets out, on the scene's clock. */
  startsAt: number;
  /** How far into it this frame draws it, in seconds; `undefined` until it set out. */
  at: number | undefined;
  /** How fast it runs back to its beginning, broken off, in its own seconds a second; `undefined` while it runs on. */
  back: number | undefined;
  /** Whether what it struck or landed on the ground has shown there. */
  landed: boolean;
}

/** The last pose of a movement just over, or of a model that stood in (`standIn`), casting its shadow alone until the sun has captured what took its place. */
interface LingeringShadow {
  drawn: MovingSector;
  node: THREE.Object3D;
  change: number;
}

/** What the movements ask of the scene they play in, a sector by its name. */
interface MovesHost {
  /** The scene's clock, in seconds. */
  clock(): number;
  /** Whether a change shows at once, with no movement: under reduced motion, and in a stalled tab. */
  atOnce(): boolean;
  isHere(modelId: string): boolean;
  /** What stands on the sector's ground changed, and with it the shade there. */
  markContactsDue(sector: string): void;
  /** The movement of the placement at `index` sets out at its moment. */
  setsOut(sector: string, index: number): void;
  /** The placement a movement led to has come down on the ground. */
  landed(placed: MovingPlacement): void;
  /** The movement of the placement at `index` has run its way, on or back, so the placement may change again. */
  over(sector: string, index: number): void;
}

export class PlacementMoves {
  private readonly assets: Pick<ModelAssets, 'movement' | 'clipsFor'>;
  private readonly registry: ModelRegistry;
  private readonly occluders: Pick<FadeOccluders, 'carry' | 'forget'>;
  private readonly sun: Pick<SunSnapshots, 'markDirty' | 'capturedSince'>;
  private readonly host: MovesHost;
  /** By `moveKey`. */
  private readonly moves = new Map<string, PlacementMove>();
  private lingering: LingeringShadow[] = [];
  /** When the ground's shade last followed a movement, on the scene's clock. */
  private shadedAt = -Infinity;

  constructor(
    assets: Pick<ModelAssets, 'movement' | 'clipsFor'>,
    registry: ModelRegistry,
    occluders: Pick<FadeOccluders, 'carry' | 'forget'>,
    sun: Pick<SunSnapshots, 'markDirty' | 'capturedSince'>,
    host: MovesHost,
  ) {
    this.assets = assets;
    this.registry = registry;
    this.occluders = occluders;
    this.sun = sun;
    this.host = host;
  }

  /** The movement of the placement at `index`, set out or still to. */
  of(drawn: MovingSector, index: number): PlacementMove | undefined {
    // Asked of every placement drawn each frame, mostly while none moves.
    return this.moves.size === 0 ? undefined : this.moves.get(moveKey(drawn, index));
  }

  /** Every movement, set out or still to. */
  underWay(): PlacementMove[] {
    return [...this.moves.values()];
  }

  /**
   * Has the placement drawn at `index` move from `startsAt` on, its movement standing by out of sight as
   * `stands` stands. `undefined` where the change shows at once instead: under reduced motion, in a stalled tab,
   * and while a model of it is still to come.
   */
  prepare(
    drawn: MovingSector,
    index: number,
    { movement: rule, lent, backward = false }: { movement: ModelMovement; lent: boolean; backward?: boolean },
    to: string,
    stands: Placement,
    aim: MovementAim,
    startsAt: number,
  ): PlacementMove | undefined {
    if (this.host.atOnce()) return undefined;
    const was = drawn.placements[index]!;
    let movement: Movement | undefined;
    if (!lent) {
      const model = this.assets.movement(rule.stem);
      const clip = model === undefined ? undefined : this.assets.clipsFor(model).find(({ name }) => name === MOVEMENT_CLIP);
      if (model === undefined || clip === undefined || was.isPlaceholder || !this.host.isHere(to)) return undefined;
      const at = new THREE.Vector3(stands.x, placementElevation(stands, objectModel(this.registry, stands.modelId)), stands.z);
      movement = new Movement(model, clip, rule, at, stands.yaw, aim);
      enableShadows(movement.node, MOVING_SHADOW_LAYER);
      movement.node.visible = false;
      drawn.group.add(movement.node);
    }
    const move: PlacementMove = { drawn, index, rule, to, backward, movement, stood: was.node, startsAt, at: undefined, back: undefined, landed: false };
    this.moves.set(moveKey(drawn, index), move);
    return move;
  }

  /** Draws the movement in the stead of what stood there and of what will, from its beginning or on from where it is. */
  setOut(move: PlacementMove): void {
    const { drawn, index, movement, stood } = move;
    const placed = drawn.placements[index]!;
    if (stood !== placed.node) {
      stood.visible = false;
      placed.node.visible = true;
    }
    if (movement !== undefined) {
      placed.body!.visible = false;
      movement.node.visible = true;
      this.occluders.carry(stood, movement.node);
      this.sun.markDirty();
    }
    if (move.at === undefined) {
      move.startsAt = Math.min(move.startsAt, this.host.clock());
      pose(move, 0);
    }
  }

  /** Has the movement run back to how the placement stood, or never set out. */
  breakOff(move: PlacementMove): void {
    if (move.at === undefined) this.drop(move);
    else move.back = Math.max(1, move.at / MOVE_BACK_SECONDS);
  }

  /** Moves each placement under way on by the clock, or back to its beginning, and ends each that is there, or all once the tab stalled. */
  tick(dt: number, stalled: boolean): void {
    const clock = this.host.clock();
    for (const move of this.underWay()) {
      const { drawn, index, rule, back } = move;
      if (stalled) this.settle(move);
      else if (back !== undefined) {
        if (move.at! <= back * dt) this.settle(move);
        else {
          pose(move, move.at! - back * dt);
          this.shade(move);
        }
      } else if (clock >= move.startsAt) {
        if (move.at === undefined) {
          this.setOut(move);
          this.host.setsOut(drawn.view.name, index);
        }
        const ran = clock - move.startsAt;
        pose(move, Math.min(ran, rule.seconds));
        this.shade(move);
        // A thing under hands still at it holds its last pose until the server says it is done.
        if (drawn.placements[index]!.placement.modelId !== move.to) continue;
        if (!move.landed && ran >= rule.contacts.at(-1)! - rule.start) this.land(move);
        if (ran >= rule.seconds) this.settle(move);
      }
    }
    this.lingering = this.lingering.filter(({ node, change }) => {
      if (!this.sun.capturedSince(change)) return true;
      disposeSubtree(node);
      return false;
    });
  }

  /**
   * The ground's shade follows what moves in a room, whose map is small, so it goes with a rock drawn back in
   * and comes with one that sinks down. Outdoors a map is a whole land's, and changes as the movement lands.
   */
  private shade({ drawn, movement }: PlacementMove): void {
    const clock = this.host.clock();
    if (movement === undefined || drawn.view.kind !== 'interior' || clock < this.shadedAt + MOVE_SHADE_SECONDS) return;
    this.shadedAt = clock;
    this.host.markContactsDue(drawn.view.name);
  }

  /** What the movement does to the ground shows there: the shade of what stands on it, and what coming down on it stirs up. */
  private land(move: PlacementMove): void {
    const { drawn, index, movement } = move;
    move.landed = true;
    if (movement !== undefined) this.host.markContactsDue(drawn.view.name);
    this.host.landed(drawn.placements[index]!);
  }

  /** Ends the movement where it is over, and has the scene take up what became of the placement meanwhile. */
  private settle(move: PlacementMove): void {
    this.end(move);
    this.host.over(move.drawn.view.name, move.index);
  }

  /** Shows the placement as it stands in place of its movement, whose last shadow stays until the sun has captured the placement's own. */
  end(move: PlacementMove): void {
    const { drawn, index, rule, to, movement, stood, at, landed } = move;
    const { node, body, emitter, placement } = drawn.placements[index]!;
    if (emitter !== undefined) emitter.burns = this.carriesFlame(placement.modelId) ? 1 : 0;
    if (movement === undefined || at === undefined) {
      // One it lent its light to stands as before but for its flame, and any other here is a further model held back until now.
      if (stood !== node && (at === undefined || rule === CHANGE_AT_ONCE)) {
        this.sun.markDirty();
        this.host.markContactsDue(drawn.view.name);
      }
      this.drop(move);
      return;
    }
    this.release(move);
    body!.visible = true;
    if ((!landed && placement.modelId === to) || drawn.view.kind === 'interior') this.host.markContactsDue(drawn.view.name);
    this.linger(drawn, movement.node);
  }

  /** Leaves of `node` its shadow alone, until the sun has captured what stands in its place. */
  private linger(drawn: MovingSector, node: THREE.Object3D): void {
    node.traverse((object) => object.layers.set(MOVING_SHADOW_LAYER));
    this.lingering.push({ drawn, node, change: this.sun.markDirty() });
  }

  private drop(move: PlacementMove): void {
    this.release(move);
    disposeSubtree(move.movement?.node);
  }

  /** Lets go of what stood where the movement played, which the placement as it stands takes the place of. */
  private release({ drawn, index, stood }: PlacementMove): void {
    this.moves.delete(moveKey(drawn, index));
    this.occluders.forget(stood);
    const placed = drawn.placements[index];
    if (stood === placed?.node) return;
    if (placed !== undefined) placed.node.visible = true;
    disposeSubtree(stood);
  }

  private carriesFlame(modelId: string): boolean {
    return isFlame(objectModel(this.registry, modelId)?.light);
  }

  /** Draws `model` in the stead of the placement at `index`, until `standAgain`. */
  standIn(drawn: MovingSector, index: number, model: THREE.Object3D): void {
    const { node, placement, body } = drawn.placements[index]!;
    model.position.set(placement.x, placementElevation(placement, objectModel(this.registry, placement.modelId)), placement.z);
    model.rotation.y = THREE.MathUtils.degToRad(placement.yaw);
    enableShadows(model, MOVING_SHADOW_LAYER);
    drawn.group.add(model);
    body!.visible = false;
    this.occluders.carry(node, model);
    this.sun.markDirty();
  }

  /** Shows the placement at `index` again in place of `model`, whose last shadow stays until the sun has captured the placement's own. */
  standAgain(drawn: MovingSector, index: number, model: THREE.Object3D): void {
    const { node, body } = drawn.placements[index]!;
    this.occluders.forget(node);
    body!.visible = true;
    this.linger(drawn, model);
  }

  /** Lets go of all that moves in a sector no longer drawn. */
  forget(drawn: MovingSector): void {
    for (const move of this.underWay()) if (move.drawn === drawn) this.drop(move);
    this.lingering = this.lingering.filter((shadow) => shadow.drawn !== drawn);
  }

  /** Forgets every movement of a space whose nodes the scene disposes itself. */
  clear(): void {
    this.moves.clear();
    this.lingering = [];
  }
}

function pose(move: PlacementMove, at: number): void {
  const { drawn, index, rule, backward, movement } = move;
  move.at = at;
  movement?.pose(backward ? rule.seconds - at : at);
  const { emitter } = drawn.placements[index]!;
  if (emitter !== undefined) emitter.burns = flameLevel(rule, at);
}

/** A placement's place among those that move, by its sector and its place in the sector's record. */
function moveKey({ view }: MovingSector, index: number): string {
  return `${view.name}/${index}`;
}
