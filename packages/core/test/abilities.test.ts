import { SPECS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import {
  ABILITIES,
  GLOBAL_COOLDOWN_SECONDS,
  abilitiesTaught,
  ability,
  abilityAllowed,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  abilityRank,
  abilityRecipient,
  abilityRefusal,
  abilityAt,
  abilityLabelKey,
  abilityTalent,
  areaRecipients,
  afterMoonstrike,
  freeAbilityUses,
  isAbilityId,
  leapEnd,
  moveBreaksChannel,
  strikes,
} from '../src/abilities.ts';
import type { Ability, AbilityBody, AbilityId, AbilityState } from '../src/abilities.ts';
import { engageAction, handAllows } from '../src/combat.ts';
import type { EngageTarget } from '../src/combat.ts';
import { effect, scaled } from '../src/effects.ts';
import { BASE_ITEMS } from '../src/items.ts';
import { PATHS } from '../src/paths.ts';
import type { BaseItemId } from '../src/items.ts';
import type { Point } from '../src/geometry.ts';
import { NO_SET_BONUSES } from '../src/sets.ts';
import { EMPTY_BAR, SPEC_GRANTS } from '../src/specs.ts';
import type { SetBonuses } from '../src/sets.ts';
import { TALENT_IDS, talent } from '../src/talents.ts';
import { holding, common } from './support/items.ts';
import { talents } from './support/talents.ts';

const ABILITY_IDS = Object.keys(ABILITIES) as AbilityId[];

interface Named extends AbilityBody {
  name: string;
}

const caster: Named = { name: 'caster', kind: 'dreamer', fallen: false, x: 0, z: 0, radius: 0.3 };
const ghost = (x: number): Named => ({ name: 'ghost', kind: 'nightmare', fallen: false, x, z: 0, radius: 0.3 });
const npc: Named = { name: 'npc', kind: undefined, fallen: false, x: 1, z: 0, radius: 0.3 };
const dreamer = (x: number, fallen = false): Named => ({ name: 'dreamer', kind: 'dreamer', fallen, x, z: 0, radius: 0.3 });

/** One ability of each aim, each reaching 1 m beyond contact: 1.6 m center to center between two bodies of 0.3 m. */
const aimed = (aim: Ability['aim']): Ability => ({
  cost: 0,
  cooldownSeconds: 0,
  aim,
  range: 1,
  hand: 'mainHand',
  does: { kind: 'leap', metersPerSecond: 1 },
});

describe('the table', () => {
  /** An ability id travels the wire, so the table is pinned, not only its use. */
  it('pins every ability', () => {
    expect(ABILITIES).toEqual({
      cleave: {
        cost: 16,
        cooldownSeconds: 3,
        aim: 'area',
        range: 0.25,
        among: 'nightmare',
        hand: 'mainHand',
        does: { kind: 'strike', damageShare: { atRank1: 2.4, perRank: 0.3 } },
      },
      challenge: {
        cost: 10,
        cooldownSeconds: 20,
        aim: 'area',
        range: 5,
        among: 'nightmare',
        hand: 'mainHand',
        does: { kind: 'effect', effectId: 'challenged' },
      },
      brace: { cost: 15, cooldownSeconds: 15, aim: 'self', range: 0, hand: 'mainHand', does: { kind: 'effect', effectId: 'braced' } },
      lunge: {
        cost: 12,
        cooldownSeconds: { atRank1: 10, perRank: -2 },
        aim: 'enemy',
        range: 6,
        hand: 'mainHand',
        does: { kind: 'leap', metersPerSecond: 8 },
      },
      rally: {
        cost: 10,
        cooldownSeconds: 30,
        aim: 'area',
        range: 11.4,
        among: 'dreamer',
        hand: 'mainHand',
        does: { kind: 'steady', balance: { atRank1: 20, perRank: 10 }, effectId: 'rallied' },
      },
      'deep-mend': {
        cost: 18,
        cooldownSeconds: 6,
        aim: 'ally',
        range: 5,
        hand: 'moonstone',
        channelSeconds: { atRank1: 1.5, perRank: -0.15 },
        does: { kind: 'heal', amount: { atRank1: 35, perRank: 10 } },
      },
      renewal: { cost: 15, cooldownSeconds: 3, aim: 'ally', range: 5, hand: 'moonstone', does: { kind: 'effect', effectId: 'renewing' } },
      radiance: {
        cost: 22,
        cooldownSeconds: 12,
        aim: 'area',
        range: 4.4,
        among: 'dreamer',
        hand: 'moonstone',
        does: { kind: 'heal', amount: { atRank1: 55, perRank: 10 } },
      },
      calm: {
        cost: 10,
        cooldownSeconds: 20,
        aim: 'self',
        range: 0,
        hand: 'moonstone',
        does: { kind: 'calm', threatKept: 0.5, effectId: 'calmed' },
      },
      ward: { cost: 15, cooldownSeconds: 12, aim: 'ally', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'warded' } },
      weaken: { cost: 12, cooldownSeconds: 12, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'weakened' } },
      bind: { cost: 14, cooldownSeconds: 15, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'bound' } },
      'dream-bolt': {
        cost: 12,
        cooldownSeconds: 3,
        aim: 'enemy',
        range: 8,
        hand: 'focus',
        does: { kind: 'harm', damage: { atRank1: 12, perRank: 4 } },
      },
      veil: {
        cost: 25,
        cooldownSeconds: 45,
        aim: 'area',
        range: 4.4,
        among: 'dreamer',
        hand: 'focus',
        does: { kind: 'effect', effectId: 'veiled' },
      },
      'shield-wall': {
        labelKey: 'Shield Wall',
        cost: 20,
        cooldownSeconds: 45,
        aim: 'area',
        range: 3.4,
        among: 'dreamer',
        hand: 'shield',
        does: { kind: 'effect', effectId: 'shield-walled' },
      },
      flurry: { labelKey: 'Flurry', cost: 10, cooldownSeconds: 30, aim: 'self', range: 0, hand: 'twoWeapons', does: { kind: 'effect', effectId: 'flurrying' } },
      'shared-light': {
        labelKey: 'Shared Light',
        cost: 24,
        cooldownSeconds: 10,
        aim: 'ally',
        range: 5,
        hand: 'moonstone',
        does: { kind: 'sharedHeal', amount: 50, others: 2, meters: 6 },
      },
      moonstrike: {
        labelKey: 'Moonstrike',
        cost: 12,
        cooldownSeconds: 6,
        aim: 'enemy',
        range: 0.25,
        hand: 'moonblade',
        does: { kind: 'mendingBlow', damageShare: 2.3, meters: 12 },
      },
      'creeping-dark': {
        labelKey: 'Creeping Dark',
        cost: 14,
        cooldownSeconds: 6,
        aim: 'enemy',
        range: 8,
        hand: 'focus',
        does: { kind: 'effect', effectId: 'creeping-dark' },
      },
      'call-shade': { labelKey: 'Call Shade', cost: 25, cooldownSeconds: 0, aim: 'self', range: 0, hand: 'focus', does: { kind: 'callShade' } },
      'recall-shade': { labelKey: 'Recall Shade', cost: 5, cooldownSeconds: 8, aim: 'self', range: 0, hand: 'focus', does: { kind: 'recallShade' } },
    });
    expect(GLOBAL_COOLDOWN_SECONDS).toBe(0.75);
  });

  it('teaches each ability of a kit by exactly one talent, the Fighter its five, the Healer its four, and the Mystic its five, in the belt order', () => {
    const kits = ABILITY_IDS.filter((id) => abilityTalent(id) !== undefined);
    for (const id of kits) expect(TALENT_IDS.filter((taught) => talent(taught).ability === id)).toEqual([abilityTalent(id)]);
    const taught = (role: string) => kits.filter((id) => talent(abilityTalent(id)!).tree === role);
    expect(taught('fighter')).toEqual(['cleave', 'challenge', 'brace', 'lunge', 'rally']);
    expect(taught('healer')).toEqual(['deep-mend', 'renewal', 'radiance', 'calm']);
    expect(taught('mystic')).toEqual(['ward', 'weaken', 'bind', 'dream-bolt', 'veil']);
  });

  it('gives every other ability by exactly one path, named by itself, and the kits by their talents', () => {
    const given = ABILITY_IDS.filter((id) => abilityTalent(id) === undefined);
    for (const id of given) expect(SPECS.filter((spec) => SPEC_GRANTS[spec].abilities.includes(id))).toHaveLength(1);
    expect(given).toEqual(['shield-wall', 'flurry', 'shared-light', 'moonstrike', 'creeping-dark', 'call-shade', 'recall-shade']);
    expect(abilityLabelKey('shared-light')).toBe('Shared Light');
    expect(abilityLabelKey('cleave')).toBe('Cleave');
  });

  it('widens Shield Wall by Broad Wall, Challenge by Carrying Voice, and every mending ability by Far Light, and nothing else', () => {
    const held = talents({ 'broad-wall': 2, 'carrying-voice': 1, 'far-light': 2 });
    const wider = ABILITY_IDS.filter((id) => abilityAt(id, held).range !== ability(id).range);
    expect(wider).toEqual(['challenge', 'deep-mend', 'renewal', 'radiance', 'shield-wall', 'shared-light']);
    expect(abilityAt('shield-wall', held).range - ability('shield-wall').range).toBe(4);
    expect(abilityAt('challenge', held).range - ability('challenge').range).toBe(3);
    expect(abilityAt('renewal', held).range - ability('renewal').range).toBe(4);
    for (const id of ABILITY_IDS) expect(abilityAt(id, []), id).toBe(ability(id));
  });

  it('breaks every channel on a move but a Deep Mend of Unhurried', () => {
    expect(moveBreaksChannel('deep-mend', [])).toBe(true);
    expect(moveBreaksChannel('deep-mend', talents({ unhurried: 1 }))).toBe(false);
  });

  it('channels Deep Mend alone, shorter at each rank, and lands every other ability at once', () => {
    expect([1, 2, 3].map((rank) => abilityChannelSeconds('deep-mend', rank, NO_SET_BONUSES))).toEqual([1.5, 1.35, 1.2]);
    expect(ABILITY_IDS.filter((id) => abilityChannelSeconds(id, 1, NO_SET_BONUSES) !== undefined)).toEqual(['deep-mend']);
  });

  it("shortens Lunge's cooldown and Deep Mend's channel by the set, and no other ability's", () => {
    const set: SetBonuses = { ...NO_SET_BONUSES, lungeCooldown: 0.5, deepMendChannel: 0.5 };
    expect(abilityCooldownSeconds('lunge', 2, set)).toBe(abilityCooldownSeconds('lunge', 2, NO_SET_BONUSES) * 0.5);
    expect(abilityChannelSeconds('deep-mend', 2, set)).toBe(abilityChannelSeconds('deep-mend', 2, NO_SET_BONUSES)! * 0.5);
    for (const id of ABILITY_IDS.filter((other) => other !== 'lunge')) {
      expect(abilityCooldownSeconds(id, 1, set), id).toBe(abilityCooldownSeconds(id, 1, NO_SET_BONUSES));
    }
    for (const id of ABILITY_IDS.filter((other) => other !== 'deep-mend')) expect(abilityChannelSeconds(id, 1, set), id).toBeUndefined();
  });

  it("readies an ability sooner by the set's seconds, and no other ability", () => {
    const set: SetBonuses = { ...NO_SET_BONUSES, readySooner: { 'shield-wall': 10 } };
    expect(abilityCooldownSeconds('shield-wall', 1, set)).toBe(abilityCooldownSeconds('shield-wall', 1, NO_SET_BONUSES) - 10);
    for (const id of ABILITY_IDS.filter((other) => other !== 'shield-wall')) {
      expect(abilityCooldownSeconds(id, 1, set), id).toBe(abilityCooldownSeconds(id, 1, NO_SET_BONUSES));
    }
  });

  it("frees a Moonstrike after Heavy Moon's swings, a Dream-Bolt at a nightmare not yet bolted, and a Creeping Dark while another holds, each only by its rule", () => {
    const facts = { talents: [], landedInRow: 0, moonstrikes: 2, bonuses: NO_SET_BONUSES, boltedTarget: false, darkHolds: true };
    expect(freeAbilityUses(facts)).toEqual([]);
    expect(freeAbilityUses({ ...facts, talents: [{ talentId: 'heavy-moon', rank: 1 }], landedInRow: PATHS.heavyMoonSwings })).toEqual(['moonstrike']);
    const set: SetBonuses = { ...NO_SET_BONUSES, firstBoltFree: true, secondDarkFree: true };
    expect(freeAbilityUses({ ...facts, bonuses: set })).toEqual(['dream-bolt', 'creeping-dark']);
    expect(freeAbilityUses({ ...facts, bonuses: set, boltedTarget: true, darkHolds: false })).toEqual([]);
  });

  it("frees every third Moonstrike by a set, counting each one used, and leaves Heavy Moon's swings counted by one the set frees", () => {
    const heavyMoon = [{ talentId: 'heavy-moon', rank: 1 }] as const;
    const charged = PATHS.heavyMoonSwings;
    const facts = {
      talents: [],
      landedInRow: charged,
      moonstrikes: 0,
      bonuses: { ...NO_SET_BONUSES, freeMoonstrikeEvery: 3 },
      boltedTarget: true,
      darkHolds: false,
    };
    const freed = [0, 1, 2, 3, 4, 5].map((moonstrikes) => freeAbilityUses({ ...facts, moonstrikes }).includes('moonstrike'));
    expect(freed).toEqual([false, false, true, false, false, true]);
    expect(afterMoonstrike(facts)).toEqual({ landedInRow: charged, moonstrikes: 1 });
    expect(afterMoonstrike({ ...facts, talents: heavyMoon })).toEqual({ landedInRow: 0, moonstrikes: 1 });
    expect(afterMoonstrike({ ...facts, talents: heavyMoon, moonstrikes: 2 })).toEqual({ landedInRow: charged, moonstrikes: 3 });
  });

  it('lists the abilities a build knows in the book order, not the order they were learned in', () => {
    const known = talents({ strike: 2, 'balance-recovery': 1, rally: 1, lunge: 1, guard: 1, cleave: 2 });
    expect(abilitiesTaught({ talents: known, granted: [] })).toEqual(['cleave', 'lunge', 'rally']);
    expect(abilitiesTaught({ talents: known, granted: ['brace'] })).toEqual(['cleave', 'brace', 'lunge', 'rally']);
    expect(abilitiesTaught({ talents: talents({ strike: 5 }), granted: [] })).toEqual([]);
  });

  it("knows an ability its path gives at the first rank, and one a talent teaches at the talent's rank", () => {
    expect(abilityRank({ talents: [], granted: ['brace'] }, 'brace')).toBe(1);
    expect(abilityRank({ talents: talents({ lunge: 3 }), granted: [] }, 'lunge')).toBe(3);
    expect(abilityRank({ talents: talents({ lunge: 3 }), granted: [] }, 'brace')).toBe(0);
  });

  it('knows the abilities, and nothing inherited from an object', () => {
    expect(isAbilityId('brace')).toBe(true);
    expect(isAbilityId('Brace')).toBe(false);
    expect(isAbilityId('toString')).toBe(false);
  });

  it('holds a bar of five places, one for each of slots 2 to 6', () => {
    expect(EMPTY_BAR).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("keeps every scaled number positive through its talent's last rank", () => {
    for (const id of ABILITY_IDS) {
      const ability: Ability = ABILITIES[id];
      const deed = ability.does;
      const taughtBy = abilityTalent(id);
      for (let rank = 1; rank <= (taughtBy === undefined ? 1 : talent(taughtBy).maxRank); rank += 1) {
        // Call Shade's wait runs from its Shade's fall, not from its use.
        if (id !== 'call-shade') expect(scaled(ability.cooldownSeconds, rank)).toBeGreaterThan(0);
        // An ability's effect ends: only an elite's trait holds without end.
        if (deed.kind === 'effect') expect(scaled(effect(deed.effectId).seconds!, rank)).toBeGreaterThan(0);
        if (deed.kind === 'strike') expect(scaled(deed.damageShare, rank)).toBeGreaterThan(0);
        if (deed.kind === 'harm') expect(scaled(deed.damage, rank)).toBeGreaterThan(0);
        if (deed.kind === 'steady') expect(scaled(deed.balance, rank)).toBeGreaterThan(0);
        if (deed.kind === 'heal') expect(scaled(deed.amount, rank)).toBeGreaterThan(0);
        if (ability.channelSeconds !== undefined) expect(scaled(ability.channelSeconds, rank)).toBeGreaterThan(0);
      }
    }
  });
});

describe('the hand rule', () => {
  const held = [undefined, ...(Object.keys(BASE_ITEMS) as BaseItemId[]).map(common)];
  const allowing = (fits: (item: ReturnType<typeof common> | undefined) => boolean) => held.filter(fits).map((item) => item?.baseId);

  it("is slot 1's: the main hand attacks a nightmare and the Moonstone mends a dreamer, by the same reading of the hands", () => {
    for (const mainHand of held) {
      for (const offHand of held) {
        const hands = holding(mainHand, offHand);
        expect(handAllows('mainHand', hands)).toBe(engageAction('nightmare', 'fighter', hands, []) === 'attack');
        expect(handAllows('moonstone', hands)).toBe(engageAction('dreamer', 'healer', hands, []) === 'mend');
      }
    }
  });

  it("asks an empty main hand or a weapon in it of the Fighter's kit, the Moonstone in the off hand of the Healer's, and a focus there of the Mystic's", () => {
    const kitOf = (id: AbilityId): string => {
      const taughtBy = abilityTalent(id);
      return taughtBy === undefined ? SPECS.find((spec) => SPEC_GRANTS[spec].abilities.includes(id))! : talent(taughtBy).tree;
    };
    const kits = Object.fromEntries(ABILITY_IDS.map((id) => [kitOf(id), new Set<string>()]));
    for (const id of ABILITY_IDS) kits[kitOf(id)]!.add(ability(id).hand);
    expect(kits).toEqual({
      fighter: new Set(['mainHand']),
      healer: new Set(['moonstone']),
      mystic: new Set(['focus']),
      'fighter-tank': new Set(['shield']),
      'fighter-blades': new Set(['twoWeapons']),
      'healer-mender': new Set(['moonstone']),
      'healer-warden': new Set(['moonblade']),
      'mystic-shadow': new Set(['focus']),
      'mystic-summoner': new Set(['focus']),
    });
    expect(allowing((item) => handAllows('mainHand', holding(item, undefined)))).toEqual([
      undefined,
      'dagger',
      'cudgel',
      'sword',
      'mace',
      'bone-dagger',
      'sabre',
      'war-axe',
    ]);
    expect(allowing((item) => handAllows('moonstone', holding(undefined, item)))).toEqual(['moonstone']);
    expect(allowing((item) => handAllows('focus', holding(undefined, item)))).toEqual(['wand', 'skull-staff']);
    expect(allowing((item) => handAllows('shield', holding(undefined, item)))).toEqual(['buckler', 'shield', 'iron-buckler', 'skull-shield']);
  });

  it('asks a weapon in each hand of Flurry, and a weapon with the Moonstone of Moonstrike', () => {
    const sword = common('sword');
    expect(handAllows('twoWeapons', holding(sword, common('dagger')))).toBe(true);
    expect(handAllows('twoWeapons', holding(sword, common('shield')))).toBe(false);
    expect(handAllows('twoWeapons', holding(undefined, common('dagger')))).toBe(false);
    expect(handAllows('moonblade', holding(sword, common('moonstone')))).toBe(true);
    expect(handAllows('moonblade', holding(undefined, common('moonstone')))).toBe(false);
    expect(handAllows('moonblade', holding(sword, undefined))).toBe(false);
  });

  it('reads each need in its own hand alone', () => {
    for (const item of held) {
      expect(handAllows('mainHand', holding(undefined, item))).toBe(true);
      expect(handAllows('moonstone', holding(item, undefined))).toBe(false);
      expect(handAllows('focus', holding(item, undefined))).toBe(false);
    }
  });
});

describe('abilityRecipient', () => {
  it.each([
    ['a nightmare in range', ghost(1.6), 'ghost', 'caster'],
    ['a nightmare out of range', ghost(1.61), undefined, 'caster'],
    ['an NPC', npc, undefined, 'caster'],
    ['nothing', undefined, undefined, 'caster'],
    ['the caster themselves', caster, undefined, 'caster'],
    ['another standing dreamer in range', dreamer(1.6), undefined, 'dreamer'],
    ['another standing dreamer out of range', dreamer(1.61), undefined, undefined],
    ['a fallen dreamer in range', dreamer(1, true), undefined, undefined],
  ] as const)('with %s targeted, lands an enemy ability on %s and an ally ability on %s', (_label, target, enemy, ally) => {
    expect(abilityRecipient(aimed('enemy'), caster, target)?.name).toBe(enemy);
    expect(abilityRecipient(aimed('ally'), caster, target)?.name).toBe(ally);
  });

  it('lands a self ability on the caster and centers an area ability on them, whatever is targeted', () => {
    for (const target of [ghost(1), npc, undefined, dreamer(1), dreamer(1, true), dreamer(40)]) {
      expect(abilityRecipient(aimed('self'), caster, target)).toBe(caster);
      expect(abilityRecipient(aimed('area'), caster, target)).toBe(caster);
    }
  });
});

describe('areaRecipients', () => {
  const round = (among: EngageTarget): Ability => ({ ...aimed('area'), among });

  it('lands on the standing bodies of its kind within its range of the caster', () => {
    const bodies = [ghost(1.6), ghost(-1.6), ghost(1.61), dreamer(1), dreamer(1, true), npc, caster];
    expect(areaRecipients(round('nightmare'), caster, bodies)).toEqual([bodies[0], bodies[1]]);
    expect(areaRecipients(round('dreamer'), caster, bodies)).toEqual([bodies[3], caster]);
  });
});

describe('abilityAllowed', () => {
  const ready: AbilityState<Named> = {
    caster,
    build: { talents: talents({ strike: 2, lunge: 1, guard: 1, brace: 1 }), granted: [], bar: ['brace', undefined, 'lunge', undefined, undefined] },
    hands: holding(common('cudgel'), undefined),
    quests: [],
    energy: { spiritCurrent: ABILITIES.lunge.cost },
    now: 10,
    globalReadyAt: 10,
    readyAt: { lunge: 10 },
    bonuses: NO_SET_BONUSES,
    channeling: false,
    dragging: false,
    leapsFrom: caster,
    clearLine: () => true,
  };
  const inReach = ghost(1);

  it('lands on the recipient once every need is met, a cooldown ending at this moment included', () => {
    expect(abilityAllowed(ready, 'lunge', inReach)).toBe(inReach);
    expect(abilityAllowed({ ...ready, hands: {} }, 'lunge', inReach)).toBe(inReach);
  });

  it.each([
    ['the caster has fallen', { caster: { ...caster, fallen: true } }, 'fallen'],
    ['the talent is not held', { build: { talents: talents({ strike: 2 }), granted: [], bar: EMPTY_BAR } }, 'untaught'],
    [
      'it is on no place of the bar',
      { build: { talents: talents({ strike: 2, lunge: 1 }), granted: [], bar: ['brace', undefined, undefined, undefined, undefined] } },
      'notOnBar',
    ],
    ['what is in the main hand does not swing', { hands: holding(common('moonstone'), undefined) }, 'hand'],
    ['a quest held forbids striking', { quests: [{ questId: 'follow-no-water' }] }, 'striking'],
    ['Spirit is short of the cost', { energy: { spiritCurrent: ABILITIES.lunge.cost - 1 } }, 'cost'],
    ['its own cooldown runs', { readyAt: { lunge: 10.1 } }, 'cooldown'],
    ['the global cooldown runs', { globalReadyAt: 10.1 }, 'cooldown'],
    ['a channel of theirs is under way', { channeling: true }, 'channeling'],
    ['they drag a body, a leap yanking it along', { dragging: true }, 'dragging'],
  ] as const)('refuses while %s, naming it', (_label, change, refusal) => {
    expect(abilityAllowed({ ...ready, ...change }, 'lunge', inReach)).toBeUndefined();
    expect(abilityRefusal({ ...ready, ...change }, 'lunge', inReach)).toBe(refusal);
  });

  it("takes a Lunge for the half of its cost the Fighters' six pieces leave", () => {
    const halved = { ...ready, energy: { spiritCurrent: ABILITIES.lunge.cost / 2 } };
    expect(abilityRefusal(halved, 'lunge', inReach)).toBe('cost');
    expect(abilityAllowed({ ...halved, bonuses: { ...NO_SET_BONUSES, lungeCost: 0.5 } }, 'lunge', inReach)).toBe(inReach);
  });

  it('takes any ability but a leap from a dreamer dragging a body', () => {
    const dragging = { ...ready, dragging: true, energy: { spiritCurrent: 100 } };
    expect(abilityAllowed(dragging, 'brace', undefined)).toBe(caster);
    expect(abilityRefusal(dragging, 'lunge', inReach)).toBe('dragging');
  });

  it('keeps from a dreamer whose quest forbids striking all that harms a nightmare or fights one, and nothing that helps a dreamer or gets them away', () => {
    expect(ABILITY_IDS.filter((id) => strikes(ability(id)))).toEqual([
      'cleave',
      'challenge',
      'lunge',
      'weaken',
      'bind',
      'dream-bolt',
      'flurry',
      'moonstrike',
      'creeping-dark',
      'call-shade',
    ]);
    const forbidden: AbilityState<Named> = { ...ready, quests: [{ questId: 'follow-no-water' }], energy: { spiritCurrent: 100 } };
    expect(abilityAllowed(forbidden, 'brace', undefined)).toBe(caster);
    expect(abilityAllowed({ ...forbidden, quests: [{ questId: 'white-horses' }] }, 'lunge', inReach)).toBe(inReach);
  });

  it('refuses with no recipient', () => {
    expect(abilityAllowed(ready, 'lunge', undefined)).toBeUndefined();
    expect(abilityAllowed(ready, 'lunge', ghost(10))).toBeUndefined();
    expect([abilityRefusal(ready, 'lunge', undefined), abilityRefusal(ready, 'lunge', inReach)]).toEqual(['recipient', undefined]);
  });

  it('names the first need missed, in the order the rule checks them', () => {
    const moonstoneInMainHand = holding(common('moonstone'), undefined);
    expect(abilityRefusal({ ...ready, channeling: true, dragging: true, hands: moonstoneInMainHand, globalReadyAt: 11 }, 'lunge', undefined)).toBe(
      'channeling',
    );
    expect(abilityRefusal({ ...ready, dragging: true, hands: moonstoneInMainHand, globalReadyAt: 11 }, 'lunge', undefined)).toBe('dragging');
    expect(abilityRefusal({ ...ready, hands: moonstoneInMainHand, globalReadyAt: 11 }, 'lunge', undefined)).toBe('hand');
  });

  it("is held back only by the ability's own cooldown, not another's", () => {
    expect(abilityAllowed({ ...ready, energy: { spiritCurrent: 100 }, readyAt: { lunge: 99 } }, 'brace', undefined)).toBe(caster);
  });

  it('leaps at a nightmare up to 6 m beyond contact, and no further', () => {
    const contact = caster.radius + ghost(0).radius;
    expect(abilityAllowed(ready, 'lunge', ghost(contact + 6))).toEqual(ghost(contact + 6));
    expect(abilityRefusal(ready, 'lunge', ghost(contact + 6.1))).toBe('recipient');
  });

  it('refuses a leap whose landing a wall cuts off, and no other ability', () => {
    const walled = { ...ready, clearLine: () => false };
    expect(abilityRefusal(walled, 'lunge', inReach)).toBe('wall');
    const everything = {
      ...ready,
      build: { talents: talents(Object.fromEntries(TALENT_IDS.map((id) => [id, 1]))), granted: [], bar: ABILITY_IDS },
      energy: { spiritCurrent: 100 },
    };
    const allowedElsewhere = ABILITY_IDS.filter((id) => id !== 'lunge').flatMap((id) =>
      [holding(common('cudgel'), common('moonstone')), holding(common('cudgel'), common('wand'))].flatMap((hands) =>
        [inReach, dreamer(1)].map((target) => {
          const open = abilityRefusal({ ...everything, hands }, id, target);
          expect(abilityRefusal({ ...everything, hands, clearLine: () => false }, id, target), id).toBe(open);
          return open === undefined;
        }),
      ),
    );
    expect(allowedElsewhere.filter(Boolean).length).toBeGreaterThan(ABILITY_IDS.length);
  });

  it("judges a seated caster's leap from their seat's exit, the recipient and the range from where they sit", () => {
    const exit = { x: 0, z: -0.6 };
    const insideSeat = (point: Point): boolean => Math.abs(point.x) < 0.25 && Math.abs(point.z) < 0.25;
    const asked: [Point, Point][] = [];
    const seated = (wallAt: number | undefined): AbilityState<Named> => ({
      ...ready,
      leapsFrom: exit,
      clearLine: (from, to) => {
        asked.push([from, to]);
        return !insideSeat(from) && (wallAt === undefined || (from.x - wallAt) * (to.x - wallAt) > 0);
      },
    });
    const target = ghost(4);
    expect(abilityAllowed(seated(undefined), 'lunge', target)).toBe(target);
    expect(asked).toEqual([[exit, leapEnd({ ...caster, ...exit }, target, ABILITIES.lunge.range)]]);
    expect(abilityRefusal(seated(2), 'lunge', target)).toBe('wall');
    expect(abilityRefusal({ ...ready, clearLine: seated(undefined).clearLine }, 'lunge', target)).toBe('wall');
  });
});

describe('leapEnd', () => {
  const at = (x: number, z: number): AbilityBody => ({ kind: 'dreamer', fallen: false, x, z, radius: 0.3 });

  it('lands in contact with the target, at most the meters along the line between their centers', () => {
    expect(leapEnd(at(0, 0), at(0, 5), 6)).toEqual({ x: 0, z: 4.4 });
    expect(leapEnd(at(0, 0), at(0, 0.6), 6)).toEqual({ x: 0, z: 0 });
    expect(leapEnd(at(0, 0), at(0, 0.4), 6)).toEqual({ x: 0, z: 0 });
    expect(leapEnd(at(0, 0), at(30, 0), 6)).toEqual({ x: 6, z: 0 });
  });

  it("stays on the caster's own point where the two centers meet", () => {
    expect(leapEnd(at(2, 3), at(2, 3), 6)).toEqual({ x: 2, z: 3 });
  });
});
