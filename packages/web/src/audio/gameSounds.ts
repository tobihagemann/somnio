/**
 * What each moment the scene reports sounds like: the cue it plays, chosen by the bodies it names,
 * what their hands hold, and what each nightmare's body and blow sound like, played at the body it
 * sounds at.
 */
import { hitClassOf, isBaseItemId } from '@somnio/core';
import type { AbilityId, CueId, EquipKind, FootstepSounds, SoundRegistry } from '@somnio/core';
import type { TelegraphKind } from '@somnio/protocol';
import type { CombatSound } from '@/scene/combatEffects';
import type { SceneSoundSink, SoundSubject } from '@/scene/worldScene';
import type { SoundEngine, VoiceHandle } from './soundEngine';

/** The cast each channelled ability sounds while it channels. */
const CHANNEL_CASTS: Partial<Record<AbilityId, CueId>> = { 'deep-mend': 'ability-deep-mend-cast' };

/** Each telegraph's cast as its circle fills, and its strike. */
const TELEGRAPH_CUES: Record<TelegraphKind, { cast: CueId; strike: CueId }> = {
  wail: { cast: 'necromancer-wail-cast', strike: 'necromancer-wail' },
};

export class GameSounds implements SceneSoundSink {
  readonly footsteps: FootstepSounds;
  private readonly engine: Pick<SoundEngine, 'play' | 'audible' | 'silenceSpace'>;
  private readonly registry: SoundRegistry;
  private readonly subjectOf: (entityId: string) => SoundSubject | undefined;

  constructor(
    engine: Pick<SoundEngine, 'play' | 'audible' | 'silenceSpace'>,
    registry: SoundRegistry,
    subjectOf: (entityId: string) => SoundSubject | undefined,
  ) {
    this.engine = engine;
    this.registry = registry;
    this.subjectOf = subjectOf;
    this.footsteps = registry.footsteps;
  }

  /** Plays the moment's cues at its body, and answers the voice of the first. */
  sound(event: CombatSound): VoiceHandle | undefined {
    let first: VoiceHandle | undefined;
    for (const cueId of this.cuesOf(event)) {
      const voice = this.engine.play(cueId, { landsIn: event.landsIn, ...(event.fromStart === true ? { fromStart: true } : {}), subject: event.entityId });
      first ??= voice;
    }
    return first;
  }

  audible(): boolean {
    return this.engine.audible();
  }

  silenceSpace(): void {
    this.engine.silenceSpace();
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
        return [TELEGRAPH_CUES[event.telegraph].cast];
      case 'strike':
        return [TELEGRAPH_CUES[event.telegraph].strike];
      case 'notice':
        return this.cry(event.entityId, 'aggro');
      case 'call':
        return ['necromancer-call'];
      case 'crumble':
        return this.cry(event.entityId, 'death');
      case 'fall':
        return this.subjectOf(event.entityId)?.kind === 'monster' ? this.cry(event.entityId, 'death') : ['body-fall'];
      case 'footstep':
        return [`footstep-${event.surface}`];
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

  private cry(entityId: string, cry: 'aggro' | 'death'): CueId[] {
    const monsterKind = this.subjectOf(entityId)?.monsterKind;
    return monsterKind === undefined ? [] : [`creature-${monsterKind}-${cry}`];
  }

  private equipOf(baseId: string | undefined): EquipKind | undefined {
    return baseId !== undefined && isBaseItemId(baseId) ? this.registry.equip[baseId] : undefined;
  }
}
