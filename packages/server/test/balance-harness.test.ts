import { describe, expect, it, vi } from 'vitest';
import {
  ABILITIES,
  COMBAT,
  NO_QUESTS,
  PATHS,
  dayBounties,
  scaled,
  statsOf,
  swingFor,
  takenRank,
  wholeAmount,
  withAccepted,
  withAcceptedBounty,
} from '@somnio/core';
import type { Inventory, MonsterKindId, MonsterSpawn, SwingFooting } from '@somnio/core';
import type { BlowMessage, SomnioMessage } from '@somnio/protocol';
import type * as Combat from '../../core/src/combat.ts';
import { carrying, common } from '../../core/test/support/items.ts';
import { coinStretch, SpawnSupply } from '../scripts/balance/playTime.ts';
import { SpaceActor } from '../src/world/spaceActor.ts';
import { BUILDS, STEP_SECONDS, buildOf, dreamerId, fullPoolsOf, simulateChain, simulateEndurance, simulateFight } from './support/balance.ts';
import type { FrameWatcher, SeenFrame } from './support/balance.ts';

/** What the balance's simulator and play-time model promise, held to what the rules they run on work out to. */

const DREAMER = dreamerId(0);

/** Each footing a dreamer's blows were read into: whose, from what, and by what blow. */
const footings = vi.hoisted(() => [] as { dreamerId: string; blow: Pick<BlowMessage, 'attackerId' | 'hand'>; before: SwingFooting; after: SwingFooting }[]);
vi.mock('../../core/src/combat.ts', async (importOriginal) => {
  const original = await importOriginal<typeof Combat>();
  return {
    ...original,
    footingAfterBlow: (...args: Parameters<typeof Combat.footingAfterBlow>) => {
      const after = original.footingAfterBlow(...args);
      const [before, blow, dreamerId] = args;
      footings.push({ dreamerId, blow, before, after });
      return after;
    },
  };
});

function seeds(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

/** The fewest tries by which `hits` of them, each landing by `chance`, have come at least `share` of the time: a quantile of the negative binomial. */
function triesFor(hits: number, chance: number, share: number): number {
  let tries = hits;
  let odds = chance ** hits;
  for (let sum = odds; sum < share; sum += odds) {
    odds *= (tries / (tries + 1 - hits)) * (1 - chance);
    tries += 1;
  }
  return tries;
}

describe('a Fighter with a cudgel against a Ghost', () => {
  const FIGHTS = 30;
  const build = BUILDS.fighter[1];

  /** When each swing of a won fight was made, the Balance it left, and whether it landed. */
  function swings(seed: number): { at: number; balanceLeft: number; hit: boolean }[] {
    const made: { at: number; balanceLeft: number; hit: boolean }[] = [];
    let balance = fullPoolsOf(build).balanceCurrent;
    const { outcome } = simulateFight({
      encounter: { kindId: 'ghost' },
      party: [build],
      seed,
      watch: ({ at, message }) => {
        if (message.tag === 'energy') balance = message.payload.balanceCurrent;
        if (message.tag === 'blow' && message.payload.attackerId === DREAMER) made.push({ at, balanceLeft: balance, hit: message.payload.hit });
      },
    });
    expect(outcome).toBe('won');
    return made;
  }

  /** Critical strikes make the hits a fight takes vary, so the hits are counted from the fights and the swings measured against them. */
  it('takes as many swings as its hits and their chance come to', () => {
    const made = seeds(FIGHTS).flatMap((seed) => swings(seed));
    const hits = made.filter(({ hit }) => hit).length;
    const taken = made.length;

    expect(taken).toBeGreaterThanOrEqual(triesFor(hits, COMBAT.hitChance, 0.05));
    expect(taken).toBeLessThanOrEqual(triesFor(hits, COMBAT.hitChance, 0.95));
  });

  it('swings once a swing interval, never held up for want of Balance', () => {
    const { equipped } = build.inventory;
    for (const seed of seeds(FIGHTS)) {
      const made = swings(seed);
      // Balance comes back a point at a time, so a swing held up for it would be made at just its cost and leave none.
      expect(Math.min(...made.map(({ balanceLeft }) => balanceLeft))).toBeGreaterThan(0);
      const lasted = made.at(-1)!.at - made[0]!.at;
      expect(Math.abs(lasted - (made.length - 1) * swingFor(equipped.mainHand, statsOf(equipped, { talents: build.talents }))!.seconds)).toBeLessThanOrEqual(
        STEP_SECONDS,
      );
    }
  });
});

describe('a chain of fights', () => {
  it('brings a dreamer to a fight as the one before left them, so they lose one they win whole', () => {
    const encounter = { kindId: 'bud-shaman' } as const;
    const party = [BUILDS.fighter[1]];
    const isDrained = (seed: number): boolean => {
      const [first, second] = simulateChain({ encounter, party, fights: 2, seed });
      return first!.outcome === 'won' && second!.outcome === 'lost' && simulateFight({ encounter, party, seed: second!.seed }).outcome === 'won';
    };

    expect(seeds(30).some(isDrained)).toBe(true);
  });
});

describe('an endurance run', () => {
  it('goes from one nightmare to the next, one at a time, until the dreamer falls', () => {
    const strikers: string[] = [];
    const watch = ({ message }: SeenFrame): void => {
      if (message.tag !== 'blow' || message.payload.targetId !== DREAMER || message.payload.attackerId === strikers.at(-1)) return;
      strikers.push(message.payload.attackerId);
    };

    const { outcome, drivenOff } = simulateEndurance({ party: [BUILDS.fighter[2]], encounter: { kindId: 'werewolf' }, seed: 1, watch });

    expect(outcome).toBe('fell');
    expect(drivenOff).toBeGreaterThan(1);
    expect(strikers).toHaveLength(drivenOff + 1);
    expect(new Set(strikers).size).toBe(strikers.length);
  });
});

describe("Ver's fight", () => {
  it('has every bud she flings tended as it fills, by one who fights from where they fall', () => {
    const outcomes: string[] = [];

    simulateFight({
      encounter: { kindId: 'ver' },
      party: [BUILDS.mystic[6]],
      conduct: 'afar',
      seed: 1,
      watch: ({ message }) => {
        if (message.tag === 'budOutcome') outcomes.push(message.payload.outcome);
      },
    });

    expect(outcomes).not.toEqual([]);
    expect(new Set(outcomes)).toEqual(new Set(['opened']));
  });
});

/** A frame's payload, and when it was sent. */
interface Seen<T extends SomnioMessage['tag']> {
  at: number;
  payload: Extract<SomnioMessage, { tag: T }>['payload'];
}

describe("each path's signature at work", () => {
  /** Each frame every dreamer of the party is sent over three fights in a row against the nightmare, each fight's times apart from the others'. */
  function chainFrames(encounter: Parameters<typeof simulateChain>[0]['encounter'], party: Parameters<typeof buildOf>[0][], level: 10 | 18): SeenFrame[] {
    const frames: SeenFrame[] = [];
    const watch: FrameWatcher = (frame, fight) => frames.push({ ...frame, at: fight * 10_000 + frame.at });
    simulateChain({ encounter, party: party.map((member) => buildOf(member, level)), fights: 3, seed: 1, watch });
    return frames;
  }

  /** The frames of the tag the first dreamer of the party was sent: what they all see. */
  function seen<T extends SomnioMessage['tag']>(frames: readonly SeenFrame[], tag: T): Seen<T>[] {
    return frames.flatMap<Seen<T>>(({ at, dreamer, message }) =>
      dreamer === 0 && message.tag === tag ? [{ at, payload: message.payload as Seen<T>['payload'] }] : [],
    );
  }

  /** What a dreamer's Health came to by each step it changed in, as their own `energy` frames tell it, and from what. */
  function healthChanges(frames: readonly SeenFrame[], dreamer: number): Map<number, { from: number; change: number; max: number }> {
    const changes = new Map<number, { from: number; change: number; max: number }>();
    let health: number | undefined;
    for (const { at, dreamer: to, message } of frames) {
      if (to !== dreamer || message.tag !== 'energy') continue;
      const { healthCurrent, healthMax } = message.payload;
      const from = changes.get(at)?.from ?? health ?? healthCurrent;
      health = healthCurrent;
      changes.set(at, { from, change: healthCurrent - from, max: healthMax });
    }
    return changes;
  }

  it("swings a Twinblade's off hand, and it lands", () => {
    const offHand = seen(chainFrames({ kindId: 'boar' }, ['fighter-blades'], 10), 'blow').filter(
      ({ payload }) => payload.attackerId === DREAMER && payload.hand === 'offHand',
    );

    expect(offHand.filter(({ payload }) => payload.hit).length).toBeGreaterThan(0);
  });

  it('keeps nightmares on a Shieldbearer, not on the dreamer beside them', () => {
    const struck = seen(chainFrames({ kindId: 'skeleton-warrior', trait: 'stony' }, ['fighter-tank', 'mystic-shadow'], 18), 'blow')
      .filter(({ payload }) => payload.attackerId.startsWith('monster:'))
      .map(({ payload }) => payload.targetId);

    expect(struck.length).toBeGreaterThan(0);
    expect(struck.filter((targetId) => targetId === DREAMER).length / struck.length).toBeGreaterThanOrEqual(0.9);
  });

  it("mends with each swing of a Moonblade's that lands", () => {
    const frames = chainFrames({ kindId: 'boar' }, ['healer-warden'], 10);
    const acted = new Set(seen(frames, 'ability').map(({ at }) => at));
    const shown = new Set(seen(frames, 'mend').map(({ at }) => at));
    const changes = healthChanges(frames, 0);
    // A swing that lands while they are hurt, with no ability of theirs in its step. Health comes back by itself a point at a time, so a rise of more is the swing's.
    const mended = seen(frames, 'blow').flatMap(({ at, payload }) => {
      const change = changes.get(at);
      return payload.attackerId === DREAMER && payload.hit && !acted.has(at) && change !== undefined && change.from < change.max ? [{ at, ...change }] : [];
    });
    const edged = mended.filter(({ change }) => change > 1);

    expect(mended.length).toBeGreaterThan(0);
    expect(edged.length / mended.length).toBeGreaterThan(0.5);
    // Each of those mends is shown as it lands.
    expect(edged.every(({ at }) => shown.has(at))).toBe(true);
  });

  it("harms a nightmare under a Nightweaver's Creeping Dark while nothing else of theirs reaches it", () => {
    const frames = chainFrames({ kindId: 'boar' }, ['mystic-shadow'], 10);
    // A blow's harm is shown within a quarter second, and a bolt's lands within its flight.
    const reached = [
      ...seen(frames, 'blow').flatMap(({ at, payload }) => (payload.attackerId === DREAMER && payload.hit ? [[at, at + 0.3]] : [])),
      ...seen(frames, 'ability').flatMap(({ at, payload }) => (payload.abilityId === 'dream-bolt' ? [[at, at + 2]] : [])),
    ];
    let health = 1;
    const unreached = seen(frames, 'vitals').filter(({ at, payload }) => {
      const fell = payload.entityId.startsWith('monster:') && payload.health < health;
      if (payload.entityId.startsWith('monster:')) health = payload.health;
      return fell && !reached.some(([from, to]) => at >= from! && at <= to!);
    });

    expect(seen(frames, 'ability').some(({ payload }) => payload.abilityId === 'creeping-dark')).toBe(true);
    expect(unreached.length).toBeGreaterThan(0);
  });

  it("mends a dreamer below half their Health a fifth more by a Moonmender's Mercy", () => {
    const frames = chainFrames({ kindId: 'skeleton-warrior', trait: 'stony' }, ['healer-mender'], 18);
    const { does } = ABILITIES['deep-mend'];
    const mended = does.kind === 'heal' ? scaled(does.amount, takenRank(buildOf('healer-mender', 18).talents, 'deep-mend')) : 0;
    // A Deep Mend shows it landed, then gives the Health in the same step.
    const landings: { at: number; from: number; change: number; max: number }[] = [];
    // A critical heal gives half again as much, so the landings it shows as critical are left out.
    const critical = new Set<number>();
    let health: number | undefined;
    let landing: { at: number; from: number } | undefined;
    for (const { at, dreamer, message } of frames) {
      if (dreamer !== 0) continue;
      if (message.tag === 'ability' && message.payload.abilityId === 'deep-mend' && message.payload.phase === 'done') landing = { at, from: health! };
      if (message.tag === 'landed' && message.payload.kind === 'heal' && message.payload.crit === true) critical.add(at);
      if (message.tag !== 'energy') continue;
      const { healthCurrent, healthMax } = message.payload;
      if (landing?.at === at && healthCurrent > landing.from) landings.push({ at, from: landing.from, change: healthCurrent - landing.from, max: healthMax });
      if (landing?.at !== at || healthCurrent > landing.from) landing = undefined;
      health = healthCurrent;
    }
    const below = landings.filter(({ at, from, max }) => !critical.has(at) && from < PATHS.mercy.below * max);

    expect(below.length).toBeGreaterThan(0);
    for (const { from, change, max } of below) expect(change).toBe(Math.min(max - from, wholeAmount(mended * PATHS.mercy.heal)));
  });

  it("sends a Shadecaller's Shade to hold a nightmare, and recalls it before it falls", () => {
    const frames = chainFrames({ kindId: 'skeleton-warrior', trait: 'stony' }, ['mystic-summoner'], 18);
    const shade = seen(frames, 'entity').find(({ payload }) => payload.kind === 'summon')!.payload.id;

    expect(seen(frames, 'blow').some(({ payload }) => payload.attackerId.startsWith('monster:') && payload.targetId === shade)).toBe(true);
    expect(seen(frames, 'ability').some(({ payload }) => payload.entityId === DREAMER && payload.abilityId === 'recall-shade')).toBe(true);
  });
});

describe("a dreamer's footing as their blows show it", () => {
  it("keeps a swing Riposte freed through a Cleave's blows, and spends it on the swing after them", () => {
    const build = buildOf('fighter-tank', 18);
    expect(takenRank(build.talents, 'riposte')).toBe(2);
    footings.length = 0;
    // The space strikes an ability's blows while it handles the use, so the footings read meanwhile are its own.
    const cleaves: (typeof footings)[number][] = [];
    const abilities = new Set<(typeof footings)[number]>();
    const handleUseAbility = Object.getOwnPropertyDescriptor(SpaceActor.prototype, 'handleUseAbility')!.value as SpaceActor['handleUseAbility'];
    const used = vi.spyOn(SpaceActor.prototype, 'handleUseAbility').mockImplementation(function (this: SpaceActor, abilityId, entityId) {
      const from = footings.length;
      handleUseAbility.call(this, abilityId, entityId);
      for (const footing of footings.slice(from)) abilities.add(footing);
      if (abilityId === 'cleave' && entityId === DREAMER) cleaves.push(...footings.slice(from));
    });
    try {
      simulateFight({ encounter: { kindId: 'boar' }, party: [build], seed: 1 });
    } finally {
      used.mockRestore();
    }
    const freedThrough = cleaves.filter(({ dreamerId, blow, before }) => dreamerId === DREAMER && blow.attackerId === DREAMER && before.riposteFree);

    expect(freedThrough.length).toBeGreaterThan(0);
    for (const { before, after } of freedThrough) expect(after).toMatchObject({ riposteFree: true, mainLanded: before.mainLanded });
    const freedSwings = footings.filter(
      (footing) =>
        !abilities.has(footing) &&
        footing.dreamerId === DREAMER &&
        footing.blow.attackerId === DREAMER &&
        footing.blow.hand === undefined &&
        footing.before.riposteFree,
    );
    expect(freedSwings.length).toBeGreaterThan(0);
    for (const { after } of freedSwings) expect(after.riposteFree).toBe(false);
  });
});

describe('the spawn supply', () => {
  it('brings one nightmare each respawn time once the first three are gone', () => {
    const spawn: MonsterSpawn = { id: 'ghosts', kind: 'ghost', x: 0, z: 0, width: 4, depth: 4, maxAlive: 3, eliteChance: 0, respawnSeconds: 50 };
    const supply = new SpawnSupply(spawn, 12);

    let now = 0;
    const stood = Array.from({ length: 7 }, () => {
      now = supply.standsAt(now);
      supply.driveOff(now, now);
      return now;
    });

    expect(stood).toEqual([0, 0, 0, 50, 100, 150, 200]);
  });
});

describe('the coins of a stretch', () => {
  const worn = (...baseIds: Parameters<typeof common>[0][]): Inventory => carrying({ worn: baseIds.map((baseId) => ({ id: baseId, ...common(baseId) })) });
  /** What both wears of a fall cost to repair: 30 for the sword of 150, and nothing for the amulet. */
  const WISP_KIT = worn('sword', 'amulet');
  /** 1 for the cudgel of 2, rounded up, and 18 for the shield of 90. */
  const CROW_KIT = worn('cudgel', 'shield');
  const KITS: Partial<Record<MonsterKindId, Inventory>> = { 'petal-wisp': WISP_KIT, 'orchard-crow': CROW_KIT };

  it("are the pay of nightmares, quests, and bounties an hour, and each fall's repair by the kit of its fight, a run on average", () => {
    const [bounty] = dayBounties(0, [{ name: 'Orchards', kinds: [{ kind: 'orchard-crow', alive: 5 }], wayLevel: 0 }]);
    const turnedIn = withAcceptedBounty(withAccepted(NO_QUESTS, 'newcomer-errand'), bounty!).active;
    const fight = { kind: 'fight', land: 'Orchards', ranks: [{ rank: 'nightmare', share: 1 }], experience: 0 } as const;
    const stretch = coinStretch(
      [
        { kind: 'walk', land: undefined, seconds: 3000 },
        { ...fight, monsterKind: 'petal-wisp', seconds: 300, losses: 0.5 },
        { kind: 'carrier', land: undefined, seconds: 300, carrier: 'npc:Town/anyone', turnedIn, taken: [] },
        { ...fight, monsterKind: 'orchard-crow', seconds: 1800, losses: 1.5 },
        // An egg, which nobody has a kit against.
        { ...fight, monsterKind: 'brood-egg', seconds: 1800, losses: 0 },
      ],
      2,
      {
        role: 'fighter',
        kits: (kindId) => {
          const kit = KITS[kindId];
          if (kit === undefined) throw new Error(`no kit against a ${kindId}`);
          return kit;
        },
      },
    );

    // 8 for the wisp, 19 for the crow, 15 for the errand, and 95 for the bounty, in two hours over both runs.
    expect(stretch).toMatchObject({ hours: 1, coinsPerHour: 137 / 2, falls: 1, repairs: (0.5 * 30 + 1.5 * 19) / 2 });
    expect(stretch.salesPerHour).toBeGreaterThan(0);
  });
});
