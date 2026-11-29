/**
 * A gain that fades, its last change held here as well as on the audio clock. Chrome reports an idle
 * node's `value` stale, and `cancelAndHoldAtTime` inserts no hold once the last ramp has ended, so a
 * linear ramp after it would run from that ramp's end rather than from now. So each change starts
 * from the level this says the gain stands at, and the debug read reports that level.
 */
export class Fader {
  readonly node: GainNode;
  private from = 0;
  private to = 0;
  private start = 0;
  private end = 0;

  constructor(node: GainNode, level: number, now: number) {
    this.node = node;
    this.set(level, now);
  }

  /** The gain at context time `time`, as the last change set it. */
  levelAt(time: number): number {
    if (time >= this.end) return this.to;
    if (time <= this.start) return this.from;
    return this.from + ((this.to - this.from) * (time - this.start)) / (this.end - this.start);
  }

  set(value: number, now: number): void {
    this.from = value;
    this.to = value;
    this.start = now;
    this.end = now;
    this.node.gain.cancelScheduledValues(now);
    this.node.gain.setValueAtTime(value, now);
  }

  /** Ramps from where the gain stands now to `value` over `seconds`, replacing any ramp under way. */
  rampTo(value: number, now: number, seconds: number): void {
    this.schedule(value, now, now, now + seconds);
  }

  /** Holds the gain where it stands now, then ramps it to 0 over `seconds` so it is silent at `end`. */
  cutAt(end: number, now: number, seconds: number): void {
    this.schedule(0, now, Math.max(now, end - seconds), end);
  }

  private schedule(value: number, now: number, start: number, end: number): void {
    const from = this.levelAt(now);
    const gain = this.node.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(from, now);
    if (start > now) gain.setValueAtTime(from, start);
    gain.linearRampToValueAtTime(value, end);
    this.from = from;
    this.to = value;
    this.start = start;
    this.end = end;
  }
}
