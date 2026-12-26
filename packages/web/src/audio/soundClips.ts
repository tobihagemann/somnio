import type { SoundRegistry } from '@somnio/core';

/** The rate the manifest counts frames at, whatever rate a clip decodes to. */
export const MANIFEST_FRAME_RATE = 48_000;

/** Where the pack's sounds are served. */
const AUDIO_URL = '/assets/Audio';

/** How many effect clips `prewarmEffects` fetches and decodes at once. */
const EFFECT_DECODES_AT_ONCE = 4;

/** How long a read the network failed waits before it is tried again. */
const RETRY_AFTER_MS = 10_000;

/** The manifest's key in the failure ledger, which no clip id can be. */
const MANIFEST_KEY = 'audio.json';

/** A fetch that failed or answered an error, which a later try may get past, as against a clip that will never decode. */
class FetchFailed extends Error {}

/**
 * When each read that failed may be tried again, on one page clock in ms: `RETRY_AFTER_MS` after a
 * failure a later try may get past, and never after one it cannot. Each id warns once.
 */
export class FailureLedger {
  private readonly now: () => number;
  private readonly retryAt = new Map<string, number>();
  private readonly warned = new Set<string>();

  constructor(now: () => number) {
    this.now = now;
  }

  /** Records `id`'s failure and answers when it may be tried again. */
  fail(id: string, retryable: boolean, error: unknown, warning = `sound clip "${id}" unavailable; it plays silent`): number {
    const at = retryable ? this.now() + RETRY_AFTER_MS : Infinity;
    this.retryAt.set(id, at);
    if (!this.warned.has(id)) {
      this.warned.add(id);
      console.warn(warning, error);
    }
    return at;
  }

  mayTry(id: string): boolean {
    return this.now() >= (this.retryAt.get(id) ?? 0);
  }

  /** The earliest time after `after` that a failed read may be tried again, `Infinity` for none. */
  nextRetryAt(after: number): number {
    return Math.min(...[...this.retryAt.values()].filter((at) => at > after));
  }
}

/** A clip of the manifest, read through the rendition this browser plays. */
export interface SoundClip {
  url: string;
  /** dB, to bring the clip to the pack's level. */
  gain: number;
  /** The frame a take plays from, past a lead-in cut away, 0 for its first. */
  start: number;
  /** The frame where an effect's sound lands, 0 for one that starts on it. */
  impact: number;
  loop: { start: number; end: number } | undefined;
}

interface ManifestClip {
  /** `hash` is the file's content hash, which the asset bundling writes. */
  renditions: { file: string; codec: 'opus' | 'mp3'; gain: number; hash?: string }[];
  loop?: { start: number; end: number };
  start?: number;
  impact?: number;
}

/**
 * Audio-pack accessor, the sound's counterpart of `HttpModelAssets`.
 *
 * The engine asks for a clip on the frame it would play it, so every read is synchronous. A clip not
 * decoded yet answers `undefined` and starts its decode, one per clip. A clip that failed warns once.
 * A read the network failed, of the manifest or of a clip, is tried again on the first ask
 * `RETRY_AFTER_MS` later, and the manifest and the effects on the first frame then (`keepWarm`), so a
 * dropped connection silences no more than that. A clip the manifest lacks or the browser cannot
 * decode is not tried again. Prewarming reads the effects four at a time, however often a retry falls
 * due, and an ask for a clip not read yet reads it at once. Each clip plays from the rendition this
 * browser decodes, WebM/Opus where it can and MP3 otherwise.
 */
export class HttpSoundClips {
  private readonly registry: SoundRegistry;
  private readonly decoder: Pick<BaseAudioContext, 'decodeAudioData'>;
  private readonly now: () => number;
  private readonly failures: FailureLedger;
  /** The manifest's read under way or done, `undefined` before the first and after one that failed. */
  private manifestLoad: Promise<void> | undefined;
  /** The manifest's clips, `undefined` until read. */
  private manifest: Map<string, SoundClip> | undefined;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loads = new Map<string, Promise<void>>();
  /** The effects `prewarmEffects` has yet to read, which its readers take from. */
  private readonly warmQueue: string[] = [];
  private warmReaders = 0;
  private held = false;
  /** Settles once every reader started so far has stopped: the queue empty, or the prewarming held. */
  private warmed: Promise<void> = Promise.resolve();
  /** When the earliest read the network failed may be tried again, which `keepWarm` waits for. */
  private rewarmAt = Infinity;

  constructor(registry: SoundRegistry, decoder: Pick<BaseAudioContext, 'decodeAudioData'>, now: () => number) {
    this.registry = registry;
    this.decoder = decoder;
    this.now = now;
    this.failures = new FailureLedger(now);
  }

  /** The manifest's entry for `clipId`, once the manifest is read; asking starts the read. */
  clip(clipId: string): SoundClip | undefined {
    void this.readManifest();
    return this.manifest?.get(clipId);
  }

  /** The decoded clip, or `undefined` while it decodes or after it failed. Asking starts its decode. */
  buffer(clipId: string): AudioBuffer | undefined {
    const buffer = this.buffers.get(clipId);
    if (buffer === undefined) void this.load(clipId);
    return buffer;
  }

  /** Drops a decoded clip, which a later `buffer` decodes again. */
  release(clipId: string): void {
    this.buffers.delete(clipId);
  }

  /** Decodes every clip a cue names, four at a time however often it is called: a call while readers run queues its clips for them and starts only the readers short of four. */
  async prewarmEffects(): Promise<void> {
    for (const clipId of new Set(Object.values(this.registry.cues).flatMap((cue) => cue.clips))) {
      if (!this.warmQueue.includes(clipId)) this.warmQueue.push(clipId);
    }
    const readers = Array.from({ length: EFFECT_DECODES_AT_ONCE - this.warmReaders }, () => this.readWarmQueue());
    this.warmed = Promise.all([this.warmed, ...readers]).then(() => undefined);
    await this.warmed;
  }

  /** Holds the prewarming, whose reads would take the connection from what the player waits for, or goes on with it. An ask for a clip still reads it at once. */
  holdPrewarm(held: boolean): void {
    if (held === this.held) return;
    this.held = held;
    if (!held && this.warmQueue.length > 0) void this.prewarmEffects();
  }

  /** Each frame: once a read the network failed may be tried again, prewarms the effects again, so none waits on an ask that is dropped. */
  keepWarm(): void {
    const now = this.now();
    if (now < this.rewarmAt) return;
    this.rewarmAt = this.failures.nextRetryAt(now);
    void this.prewarmEffects();
  }

  /** One reader: reads queued effects one by one until it finds the queue empty or the prewarming held. It passes over a clip whose read is under way, so it never waits on a read it did not start. */
  private async readWarmQueue(): Promise<void> {
    this.warmReaders += 1;
    while (!this.held) {
      const clipId = this.warmQueue.shift();
      if (clipId === undefined) break;
      if (!this.loads.has(clipId)) await this.load(clipId);
    }
    this.warmReaders -= 1;
  }

  private load(clipId: string): Promise<void> {
    if (this.buffers.has(clipId) || !this.failures.mayTry(clipId)) return Promise.resolve();
    let load = this.loads.get(clipId);
    if (load === undefined) {
      load = this.decode(clipId).finally(() => this.loads.delete(clipId));
      this.loads.set(clipId, load);
    }
    return load;
  }

  private async decode(clipId: string): Promise<void> {
    await this.readManifest();
    if (this.manifest === undefined) return;
    try {
      const clip = this.manifest.get(clipId);
      if (clip === undefined) throw new Error('not in the manifest');
      const bytes = await fetchOrFail(clip.url, (response) => response.arrayBuffer());
      this.buffers.set(clipId, await this.decoder.decodeAudioData(bytes));
    } catch (error) {
      this.failed(clipId, error instanceof FetchFailed, error);
    }
  }

  private readManifest(): Promise<void> {
    if (this.manifestLoad === undefined && this.failures.mayTry(MANIFEST_KEY)) this.manifestLoad = this.fetchManifest();
    return this.manifestLoad ?? Promise.resolve();
  }

  /** Reads the manifest past the browser's cache, since a stale one names last week's clips. */
  private async fetchManifest(): Promise<void> {
    try {
      const entries = await fetchOrFail(
        `${AUDIO_URL}/audio.json`,
        async (response) => ((await response.json()) as { clips: Record<string, ManifestClip> }).clips,
        { cache: 'no-cache' },
      );
      this.manifest = this.clipsOf(entries);
    } catch (error) {
      this.manifestLoad = undefined;
      this.failed(MANIFEST_KEY, true, error, 'the audio pack is unreadable; the game plays silent until it can be read');
    }
  }

  /** Records a failed read, which `keepWarm` waits for too where a later try may get past it. */
  private failed(id: string, retryable: boolean, error: unknown, warning?: string): void {
    this.rewarmAt = Math.min(this.rewarmAt, this.failures.fail(id, retryable, error, warning));
  }

  private clipsOf(entries: Record<string, ManifestClip>): Map<string, SoundClip> {
    const codec = document.createElement('audio').canPlayType('audio/webm; codecs="opus"') === '' ? 'mp3' : 'opus';
    const clips = new Map<string, SoundClip>();
    for (const [clipId, entry] of Object.entries(entries)) {
      const rendition = entry.renditions.find((candidate) => candidate.codec === codec);
      if (rendition === undefined) continue;
      clips.set(clipId, {
        url: `${AUDIO_URL}/${rendition.file}${rendition.hash === undefined ? '' : `?h=${rendition.hash}`}`,
        gain: rendition.gain,
        start: entry.start ?? 0,
        impact: entry.impact ?? 0,
        loop: entry.loop,
      });
    }
    return clips;
  }
}

/** Fetches `url` and reads its body, failing with `FetchFailed` where the network or the server did, so the read is tried again later. */
async function fetchOrFail<Body>(url: string, read: (response: Response) => Promise<Body>, init?: RequestInit): Promise<Body> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    throw new FetchFailed(`fetch failed: ${String(error)}`);
  }
  if (!response.ok) throw new FetchFailed(`HTTP ${response.status}`);
  try {
    return await read(response);
  } catch (error) {
    throw new FetchFailed(`body unreadable: ${String(error)}`);
  }
}
