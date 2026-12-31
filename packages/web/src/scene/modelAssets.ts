import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CarryGaits } from './carryGaits';
import { drawWater } from './modelWater';
import { drawWindows } from './modelWindows';
import { joinParts } from './movements';
import { SharedImages } from './sharedImages';
import { yieldsBy } from './yielding';
import { allModelEntries, handModelStem, lyingStem, missingClips, modelForCharacter, modelForObjectId, trophyModelStem } from '@somnio/core';
import type { CoinModels, ModelEntry, ModelRegistry } from '@somnio/core';
import type { Role } from '@somnio/protocol';

/**
 * Model-pack accessor.
 *
 * Loading is async but the render surface is driven synchronously, so the per-request accessors are
 * synchronous cache reads, never blocking and never throwing. A stem not in the cache resolves
 * `undefined`. The editor warms the whole pack at once (`prewarm`). The game streams it: a model loads
 * as the scene's order comes to it (`stream`, `order`) and can be read once the scene has compiled
 * it. Worn pieces load only once a dreamer wears them (`wear`).
 */
export interface ModelAssets {
  /**
   * Loads every model, and makes them readable together once all have loaded or failed, so a body
   * placed meanwhile is a placeholder whole rather than its model without what its hands hold.
   */
  prewarm(): Promise<void>;
  /** From now on loads every model `order` names, and hands each to `into` as it comes. */
  stream(into: ModelStream): void;
  /**
   * Has the models still to come load by how many meters off each is, the nearest first, and more of them at
   * once where the player `waits` for all of them (`LOADS_AT_ONCE`). One it does not name waits for an order
   * that does or, where it is worn, for one the player does not wait for.
   */
  order(meters: ReadonlyMap<string, number>, waits?: boolean): void;
  /**
   * Whether the model is still to come: one of the registry's while the pack streams, or a worn piece, that is
   * neither readable nor given up on. One given up on may still come, since it is tried again now and then
   * unless its file does not parse.
   */
  awaits(stem: string): boolean;
  /** Whether the file of a model still to come is not here yet, so how soon it comes is up to the connection. */
  awaitsFile(stem: string): boolean;
  /** Whether the pack streams and any model of the registry is not readable yet, one given up on included, or a worn piece is loading. */
  readonly streaming: boolean;
  /**
   * Parses the models that have arrived, the nearest first, as many as fit in `roomMs` of a frame by
   * what each is reckoned to take, and answers what that comes to. With `always` the first is parsed
   * however long it takes.
   */
  parse(roomMs: number, always: boolean): number;
  character(id: string): THREE.Object3D | undefined;
  /** What a hand holding an item of `baseId` draws, to hang at identity under its `handslot` bone. */
  hand(baseId: string): THREE.Object3D | undefined;
  /** What a drop of an item of `baseId` rolled at `tier`, in `line` or neutral, draws: a model lying on the ground, its ground bounds centered on its origin. */
  ground(baseId: string, tier: number, line?: Role): THREE.Object3D | undefined;
  /** What the trophy of `monsterKind` draws, lying on the ground as a drop of an item does. */
  trophy(monsterKind: string): THREE.Object3D | undefined;
  /** What a pile of coins is drawn from: one coin, or the pouch beside a great many. */
  coin(piece: keyof CoinModels): THREE.Object3D | undefined;
  object(id: string): THREE.Object3D | undefined;
  /** How a dreamer's body goes with what the hands hold (`ModelRegistry.carryGaits`), or `undefined` until it is here. */
  carryGaits(): CarryGaits | undefined;
  /** The movement of `stem`, whose one clip `clipsFor` gives. */
  movement(stem: string): THREE.Object3D | undefined;
  /**
   * The worn piece of `stem`, loaded on its first call and cached: the cache's own model, read to
   * dress a body and never drawn itself. `undefined` for a piece that failed to load, which leaves
   * the body's base clothes showing. One that a later try brings after all is told as any model streamed
   * is (`ModelStream.settled`), and the next call answers with it.
   */
  wear(stem: string): Promise<THREE.Object3D | undefined>;
  /**
   * Asks again now for those of `stems` that stall or wait to be tried again after a failure, ahead of every
   * other model, and keeps what of them has come, is still coming, or waits its turn. Any other model that
   * stalls gives its place up and waits its turn again, or for an order that names it where the last one does
   * not and nobody wears it. Every call to `wear` for a piece still loading, earlier ones included, answers
   * with what the newest attempt brings. An older attempt that comes back once a newer one is due is ignored.
   */
  retry(stems: readonly string[]): void;
  clipsFor(root: THREE.Object3D): THREE.AnimationClip[];
  /**
   * The single-material meshes of an object model's cached prototype, each with its transform
   * relative to the model's root, for drawing the model instanced. `undefined` for an unmapped id or
   * until the prototype is cached. The geometry and material are the cache's own, so a caller
   * clones what it changes.
   */
  prototypeMeshes(id: string): PrototypeMesh[] | undefined;
}

/** What a scene that draws each model as it comes does with one. */
export interface ModelStream {
  /** Compiles what draws the model, a copy of which `copy` makes, before it can be read. */
  compile(stem: string, copy: () => THREE.Object3D): Promise<void>;
  /** The model `came` and can be read from now on, or was given up on for now. */
  settled(stem: string, came: boolean): void;
}

export interface PrototypeMesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  matrix: THREE.Matrix4;
}

interface Prototype {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

/** A file of the pack asked for. */
interface FileRequest {
  readonly abort: AbortController;
  /** When it went out or last brought something, by `now`, and `Infinity` until it goes out. */
  heardAt: number;
}

/** A model asked for and still to come. */
interface ModelLoad {
  /** Goes up with each attempt. What an older one brings is ignored. */
  attempt: number;
  phase: 'waiting' | 'fetching' | 'fetched' | 'preparing' | 'resting';
  /** The newest attempt's, which goes out once the pack's manifest is read. */
  request: FileRequest;
  /** What the request brought, while it waits to be parsed. */
  bytes: ArrayBuffer | undefined;
}

/** How many requests run at once: for what the player waits for or could see now, and for the rest, few enough that what comes up next need not wait for many. */
const LOADS_AT_ONCE = { now: 10, ahead: 4 } as const;

/** How far off a model could be in view, at the usual zoom. */
const VIEW_METERS = 16;

/** How long a request may bring nothing before it counts as failed. */
const STALLED_MS = 30_000;

/** How long a request may bring nothing before the player's Try Again asks anew, rather than let it go on. */
const QUIET_MS = 3000;

/** How long after each failure in a row a model is tried again: twice soon, while it still counts as coming, and from then on at gaps that double up to `last`. */
const RETRY_MS = { soon: [1000, 2000], first: 10_000, last: 300_000 } as const;

/** What parsing a model and compiling it take on the reference: at least this, and more for each byte of its JSON chunk, which its clips fill. */
const PARSE_MS = { least: 0.6, perJSONByte: 1 / 80_000 } as const;

/** How long a model that has arrived waits for a frame to parse it before it is parsed without one, as in a hidden tab, which draws none. */
const UNPACED_MS = 250;

/** A request the network or the server failed, which a later try may get past, as against a file that never parses. One the server `refused` is not worth trying again soon. */
class ModelFetchFailed extends Error {
  readonly refused: boolean;

  constructor(message: string, refused: boolean) {
    super(message);
    this.refused = refused;
  }
}

export class HttpModelAssets implements ModelAssets {
  private readonly registry: ModelRegistry;
  private readonly baseURL: string;
  private readonly loader = new GLTFLoader();
  /** What the models are parsed with, whose images they share. A worn piece's are its own, since they are closed once copied (`WardrobeTextures.adopt`). */
  private readonly sharing = new GLTFLoader().register(new SharedImages().plugin);
  private readonly prototypes = new Map<string, Prototype>();
  private carried: CarryGaits | undefined;
  /** How often in a row each model has failed. */
  private readonly failures = new Map<string, number>();
  private readonly clipsByRoot = new WeakMap<THREE.Object3D, THREE.AnimationClip[]>();
  /** Each model's content hash by stem, read from the pack's manifest on the first load. */
  private hashes: Promise<ReadonlyMap<string, string>> | undefined;
  /** The manifest's request, while it is under way. */
  private readingHashes: FileRequest | undefined;
  /** Each worn piece asked for: what every `wear` for it answers, and how a load settles that answer. */
  private readonly worn = new Map<string, { load: Promise<THREE.Object3D | undefined>; settle: (model: THREE.Object3D | undefined) => void }>();
  private into: ModelStream | undefined;
  /** The registry's models not readable yet, by stem. */
  private readonly missing: Map<string, ModelEntry>;
  /** By stem, how far off each model that may load is. */
  private meters: ReadonlyMap<string, number> = new Map();
  /** Whether the player waits for every model the last order named. */
  private waits = false;
  private readonly loads = new Map<string, ModelLoad>();
  /** The stems of the loads that may start, the next one last. */
  private waiting: string[] = [];
  private unpaced: ReturnType<typeof setTimeout> | undefined;

  private readonly now: () => number;

  constructor(registry: ModelRegistry, { baseURL = '/assets', now = () => performance.now() }: { baseURL?: string; now?: () => number } = {}) {
    this.registry = registry;
    this.now = now;
    this.baseURL = baseURL.replace(/\/$/, '');
    this.missing = new Map(allModelEntries(registry).map((entry) => [entry.stem, entry]));
  }

  async prewarm(): Promise<void> {
    const loaded = new Map<string, Prototype>();
    await Promise.all(
      [...this.missing.values()]
        .filter(({ stem }) => !this.failures.has(stem))
        .map(async (entry) => {
          try {
            loaded.set(entry.stem, this.prototypeFor(entry, await this.parseModel(entry.stem, await this.fetchModel(entry.stem, newRequest()))));
          } catch (error) {
            this.failures.set(entry.stem, 1);
            warnUnavailable(entry.stem, error);
          }
        }),
    );
    for (const [stem, prototype] of loaded) this.admit(stem, prototype);
  }

  stream(into: ModelStream): void {
    this.into = into;
  }

  order(meters: ReadonlyMap<string, number>, waits = false): void {
    this.meters = meters;
    this.waits = waits;
    for (const stem of meters.keys()) if (this.missing.has(stem)) this.want(stem);
    this.waiting = [...this.loads].flatMap(([stem, { phase }]) => (phase === 'waiting' && (meters.has(stem) || (!waits && this.worn.has(stem))) ? [stem] : []));
    this.waiting.sort((one, other) => this.metersOf(other) - this.metersOf(one));
    this.fetchNext();
  }

  awaits(stem: string): boolean {
    if ((this.failures.get(stem) ?? 0) > RETRY_MS.soon.length) return false;
    return this.loads.has(stem) || (this.into !== undefined && this.missing.has(stem));
  }

  awaitsFile(stem: string): boolean {
    const phase = this.loads.get(stem)?.phase;
    return this.awaits(stem) && phase !== 'fetched' && phase !== 'preparing';
  }

  get streaming(): boolean {
    return this.into !== undefined && (this.missing.size > 0 || this.loads.size > 0);
  }

  parse(roomMs: number, always: boolean): number {
    clearTimeout(this.unpaced);
    this.unpaced = undefined;
    let spent = 0;
    const fetched = [...this.loads].filter(([, { phase }]) => phase === 'fetched').sort(([one], [other]) => this.metersOf(one) - this.metersOf(other));
    for (const [stem, load] of fetched) {
      const takes = parseMs(load.bytes!);
      if (spent + takes > roomMs && !(always && spent === 0)) {
        this.parseUnpaced();
        break;
      }
      spent += takes;
      void this.prepare(stem, load);
    }
    return spent;
  }

  character(id: string): THREE.Object3D | undefined {
    const entry = modelForCharacter(this.registry, id);
    return entry === undefined ? undefined : this.instantiate(entry.stem);
  }

  hand(baseId: string): THREE.Object3D | undefined {
    const stem = handModelStem(this.registry, baseId);
    return stem === undefined ? undefined : this.instantiate(stem);
  }

  ground(baseId: string, tier: number, line?: Role): THREE.Object3D | undefined {
    const stem = lyingStem(this.registry, baseId, tier, line);
    return stem === undefined ? undefined : this.instantiate(stem);
  }

  trophy(monsterKind: string): THREE.Object3D | undefined {
    const stem = trophyModelStem(this.registry, monsterKind);
    return stem === undefined ? undefined : this.instantiate(stem);
  }

  coin(piece: keyof CoinModels): THREE.Object3D | undefined {
    const stem = this.registry.coinModels?.[piece];
    return stem === undefined ? undefined : this.instantiate(stem);
  }

  object(id: string): THREE.Object3D | undefined {
    const entry = modelForObjectId(this.registry, id);
    return entry === undefined ? undefined : this.instantiate(entry.stem);
  }

  carryGaits(): CarryGaits | undefined {
    return this.carried;
  }

  movement(stem: string): THREE.Object3D | undefined {
    return this.instantiate(stem);
  }

  wear(stem: string): Promise<THREE.Object3D | undefined> {
    const asked = this.worn.get(stem);
    if (asked !== undefined) return asked.load;
    let settle!: (model: THREE.Object3D | undefined) => void;
    const load = new Promise<THREE.Object3D | undefined>((resolve) => (settle = resolve));
    this.worn.set(stem, { load, settle });
    this.want(stem);
    this.fetchNext();
    return load;
  }

  retry(stems: readonly string[]): void {
    const again = new Set(stems);
    const rereads = this.readingHashes !== undefined && this.isQuiet(this.readingHashes);
    if (rereads) {
      this.readingHashes!.abort.abort();
      this.hashes = undefined;
    }
    for (const [stem, load] of this.loads) {
      // Every load under way waits for the manifest while it is read, so each starts over with it. One that
      // stalls for another model gives its place up as well, or it would keep it from these.
      const stalls = load.phase === 'fetching' && (rereads || this.isQuiet(load.request));
      if (!stalls && !(load.phase === 'resting' && again.has(stem))) continue;
      load.request.abort.abort();
      load.attempt += 1;
      this.queue(stem, load);
    }
    const due = stems.filter((stem) => this.loads.get(stem)?.phase === 'waiting').sort((one, other) => this.metersOf(other) - this.metersOf(one));
    this.waiting = [...this.waiting.filter((stem) => !again.has(stem)), ...due];
    this.fetchNext();
  }

  clipsFor(root: THREE.Object3D): THREE.AnimationClip[] {
    return this.clipsByRoot.get(root) ?? [];
  }

  prototypeMeshes(id: string): PrototypeMesh[] | undefined {
    const entry = modelForObjectId(this.registry, id);
    const prototype = entry === undefined ? undefined : this.prototypes.get(entry.stem);
    return prototype === undefined ? undefined : prototypeMeshesOf(prototype.scene);
  }

  private instantiate(stem: string): THREE.Object3D | undefined {
    const prototype = this.prototypes.get(stem);
    return prototype === undefined ? undefined : this.copyOf(prototype);
  }

  /**
   * `SkeletonUtils.clone`, **not** `Object3D.clone`.
   *
   * A plain clone copies the mesh nodes but leaves every copy pointing at the prototype's
   * `Skeleton` and its bone objects. Two entities sharing one skeleton means the second one's
   * animation drives the first, so a room of peers all pose identically to whoever moved last.
   */
  private copyOf(prototype: Prototype): THREE.Object3D {
    const copy = cloneSkinned(prototype.scene);
    // A clone does not copy a mesh's depth material.
    copy.traverse((object) => {
      if ((object as THREE.SkinnedMesh).isSkinnedMesh && usesSharedDepth(object as THREE.SkinnedMesh)) object.customDepthMaterial = SKINNED_DEPTH_MATERIAL;
    });
    this.clipsByRoot.set(copy, prototype.clips);
    return copy;
  }

  /** Asks for a model that is not asked for yet, ahead of every other until an order places it. */
  private want(stem: string): void {
    if (this.loads.has(stem) || this.failures.get(stem) === Infinity) return;
    this.loads.set(stem, { attempt: -1, phase: 'waiting', request: newRequest(), bytes: undefined });
    this.waiting.push(stem);
  }

  /** Has the load wait its turn, or for an order that names it where neither the last one does nor anyone wears it. */
  private queue(stem: string, load: ModelLoad): void {
    load.phase = 'waiting';
    if (this.meters.has(stem) || this.worn.has(stem)) this.waiting.push(stem);
  }

  /** Whether the request has gone out and brought nothing for so long that Try Again asks anew. */
  private isQuiet({ heardAt }: FileRequest): boolean {
    return this.now() - heardAt >= QUIET_MS;
  }

  /** How far off the model is. A worn piece no order has placed yet is worn by someone in view. */
  private metersOf(stem: string): number {
    return this.meters.get(stem) ?? 0;
  }

  /** Starts the requests there is room for, the nearest model's first. Without a stream there is room for all. */
  private fetchNext(): void {
    let running = 0;
    for (const { phase } of this.loads.values()) if (phase === 'fetching') running += 1;
    for (let stem = this.waiting.at(-1); stem !== undefined; stem = this.waiting.at(-1)) {
      const { now, ahead } = LOADS_AT_ONCE;
      if (this.into !== undefined && running >= (this.waits || this.metersOf(stem) <= VIEW_METERS ? now : ahead)) return;
      running += 1;
      this.waiting.pop();
      void this.fetchInto(stem, this.loads.get(stem)!);
    }
  }

  /** Starts another attempt at the model. */
  private async fetchInto(stem: string, load: ModelLoad): Promise<void> {
    load.attempt += 1;
    load.phase = 'fetching';
    load.bytes = undefined;
    load.request = newRequest();
    const { attempt } = load;
    try {
      const bytes = await this.fetchModel(stem, load.request);
      if (load.attempt !== attempt) return;
      load.bytes = bytes;
      load.phase = 'fetched';
      if (this.into === undefined) void this.prepare(stem, load);
      else this.parseUnpaced();
    } catch (error) {
      if (load.attempt !== attempt) return;
      this.fail(stem, load, error);
    }
    this.fetchNext();
  }

  private parseUnpaced(): void {
    this.unpaced ??= setTimeout(() => this.parse(Infinity, true), UNPACED_MS);
  }

  /** Parses what a load brought, has it compiled, and answers everyone waiting for it. */
  private async prepare(stem: string, load: ModelLoad): Promise<void> {
    load.phase = 'preparing';
    try {
      const gltf = await this.parseModel(stem, load.bytes!);
      load.bytes = undefined;
      const entry = this.missing.get(stem);
      if (entry !== undefined) {
        const prototype = this.prototypeFor(entry, gltf);
        await this.into?.compile(stem, () => this.copyOf(prototype));
        this.admit(stem, prototype);
      }
      const asked = this.worn.get(stem);
      asked?.settle(gltf.scene);
      // A piece given up on once has answered with none, so whoever asks from here on is answered afresh.
      if (this.failures.has(stem) && asked !== undefined) this.worn.set(stem, { ...asked, load: Promise.resolve(gltf.scene) });
      this.failures.delete(stem);
      this.loads.delete(stem);
      this.into?.settled(stem, true);
    } catch (error) {
      this.fail(stem, load, error);
    }
  }

  /** Has a model that failed tried again later, or never where its file does not parse, and gives up on it for now once trying soon has not helped. */
  private fail(stem: string, load: ModelLoad, error: unknown): void {
    const retryable = error instanceof ModelFetchFailed;
    const { soon, first, last } = RETRY_MS;
    const failures = !retryable ? Infinity : Math.max((this.failures.get(stem) ?? 0) + 1, error.refused ? soon.length + 1 : 0);
    this.failures.set(stem, failures);
    load.phase = 'resting';
    load.bytes = undefined;
    if (retryable) {
      const { attempt } = load;
      setTimeout(
        () => {
          if (load.phase !== 'resting' || load.attempt !== attempt) return;
          this.queue(stem, load);
          this.fetchNext();
        },
        soon[failures - 1] ?? Math.min(first * 2 ** (failures - soon.length - 1), last),
      );
    } else this.loads.delete(stem);
    if (retryable && failures !== soon.length + 1) return;
    warnUnavailable(stem, error);
    this.worn.get(stem)?.settle(undefined);
    this.into?.settled(stem, false);
  }

  /** What the cache keeps of a parsed model: set up to give way where it yields, its water drawn as water and its panes as windows, and a movement's parts joined. */
  private prototypeFor(entry: ModelEntry, gltf: GLTF): Prototype {
    const prototype = prototypeOf(entry, gltf);
    const yields = this.registry.objectModels.find(({ model }) => model.stem === entry.stem)?.yields;
    if (yields !== undefined) yieldsBy(prototype.scene, yields);
    drawWater(prototype.scene);
    drawWindows(prototype.scene);
    return this.registry.movements.some(({ stem }) => stem === entry.stem) ? { ...prototype, scene: joinParts(prototype.scene) } : prototype;
  }

  private admit(stem: string, prototype: Prototype): void {
    this.prototypes.set(stem, prototype);
    this.missing.delete(stem);
    if (stem === this.registry.carryGaits?.stem) this.carried = { clips: prototype.clips, pairs: prototype.scene.userData['carries'] as CarryGaits['pairs'] };
  }

  private parseModel(stem: string, bytes: ArrayBuffer): Promise<GLTF> {
    return (this.missing.has(stem) ? this.sharing : this.loader).parseAsync(bytes, `${this.baseURL}/Models/`);
  }

  private async fetchModel(stem: string, request: FileRequest): Promise<ArrayBuffer> {
    return this.read(await this.modelURL(stem), request);
  }

  /** Sends the request and reads the file it brings, failing once `STALLED_MS` pass with nothing of it coming. */
  private async read(url: string, request: FileRequest, init?: RequestInit): Promise<ArrayBuffer> {
    const { signal } = request.abort;
    let stall: ReturnType<typeof setTimeout> | undefined;
    const heard = (): void => {
      request.heardAt = this.now();
      clearTimeout(stall);
      stall = setTimeout(() => request.abort.abort(), STALLED_MS);
    };
    heard();
    try {
      const response = await fetch(url, { ...init, signal });
      if (!response.ok) throw new ModelFetchFailed(`HTTP ${response.status}`, response.status < 500);
      heard();
      const body = response.body!.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          transform: (chunk, controller) => {
            heard();
            controller.enqueue(chunk);
          },
        }),
      );
      return await new Response(body).arrayBuffer();
    } catch (error) {
      throw error instanceof ModelFetchFailed ? error : new ModelFetchFailed(`fetch failed: ${String(error)}`, false);
    } finally {
      clearTimeout(stall);
    }
  }

  /**
   * Where the model `stem` is asked for: under the content hash the pack's manifest names for it, so a
   * browser asks for a model again only once it has changed.
   */
  private async modelURL(stem: string): Promise<string> {
    this.hashes ??= this.readHashes();
    const hash = (await this.hashes).get(stem);
    return `${this.baseURL}/Models/${stem}.glb${hash === undefined ? '' : `?h=${hash}`}`;
  }

  /**
   * The pack's model manifest, each model's stem to its content hash. The browser checks its copy with the
   * server first, since a stale one would ask for last week's models. None where it is missing, unreadable,
   * or given up on, which leaves every model under its plain URL.
   */
  private async readHashes(): Promise<ReadonlyMap<string, string>> {
    const request = newRequest();
    this.readingHashes = request;
    try {
      const bytes = await this.read(`${this.baseURL}/Models/manifest.json`, request, { cache: 'no-cache' });
      const entries = Object.entries(JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>);
      return new Map(entries.filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    } catch (error) {
      console.warn(`model manifest unreadable (${String(error)}); models load under their plain URLs`);
      return new Map();
    } finally {
      if (this.readingHashes === request) this.readingHashes = undefined;
    }
  }
}

function newRequest(): FileRequest {
  return { abort: new AbortController(), heardAt: Infinity };
}

function warnUnavailable(stem: string, error: unknown): void {
  console.warn(`model "${stem}" unavailable (${String(error)}); what draws it does without`);
}

/** What parsing the file is reckoned to take: a binary glTF says how long its JSON chunk is in its fourth word. */
function parseMs(bytes: ArrayBuffer): number {
  const jsonBytes = bytes.byteLength < 16 ? 0 : new DataView(bytes).getUint32(12, true);
  return PARSE_MS.least + jsonBytes * PARSE_MS.perJSONByte;
}

/** A parsed model with its clips, any expected one it lacks reported, and no material shared between its skinned and its rigid meshes. */
function prototypeOf({ stem, expectedClips }: ModelEntry, { scene, animations }: GLTF): Prototype {
  // Same clip-presence contract the asset pipeline's gate (`glb_clip_presence.py`) enforces:
  // the glTF exporter can drop an action without an error, and the symptom is a character
  // that loads but never plays the dropped clip.
  const missing = missingClips(
    expectedClips,
    animations.map((clip) => clip.name),
  );
  if (missing.length > 0) {
    console.error(`model "${stem}" is missing expected animation clips: ${missing.join(', ')} — the export likely dropped them`);
  }
  unshareSkinnedMaterials(scene);
  return { scene, clips: animations };
}

/**
 * The shadow pass draws every caster with three's one depth material, and each switch between a
 * skinned and a rigid caster makes three rebuild that material's program parameters, as many times
 * a frame as the casters alternate. So skinned casters share this one instead. A material that needs
 * a depth variant of its own (an alpha test, alpha to coverage, an alpha map, or a displacement map)
 * is left to three, which makes one for it.
 */
export const SKINNED_DEPTH_MATERIAL = new THREE.MeshDepthMaterial();

function usesSharedDepth(mesh: THREE.SkinnedMesh): boolean {
  const material = mesh.material as THREE.Material & { alphaMap?: unknown; displacementMap?: unknown };
  return !Array.isArray(mesh.material) && material.alphaTest === 0 && !material.alphaToCoverage && !material.alphaMap && !material.displacementMap;
}

/**
 * Gives the rigid meshes of a model their own copy of a material its skinned meshes draw with, as a
 * helmet on a bone shares the body's texture. three keeps one program per material and checks it
 * against each mesh drawn, so a material drawn on both rebuilds its program parameters at every
 * switch, in the world's pass and each portrait, and for a cut-out in the shadow pass too.
 */
function unshareSkinnedMaterials(root: THREE.Object3D): void {
  const skinned = new Set<THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) for (const material of [mesh.material].flat()) skinned.add(material);
  });
  const copies = new Map<THREE.Material, THREE.Material>();
  const copyOf = (material: THREE.Material): THREE.Material => {
    if (!skinned.has(material)) return material;
    if (!copies.has(material)) copies.set(material, material.clone());
    return copies.get(material)!;
  };
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copyOf) : copyOf(mesh.material);
  });
}

/** A model's meshes with their transforms relative to its root, the pipeline's normalizing parent included. */
export function prototypeMeshesOf(root: THREE.Object3D): PrototypeMesh[] {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const meshes: PrototypeMesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    meshes.push({ geometry: mesh.geometry, material: mesh.material, matrix: toRoot.clone().multiply(mesh.matrixWorld) });
  });
  return meshes;
}
