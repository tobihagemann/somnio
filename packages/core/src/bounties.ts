import { BOUNTY_OBJECTIVES, LEVEL_CAP, SOMNIO_PROTOCOL_CONSTANTS, bountyId, bountyIdParts, decodeBountyMessage, requireObject } from '@somnio/protocol';
import type { BountyIdParts, BountyMessage, BountyObjective, Service } from '@somnio/protocol';
import { EDGE_TOLERANCE, rectDistance } from './geometry.ts';
import { hashString, seededSequence, seededShuffle } from './hash.ts';
import { isTier } from './items.ts';
import type { Tier } from './items.ts';
import { keeperOf } from './lands.ts';
import { conColorOf } from './levels.ts';
import { monsterKind } from './monsterKinds.ts';
import type { BossKindId, MonsterKindId, UnpaidKindId } from './monsterKinds.ts';
import { TROPHIES } from './quests.ts';
import type { QuestCarrier, QuestObjective, QuestReward, QuestTerms } from './quests.ts';
import { sectorRect, spawnRespawnSeconds } from './sector.ts';
import type { Sector } from './sector.ts';

/**
 * The bounties. Each UTC day sets one in every land. A land is a sector that keeps nightmares
 * alive, and its bounty asks a dreamer to drive off nightmares of one of its kinds there or to
 * gather the trophies they leave. Of those, the day chooses three for each dreamer, in lands that
 * suit the level they stand at then (`chosenBounties`). The bounty board offers a dreamer their
 * three, and a land's keeper its own land's when it is one of them. The server chooses them, since a
 * `sector` frame carries no spawns.
 * A dreamer's three are kept by what they were when chosen, so each is offered, finished, and paid
 * alike whatever the server or the spawns do meanwhile, until the board turns and it runs out.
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

/** How far above a dreamer's level the strongest nightmare of a land that suits them stands at the most, before the choice is widened (`suits`). */
const LEVELS_ABOVE_SUITED = 2;

/** The chance that a bounty pays an item besides its coins. */
const ITEM_CHANCE = 0.25;

/**
 * The kinds a bounty names: every kind but a boss, which its one spawn keeps a single one of, long
 * between returns, for every dreamer to share, and none that only a boss brings into its fight, which
 * counts for nothing. A boss's chamber is no land.
 */
export type BountyKindId = Exclude<MonsterKindId, BossKindId | UnpaidKindId>;

/**
 * The lines a bounty says what it asks in, by kind and objective: core catalog keys taking the count, whole
 * for each kind, since German declines the kind's name. None names the land, though a drive-off counts only
 * there, so a card, the tracker, a banner, and a shared quest's prompt each show the land beside it. Only the
 * line over the world that says a count leaves it out. A trophy counts wherever its kind left it.
 */
export const BOUNTY_KINDS: Record<BountyKindId, Record<BountyObjective, string>> = {
  ghost: { driveOff: 'Drive off %@ Ghosts.', collect: 'Gather %@ Ghostly Wisps from Ghosts.' },
  'petal-wisp': { driveOff: 'Drive off %@ Petal Wisps.', collect: 'Gather %@ Wisp Petals from Petal Wisps.' },
  'meadow-hare': { driveOff: 'Drive off %@ Meadow Hares.', collect: "Gather %@ Hare's Feet from Meadow Hares." },
  'field-bee': { driveOff: 'Drive off %@ Field Bees.', collect: 'Gather %@ Bee Stings from Field Bees.' },
  'bloom-mantis': { driveOff: 'Drive off %@ Bloom Mantises.', collect: 'Gather %@ Mantis Hooks from Bloom Mantises.' },
  'nettle-sprite': { driveOff: 'Drive off %@ Nettle Sprites.', collect: 'Gather %@ Nettle Barbs from Nettle Sprites.' },
  'blossom-stag': { driveOff: 'Drive off %@ Blossom Stags.', collect: 'Gather %@ Blossom Antler Tips from Blossom Stags.' },
  werewolf: { driveOff: 'Drive off %@ Werewolves.', collect: 'Gather %@ Werewolf Tufts from Werewolves.' },
  'hive-guard': { driveOff: 'Drive off %@ Hive Guards.', collect: 'Gather %@ Guard Mandibles from Hive Guards.' },
  'wax-golem': { driveOff: 'Drive off %@ Wax Golems.', collect: 'Gather %@ Wax Cores from Wax Golems.' },
  'comb-drone': { driveOff: 'Drive off %@ Comb Drones.', collect: 'Gather %@ Wax Plates from Comb Drones.' },
  'orchard-crow': { driveOff: 'Drive off %@ Orchard Crows.', collect: 'Gather %@ Crow Feathers from Orchard Crows.' },
  'melt-newt': { driveOff: 'Drive off %@ Melt Newts.', collect: 'Gather %@ Newt Crests from Melt Newts.' },
  'mud-toad': { driveOff: 'Drive off %@ Mud Toads.', collect: 'Gather %@ Wart Stones from Mud Toads.' },
  'bud-shaman': { driveOff: 'Drive off %@ Bud Shamans.', collect: "Gather %@ Shaman's Buds from Bud Shamans." },
  'lantern-moth': { driveOff: 'Drive off %@ Lantern Moths.', collect: 'Gather %@ Eyespot Scales from Lantern Moths.' },
  'troll-raider': { driveOff: 'Drive off %@ Troll Raiders.', collect: 'Gather %@ Troll Tusks from Troll Raiders.' },
  'thorn-warden': { driveOff: 'Drive off %@ Thorn Wardens.', collect: "Gather %@ Warden's Thorns from Thorn Wardens." },
  'moss-troll': { driveOff: 'Drive off %@ Moss Trolls.', collect: 'Gather %@ Moss Caps from Moss Trolls.' },
  'plume-warden': { driveOff: 'Drive off %@ Plume Wardens.', collect: 'Gather %@ Plumes from Plume Wardens.' },
  'bloom-thrall': { driveOff: 'Drive off %@ Bloom Thralls.', collect: "Gather %@ Thrall's Briars from Bloom Thralls." },
  'strangler-vine': { driveOff: 'Drive off %@ Strangler Vines.', collect: 'Gather %@ Vine Nectaries from Strangler Vines.' },
  'swarm-scout': { driveOff: 'Drive off %@ Swarm Scouts.', collect: "Gather %@ Scout's Wings from Swarm Scouts." },
  'briar-fox': { driveOff: 'Drive off %@ Briar Foxes.', collect: 'Gather %@ Briar Brushes from Briar Foxes.' },
  'dusk-chafer': { driveOff: 'Drive off %@ Dusk Chafers.', collect: 'Gather %@ Chafer Cases from Dusk Chafers.' },
  'scythe-cricket': { driveOff: 'Drive off %@ Scythe Crickets.', collect: 'Gather %@ Cricket Shanks from Scythe Crickets.' },
  'poppy-sleeper': { driveOff: 'Drive off %@ Poppy Sleepers.', collect: "Gather %@ Sleeper's Petals from Poppy Sleepers." },
  'grass-hyena': { driveOff: 'Drive off %@ Grass Hyenas.', collect: 'Gather %@ Hyena Teeth from Grass Hyenas.' },
  'dust-rhino': { driveOff: 'Drive off %@ Dust Rhinos.', collect: 'Gather %@ Dust Plates from Dust Rhinos.' },
  'chaff-rat': { driveOff: 'Drive off %@ Chaff Rats.', collect: 'Gather %@ Chaff Tails from Chaff Rats.' },
  'noon-witch': { driveOff: 'Drive off %@ Noon Witches.', collect: 'Gather %@ Broken Sickles from Noon Witches.' },
  'den-lioness': { driveOff: 'Drive off %@ Den Lionesses.', collect: 'Gather %@ Lioness Claws from Den Lionesses.' },
  'pride-guard': { driveOff: 'Drive off %@ Pride Guards.', collect: "Gather %@ Guard's Tufts from Pride Guards." },
  'horned-viper': { driveOff: 'Drive off %@ Horned Vipers.', collect: 'Gather %@ Viper Horns from Horned Vipers.' },
  'dust-devil': { driveOff: 'Drive off %@ Dust Devils.', collect: 'Gather %@ Caravan Rags from Dust Devils.' },
  'moon-scorpion': { driveOff: 'Drive off %@ Moon Scorpions.', collect: 'Gather %@ Moon Stings from Moon Scorpions.' },
  'reed-crocodile': { driveOff: 'Drive off %@ Reed Crocodiles.', collect: 'Gather %@ Crocodile Scutes from Reed Crocodiles.' },
  'waste-vulture': { driveOff: 'Drive off %@ Waste Vultures.', collect: 'Gather %@ Vulture Quills from Waste Vultures.' },
  mirage: { driveOff: 'Drive off %@ Mirages.', collect: 'Gather %@ Mirror Shards from Mirages.' },
  'salt-husk': { driveOff: 'Drive off %@ Salt Husks.', collect: 'Gather %@ Salt Crystals from Salt Husks.' },
  'sun-scarab': { driveOff: 'Drive off %@ Sun Scarabs.', collect: 'Gather %@ Sun Disks from Sun Scarabs.' },
  'bronze-sentinel': { driveOff: 'Drive off %@ Bronze Sentinels.', collect: 'Gather %@ Bronze Rays from Bronze Sentinels.' },
  'drowned-cantor': { driveOff: 'Drive off %@ Drowned Cantors.', collect: 'Gather %@ Wet Psalms from Drowned Cantors.' },
  wrecker: { driveOff: 'Drive off %@ Wreckers.', collect: "Gather %@ Wrecker's Hooks from Wreckers." },
  'reef-crab': { driveOff: 'Drive off %@ Reef Crabs.', collect: 'Gather %@ Crab Pincers from Reef Crabs.' },
  'drowned-deckhand': { driveOff: 'Drive off %@ Drowned Deckhands.', collect: 'Gather %@ Sodden Knots from Drowned Deckhands.' },
  'surf-stallion': { driveOff: 'Drive off %@ Surf Stallions.', collect: 'Gather %@ Surf Crests from Surf Stallions.' },
  wolf: { driveOff: 'Drive off %@ Wolves.', collect: "Gather %@ Wolf's Fangs from Wolves." },
  boar: { driveOff: 'Drive off %@ Boars.', collect: "Gather %@ Boar's Tusks from Boars." },
  bogey: { driveOff: 'Drive off %@ Bogeys.', collect: "Gather %@ Bogey's Knots from Bogeys." },
  'skeleton-minion': { driveOff: 'Drive off %@ Skeletons.', collect: 'Gather %@ Old Bones from Skeletons.' },
  'skeleton-warrior': { driveOff: 'Drive off %@ Skeleton Warriors.', collect: 'Gather %@ Cracked Skulls from Skeleton Warriors.' },
};

/**
 * The catalog key of the line a bounty for `count` of the kind says: `BOUNTY_KINDS`' own, or for one
 * a line in the singular, which takes no count. Its article goes by the first letter of the name it
 * stands before, so a name written with a vowel but not spoken with one, or the other way round, would
 * need a rule of its own.
 */
export function bountyLineKey(kind: BountyKindId, objective: BountyObjective, count: number): string {
  const line = BOUNTY_KINDS[kind][objective];
  if (count !== 1) return line;
  const asked = objective === 'driveOff' ? monsterKind(kind).name : TROPHIES[kind];
  const one = `${/^[AEIOU]/.test(asked) ? 'an' : 'a'} ${asked}`;
  return objective === 'driveOff' ? `Drive off ${one}.` : `Gather ${one}${line.slice(line.lastIndexOf(' from '))}`;
}

export function isBountyKindId(value: string): value is BountyKindId {
  return Object.hasOwn(BOUNTY_KINDS, value);
}

/** The title every bounty goes by: a core catalog key taking its land's place name. */
export const BOUNTY_LABEL_KEY = 'Bounty: %@';

/** The service of the bounty board, where a dreamer's bounties of the day are offered, and where each is turned in while its land has no keeper. */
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
  /** The level of the strongest nightmare kept on the way there from the bounty board, on the way where that is lowest; 0 when none is. */
  wayLevel: number;
}

/** Whether a spawn refills more slowly than its kind does, as a land's rare does. */
function isRareSpawn(spawn: Sector['monsterSpawns'][number]): boolean {
  return spawnRespawnSeconds(spawn) > monsterKind(spawn.kind).respawnSeconds;
}

/**
 * The level of the strongest nightmare on the way to each sector from the bounty board, by name, on
 * the way where that is lowest: past every sector between, through doors and over the sides outdoor
 * sectors share. A sector no way leads to is left out. In a world with no board, no way is hard.
 */
function wayLevels(sectors: readonly Sector[]): Map<string, number> {
  const boards = sectors.filter(({ fixtures }) => fixtures.some(({ service }) => service === BOUNTY_BOARD));
  if (boards.length === 0) return new Map(sectors.map(({ name }) => [name, 0]));
  const ways = new Map(boards.map(({ name }) => [name, 0]));
  const reached = [...boards];
  for (const sector of reached) {
    const past = Math.max(ways.get(sector.name)!, ...sector.monsterSpawns.map((spawn) => monsterKind(spawn.kind).level));
    for (const next of sectors) {
      if (!leadsInto(sector, next) || (ways.get(next.name) ?? Infinity) <= past) continue;
      ways.set(next.name, past);
      reached.push(next);
    }
  }
  return ways;
}

/** Whether a dreamer walks from one sector into the other: by a door, or over a side two outdoor sectors share. Sectors that meet at a corner alone lead past a third. */
function leadsInto(from: Sector, to: Sector): boolean {
  if (from.doors.some(({ target }) => target.sector === to.name)) return true;
  if (from === to || from.kind !== 'outdoor' || to.kind !== 'outdoor') return false;
  const [a, b] = [sectorRect(from), sectorRect(to)];
  const meetAlongX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EDGE_TOLERANCE;
  const meetAlongZ = Math.min(a.z + a.depth, b.z + b.depth) - Math.max(a.z, b.z) > EDGE_TOLERANCE;
  return rectDistance(a, b) <= EDGE_TOLERANCE && (meetAlongX || meetAlongZ);
}

/** The lands of the sectors a dreamer can walk to, in name order. */
export function bountyLands(sectors: readonly Sector[]): BountyLand[] {
  const ways = wayLevels(sectors);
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
      const wayLevel = ways.get(sector.name);
      return kinds.length === 0 || wayLevel === undefined ? [] : [{ name: sector.name, kinds, wayLevel }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * The bounties of a day: one in each land, in the lands' order. Each rolls one of its land's kinds,
 * an objective, and whether it pays an item, from the day and the land. A drive-off counts only in
 * its land, and a trophy wherever its kind left it. So a `collect` of a kind another land rolled that
 * day too becomes a `driveOff`, and no nightmare advances two bounties, a shared one included. Each
 * asks as many as the land keeps alive of the kind, at most `MOST_ASKED`, and one of a `rare` kind,
 * so one sweep of the land finishes it with no wait for a nightmare to come back. It pays the kind's
 * bounty in coins for each it asks, and by `ITEM_CHANCE` an item at the highest tier among the
 * land's kinds.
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
  return rolled.map((bounty) =>
    rolled.some((other) => other.land !== bounty.land && other.monsterKind === bounty.monsterKind) ? { ...bounty, objective: 'driveOff' } : bounty,
  );
}

/**
 * The bounties the day chooses for the dreamer beside those of it they have already (`had`):
 * `SOMNIO_PROTOCOL_CONSTANTS.maxBounties` with those, or as many as there are. Each lies in a land of its own
 * that suits the dreamer's level (`suits`), widened a level each way at a time until enough lands do, and names
 * a kind of its own while the lands allow it, each kind as likely as another. They follow from the day, the
 * lands, the dreamer, and `had` alone.
 */
export function chosenBounties(
  day: number,
  lands: readonly BountyLand[],
  dreamer: { id: string; level: number },
  had: readonly Pick<BountyIdParts, 'land' | 'monsterKind'>[],
): Bounty[] {
  const missing = Math.max(0, SOMNIO_PROTOCOL_CONSTANTS.maxBounties - had.length);
  const free = dayBounties(day, lands).filter(({ land }) => !had.some((other) => other.land === land));
  const suited = (widened: number): Bounty[] =>
    free.filter((bounty) =>
      suits(
        lands.find(({ name }) => name === bounty.land)!,
        bounty.monsterKind,
        dreamer.level,
        widened,
      ),
    );
  let widened = 0;
  while (suited(widened).length < missing && widened < LEVEL_CAP) widened += 1;
  const sequence = seededSequence(hashString(`${day}:${dreamer.id}`));
  const shuffled = seededShuffle(suited(widened), sequence);
  const ofNewKinds = shuffled.filter(
    ({ monsterKind: kind }, index) => !had.some((other) => other.monsterKind === kind) && shuffled.findIndex((other) => other.monsterKind === kind) === index,
  );
  return [...seededShuffle(ofNewKinds, sequence), ...shuffled.filter((bounty) => !ofNewKinds.includes(bounty))].slice(0, missing);
}

/**
 * Whether a land suits a dreamer of the level for a bounty of the kind: none of the kinds a bounty may name
 * there stands more than `LEVELS_ABOVE_SUITED` above them, and the kind still pays them experience, both
 * widened by `widened` levels. However wide, no nightmare on the way there may read red to them.
 */
function suits({ kinds, wayLevel }: BountyLand, kind: BountyKindId, level: number, widened: number): boolean {
  const strongest = Math.max(...kinds.map((kept) => monsterKind(kept.kind).level));
  return (
    strongest <= level + LEVELS_ABOVE_SUITED + widened &&
    conColorOf(monsterKind(kind).level + widened, level) !== 'gray' &&
    conColorOf(wayLevel, level) !== 'red'
  );
}

/**
 * What a bounty asks and pays as a quest: one objective, counted as a quest's are and read in the
 * singular when it asks for one, and coins and, when it pays one, an uncommon item.
 */
export function bountyQuest(bounty: Bounty): QuestTerms {
  const { land, monsterKind: kind, objective, count, reward } = bounty;
  const labelKey = bountyLineKey(kind, objective, count);
  const asked: QuestObjective =
    objective === 'driveOff' ? { kind: 'driveOff', count, monsterKind: kind, sector: land, labelKey } : { kind: 'collect', count, monsterKind: kind, labelKey };
  const paid: QuestReward = reward.gear === undefined ? { coins: reward.coins } : { coins: reward.coins, gear: reward.gear, gearRarity: 'uncommon' };
  return { labelKey: BOUNTY_LABEL_KEY, objectives: [asked], reward: paid };
}

/** The dreamer's `bounties` of the day the carrier offers them: any bounty board every one, and a land's keeper its own land's. */
export function bountiesOfferedAt(carrier: QuestCarrier, bounties: readonly Bounty[]): Bounty[] {
  return bounties.filter((bounty) => carrier.service === BOUNTY_BOARD || carrier.id === keeperOf(bounty.land));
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
 * The bounty a stored definition holds, read as the wire reads one, of the held bounty `questId`
 * where one is given. A sound definition of a kind this build no longer knows is `retired`. Anything
 * else is `undefined`, including a definition other than the one `questId` names and a tier this
 * build does not know.
 */
export function storedBounty(raw: unknown, questId?: BountyId): Bounty | 'retired' | undefined {
  let message: BountyMessage;
  try {
    message = decodeBountyMessage(requireObject(raw, 'definition'), 'definition');
  } catch {
    return undefined;
  }
  return questId === undefined || bountyId(message) === questId ? readBounty(message) : undefined;
}

/** Every field but the kind is judged first, so only a definition sound but for its kind is `retired`. */
function readBounty(message: BountyMessage): Bounty | 'retired' | undefined {
  const { day, land, monsterKind: kind, objective, count, reward } = message;
  const { gear } = reward;
  if (gear !== undefined && !isTier(gear)) return undefined;
  if (!isBountyKindId(kind)) return 'retired';
  return { day, land, monsterKind: kind, objective, count, reward: { coins: reward.coins, ...(gear === undefined ? {} : { gear }) } };
}
