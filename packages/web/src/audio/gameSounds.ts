/**
 * What each moment the scene reports sounds like. Its cue is chosen by the body it sounds at: a
 * dreamer's people, what their hands hold, and what a nightmare's body, blow, and fall sound like.
 * The fliers' wings and the scrapes of the fallen dragged are voices of their own, and what moves
 * them passes through here to the engine.
 */
import {
  BOSS_KIND_IDS,
  BOSS_MOVES,
  bossSoundMoments,
  comingOutCue,
  hitClassOf,
  isBaseItemId,
  isBossKindId,
  isMonsterKindId,
  rotationMoves,
} from '@somnio/core';
import type { AbilityId, BossKindId, CueId, EquipKind, FootstepSounds, GroundSurface, HeavySteps, Point, SoundRegistry } from '@somnio/core';
import type { CombatSound } from '@/scene/combatEffects';
import type { SceneSoundSink, SoundSubject } from '@/scene/worldScene';
import type { Drag } from './dragVoices';
import type { Sighting } from './flightVoices';
import { footstepOn } from './footsteps';
import type { SoundEngine, VoiceHandle } from './soundEngine';

/** How long a nightmare hurt stays quiet after it cried out, a boss longer, since a whole party strikes it for minutes. */
const CRY_EVERY_MS = { nightmare: 1500, boss: 6000 };

/** How far apart two coins' clinks are at least. */
const CLINK_APART_MS = 45;

/** The cast each channeled ability sounds while it channels. */
const CHANNEL_CASTS: Partial<Record<AbilityId, CueId>> = { 'deep-mend': 'ability-deep-mend-cast' };

/** The boss whose summons, broken, give Royal Jelly: the one whose rotation calls them. */
const JELLY_BOSS: BossKindId | undefined = BOSS_KIND_IDS.find((kind) => rotationMoves(kind)?.call !== undefined);

/** A cue a moment plays. */
interface MomentCue {
  cueId: CueId;
  /** Seconds past the moment it plays. */
  after?: number;
  /** Seconds past the moment it is cut to end, where given. */
  until?: number;
  /** dB off its level. */
  gainDb?: number;
  /** Whether it plays from its start or lands its impact; the moment's own choice where unset. */
  fromStart?: boolean;
}

export class GameSounds implements SceneSoundSink {
  readonly footsteps: FootstepSounds;
  readonly movements: SoundRegistry['movements'];
  private readonly engine: Pick<SoundEngine, 'play' | 'prewarm' | 'audible' | 'silenceSpace' | 'flights' | 'drags'>;
  private readonly registry: SoundRegistry;
  private readonly subjectOf: (entityId: string) => SoundSubject | undefined;
  private readonly now: () => number;
  /** When each body last cried out at a blow or sounded a boss's own cue, on `now`'s clock. */
  private readonly criedAt = new Map<string, number>();
  /** When the coins in the air clink, on `now`'s clock. */
  private clinksAt: number[] = [];

  constructor(
    engine: Pick<SoundEngine, 'play' | 'prewarm' | 'audible' | 'silenceSpace' | 'flights' | 'drags'>,
    registry: SoundRegistry,
    subjectOf: (entityId: string) => SoundSubject | undefined,
    now: () => number = () => performance.now(),
  ) {
    this.engine = engine;
    this.registry = registry;
    this.subjectOf = subjectOf;
    this.now = now;
    this.footsteps = registry.footsteps;
    this.movements = registry.movements;
  }

  /** Plays the moment's cues at its body, and answers the voice of the first. A flier's attack dives its wings, and its fall runs them down. */
  sound(event: CombatSound): VoiceHandle | undefined {
    if (this.subjectOf(event.entityId)?.kind === 'monster') {
      if (event.kind === 'swing') this.engine.flights?.dive(event.entityId, event.landsIn);
      if (event.kind === 'fall') this.engine.flights?.fall(event.entityId, event.landsIn, event.fallSeconds);
    }
    const cues = this.momentCues(event);
    // A boss does not cry out at a blow over a cue of its own.
    if (event.kind !== 'blowFlung' && cues.some(({ cueId }) => cueId.startsWith('boss-'))) this.keepCry(event.entityId, this.now() + event.landsIn * 1000);
    let first: VoiceHandle | undefined;
    for (const { cueId, after = 0, until, gainDb, fromStart = event.fromStart === true } of cues) {
      const voice = this.engine.play(cueId, {
        landsIn: event.landsIn + after,
        ...(fromStart ? { fromStart: true } : {}),
        ...(gainDb === undefined ? {} : { gainDb }),
        subject: event.entityId,
      });
      if (until !== undefined) voice.cutIn(event.landsIn + until);
      first ??= voice;
    }
    return first;
  }

  chamberChanged(boss: BossKindId, moment: 'rockfall' | 'tide', at: Point): void {
    this.engine.play(`boss-${boss}-${moment}`, { at, fromStart: true });
  }

  /** Its launch from its start, and each burst landing as it goes off. */
  fireworkLit(at: Point, burstsAt: readonly number[]): void {
    this.engine.play('firework-launch', { at, fromStart: true });
    for (const landsIn of burstsAt) this.engine.play('firework-burst', { at, landsIn });
  }

  /**
   * A clink as each coin lands, but for one that would land within `CLINK_APART_MS` of another, of
   * this pile or any, which nobody could tell apart.
   */
  coinsThrown(at: Point, landsIn: readonly number[]): void {
    const now = this.now();
    this.clinksAt = this.clinksAt.filter((clinkAt) => clinkAt > now - CLINK_APART_MS);
    for (const seconds of landsIn) {
      const clinkAt = now + seconds * 1000;
      if (this.clinksAt.some((other) => Math.abs(other - clinkAt) < CLINK_APART_MS)) continue;
      this.clinksAt.push(clinkAt);
      this.engine.play('coin-land', { at, landsIn: seconds });
    }
  }

  prewarm(cues: readonly CueId[]): void {
    this.engine.prewarm(cues);
  }

  handled(cue: CueId, from: { subject: string } | { at: Point }, landsIn: number): VoiceHandle {
    return this.engine.play(cue, { ...from, landsIn, fromStart: true });
  }

  standing(sightings: readonly Sighting[]): void {
    this.engine.flights?.sight(sightings);
  }

  dragged(drags: readonly Drag[]): void {
    this.engine.drags?.sight(drags);
  }

  audible(): boolean {
    return this.engine.audible();
  }

  silenceSpace(): void {
    this.criedAt.clear();
    this.clinksAt = [];
    this.engine.silenceSpace();
  }

  /**
   * A nightmare's fall plays what its kind's `falls` entry lists, at fractions of its fall clip, and
   * a boss's call casts from its summon clip's start until the call lands. A heavy body's foot plays
   * at its contact's level. Every other moment plays its cues at the moment.
   */
  private momentCues(event: CombatSound): MomentCue[] {
    const plain = this.cuesOf(event).map((cueId) => ({ cueId }));
    if (event.kind === 'fall') {
      const kind = this.subjectOf(event.entityId)?.monsterKind;
      const sounds = kind === undefined || !isMonsterKindId(kind) ? undefined : this.registry.falls[kind];
      return sounds?.map(({ cue, at }) => ({ cueId: cue, after: at * event.fallSeconds, fromStart: false })) ?? plain;
    }
    if (event.kind === 'call') {
      const cast = this.bossCue(event.entityId, (boss) => `boss-${boss}-call-cast`);
      return [...cast.map((cueId) => ({ cueId, after: -event.landsIn, until: 0, fromStart: true })), ...plain];
    }
    if (event.kind === 'footstep' && event.heavy !== undefined) {
      const { gainDb } = event.heavy;
      return plain.map((cue) => ({ ...cue, gainDb }));
    }
    return plain;
  }

  private cuesOf(event: CombatSound): CueId[] {
    switch (event.kind) {
      case 'swing': {
        const attacker = this.subjectOf(event.entityId);
        if (attacker === undefined) return [];
        if (attacker.kind !== 'monster') return ['swing'];
        return attacker.monsterKind === undefined ? [] : [`creature-${attacker.monsterKind}-attack`];
      }
      case 'landing':
        return this.landingCues(event);
      case 'ability':
        return [`ability-${event.abilityId}`];
      case 'channel': {
        const cast = CHANNEL_CASTS[event.abilityId];
        return cast === undefined ? [] : [cast];
      }
      case 'mend':
        return ['ability-mend-tick'];
      case 'renewalPulse':
        return ['ability-renewal-tick'];
      case 'raiseCast':
        return ['ability-healer-raise-cast'];
      case 'raised':
        return ['ability-healer-raise'];
      case 'boltFlight':
        return ['ability-dream-bolt-flight'];
      case 'boltImpact':
        return ['ability-dream-bolt-impact'];
      case 'blowFlung':
        return this.flungCues(event.entityId);
      case 'telegraph':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-${event.telegraph}-cast`);
      case 'strike':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-${event.telegraph}`);
      case 'notice':
        return this.cry(event.entityId, 'aggro');
      case 'hatch':
        return this.cry(event.entityId, 'death');
      case 'comingOut': {
        const kind = this.subjectOf(event.entityId)?.monsterKind;
        const cue = kind !== undefined && isMonsterKindId(kind) ? comingOutCue(kind) : undefined;
        return cue === undefined ? [] : [cue];
      }
      case 'call':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-call`);
      case 'rouse':
        return this.cry(event.entityId, 'aggro');
      case 'spent':
        return this.momentCue(event.entityId, 'spent');
      case 'crash':
        return this.momentCue(event.entityId, 'crash');
      case 'fullBloom':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-full-bloom`);
      case 'feed':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-feed`);
      case 'boon':
        return event.effectId === 'royal-jelly' && JELLY_BOSS !== undefined ? [`boss-${JELLY_BOSS}-jelly`] : [];
      case 'bud':
        return this.bossCue(event.bossId, (boss) => `boss-${boss}-bud-${event.moment}`);
      case 'crumble':
        return this.cry(event.entityId, 'death');
      case 'fall':
        return this.subjectOf(event.entityId)?.kind === 'monster' ? this.cry(event.entityId, 'death') : ['body-fall'];
      case 'footstep':
        return this.footstepCues(event.surface, event.heavy?.steps);
      case 'ropeThrow':
        return ['action-rope-taut'];
      case 'voice': {
        const people = this.subjectOf(event.entityId)?.people;
        return people === undefined ? [] : [`action-${event.voice}-${people}`];
      }
      case 'hands': {
        const subject = this.subjectOf(event.entityId);
        const baseId = subject?.mainHand ?? subject?.offHand;
        if (baseId === undefined) return [];
        const kind = isBaseItemId(baseId) && this.registry.blades.includes(baseId) ? 'blade' : 'gear';
        return [`action-${event.turn}-${kind}`];
      }
    }
  }

  /** A boss with buds flings its blow as a bud leaves its hand, and any other as it strikes in reach. */
  private flungCues(entityId: string): CueId[] {
    return this.bossCue(entityId, (boss) => (rotationMoves(boss)?.buds === undefined ? `creature-${boss}-attack` : `boss-${boss}-bud`));
  }

  /**
   * A person's footstep on the floor, or a heavy body's foot and what a soft ground does under it. A
   * `whole` foot sounds alone on land, and in water the water's cue takes its place.
   */
  private footstepCues(surface: GroundSurface, heavy: HeavySteps | undefined): CueId[] {
    if (heavy === undefined || heavy.cue === 'footstep') return [`footstep-${footstepOn(surface)}`];
    const ground = this.footsteps.grounds[surface];
    if (ground === undefined || (heavy.whole && surface !== 'water')) return [heavy.cue];
    return heavy.whole ? [ground] : [heavy.cue, ground];
  }

  /** A ward takes a blow with its absorb, and a blow that spends one breaks it. A brace blocks with a shield's knock, and silently with none. A miss sounds only its swing. */
  private landingCues(event: Extract<CombatSound, { kind: 'landing' }>): CueId[] {
    const broke: CueId[] = event.broke ? ['ability-ward-break'] : [];
    switch (event.answer) {
      case 'miss':
        return [];
      case 'absorb':
        return ['ability-ward-absorb'];
      case 'brace':
        return this.equipOf(this.subjectOf(event.entityId)?.offHand) === 'shield' ? [...broke, 'block-wood'] : broke;
      case 'hit':
        return [...broke, ...this.hitCues(event)];
    }
  }

  /**
   * A blow on a nightmare strikes its body by the kind of weapon in the main hand and hurts it,
   * unless it fells it, which its death cry answers. Every blow is heard, but the hurt nightmare cries
   * out only every so often (`CRY_EVERY_MS`). A nightmare's blow hurts a dreamer by its kind.
   */
  private hitCues(event: Extract<CombatSound, { kind: 'landing' }>): CueId[] {
    const target = this.subjectOf(event.entityId);
    const attacker = this.subjectOf(event.attackerId);
    if (target?.kind === 'monster') {
      const kind = target.monsterKind;
      const material = kind === undefined ? undefined : this.registry.monsters[kind]?.material;
      if (kind === undefined || material === undefined) return [];
      const struck: CueId = `hit-${hitClassOf(this.equipOf(attacker?.mainHand))}-${material}`;
      return event.fells || !this.criesOut(event.entityId, kind, event.landsIn) ? [struck] : [struck, `creature-${kind}-hurt`];
    }
    const blow = attacker?.monsterKind === undefined ? undefined : this.registry.monsters[attacker.monsterKind]?.blow;
    return blow === undefined ? [] : [`body-hurt-${blow}`];
  }

  /** Whether a blow landing in `landsIn` seconds has the nightmare cry out, which then stays quiet for a while. */
  private criesOut(entityId: string, kind: string, landsIn: number): boolean {
    const at = this.now() + landsIn * 1000;
    const last = this.criedAt.get(entityId);
    if (last !== undefined && at - last < (isBossKindId(kind) ? CRY_EVERY_MS.boss : CRY_EVERY_MS.nightmare)) return false;
    this.keepCry(entityId, at);
    return true;
  }

  /** Keeps when a body cried out or sounded a boss's cue, and forgets every time too long ago to keep any quiet. */
  private keepCry(entityId: string, at: number): void {
    for (const [id, last] of this.criedAt) if (this.now() - last >= CRY_EVERY_MS.boss) this.criedAt.delete(id);
    this.criedAt.set(entityId, at);
  }

  /** The cue of a slump or a crash; none for a boss whose moments (`bossSoundMoments`) leave it out. */
  private momentCue(entityId: string, moment: 'spent' | 'crash'): CueId[] {
    return this.bossCue(entityId, (boss) => (bossSoundMoments(BOSS_MOVES[boss]).includes(moment) ? `boss-${boss}-${moment}` : undefined));
  }

  /** A boss's own cue, by the boss's kind; none for a body that is no boss this build knows, or a boss with no such cue. */
  private bossCue(entityId: string, cueOf: (boss: BossKindId) => CueId | undefined): CueId[] {
    const monsterKind = this.subjectOf(entityId)?.monsterKind;
    const cue = monsterKind !== undefined && isBossKindId(monsterKind) ? cueOf(monsterKind) : undefined;
    return cue === undefined ? [] : [cue];
  }

  /** A body's cry by its kind. A companion notices nothing, so only a nightmare cries out as it notices. */
  private cry(entityId: string, cry: 'aggro' | 'death'): CueId[] {
    const monsterKind = this.subjectOf(entityId)?.monsterKind;
    if (monsterKind === undefined) return [];
    if (cry === 'death') return [`creature-${monsterKind}-death`];
    return isMonsterKindId(monsterKind) ? [`creature-${monsterKind}-aggro`] : [];
  }

  private equipOf(baseId: string | undefined): EquipKind | undefined {
    return baseId !== undefined && isBaseItemId(baseId) ? this.registry.equip[baseId] : undefined;
  }
}
