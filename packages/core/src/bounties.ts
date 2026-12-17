import { BOUNTY_OBJECTIVES, bountyId, bountyIdParts, decodeBountyMessage, requireObject } from '@somnio/protocol';
import type { BountyMessage, BountyObjective, Service } from '@somnio/protocol';
import { hashString, seededSequence, seededShuffle } from './hash.ts';
import { isTier } from './items.ts';
import type { Tier } from './items.ts';
import { keeperOf } from './lands.ts';
import { monsterKind } from './monsterKinds.ts';
import type { BossKindId, MonsterKindId, SummonedKindId } from './monsterKinds.ts';
import type { QuestCarrier, QuestObjective, QuestReward, QuestTerms } from './quests.ts';
import { spawnRespawnSeconds } from './sector.ts';
import type { Sector } from './sector.ts';

/**
 * The bounties. Each UTC day sets one in every land. A land is a sector that keeps nightmares
 * alive, and its bounty asks a dreamer to drive off nightmares of one of its kinds there or to
 * gather the trophies they leave. They follow from the day and the spawns alone, so every dreamer
 * is offered the same, and the server generates them from its sectors, since a `sector` frame
 * carries no spawns. The bounty board posts three of them, in lands shuffled from the day, and a
 * land's keeper offers its own land's.
 * A bounty taken is held by what it was on its day, so it is finished and paid as it was offered
 * whatever the server or the spawns do meanwhile, until the board turns and it runs out.
 */

/** How long the board's day lasts: a UTC day, in milliseconds. */
export const BOARD_DAY_MS = 86_400_000;

/** The board's day at a moment, in epoch milliseconds: the UTC days since the epoch. */
export function boardDay(epochMs: number): number {
  return Math.floor(epochMs / BOARD_DAY_MS);
}

/** When the board turns after its day, in epoch milliseconds: 00:00 UTC of the next day. */
export function boardTurnsAt(day: number): number {
  return (day + 1) * BOARD_DAY_MS;
}

/** How many of the day's bounties the bounty board posts. */
const BOARD_SIZE = 3;

/** How many bounties a dreamer takes a day, held and turned in together, from the board and the keepers alike. */
export const DAILY_BOUNTY_LIMIT = 3;

/** The chance that a bounty pays an item besides its coins. */
const ITEM_CHANCE = 0.25;

/**
 * The kinds a bounty names: every kind but a boss, which its one spawn keeps a single one of, long
 * between returns, for every dreamer to share, and none that only a boss brings into its fight, which
 * counts for nothing. A boss's chamber is no land.
 */
export type BountyKindId = Exclude<MonsterKindId, BossKindId | SummonedKindId>;

/**
 * The lines a bounty says what it asks in, by kind and objective: core catalog keys taking the
 * count, whole for each kind, since German declines the kind's name. A drive-off counts only in the
 * bounty's land, which its title names; a trophy counts wherever its kind left it.
 */
export const BOUNTY_KINDS: Record<BountyKindId, Record<BountyObjective, string>> = {
  ghost: { driveOff: 'Drive off %@ Ghosts there.', collect: 'Gather %@ Ghostly Wisps from Ghosts.' },
  'petal-wisp': { driveOff: 'Drive off %@ Petal Wisps there.', collect: 'Gather %@ Wisp Petals from Petal Wisps.' },
  'meadow-hare': { driveOff: 'Drive off %@ Meadow Hares there.', collect: "Gather %@ Hare's Feet from Meadow Hares." },
  'field-bee': { driveOff: 'Drive off %@ Field Bees there.', collect: 'Gather %@ Bee Stings from Field Bees.' },
  'bloom-mantis': { driveOff: 'Drive off %@ Bloom Mantises there.', collect: 'Gather %@ Mantis Hooks from Bloom Mantises.' },
  'nettle-sprite': { driveOff: 'Drive off %@ Nettle Sprites there.', collect: 'Gather %@ Nettle Barbs from Nettle Sprites.' },
  'blossom-stag': { driveOff: 'Drive off %@ Blossom Stags there.', collect: 'Gather %@ Blossom Antler Tips from Blossom Stags.' },
  werewolf: { driveOff: 'Drive off %@ Werewolves there.', collect: 'Gather %@ Werewolf Tufts from Werewolves.' },
  'hive-guard': { driveOff: 'Drive off %@ Hive Guards there.', collect: 'Gather %@ Guard Mandibles from Hive Guards.' },
  'wax-golem': { driveOff: 'Drive off %@ Wax Golems there.', collect: 'Gather %@ Wax Cores from Wax Golems.' },
  'comb-drone': { driveOff: 'Drive off %@ Comb Drones there.', collect: 'Gather %@ Wax Plates from Comb Drones.' },
  'orchard-crow': { driveOff: 'Drive off %@ Orchard Crows there.', collect: 'Gather %@ Crow Feathers from Orchard Crows.' },
  'melt-newt': { driveOff: 'Drive off %@ Melt Newts there.', collect: 'Gather %@ Newt Crests from Melt Newts.' },
  'mud-toad': { driveOff: 'Drive off %@ Mud Toads there.', collect: 'Gather %@ Wart Stones from Mud Toads.' },
  'bud-shaman': { driveOff: 'Drive off %@ Bud Shamans there.', collect: "Gather %@ Shaman's Buds from Bud Shamans." },
  'lantern-moth': { driveOff: 'Drive off %@ Lantern Moths there.', collect: 'Gather %@ Eyespot Scales from Lantern Moths.' },
  'troll-raider': { driveOff: 'Drive off %@ Troll Raiders there.', collect: 'Gather %@ Troll Tusks from Troll Raiders.' },
  'thorn-warden': { driveOff: 'Drive off %@ Thorn Wardens there.', collect: "Gather %@ Warden's Thorns from Thorn Wardens." },
  'moss-troll': { driveOff: 'Drive off %@ Moss Trolls there.', collect: 'Gather %@ Moss Caps from Moss Trolls.' },
  'plume-warden': { driveOff: 'Drive off %@ Plume Wardens there.', collect: 'Gather %@ Plumes from Plume Wardens.' },
  'bloom-thrall': { driveOff: 'Drive off %@ Bloom Thralls there.', collect: "Gather %@ Thrall's Briars from Bloom Thralls." },
  'strangler-vine': { driveOff: 'Drive off %@ Strangler Vines there.', collect: 'Gather %@ Vine Nectaries from Strangler Vines.' },
  wolf: { driveOff: 'Drive off %@ Wolves there.', collect: "Gather %@ Wolf's Fangs from Wolves." },
  boar: { driveOff: 'Drive off %@ Boars there.', collect: "Gather %@ Boar's Tusks from Boars." },
  bogey: { driveOff: 'Drive off %@ Bogeys there.', collect: "Gather %@ Bogey's Knots from Bogeys." },
  'skeleton-minion': { driveOff: 'Drive off %@ Skeletons there.', collect: 'Gather %@ Old Bones from Skeletons.' },
  'skeleton-warrior': { driveOff: 'Drive off %@ Skeleton Warriors there.', collect: 'Gather %@ Cracked Skulls from Skeleton Warriors.' },
};

/** `BOUNTY_KINDS` in the singular, for a bounty that asks for one: core catalog keys taking no count. */
export const BOUNTY_KINDS_FOR_ONE: Record<BountyKindId, Record<BountyObjective, string>> = {
  ghost: { driveOff: 'Drive off a Ghost there.', collect: 'Gather a Ghostly Wisp from Ghosts.' },
  'petal-wisp': { driveOff: 'Drive off a Petal Wisp there.', collect: 'Gather a Wisp Petal from Petal Wisps.' },
  'meadow-hare': { driveOff: 'Drive off a Meadow Hare there.', collect: "Gather a Hare's Foot from Meadow Hares." },
  'field-bee': { driveOff: 'Drive off a Field Bee there.', collect: 'Gather a Bee Sting from Field Bees.' },
  'bloom-mantis': { driveOff: 'Drive off a Bloom Mantis there.', collect: 'Gather a Mantis Hook from Bloom Mantises.' },
  'nettle-sprite': { driveOff: 'Drive off a Nettle Sprite there.', collect: 'Gather a Nettle Barb from Nettle Sprites.' },
  'blossom-stag': { driveOff: 'Drive off a Blossom Stag there.', collect: 'Gather a Blossom Antler Tip from Blossom Stags.' },
  werewolf: { driveOff: 'Drive off a Werewolf there.', collect: 'Gather a Werewolf Tuft from Werewolves.' },
  'hive-guard': { driveOff: 'Drive off a Hive Guard there.', collect: 'Gather a Guard Mandible from Hive Guards.' },
  'wax-golem': { driveOff: 'Drive off a Wax Golem there.', collect: 'Gather a Wax Core from Wax Golems.' },
  'comb-drone': { driveOff: 'Drive off a Comb Drone there.', collect: 'Gather a Wax Plate from Comb Drones.' },
  'orchard-crow': { driveOff: 'Drive off an Orchard Crow there.', collect: 'Gather a Crow Feather from Orchard Crows.' },
  'melt-newt': { driveOff: 'Drive off a Melt Newt there.', collect: 'Gather a Newt Crest from Melt Newts.' },
  'mud-toad': { driveOff: 'Drive off a Mud Toad there.', collect: 'Gather a Wart Stone from Mud Toads.' },
  'bud-shaman': { driveOff: 'Drive off a Bud Shaman there.', collect: "Gather a Shaman's Bud from Bud Shamans." },
  'lantern-moth': { driveOff: 'Drive off a Lantern Moth there.', collect: 'Gather an Eyespot Scale from Lantern Moths.' },
  'troll-raider': { driveOff: 'Drive off a Troll Raider there.', collect: 'Gather a Troll Tusk from Troll Raiders.' },
  'thorn-warden': { driveOff: 'Drive off a Thorn Warden there.', collect: "Gather a Warden's Thorn from Thorn Wardens." },
  'moss-troll': { driveOff: 'Drive off a Moss Troll there.', collect: 'Gather a Moss Cap from Moss Trolls.' },
  'plume-warden': { driveOff: 'Drive off a Plume Warden there.', collect: 'Gather a Plume from Plume Wardens.' },
  'bloom-thrall': { driveOff: 'Drive off a Bloom Thrall there.', collect: "Gather a Thrall's Briar from Bloom Thralls." },
  'strangler-vine': { driveOff: 'Drive off a Strangler Vine there.', collect: 'Gather a Vine Nectary from Strangler Vines.' },
  wolf: { driveOff: 'Drive off a Wolf there.', collect: "Gather a Wolf's Fang from Wolves." },
  boar: { driveOff: 'Drive off a Boar there.', collect: "Gather a Boar's Tusk from Boars." },
  bogey: { driveOff: 'Drive off a Bogey there.', collect: "Gather a Bogey's Knot from Bogeys." },
  'skeleton-minion': { driveOff: 'Drive off a Skeleton there.', collect: 'Gather an Old Bone from Skeletons.' },
  'skeleton-warrior': { driveOff: 'Drive off a Skeleton Warrior there.', collect: 'Gather a Cracked Skull from Skeleton Warriors.' },
};

export function isBountyKindId(value: string): value is BountyKindId {
  return Object.hasOwn(BOUNTY_KINDS, value);
}

/** The title every bounty goes by: a core catalog key taking its land's place name. */
export const BOUNTY_LABEL_KEY = 'Bounty: %@';

/** The service of the bounty board, where the bounties it posts are offered, and every bounty is turned in while its land has no keeper. */
export const BOUNTY_BOARD = 'bountyBoard' satisfies Service;

/** The most nightmares a bounty asks to drive off or trophies it asks to gather. */
const MOST_ASKED = 10;

export interface Bounty {
  day: number;
  land: string;
  monsterKind: BountyKindId;
  objective: BountyObjective;
  count: number;
  /** Its coins, and the tier of the uncommon item it pays besides when its roll granted one. */
  reward: { coins: number; gear?: Tier };
}

/** A bounty's quest id, which names its day and what it asks, so it never turns into another bounty. */
export type BountyId = `bounty:${string}`;

export function bountyIdOf(bounty: Bounty): BountyId {
  return bountyId(bounty) as BountyId;
}

/**
 * The bounty of the id among the day's `bounties` that is offered anywhere: posted on the board, or
 * offered by its land's keeper. One the board did not post, in a land with no keeper, is offered nowhere.
 */
export function offeredBounty(bounties: readonly Bounty[], questId: string): Bounty | undefined {
  return offeredBounties(bounties).find((offered) => bountyIdOf(offered) === questId);
}

/** The day's `bounties` offered anywhere: those the board posts, and those whose land has a keeper. */
function offeredBounties(bounties: readonly Bounty[]): Bounty[] {
  const posted = boardBounties(bounties);
  return bounties.filter((bounty) => posted.includes(bounty) || keeperOf(bounty.land) !== undefined);
}

export function isBountyId(value: string): value is BountyId {
  return bountyIdParts(value) !== undefined;
}

export function bountyDay(id: BountyId): number {
  return bountyIdParts(id)!.day;
}

/**
 * A land bounties are set in: a sector holding monster spawns, at every hour, of a kind a bounty
 * names, with how many of each it keeps alive, in kind order. A night pack is left out, since a
 * dreamer could not drive it off by day. A rare's spawn, one that comes back more slowly than its
 * kind (`isRareSpawn`), counts only for a kind no other spawn of the land keeps, which is then
 * `rare`, so a bounty never waits on a rare coming back more than once.
 */
export interface BountyLand {
  name: string;
  kinds: { kind: BountyKindId; alive: number; rare?: true }[];
}

/** Whether a spawn refills more slowly than its kind does, as a land's rare does. */
function isRareSpawn(spawn: Sector['monsterSpawns'][number]): boolean {
  return spawnRespawnSeconds(spawn) > monsterKind(spawn.kind).respawnSeconds;
}

/** The lands of the sectors, in name order. */
export function bountyLands(sectors: readonly Pick<Sector, 'name' | 'monsterSpawns'>[]): BountyLand[] {
  return sectors
    .flatMap((sector) => {
      const ordinary = new Map<BountyKindId, number>();
      const rare = new Map<BountyKindId, number>();
      for (const spawn of sector.monsterSpawns) {
        if (!isBountyKindId(spawn.kind) || spawn.hours !== undefined) continue;
        const counts = isRareSpawn(spawn) ? rare : ordinary;
        counts.set(spawn.kind, (counts.get(spawn.kind) ?? 0) + spawn.maxAlive);
      }
      const rareOnly = [...rare].filter(([kind]) => !ordinary.has(kind)).map(([kind, count]) => ({ kind, alive: count, rare: true as const }));
      const kinds = [...[...ordinary].map(([kind, count]) => ({ kind, alive: count })), ...rareOnly].sort((a, b) => (a.kind < b.kind ? -1 : 1));
      return kinds.length === 0 ? [] : [{ name: sector.name, kinds }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * The bounties of a day: one in each land, in the lands' order. Each rolls one of its land's kinds,
 * an objective, and whether it pays an item, from the day and the land. A drive-off counts only in
 * its land, and a trophy wherever its kind left it. So a `collect` of a kind another offered bounty
 * of the day rolled too becomes a `driveOff`, and no nightmare advances two that a dreamer can take.
 * The board picks its three from the day alone, whatever they ask, so which are offered is settled
 * before any `collect` becomes a `driveOff`. Each asks as many as the land keeps alive of the kind,
 * at most `MOST_ASKED`, and one of a `rare` kind, so one sweep of the land finishes it with no wait
 * for a nightmare to come back. It pays the kind's bounty in coins for each it asks, and by
 * `ITEM_CHANCE` an item at the highest tier among the land's kinds.
 */
export function dayBounties(day: number, lands: readonly BountyLand[]): Bounty[] {
  const rolled = lands.map((land): Bounty => {
    const roll = seededSequence(hashString(`${day}:${land.name}`));
    const { kind, alive, rare } = land.kinds[Math.floor(roll() * land.kinds.length)]!;
    const objective = BOUNTY_OBJECTIVES[Math.floor(roll() * BOUNTY_OBJECTIVES.length)]!;
    const paysItem = roll() < ITEM_CHANCE;
    const count = rare ? 1 : Math.min(alive, MOST_ASKED);
    const gear = Math.max(...land.kinds.map((candidate) => monsterKind(candidate.kind).tier)) as Tier;
    return { day, land: land.name, monsterKind: kind, objective, count, reward: { coins: count * monsterKind(kind).bounty, ...(paysItem ? { gear } : {}) } };
  });
  const offered = offeredBounties(rolled);
  return rolled.map((bounty) =>
    offered.some((other) => other.land !== bounty.land && other.monsterKind === bounty.monsterKind) ? { ...bounty, objective: 'driveOff' } : bounty,
  );
}

/**
 * What a bounty asks and pays as a quest: one objective, counted as a quest's are and read in the
 * singular when it asks for one, and coins and, when it pays one, an uncommon item.
 */
export function bountyQuest(bounty: Bounty): QuestTerms {
  const { land, monsterKind: kind, objective, count, reward } = bounty;
  const labelKey = (count === 1 ? BOUNTY_KINDS_FOR_ONE : BOUNTY_KINDS)[kind][objective];
  const asked: QuestObjective =
    objective === 'driveOff' ? { kind: 'driveOff', count, monsterKind: kind, sector: land, labelKey } : { kind: 'collect', count, monsterKind: kind, labelKey };
  const paid: QuestReward = reward.gear === undefined ? { coins: reward.coins } : { coins: reward.coins, gear: reward.gear, gearRarity: 'uncommon' };
  return { labelKey: BOUNTY_LABEL_KEY, objectives: [asked], reward: paid };
}

/**
 * The day's bounties the bounty board posts: `BOARD_SIZE` of them, in lands shuffled from the day
 * alone, or every one when there are fewer. `bounties` are the day's, in any order.
 */
export function boardBounties(bounties: readonly Bounty[]): Bounty[] {
  const day = bounties[0]?.day;
  if (day === undefined) return [];
  const byLand = [...bounties].sort((a, b) => (a.land < b.land ? -1 : 1));
  return seededShuffle(byLand, seededSequence(hashString(`board:${day}`))).slice(0, BOARD_SIZE);
}

/** The day's bounties the carrier offers: any bounty board those it posts (`boardBounties`), and a land's keeper its own land's. */
export function bountiesOfferedAt(carrier: QuestCarrier, bounties: readonly Bounty[]): Bounty[] {
  const posted = carrier.service === BOUNTY_BOARD ? boardBounties(bounties) : [];
  return bounties.filter((bounty) => posted.includes(bounty) || carrier.id === keeperOf(bounty.land));
}

/** The keeper, by carrier id, a bounty is turned in to, or `undefined` while its land has none and the bounty board takes it in. */
export function bountyKeeper(bounty: Bounty): string | undefined {
  return keeperOf(bounty.land);
}

/** Whether the carrier takes the bounty in: its land's keeper alone, or any bounty board while the land has none. */
export function bountyTurnedInAt(bounty: Bounty, carrier: QuestCarrier): boolean {
  const keeper = bountyKeeper(bounty);
  return keeper === undefined ? carrier.service === BOUNTY_BOARD : carrier.id === keeper;
}

/** The bounty a frame or a stored row says, or `undefined` for one of a kind or a tier this build does not know. */
export function bountyOf(message: BountyMessage): Bounty | undefined {
  const bounty = readBounty(message);
  return bounty === 'retired' ? undefined : bounty;
}

/**
 * The bounty a stored definition of the held bounty `questId` holds, read as the wire reads one.
 * A sound definition of a kind this build no longer knows is `retired`. Anything else is
 * `undefined`, including a definition other than the one `questId` names and a tier this build
 * does not know.
 */
export function storedBounty(raw: unknown, questId: BountyId): Bounty | 'retired' | undefined {
  let message: BountyMessage;
  try {
    message = decodeBountyMessage(requireObject(raw, 'definition'), 'definition');
  } catch {
    return undefined;
  }
  return bountyId(message) === questId ? readBounty(message) : undefined;
}

/** Every field but the kind is judged first, so only a definition sound but for its kind is `retired`. */
function readBounty(message: BountyMessage): Bounty | 'retired' | undefined {
  const { day, land, monsterKind: kind, objective, count, reward } = message;
  const { gear } = reward;
  if (gear !== undefined && !isTier(gear)) return undefined;
  if (!isBountyKindId(kind)) return 'retired';
  return { day, land, monsterKind: kind, objective, count, reward: { coins: reward.coins, ...(gear === undefined ? {} : { gear }) } };
}
