/**
 * What each moment the scene reports sounds like. Its cue is chosen by the body it sounds at: a
 * dreamer's people, what their hands hold, and what a nightmare's body, blow, and fall sound like.
 * The fliers' wings and the scrapes of the fallen dragged are voices of their own, and what moves
 * them passes through here to the engine.
 */
import { BOSS_KIND_IDS, BOSS_MOVES, hitClassOf, isBaseItemId, isBossKindId, isMonsterKindId } from '@somnio/core';
import type { AbilityId, BossKindId, BossMoves, CueId, EquipKind, FootstepSounds, SoundRegistry } from '@somnio/core';
import type { CombatSound } from '@/scene/combatEffects';
import type { SceneSoundSink, SoundSubject } from '@/scene/worldScene';
import type { Drag } from './dragVoices';
import type { Sighting } from './flightVoices';
import type { SoundEngine, VoiceHandle } from './soundEngine';

/** The cast each channeled ability sounds while it channels. */
const CHANNEL_CASTS: Partial<Record<AbilityId, CueId>> = { 'deep-mend': 'ability-deep-mend-cast' };

/** The boss whose summons, broken, give Royal Jelly: the one whose rotation calls them. */
const JELLY_BOSS: BossKindId | undefined = BOSS_KIND_IDS.find((kind) => {
  const moves: BossMoves = BOSS_MOVES[kind];
  return moves.schedule === 'rotation' && moves.call !== undefined;
});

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
  private readonly engine: Pick<SoundEngine, 'play' | 'audible' | 'silenceSpace' | 'flights' | 'drags'>;
  private readonly registry: SoundRegistry;
  private readonly subjectOf: (entityId: string) => SoundSubject | undefined;

  constructor(
    engine: Pick<SoundEngine, 'play' | 'audible' | 'silenceSpace' | 'flights' | 'drags'>,
    registry: SoundRegistry,
    subjectOf: (entityId: string) => SoundSubject | undefined,
  ) {
    this.engine = engine;
    this.registry = registry;
    this.subjectOf = subjectOf;
    this.footsteps = registry.footsteps;
  }

  /** Plays the moment's cues at its body, and answers the voice of the first. A flier's attack dives its wings, and its fall runs them down. */
  sound(event: CombatSound): VoiceHandle | undefined {
    if (this.subjectOf(event.entityId)?.kind === 'monster') {
      if (event.kind === 'swing') this.engine.flights?.dive(event.entityId, event.landsIn);
      if (event.kind === 'fall') this.engine.flights?.fall(event.entityId, event.landsIn, event.fallSeconds);
    }
    let first: VoiceHandle | undefined;
    for (const { cueId, after = 0, until, gainDb, fromStart = event.fromStart === true } of this.momentCues(event)) {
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
    this.engine.silenceSpace();
  }

  /**
   * A nightmare's fall plays what its kind's `falls` entry lists, at fractions of its fall clip, and
   * a boss's call casts from its summon clip's start until the call lands. Every other moment plays
   * its cues at the moment.
   */
  private momentCues(event: CombatSound): MomentCue[] {
    const plain = this.cuesOf(event).map((cueId) => ({ cueId }));
    if (event.kind === 'fall') {
      const kind = this.subjectOf(event.entityId)?.monsterKind;
      const sounds = kind === undefined || !isMonsterKindId(kind) ? undefined : this.registry.falls[kind];
      return (
        sounds?.map(({ cue, at, until, gain }) => ({
          cueId: cue,
          after: at * event.fallSeconds,
          // A body with no fall clip cuts nothing, so its cries are not cut away as they start.
          ...(until === undefined || event.fallSeconds === 0 ? {} : { until: until * event.fallSeconds }),
          ...(gain === 0 ? {} : { gainDb: gain }),
          fromStart: false,
        })) ?? plain
      );
    }
    if (event.kind === 'call') {
      const cast = this.bossCue(event.entityId, (boss) => `boss-${boss}-call-cast`);
      return [...cast.map((cueId) => ({ cueId, after: -event.landsIn, until: 0, fromStart: true })), ...plain];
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
      case 'telegraph':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-${event.telegraph}-cast`);
      case 'strike':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-${event.telegraph}`);
      case 'notice':
        return this.cry(event.entityId, 'aggro');
      case 'call':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-call`);
      case 'rouse':
        return this.cry(event.entityId, 'aggro');
      case 'spent':
        return this.bossCue(event.entityId, (boss) => `boss-${boss}-spent`);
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
        return [`footstep-${event.surface}`];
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
   * unless it fells it, which its death cry answers. A nightmare's blow hurts a dreamer by its kind.
   */
  private hitCues(event: Extract<CombatSound, { kind: 'landing' }>): CueId[] {
    const target = this.subjectOf(event.entityId);
    const attacker = this.subjectOf(event.attackerId);
    if (target?.kind === 'monster') {
      const kind = target.monsterKind;
      const material = kind === undefined ? undefined : this.registry.monsters[kind]?.material;
      if (kind === undefined || material === undefined) return [];
      const struck: CueId = `hit-${hitClassOf(this.equipOf(attacker?.mainHand))}-${material}`;
      return event.fells ? [struck] : [struck, `creature-${kind}-hurt`];
    }
    const blow = attacker?.monsterKind === undefined ? undefined : this.registry.monsters[attacker.monsterKind]?.blow;
    return blow === undefined ? [] : [`body-hurt-${blow}`];
  }

  /** A boss's own cue, by the boss's kind; none for a body that is no boss this build knows. */
  private bossCue(entityId: string, cue: (boss: BossKindId) => CueId): CueId[] {
    const monsterKind = this.subjectOf(entityId)?.monsterKind;
    return monsterKind !== undefined && isBossKindId(monsterKind) ? [cue(monsterKind)] : [];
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
