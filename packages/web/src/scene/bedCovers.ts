/**
 * The blankets sleepers draw over themselves. A blanket lies in its bed as any placement does. While somebody
 * sleeps under it, its cover, a skinned model (`ModelCover`), is drawn in its stead at the very clips and times
 * the sleeper's body stands at, so the two are never out of step, however the sleep is come upon or cut short.
 */
import * as THREE from 'three';
import { COVER_CLIPS, distance, sectorPointInSpace } from '@somnio/core';
import type { ModelCover, ModelRegistry, Point } from '@somnio/core';
import type { ModelAssets } from './modelAssets';
import type { MovingSector, PlacementMoves } from './placementMoves';

/** How far from the middle of a blanket whoever sleeps under it lies at most. */
const COVER_REACH_METERS = 1.5;
/** Far enough round a blanket to hold it however it is drawn. */
const COVER_BOUNDS = new THREE.Sphere(new THREE.Vector3(), 3);

/** A body that lies in a bed, on its way down into it, or on its way up, with the share each of its clips is drawn at. */
export interface Sleeper {
  id: string;
  characterModelId: string;
  at: Point;
  phase: 'down' | 'asleep' | 'rising';
  clips: readonly { name: string; time: number; weight: number }[];
}

/** A blanket drawn over its sleeper. */
interface DrawnCover {
  drawn: MovingSector;
  index: number;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  /** The cover as it lies with nobody under it, for the share the sleeper is drawn standing. */
  rest: THREE.AnimationAction;
  actions: ReadonlyMap<string, THREE.AnimationAction>;
}

export class BedCovers {
  private readonly assets: Pick<ModelAssets, 'movement' | 'clipsFor'>;
  /** By their blankets' object models. */
  private readonly models: ReadonlyMap<string, ModelCover>;
  private readonly moves: Pick<PlacementMoves, 'standIn' | 'standAgain'>;
  /** By their sleepers' ids. */
  private readonly covers = new Map<string, DrawnCover>();

  constructor(assets: Pick<ModelAssets, 'movement' | 'clipsFor'>, registry: ModelRegistry, moves: Pick<PlacementMoves, 'standIn' | 'standAgain'>) {
    this.assets = assets;
    this.models = new Map(registry.objectModels.flatMap(({ id, cover }) => (cover === undefined ? [] : [[id, cover]])));
    this.moves = moves;
  }

  /** Draws each blanket as its sleeper is drawn this frame, and lays those nobody sleeps under any more back as they lie. */
  step(sleepers: readonly Sleeper[], sectors: ReadonlyMap<string, MovingSector>): void {
    const lying = new Set(sleepers.map(({ id }) => id));
    for (const [id, cover] of this.covers) {
      const here = sectors.get(cover.drawn.view.name) === cover.drawn;
      if (here && lying.has(id)) continue;
      if (here) this.moves.standAgain(cover.drawn, cover.index, cover.model);
      this.covers.delete(id);
    }
    for (const sleeper of sleepers) {
      const cover = this.covers.get(sleeper.id) ?? this.draw(sleeper, sectors);
      if (cover !== undefined) follow(cover, sleeper);
    }
  }

  /** Forgets every cover of a space whose nodes the scene disposes itself. */
  clear(): void {
    this.covers.clear();
  }

  private draw(sleeper: Sleeper, sectors: ReadonlyMap<string, MovingSector>): DrawnCover | undefined {
    for (const drawn of sectors.values()) {
      for (const [index, { placement, isPlaceholder }] of drawn.placements.entries()) {
        const cover = this.models.get(placement.modelId);
        if (cover?.sleeper !== sleeper.characterModelId || isPlaceholder || this.isDrawn(drawn, index)) continue;
        if (distance(sectorPointInSpace(drawn.view, placement), sleeper.at) > COVER_REACH_METERS) continue;
        return this.lay(cover, sleeper.id, drawn, index);
      }
    }
    return undefined;
  }

  private isDrawn(drawn: MovingSector, index: number): boolean {
    return [...this.covers.values()].some((cover) => cover.drawn === drawn && cover.index === index);
  }

  private lay({ stem }: ModelCover, id: string, drawn: MovingSector, index: number): DrawnCover | undefined {
    const model = this.assets.movement(stem);
    if (model === undefined) return undefined;
    const clips = this.assets.clipsFor(model).filter(({ name }) => COVER_CLIPS.some((clip) => clip === name));
    const down = clips.find(({ name }) => name === COVER_CLIPS[0]);
    if (down === undefined) return undefined;
    model.traverse((object) => {
      // three would skin every vertex to measure it, each time one is first drawn.
      if ((object as THREE.SkinnedMesh).isSkinnedMesh) (object as THREE.SkinnedMesh).boundingSphere = COVER_BOUNDS.clone();
    });
    const mixer = new THREE.AnimationMixer(model);
    const held = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const action = mixer.clipAction(clip).play();
      action.paused = true;
      return action;
    };
    const cover = { drawn, index, model, mixer, rest: held(down.clone()), actions: new Map(clips.map((clip) => [clip.name, held(clip)])) };
    this.moves.standIn(drawn, index, model);
    this.covers.set(id, cover);
    return cover;
  }
}

/** Poses the cover by the sleeper's clips, each at its time and share, and as it lies for the share they leave. */
function follow({ mixer, rest, actions }: DrawnCover, { clips }: Sleeper): void {
  let share = 0;
  for (const [name, action] of actions) {
    const drawn = clips.filter((clip) => clip.name === name).sort((one, other) => other.weight - one.weight)[0];
    const weight = Math.min(drawn?.weight ?? 0, 1 - share);
    action.time = Math.min(drawn?.time ?? 0, action.getClip().duration);
    action.setEffectiveWeight(weight);
    share += weight;
  }
  rest.time = 0;
  rest.setEffectiveWeight(1 - share);
  mixer.update(0);
}
