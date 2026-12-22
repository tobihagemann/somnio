import { expect, onTestFinished, vi } from 'vitest';

/**
 * A Web Audio context for happy-dom, which has none. It records every node it makes, each source's
 * start and stop, and each parameter's automation, which it evaluates at `currentTime` the way the
 * browser does for set values, linear ramps, and targets approached by their time constant. It never
 * renders, so a parameter's `value` reads what was last assigned to it, as Chrome's does on an idle
 * node, and `automated` reads the automation's level at `currentTime`. A source's `end` fires its
 * `onended`, as the browser does once a source stops. The test moves `currentTime` and drives `state` through `setState`, which
 * fires `statechange`, as `suspend` and `resume` do as their promise settles. A decode answers a
 * buffer named after the bytes it was given, which `serveAudioPack` makes the file's name, lasting
 * `durations[file]` (1 s unless set), and records the file in `decoded`. A file in `heldDecodes`
 * decodes only once `finishDecode` lets it. It runs at 44.1 kHz, as a browser's context may, though
 * the pack counts frames at 48 kHz.
 */
export class FakeAudioContext extends EventTarget {
  currentTime = 0;
  state: AudioContextState = 'suspended';
  readonly sampleRate = 44_100;
  readonly destination = new FakeNode();
  readonly panners: FakeStereoPannerNode[] = [];
  readonly sources: FakeBufferSource[] = [];
  readonly mediaSources: FakeMediaElementSource[] = [];
  readonly durations: Record<string, number> = {};
  readonly heldDecodes = new Set<string>();
  /** Files whose decode fails, as a file the browser cannot read does. */
  readonly undecodable = new Set<string>();
  readonly decoded: string[] = [];
  private readonly waitingDecodes = new Map<string, () => void>();

  createGain(): FakeGainNode {
    return new FakeGainNode(this);
  }

  createStereoPanner(): FakeStereoPannerNode {
    const node = new FakeStereoPannerNode(this);
    this.panners.push(node);
    return node;
  }

  createBufferSource(): FakeBufferSource {
    const node = new FakeBufferSource(this);
    this.sources.push(node);
    return node;
  }

  createMediaElementSource(mediaElement: FakeMediaElement): FakeMediaElementSource {
    const node = new FakeMediaElementSource(mediaElement);
    this.mediaSources.push(node);
    return node;
  }

  decodeAudioData(data: ArrayBuffer): Promise<FakeAudioBuffer> {
    const file = new TextDecoder().decode(data);
    if (this.undecodable.has(file)) return Promise.reject(new DOMException('Unable to decode audio data', 'EncodingError'));
    const buffer = { file, duration: this.durations[file] ?? 1 };
    const finish = (): FakeAudioBuffer => {
      this.decoded.push(file);
      return buffer;
    };
    if (!this.heldDecodes.has(file)) return Promise.resolve().then(finish);
    return new Promise((resolve) => this.waitingDecodes.set(file, () => resolve(finish())));
  }

  /** Lets a held file's decode, and every later one, finish. */
  finishDecode(file: string): void {
    this.heldDecodes.delete(file);
    this.waitingDecodes.get(file)?.();
    this.waitingDecodes.delete(file);
  }

  resume(): Promise<void> {
    return Promise.resolve().then(() => this.setState('running'));
  }

  suspend(): Promise<void> {
    return Promise.resolve().then(() => this.setState('suspended'));
  }

  setState(state: AudioContextState): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }

  asContext(): AudioContext {
    return this as unknown as AudioContext;
  }
}

export interface FakeAudioBuffer {
  file: string;
  duration: number;
}

type Automation = { kind: 'set' | 'ramp'; value: number; time: number } | { kind: 'target'; value: number; time: number; constant: number };

export class FakeAudioParam {
  readonly events: Automation[] = [];
  private readonly clock: { currentTime: number };
  private readonly initial: number;
  private assigned: number;

  constructor(clock: { currentTime: number }, initial: number) {
    this.clock = clock;
    this.initial = initial;
    this.assigned = initial;
  }

  get value(): number {
    return this.assigned;
  }

  set value(value: number) {
    this.assigned = value;
    this.setValueAtTime(value, this.clock.currentTime);
  }

  get automated(): number {
    return this.valueAt(this.clock.currentTime);
  }

  setValueAtTime(value: number, time: number): this {
    return this.insert({ kind: 'set', value, time });
  }

  linearRampToValueAtTime(value: number, time: number): this {
    return this.insert({ kind: 'ramp', value, time });
  }

  setTargetAtTime(value: number, time: number, constant: number): this {
    return this.insert({ kind: 'target', value, time, constant });
  }

  cancelScheduledValues(time: number): this {
    this.events.splice(0, this.events.length, ...this.events.filter((event) => event.time < time));
    return this;
  }

  valueAt(time: number): number {
    // `value` holds at `since`, from where a target in force approaches its value.
    let value = this.initial;
    let since = 0;
    let target: { value: number; constant: number } | undefined;
    const level = (at: number) => (target === undefined ? value : target.value + (value - target.value) * Math.exp(-(at - since) / target.constant));
    for (const event of this.events) {
      if (event.time <= time) {
        value = event.kind === 'target' ? level(event.time) : event.value;
        since = event.time;
        target = event.kind === 'target' ? event : undefined;
        continue;
      }
      if (event.kind === 'ramp') return value + ((event.value - value) * (time - since)) / (event.time - since);
      break;
    }
    return level(time);
  }

  private insert(event: Automation): this {
    this.events.push(event);
    this.events.sort((a, b) => a.time - b.time);
    return this;
  }
}

export class FakeNode {
  readonly outputs = new Set<FakeNode>();

  connect<Node extends FakeNode>(node: Node): Node {
    this.outputs.add(node);
    return node;
  }

  disconnect(): void {
    this.outputs.clear();
  }
}

/** The one node of `nodes`. */
export function only<Node extends FakeNode>(nodes: Set<FakeNode>): Node {
  expect(nodes.size).toBe(1);
  return [...nodes][0] as Node;
}

export class FakeGainNode extends FakeNode {
  readonly gain: FakeAudioParam;

  constructor(clock: { currentTime: number }) {
    super();
    this.gain = new FakeAudioParam(clock, 1);
  }
}

export class FakeStereoPannerNode extends FakeNode {
  readonly pan: FakeAudioParam;

  constructor(clock: { currentTime: number }) {
    super();
    this.pan = new FakeAudioParam(clock, 0);
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate: FakeAudioParam;
  onended: (() => void) | null = null;
  startTime: number | undefined;
  offset: number | undefined;
  stopTime: number | undefined;

  constructor(clock: { currentTime: number }) {
    super();
    this.playbackRate = new FakeAudioParam(clock, 1);
  }

  start(when = 0, offset = 0): void {
    this.startTime = when;
    this.offset = offset;
  }

  stop(when = 0): void {
    this.stopTime = when;
  }

  end(): void {
    this.onended?.();
  }
}

export class FakeMediaElementSource extends FakeNode {
  readonly mediaElement: FakeMediaElement;

  constructor(mediaElement: FakeMediaElement) {
    super();
    this.mediaElement = mediaElement;
  }
}

/**
 * An `<audio>` element whose `play()` the test answers: `allow` settles the newest call, `refuse`
 * rejects it with a `DOMException` of the given name, `reject` with any error, and `fail` fires the
 * element's `error` with the given `MediaError` code. As in a browser, `pause()` and `load()` reject
 * a `play()` still pending with an `AbortError`, unless `keepsSuperseded` is set, where they keep its
 * answer for `allowLate` to settle, as a play that had already begun may. `end` plays it to its end,
 * which a looping element never reaches, and `play()` on an ended element starts it over from 0.
 */
export class FakeMediaElement extends EventTarget {
  src = '';
  loop = false;
  preload = '';
  currentTime = 0;
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  plays = 0;
  keepsSuperseded = false;
  private answer: { resolve: () => void; reject: (error: unknown) => void } | undefined;
  private superseded: { resolve: () => void; reject: (error: unknown) => void } | undefined;

  play(): Promise<void> {
    this.plays += 1;
    if (this.ended) {
      this.ended = false;
      this.currentTime = 0;
    }
    this.paused = false;
    return new Promise((resolve, reject) => (this.answer = { resolve, reject }));
  }

  pause(): void {
    this.paused = true;
    this.supersede('The play() request was interrupted by a call to pause().');
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = '';
  }

  load(): void {
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    this.supersede('The play() request was interrupted by a new load request.');
  }

  async allow(): Promise<void> {
    this.settle()?.resolve();
    await Promise.resolve();
  }

  async refuse(name: string): Promise<void> {
    await this.reject(new DOMException('refused', name));
  }

  async reject(error: unknown): Promise<void> {
    this.paused = true;
    this.settle()?.reject(error);
    await Promise.resolve();
  }

  /** Settles the `play()` a pause or a load superseded while `keepsSuperseded` was set. */
  async allowLate(): Promise<void> {
    const answer = this.superseded;
    this.superseded = undefined;
    answer?.resolve();
    await Promise.resolve();
  }

  /** Plays a non-looping element to its end, `seconds` long, where it stops. */
  end(seconds: number): void {
    if (this.loop) return;
    this.currentTime = seconds;
    this.paused = true;
    this.ended = true;
  }

  /** Fires `error` with `code`: 2 for a read the network failed, 3 for one that will not decode, and 4 for a source the browser cannot play. */
  fail(code = 4): void {
    this.error = { code };
    this.dispatchEvent(new Event('error'));
  }

  asElement(): HTMLAudioElement {
    return this as unknown as HTMLAudioElement;
  }

  private supersede(message: string): void {
    const answer = this.settle();
    if (this.keepsSuperseded) this.superseded = answer ?? this.superseded;
    else answer?.reject(new DOMException(message, 'AbortError'));
  }

  /** The pending `play()`'s answer, taken, so it settles once. */
  private settle(): { resolve: () => void; reject: (error: unknown) => void } | undefined {
    const answer = this.answer;
    this.answer = undefined;
    return answer;
  }
}

/** Answers `fetch` with `manifest` for the pack's `audio.json` and with a file's name for any other URL, until the test finishes. Returns the URLs asked for. */
export function serveAudioPack(manifest: unknown): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    const body = url.endsWith('/audio.json') ? JSON.stringify(manifest) : url.slice(url.lastIndexOf('/') + 1);
    return Promise.resolve(new Response(body));
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return asked;
}
