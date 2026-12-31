import { describe, expect, it } from 'vitest';
import { bundledSoundRegistry } from '@somnio/core';
import type { CueId } from '@somnio/core';
import type { Drag, DragVoices } from '@/audio/dragVoices';
import type { FlightVoices } from '@/audio/flightVoices';
import { GameSounds } from '@/audio/gameSounds';
import type { SoundRequest, VoiceHandle } from '@/audio/soundEngine';
import type { CombatSound } from '@/scene/combatEffects';
import type { SoundSubject } from '@/scene/worldScene';

/** The bodies in view: dreamers by what their hands hold, one of a people this build does not know, and nightmares and a Shade by their kind. */
const SUBJECTS: Record<string, SoundSubject> = {
  swordsman: { kind: 'player', monsterKind: undefined, people: 'umbrae', mainHand: 'sword', offHand: 'shield' },
  axeman: { kind: 'player', monsterKind: undefined, people: 'umbrae', mainHand: 'war-axe', offHand: 'buckler' },
  clubber: { kind: 'player', monsterKind: undefined, people: 'umbrae', mainHand: 'cudgel', offHand: undefined },
  healer: { kind: 'player', monsterKind: undefined, people: 'umbrae', mainHand: 'cudgel', offHand: 'moonstone' },
  wizard: { kind: 'player', monsterKind: undefined, people: 'lumina', mainHand: undefined, offHand: 'sabre' },
  boneblade: { kind: 'player', monsterKind: undefined, people: 'sopors', mainHand: 'bone-dagger', offHand: 'dagger' },
  stranger: { kind: 'player', monsterKind: undefined, people: undefined, mainHand: undefined, offHand: undefined },
  unarmed: { kind: 'player', monsterKind: undefined, people: 'umbrae', mainHand: undefined, offHand: undefined },
  wolf: { kind: 'monster', monsterKind: 'wolf', people: undefined, mainHand: undefined, offHand: undefined },
  ghost: { kind: 'monster', monsterKind: 'ghost', people: undefined, mainHand: undefined, offHand: undefined },
  sunmane: { kind: 'monster', monsterKind: 'sunmane', people: undefined, mainHand: undefined, offHand: undefined },
  ver: { kind: 'monster', monsterKind: 'ver', people: undefined, mainHand: undefined, offHand: undefined },
  aestas: { kind: 'monster', monsterKind: 'aestas', people: undefined, mainHand: undefined, offHand: undefined },
  'hive-queen': { kind: 'monster', monsterKind: 'hive-queen', people: undefined, mainHand: undefined, offHand: undefined },
  necromancer: { kind: 'monster', monsterKind: 'necromancer', people: undefined, mainHand: undefined, offHand: undefined },
  minion: { kind: 'monster', monsterKind: 'skeleton-minion', people: undefined, mainHand: undefined, offHand: undefined },
  warden: { kind: 'monster', monsterKind: 'thorn-warden', people: undefined, mainHand: undefined, offHand: undefined },
  guard: { kind: 'monster', monsterKind: 'hive-guard', people: undefined, mainHand: undefined, offHand: undefined },
  bee: { kind: 'monster', monsterKind: 'field-bee', people: undefined, mainHand: undefined, offHand: undefined },
  shade: { kind: 'monster', monsterKind: 'shade', people: undefined, mainHand: undefined, offHand: undefined },
};

/** The bindings over a recording engine, the cuts each voice was given, what the fliers' wings were told, the fallen dragged, and the cues each event plays. */
function bound() {
  const played: [CueId, SoundRequest][] = [];
  const voices: VoiceHandle[] = [];
  const cuts: [CueId, number][] = [];
  const wings: unknown[][] = [];
  const dragged: Drag[] = [];
  const left = { spaces: 0 };
  const clock = { ms: 0 };
  const flights = {
    sight: (...args: unknown[]) => wings.push(['sight', ...args]),
    dive: (...args: unknown[]) => wings.push(['dive', ...args]),
    fall: (...args: unknown[]) => wings.push(['fall', ...args]),
  };
  const sounds = new GameSounds(
    {
      play: (cueId, request = {}) => {
        played.push([cueId, request]);
        const voice: VoiceHandle = { status: 'scheduled', stop: () => {}, cutIn: (seconds) => cuts.push([cueId, seconds]) };
        voices.push(voice);
        return voice;
      },
      prewarm: () => {},
      audible: () => true,
      silenceSpace: () => {
        left.spaces += 1;
      },
      flights: flights as unknown as FlightVoices,
      drags: { sight: (drags: readonly Drag[]) => dragged.push(...drags) } as unknown as DragVoices,
    },
    bundledSoundRegistry(),
    (entityId) => SUBJECTS[entityId],
    () => clock.ms,
  );
  const cues = (event: CombatSound): CueId[] => {
    played.length = 0;
    sounds.sound(event);
    return played.map(([cueId]) => cueId);
  };
  return { sounds, played, voices, cuts, wings, dragged, cues, left, clock };
}

const landing = (
  attackerId: string,
  entityId: string,
  answer: 'miss' | 'absorb' | 'brace' | 'hit',
  options: { broke?: boolean; fells?: boolean } = {},
): CombatSound => ({
  kind: 'landing',
  entityId,
  attackerId,
  answer,
  broke: options.broke ?? false,
  fells: options.fells ?? false,
  landsIn: 0,
});

describe('the sounds of combat', () => {
  it("swings a dreamer's blade, and a nightmare's own attack", () => {
    const { cues } = bound();
    expect(cues({ kind: 'swing', entityId: 'swordsman', landsIn: 0.2 })).toEqual(['swing']);
    expect(cues({ kind: 'swing', entityId: 'wolf', landsIn: 0.27 })).toEqual(['creature-wolf-attack']);
  });

  it('plays no swing for an attacker the scene does not hold, as a nightmare striking from a sector out of view', () => {
    const { cues } = bound();
    expect(cues({ kind: 'swing', entityId: 'swordsman', landsIn: 0.2 })).toEqual(['swing']);
    expect(cues({ kind: 'swing', entityId: 'unseen', landsIn: 0.2 })).toEqual([]);
  });

  it("strikes a nightmare's body by the kind of weapon in the main hand, a bare one blunt, and hurts it", () => {
    const { cues } = bound();
    expect(cues(landing('swordsman', 'wolf', 'hit'))).toEqual(['hit-blade-flesh', 'creature-wolf-hurt']);
    expect(cues(landing('axeman', 'wolf', 'hit'))).toEqual(['hit-blade-flesh']);
    expect(cues(landing('clubber', 'ghost', 'hit'))).toEqual(['hit-blunt-ethereal', 'creature-ghost-hurt']);
    expect(cues(landing('unarmed', 'minion', 'hit'))).toEqual(['hit-blunt-bone', 'creature-skeleton-minion-hurt']);
  });

  it.each([
    { creature: 'wolf', quietMs: 1500 },
    { creature: 'sunmane', quietMs: 6000 },
  ])('hears every blow on a $creature, and its cry at most every $quietMs ms, each creature on its own', ({ creature, quietMs }) => {
    const { cues, clock } = bound();
    const cried = (): boolean => {
      const heard = cues(landing('swordsman', creature, 'hit'));
      expect(heard[0]).toBe('hit-blade-flesh');
      return heard.includes(`creature-${creature}-hurt` as CueId);
    };
    expect(cried()).toBe(true);
    clock.ms = quietMs - 1;
    expect(cried()).toBe(false);
    expect(cues(landing('swordsman', 'ghost', 'hit'))).toContain('creature-ghost-hurt');
    clock.ms = quietMs;
    expect(cried()).toBe(true);
  });

  it('keeps when a body cried out no longer than it matters, however many are struck', () => {
    const { sounds, cues, clock } = bound();
    const { criedAt } = sounds as unknown as { criedAt: Map<string, number> };
    expect(cues(landing('swordsman', 'wolf', 'hit'))).toContain('creature-wolf-hurt');
    clock.ms = 5999;
    cues(landing('swordsman', 'ghost', 'hit'));
    expect([...criedAt.keys()]).toEqual(['wolf', 'ghost']);
    clock.ms = 6000;
    cues(landing('swordsman', 'bee', 'hit'));
    expect([...criedAt.keys()]).toEqual(['ghost', 'bee']);
  });

  it('has a boss not cry out over a call of its own', () => {
    const { cues, clock } = bound();
    expect(cues({ kind: 'crash', entityId: 'sunmane', landsIn: 0 })).toEqual(['boss-sunmane-crash']);
    clock.ms = 5999;
    expect(cues(landing('swordsman', 'sunmane', 'hit'))).toEqual(['hit-blade-flesh']);
    clock.ms = 6000;
    expect(cues(landing('swordsman', 'sunmane', 'hit'))).toEqual(['hit-blade-flesh', 'creature-sunmane-hurt']);
  });

  it('sounds a thorn Ver flings as her bud leaves her hand, and has her cry out over it at a blow', () => {
    const { cues } = bound();
    expect(cues({ kind: 'blowFlung', entityId: 'ver', landsIn: 0.37 })).toEqual(['boss-ver-bud']);
    expect(cues(landing('swordsman', 'ver', 'hit'))).toContain('creature-ver-hurt');
  });

  it('sounds a spark Aestas flings as her strike in reach', () => {
    expect(bound().cues({ kind: 'blowFlung', entityId: 'aestas', landsIn: 0.37 })).toEqual(['creature-aestas-attack']);
  });

  it('hears a Shade by its own body: its punch, its hurt on an ethereal body, its spectral blow, and its fall, but no aggro', () => {
    const { cues } = bound();
    expect(cues({ kind: 'swing', entityId: 'shade', landsIn: 0.27 })).toEqual(['creature-shade-attack']);
    expect(cues(landing('swordsman', 'shade', 'hit'))).toEqual(['hit-blade-ethereal', 'creature-shade-hurt']);
    expect(cues(landing('shade', 'swordsman', 'hit'))).toEqual(['body-hurt-spectral']);
    expect(cues({ kind: 'fall', entityId: 'shade', landsIn: 0, fallSeconds: 1.5 })).toEqual(['creature-shade-death']);
    expect(cues({ kind: 'notice', entityId: 'shade', landsIn: 0, fromStart: true })).toEqual([]);
  });

  it('lets the death cry answer the blow that fells a nightmare, with no hurt', () => {
    const { cues } = bound();
    expect(cues(landing('swordsman', 'wolf', 'hit', { fells: true }))).toEqual(['hit-blade-flesh']);
    expect(cues({ kind: 'fall', entityId: 'wolf', landsIn: 0.2, fromStart: true, fallSeconds: 1 })).toEqual(['creature-wolf-death']);
  });

  it("hurts a dreamer by the nightmare's kind of blow, through a Ward it breaks too, and a Ward that holds only absorbs", () => {
    const { cues } = bound();
    expect(cues(landing('wolf', 'clubber', 'hit'))).toEqual(['body-hurt-bite']);
    expect(cues(landing('ghost', 'clubber', 'hit', { broke: true }))).toEqual(['ability-ward-break', 'body-hurt-spectral']);
    expect(cues(landing('wolf', 'clubber', 'absorb'))).toEqual(['ability-ward-absorb']);
  });

  it('blocks a brace with a shield’s knock, and silently with no shield in the off hand', () => {
    const { cues } = bound();
    expect(cues(landing('wolf', 'swordsman', 'brace'))).toEqual(['block-wood']);
    expect(cues(landing('wolf', 'axeman', 'brace', { broke: true }))).toEqual(['ability-ward-break', 'block-wood']);
    expect(cues(landing('wolf', 'clubber', 'brace'))).toEqual([]);
    expect(cues(landing('wolf', 'healer', 'brace'))).toEqual([]);
  });

  it('plays nothing for a miss but its swing', () => {
    const { cues } = bound();
    expect(cues(landing('swordsman', 'wolf', 'miss'))).toEqual([]);
  });

  it("brings a dreamer's body down, and crumbles a minion with its death cry", () => {
    const { cues } = bound();
    expect(cues({ kind: 'fall', entityId: 'clubber', landsIn: 0.66, fallSeconds: 1 })).toEqual(['body-fall']);
    expect(cues({ kind: 'crumble', entityId: 'minion', landsIn: 0, fromStart: true })).toEqual(['creature-skeleton-minion-death']);
  });

  it.each<CombatSound>([
    { kind: 'telegraph', entityId: 'minion', telegraph: 'wail', landsIn: 0, fromStart: true },
    { kind: 'strike', entityId: 'wolf', telegraph: 'wail', landsIn: 0 },
    { kind: 'call', entityId: 'unarmed', landsIn: 0.72 },
    { kind: 'crash', entityId: 'unarmed', landsIn: 0 },
  ])("plays no boss's cue for %o, at a body that is no boss", (event) => {
    expect(bound().cues(event)).toEqual([]);
  });

  it.each<[CombatSound, CueId]>([
    [{ kind: 'ability', entityId: 'healer', abilityId: 'renewal', landsIn: 0.35 }, 'ability-renewal'],
    [{ kind: 'channel', entityId: 'healer', abilityId: 'deep-mend', landsIn: 0, fromStart: true }, 'ability-deep-mend-cast'],
    [{ kind: 'ability', entityId: 'healer', abilityId: 'deep-mend', landsIn: 0 }, 'ability-deep-mend'],
    [{ kind: 'mend', entityId: 'clubber', landsIn: 0, fromStart: true }, 'ability-mend-tick'],
    [{ kind: 'renewalPulse', entityId: 'clubber', landsIn: 0.2 }, 'ability-renewal-tick'],
    [{ kind: 'raiseCast', entityId: 'clubber', landsIn: 0, fromStart: true }, 'ability-healer-raise-cast'],
    [{ kind: 'raised', entityId: 'clubber', landsIn: 0, fromStart: true }, 'ability-healer-raise'],
    [{ kind: 'ability', entityId: 'unarmed', abilityId: 'dream-bolt', landsIn: 0.35 }, 'ability-dream-bolt'],
    [{ kind: 'boltFlight', entityId: 'unarmed', landsIn: 0, fromStart: true }, 'ability-dream-bolt-flight'],
    [{ kind: 'boltImpact', entityId: 'wolf', landsIn: 0 }, 'ability-dream-bolt-impact'],
    [{ kind: 'telegraph', entityId: 'necromancer', telegraph: 'wail', landsIn: 0, fromStart: true }, 'boss-necromancer-wail-cast'],
    [{ kind: 'strike', entityId: 'necromancer', telegraph: 'wail', landsIn: 0 }, 'boss-necromancer-wail'],
    [{ kind: 'crash', entityId: 'sunmane', landsIn: 1 / 24 }, 'boss-sunmane-crash'],
    [{ kind: 'spent', entityId: 'hive-queen', landsIn: 0, fromStart: true }, 'boss-hive-queen-spent'],
    [{ kind: 'notice', entityId: 'ghost', landsIn: 0, fromStart: true }, 'creature-ghost-aggro'],
    [{ kind: 'boon', entityId: 'clubber', effectId: 'royal-jelly', landsIn: 0, fromStart: true }, 'boss-hive-queen-jelly'],
    [{ kind: 'footstep', entityId: 'clubber', surface: 'grass', landsIn: 0, fromStart: true }, 'footstep-grass'],
    [{ kind: 'footstep', entityId: 'clubber', surface: 'stone', landsIn: 0, fromStart: true }, 'footstep-stone'],
    [{ kind: 'footstep', entityId: 'clubber', surface: 'wood', landsIn: 0, fromStart: true }, 'footstep-wood'],
    [{ kind: 'footstep', entityId: 'clubber', surface: 'sand', landsIn: 0, fromStart: true }, 'footstep-sand'],
    [{ kind: 'footstep', entityId: 'clubber', surface: 'water', landsIn: 0, fromStart: true }, 'footstep-grass'],
  ])('plays %o as %s', (event, cueId) => {
    expect(bound().cues(event)).toEqual([cueId]);
  });

  it.each([
    { kind: 'dust-rhino', surface: 'grass', cues: ['step-rhino', 'step-ground-grass'] },
    { kind: 'sunmane', surface: 'sand', cues: ['step-paw', 'step-ground-sand'] },
    { kind: 'surf-stallion', surface: 'water', cues: ['step-hoof', 'step-ground-water'] },
    { kind: 'bronze-sentinel', surface: 'stone', cues: ['step-bronze'] },
    { kind: 'wax-golem', surface: 'wood', cues: ['step-golem'] },
    { kind: 'reed-crocodile', surface: 'sand', cues: ['step-crocodile'] },
    { kind: 'reed-crocodile', surface: 'water', cues: ['step-ground-water'] },
    { kind: 'wrecker', surface: 'wood', cues: ['footstep-wood'] },
    { kind: 'wrecker', surface: 'water', cues: ['footstep-grass'] },
  ] as const)("plays the $kind's foot on $surface as $cues, each at its contact's level", ({ kind, surface, cues }) => {
    const { sounds, played } = bound();
    const steps = bundledSoundRegistry().footsteps.bodies[kind]!;
    sounds.sound({ kind: 'footstep', entityId: 'sunmane', surface, heavy: { steps, gainDb: -7 }, landsIn: 0, fromStart: true });
    expect(played).toEqual(cues.map((cueId) => [cueId, { landsIn: 0, fromStart: true, gainDb: -7, subject: 'sunmane' }]));
  });

  it('plays each cue at the body it sounds at, landing or from its start, and answers the first voice', () => {
    const { sounds, played, voices } = bound();
    const voice = sounds.sound(landing('ghost', 'clubber', 'hit', { broke: true }));
    expect(voice).toBe(voices[0]);
    expect(played).toEqual([
      ['ability-ward-break', { landsIn: 0, subject: 'clubber' }],
      ['body-hurt-spectral', { landsIn: 0, subject: 'clubber' }],
    ]);
    played.length = 0;
    sounds.sound({ kind: 'mend', entityId: 'clubber', landsIn: 0, fromStart: true });
    expect(played).toEqual([['ability-mend-tick', { landsIn: 0, fromStart: true, subject: 'clubber' }]]);
    expect(sounds.sound(landing('wolf', 'clubber', 'brace'))).toBeUndefined();
  });

  it("plays a boss's chamber changing from its start, at the point it changes round", () => {
    const { sounds, played } = bound();
    sounds.chamberChanged('sunmane', 'rockfall', { x: 7, z: 5 });
    sounds.chamberChanged('aestas', 'tide', { x: 50, z: 44 });
    expect(played).toEqual([
      ['boss-sunmane-rockfall', { at: { x: 7, z: 5 }, fromStart: true }],
      ['boss-aestas-tide', { at: { x: 50, z: 44 }, fromStart: true }],
    ]);
  });

  it('plays a firework from where it stands, its launch at once and a burst landing at each it is told of', () => {
    const { sounds, played } = bound();
    sounds.fireworkLit({ x: 7, z: 5 }, [0.8, 1.3]);
    expect(played).toEqual([
      ['firework-launch', { at: { x: 7, z: 5 }, fromStart: true }],
      ['firework-burst', { at: { x: 7, z: 5 }, landsIn: 0.8 }],
      ['firework-burst', { at: { x: 7, z: 5 }, landsIn: 1.3 }],
    ]);
  });

  it('clinks as each coin of a pile lands, but for one within 45 ms of another, of that pile or the next, until the space is left', () => {
    const { sounds, played, clock } = bound();
    const at = { x: 7, z: 5 };
    const clinks = (landsIn: number[]): (number | undefined)[] => {
      played.length = 0;
      sounds.coinsThrown(at, landsIn);
      expect(played.every(([cueId, request]) => cueId === 'coin-land' && request.at === at)).toBe(true);
      return played.map(([, request]) => request.landsIn);
    };
    expect(clinks([0.5, 0.53, 0.56, 0.4])).toEqual([0.5, 0.56, 0.4]);
    clock.ms += 100;
    expect(clinks([0.42, 0.6])).toEqual([0.6]);
    sounds.silenceSpace();
    expect(clinks([0.42])).toEqual([0.42]);
  });

  it('starts a sound of a thing handled on its moment, at the hands or at the thing', () => {
    const { sounds, played } = bound();
    sounds.handled('handle-dig', { subject: 'clubber' }, 0.05);
    sounds.handled('handle-light', { at: { x: 7, z: 5 } }, 0);
    expect(played).toEqual([
      ['handle-dig', { subject: 'clubber', landsIn: 0.05, fromStart: true }],
      ['handle-light', { at: { x: 7, z: 5 }, landsIn: 0, fromStart: true }],
    ]);
  });

  it("plays a nightmare's fall as its kind's falls say, each cue landing at its fraction of the fall clip, and one with none as it starts, whole", () => {
    const { sounds, played, cuts } = bound();
    sounds.sound({ kind: 'fall', entityId: 'warden', landsIn: 0.1, fromStart: true, fallSeconds: 0.8 });
    expect(played).toEqual([
      ['creature-thorn-warden-death', { landsIn: 0.1, subject: 'warden' }],
      ['drop-thorn-spear', { landsIn: expect.closeTo(0.1 + 0.271 * 0.8, 9) as number, subject: 'warden' }],
      ['drop-thorn-shield', { landsIn: expect.closeTo(0.1 + 0.333 * 0.8, 9) as number, subject: 'warden' }],
    ]);
    played.length = 0;
    sounds.sound({ kind: 'fall', entityId: 'guard', landsIn: 0.1, fromStart: true, fallSeconds: 1.25 });
    expect(played).toEqual([['creature-hive-guard-death', { landsIn: 0.1, fromStart: true, subject: 'guard' }]]);
    expect(cuts).toEqual([]);
  });

  it("casts a boss's call from its summon clip's start until the call lands", () => {
    const { sounds, played, cuts } = bound();
    sounds.sound({ kind: 'call', entityId: 'necromancer', landsIn: 0.72 });
    expect(played).toEqual([
      ['boss-necromancer-call-cast', { landsIn: 0, fromStart: true, subject: 'necromancer' }],
      ['boss-necromancer-call', { landsIn: 0.72, subject: 'necromancer' }],
    ]);
    expect(cuts).toEqual([['boss-necromancer-call-cast', 0.72]]);
  });

  it("tells the fliers' wings of the nightmares standing, a nightmare's attack and its fall, and nothing of a dreamer's", () => {
    const { sounds, wings } = bound();
    const standing = [{ entityId: 'bee', monsterKind: 'field-bee' as const }];
    sounds.standing(standing);
    sounds.sound({ kind: 'swing', entityId: 'bee', landsIn: 0.37 });
    sounds.sound({ kind: 'fall', entityId: 'bee', landsIn: 0.2, fromStart: true, fallSeconds: 1.25 });
    sounds.sound({ kind: 'swing', entityId: 'swordsman', landsIn: 0.2 });
    sounds.sound({ kind: 'fall', entityId: 'clubber', landsIn: 0.66, fallSeconds: 1 });
    expect(wings).toEqual([
      ['sight', standing],
      ['dive', 'bee', 0.37],
      ['fall', 'bee', 0.2, 1.25],
    ]);
  });

  it('speaks in the voice of the dreamer’s people, and not at all for a people this build does not know', () => {
    const { cues } = bound();
    expect(cues({ kind: 'voice', entityId: 'swordsman', voice: 'cheer', landsIn: 0, fromStart: true })).toEqual(['action-cheer-umbrae']);
    expect(cues({ kind: 'voice', entityId: 'boneblade', voice: 'laugh', landsIn: 0, fromStart: true })).toEqual(['action-laugh-sopors']);
    expect(cues({ kind: 'voice', entityId: 'stranger', voice: 'cry', landsIn: 0, fromStart: true })).toEqual([]);
  });

  it.each([
    ['swordsman', 'a sword before its shield', 'blade'],
    ['wizard', 'a sabre in the off hand alone', 'blade'],
    ['axeman', 'an axe, though it cuts as a blade', 'gear'],
    ['boneblade', 'a bone dagger, before the dagger beside it', 'gear'],
  ])('draws and sheathes what the hands of the %s hold once: %s', (entityId, _label, kind) => {
    const { cues } = bound();
    expect(cues({ kind: 'hands', entityId, turn: 'draw', landsIn: 0, fromStart: true })).toEqual([`action-draw-${kind}`]);
    expect(cues({ kind: 'hands', entityId, turn: 'sheathe', landsIn: 0, fromStart: true })).toEqual([`action-sheathe-${kind}`]);
  });

  it('draws and sheathes empty hands silently', () => {
    const { cues } = bound();
    expect(cues({ kind: 'hands', entityId: 'unarmed', turn: 'draw', landsIn: 0, fromStart: true })).toEqual([]);
  });

  it('throws a rope with the rope’s tug', () => {
    const { cues } = bound();
    expect(cues({ kind: 'ropeThrow', entityId: 'unarmed', landsIn: 0.25, fromStart: true })).toEqual(['action-rope-taut']);
  });

  it('tells the engine of the fallen dragged', () => {
    const { sounds, dragged } = bound();
    const drag: Drag = { heldId: 'clubber', surface: 'stone' };
    sounds.dragged([drag]);
    expect(dragged).toEqual([drag]);
  });

  it('silences the space the scene leaves through the engine', () => {
    const { sounds, left } = bound();
    sounds.silenceSpace();
    expect(left.spaces).toBe(1);
  });
});
