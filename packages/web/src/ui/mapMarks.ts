import {
  OUTDOOR_SPACE_ID,
  bountyIdOf,
  bountyQuest,
  bundledModelRegistry,
  carrierMark,
  drivesOff,
  heldQuest,
  isCircleSeen,
  isSeen,
  isSummonedKindId,
  monsterKindIdNamed,
  nightmareLabelKey,
  npcEntityId,
  objectiveLines,
  objectiveOpen,
  placedFixtures,
  placedThings,
  quest,
  questComplete,
  rectCenter,
  resolveDoor,
  sectorAt,
  sectorPointInSpace,
  spaceIdOf,
  spawnArea,
  thingStanding,
  trialRole,
} from '@somnio/core';
import type {
  ActiveQuest,
  CarrierMark,
  MonsterKindId,
  NamedEliteId,
  ObjectiveLine,
  People,
  PlacedThing,
  Point,
  QuestCarrier,
  QuestLog,
  QuestMarker,
  QuestObjective,
  QuestOrBountyId,
  Sector,
  SeenGround,
} from '@somnio/core';
import type { LootMessage, Role, SensedBearingMessage } from '@somnio/protocol';
import { currentLocale, lootName, t } from '@/i18n';
import { committedNPCNames, committedSectors } from '@/splash/sectors';
import { placeName } from './placeNames';
import { objectiveCount, questAsks, questTitle, returnLine } from './questText';
import { drivenOff } from '@/client/clientWorld';
import type { ClientEntity } from '@/client/clientWorld';

/**
 * What the small map and the big map mark. Every mark names its space, since every room lies at (0, 0)
 * of its own, and a map draws the marks of the space it shows alone. On ground outdoors the dreamer has
 * not seen, only the dreamers and the hunters in view, their own drops, and the fallen a Mystic senses are marked. The
 * room the player stands in counts as seen whole, and no other room is marked at all, only the door
 * outdoors it is reached by. A trial's places are never marked, since finding them is the trial.
 *
 * `standingMarks` and `questMarks` change only with what they take, and `dotsOf` with every step.
 */

/** What a mark says under a mouse or a tap: a name, or a quest's title over its lines, each further quest's title a caption over its own. */
export interface MarkTip {
  title: string;
  lines: readonly (string | { text: string; caption: true })[];
}

interface MapMark {
  /** The space `at` lies in: `OUTDOOR_SPACE_ID`, or a room's name. */
  space: string;
  at: Point;
  says: MarkTip;
  /** The quests and bounties the mark is there for. */
  quests: readonly QuestOrBountyId[];
}

/** Someone or something at a point. A `hunter` is a nightmare after the player, and a `nightmare` any other a quest asks for. */
export interface MapDot extends MapMark {
  look: 'door' | 'person' | 'drop' | 'dreamer' | 'fallen' | 'nightmare' | 'hunter';
}

/** The quest markers a map shows, which leave out that of a quest under way. */
export type PinMarker = Exclude<QuestMarker, 'inProgress'>;

/** A quest marker at its carrier, or at the door outdoors the carrier's room is reached by. */
export interface MapPin extends MapMark {
  marker: PinMarker;
}

/** A circle round where a quest held leads. Part of it may lie on ground not seen, where it is neither drawn nor says anything. */
export interface MapArea extends MapMark {
  /** In meters. */
  radius: number;
}

/** The door outdoors a room is reached by: the outdoor sector it stands in, its id there, and its opening. */
export interface OutdoorDoor {
  sector: string;
  doorId: string;
  at: Point;
}

/** The player's space and the ground they have explored. */
export interface MapGround {
  spaceId: string;
  seen: SeenGround;
}

export interface MapQuestReader {
  quests: QuestLog;
  role: Role | undefined;
  people: People | undefined;
}

/** What stands still in the player's space: its doors, and its people by entity id. */
export interface StandingMarks {
  doors: readonly MapDot[];
  people: ReadonlyMap<string, MapDot>;
}

/** An objective that counts now (`objectiveOpen`) and asks for nightmares, and the quest it is of. */
interface AskedNightmares {
  questId: QuestOrBountyId;
  objective: QuestObjective;
}

export interface QuestMarks {
  pins: readonly MapPin[];
  areas: readonly MapArea[];
  /** What the quests held still ask of nightmares, which `dotsOf` picks those in view by. */
  asked: readonly AskedNightmares[];
}

/** What moves in the player's space. */
export interface MapBodies {
  entities: ReadonlyMap<string, Pick<ClientEntity, 'id' | 'kind' | 'name' | 'position' | 'condition' | 'trait' | 'named'>>;
  sensed: readonly SensedBearingMessage[];
  loot: ReadonlyMap<string, LootMessage>;
  hunters: ReadonlySet<string>;
}

/** How large the area round a carrier, a thing, or a door is. */
const SPOT_RADIUS_METERS = 1.5;
/** How far the area round a spawn reaches past the spawn's longer side. */
const SPAWN_MARGIN_METERS = 0.8;

/** The markers a pin can show, in `markerFor`'s order. Carriers that share a door share one pin, which shows the first of theirs. */
const PIN_MARKERS: readonly PinMarker[] = ['turnIn', 'bountyTurnIn', 'offer', 'bountyOffer'];

interface PlacedCarrier extends QuestCarrier {
  sector: Sector;
  position: Point;
}

/** What the committed world holds that the maps mark, found once. */
interface MarkedWorld {
  sectors: ReadonlyMap<string, Sector>;
  outdoors: { id: string; sectors: Sector[] };
  doors: readonly { sector: Sector; doorId: string; target: Sector['doors'][number]['target']; at: Point }[];
  npcs: readonly (PlacedCarrier & { name: string })[];
  carriers: readonly PlacedCarrier[];
  things: ReadonlyMap<string, readonly PlacedThing[]>;
}

let marked: MarkedWorld | undefined;

/** Finds what the maps mark in the committed world ahead of the first map, since it takes longer than a frame has. */
export function prepareMapMarks(): void {
  markedWorld();
}

function markedWorld(): MarkedWorld {
  marked ??= readWorld();
  return marked;
}

function readWorld(): MarkedWorld {
  const all = committedSectors();
  const registry = bundledModelRegistry();
  const npcs = all.flatMap((sector) =>
    sector.npcs.map((npc) => ({
      id: npcEntityId(sector.name, npc.id),
      service: npc.service,
      sector,
      position: sectorPointInSpace(sector, npc),
      name: npc.name,
    })),
  );
  const fixtures = all.flatMap((sector) => placedFixtures(sector).map(({ id, fixture, position }) => ({ id, service: fixture.service, sector, position })));
  return {
    sectors: new Map(all.map((sector) => [sector.name, sector])),
    outdoors: { id: OUTDOOR_SPACE_ID, sectors: all.filter(({ kind }) => kind === 'outdoor') },
    doors: all.flatMap((sector) =>
      sector.doors.flatMap((door) => {
        const at = resolveDoor(sector, door, registry)?.doorway;
        return at === undefined ? [] : [{ sector, doorId: door.id, target: door.target, at }];
      }),
    ),
    npcs,
    carriers: [...npcs, ...fixtures],
    things: new Map(all.map((sector) => [sector.name, placedThings(sector, registry)])),
  };
}

const outdoorDoors = new Map<string, OutdoorDoor | undefined>();

/**
 * The door outdoors a room is reached by, through as few rooms as there are between, or `undefined`
 * for a space no committed door leads out of, as for the space outdoors itself.
 */
export function outdoorDoorOf(spaceId: string): OutdoorDoor | undefined {
  if (!outdoorDoors.has(spaceId)) outdoorDoors.set(spaceId, findOutdoorDoor(spaceId));
  return outdoorDoors.get(spaceId);
}

function findOutdoorDoor(spaceId: string): OutdoorDoor | undefined {
  if (spaceId === OUTDOOR_SPACE_ID) return undefined;
  const { doors } = markedWorld();
  const reached = new Set([spaceId]);
  for (const room of reached) {
    const targets = doors.filter(({ sector }) => spaceIdOf(sector) === room).map(({ target }) => target);
    for (const target of targets) {
      const door = doors.find(({ sector, doorId }) => sector.name === target.sector && doorId === target.door);
      if (door?.sector.kind === 'outdoor') return { sector: door.sector.name, doorId: door.doorId, at: door.at };
    }
    for (const { sector } of targets) reached.add(sector);
  }
  return undefined;
}

/** The doors and the people of the player's space on the ground they have seen. They stand where the committed world puts them, whether in view or not. */
export function standingMarks(ground: MapGround): StandingMarks {
  const { doors, npcs } = markedWorld();
  const shown = (sector: Sector, at: Point): boolean => spaceIdOf(sector) === ground.spaceId && seenIn(ground, sector, at);
  return {
    doors: doors
      .filter(({ sector, at }) => shown(sector, at))
      .map(({ at, target }) => ({ space: ground.spaceId, at, look: 'door', says: named(placeName(target.sector)), quests: [] })),
    people: new Map(
      npcs.filter(({ sector, position }) => shown(sector, position)).map(({ id, name, position }) => [id, person(ground.spaceId, name, position)]),
    ),
  };
}

/** Where the quests lead: the carriers with something for the player, the areas of what the quests held still ask for, and the nightmares they ask for. */
export function questMarks(ground: MapGround, reader: MapQuestReader): QuestMarks {
  const areas = new Map<string, Gathered<Spot>>();
  const asked: AskedNightmares[] = [];
  for (const held of reader.quests.active) {
    const said = heldQuest(held);
    const title = questTitle(said, held.definition);
    const lines = objectiveLines(said, held.progress);
    said.objectives.forEach((objective, index) => {
      if (!objectiveOpen(held, index)) return;
      if (asksForNightmares(objective)) asked.push({ questId: held.questId, objective });
      const line = countedLine(lines.find(({ objectives }) => objectives.includes(objective))!);
      for (const { sector, at, radius } of placesOf(objective, held)) {
        for (const spot of spotsOf(ground, sector, at, radius)) gather(areas, spot, { questId: held.questId, title, lines: [line] });
      }
    });
  }
  return { pins: pinsOf(ground, reader), areas: [...areas.values()].map(({ spot, said }) => ({ ...spot, ...saidBy(said) })), asked };
}

/** Every dot in the player's space, those to draw over the others last. */
export function dotsOf(ground: MapGround, standing: StandingMarks, { asked }: Pick<QuestMarks, 'asked'>, bodies: MapBodies): MapDot[] {
  const space = ground.spaceId;
  const people: MapDot[] = [];
  const dreamers: MapDot[] = [];
  const nightmares: MapDot[] = [];
  const hunters: MapDot[] = [];
  for (const [id, dot] of standing.people) if (!bodies.entities.has(id)) people.push(dot);
  for (const entity of bodies.entities.values()) {
    const { id, kind, name, position: at } = entity;
    if (kind === 'npc') {
      if (seenSectorAt(ground, at) !== undefined) people.push(person(space, name, at));
    } else if (kind === 'peer' && entity.condition !== 'fallen') dreamers.push({ space, at, look: 'dreamer', says: named(name), quests: [] });
    else if (kind === 'monster' && !drivenOff(entity)) {
      const quests = asked.length === 0 ? [] : questsAskingFor(asked, ground, entity);
      const hunts = bodies.hunters.has(id);
      if (!hunts && quests.length === 0) continue;
      const title = t(nightmareLabelKey(name, entity.trait, entity.named));
      if (hunts) hunters.push({ space, at, look: 'hunter', says: { title, lines: [t('It is after you.')] }, quests });
      else nightmares.push({ space, at, look: 'nightmare', says: named(title), quests });
    }
  }
  const drops = [...bodies.loot.values()]
    .filter(({ shared }) => shared !== true)
    .map(({ x, z, contents }): MapDot => ({ space, at: { x, z }, look: 'drop', says: named(lootName(contents, t, currentLocale())), quests: [] }));
  const fallen = bodies.sensed.map(({ name, x, z }): MapDot => ({ space, at: { x, z }, look: 'fallen', says: named(name), quests: [] }));
  return [...standing.doors, ...people, ...drops, ...nightmares, ...dreamers, ...fallen, ...hunters];
}

function named(title: string): MarkTip {
  return { title, lines: [] };
}

function person(space: string, name: string, at: Point): MapDot {
  return { space, at, look: 'person', says: named(name), quests: [] };
}

/** Whether a point of the sector, in its space's coordinates, is seen: in the player's room always, and in any other room never. */
function seenIn({ spaceId, seen }: MapGround, sector: Sector, at: Point): boolean {
  return sector.name === spaceId || isSeen(seen, sector, at);
}

/** A circle to mark in a space, a point where its radius is 0. */
interface Spot {
  space: string;
  at: Point;
  radius: number;
}

/**
 * Where something in a sector is marked: outdoors where it is, once the ground there is seen. In a
 * room, it is where it is while the player is in the room, and outdoors at the room's door, once that is seen.
 */
function spotsOf(ground: MapGround, sector: Sector, at: Point, radius: number): Spot[] {
  if (sector.kind === 'outdoor') {
    const shown = isSeen(ground.seen, sector, at) || (radius > 0 && isCircleSeen(ground.seen, sector, at, radius));
    return shown ? [{ space: OUTDOOR_SPACE_ID, at, radius }] : [];
  }
  const inside = sector.name === ground.spaceId ? [{ space: sector.name, at, radius }] : [];
  const door = outdoorDoorOf(sector.name);
  if (door === undefined || !isSeen(ground.seen, markedWorld().sectors.get(door.sector)!, door.at)) return inside;
  return [...inside, { space: OUTDOOR_SPACE_ID, at: door.at, radius: radius === 0 ? 0 : SPOT_RADIUS_METERS }];
}

/** A quest as a mark's tip says it. */
interface SaidQuest {
  questId: QuestOrBountyId;
  title: string;
  lines: string[];
}

/** A mark at a spot, with every quest that has one there. */
interface Gathered<S extends Spot> {
  spot: S;
  said: SaidQuest[];
}

/** Adds a quest to the mark at the spot, so quests that share a spot share the first one's mark, and a quest says each line there once. */
function gather<S extends Spot>(marks: Map<string, Gathered<S>>, spot: S, { questId, title, lines }: SaidQuest): void {
  const key = [spot.space, spot.at.x, spot.at.z, spot.radius].join();
  const mark = marks.get(key) ?? { spot, said: [] };
  marks.set(key, mark);
  const known = mark.said.find((other) => other.questId === questId);
  if (known === undefined) mark.said.push({ questId, title, lines });
  else known.lines = [...new Set([...known.lines, ...lines])];
}

function saidBy(said: readonly SaidQuest[]): Pick<MapMark, 'says' | 'quests'> {
  return { says: saidTogether(said), quests: said.map(({ questId }) => questId) };
}

/** What several things under one pointer say: the first in full, then each other's name over its lines. */
export function saidTogether([first, ...others]: readonly MarkTip[]): MarkTip {
  const further = others.flatMap(({ title, lines }) => (lines.length === 0 ? [title] : [{ text: title, caption: true as const }, ...lines]));
  return { title: first!.title, lines: [...first!.lines, ...further] };
}

/** A line of a quest held and how far it has come, as the tracker says them: "Visit Mercus in his shop: 0/1". */
function countedLine(line: ObjectiveLine): string {
  const { text, count } = objectiveCount(line);
  return t('%1$@: %2$@', text, count);
}

/** A circle of a sector, in its space's coordinates. */
interface QuestPlace {
  sector: Sector;
  at: Point;
  radius: number;
}

/** Where an unmet objective of the quest held leads. It is nowhere for a trial's places, for health to mend, and for a drive-off nearly any nightmare counts toward. */
function placesOf(objective: QuestObjective, held: ActiveQuest): QuestPlace[] {
  const { sectors, carriers, things } = markedWorld();
  switch (objective.kind) {
    case 'driveOff':
      if (objective.monsterKind === undefined && objective.sector === undefined && objective.named === undefined) return [];
      return spawnPlaces((sector, kind, elite) => drivesOff(objective, kind, sector.name, elite));
    case 'collect':
      return spawnPlaces((_sector, kind) => kind === objective.monsterKind);
    case 'visit':
      return carriers.filter(({ id }) => id === objective.carrier).map(({ sector, position }) => ({ sector, at: position, radius: SPOT_RADIUS_METERS }));
    case 'reach':
    case 'stay':
    case 'lead': {
      const sector = sectors.get(objective.sector);
      const { place } = objective;
      if (sector === undefined || place === undefined || trialRole(held.questId) !== undefined) return [];
      return [{ sector, at: sectorPointInSpace(sector, place), radius: place.radius }];
    }
    case 'handle': {
      const sector = sectors.get(objective.sector);
      if (sector === undefined) return [];
      // Judged by this quest alone, since a thing it has done may still be open to another.
      const log = { active: [held], done: [], bounties: [] };
      return things
        .get(sector.name)!
        .filter(({ thing }) => thing.group === objective.things && thingStanding(log, sector.name, thing) === 'open')
        .map(({ position }) => ({ sector, at: position, radius: SPOT_RADIUS_METERS }));
    }
    case 'mend':
      return [];
  }
}

function spawnPlaces(counts: (sector: Sector, kind: MonsterKindId, elite: NamedEliteId | undefined) => boolean): QuestPlace[] {
  return [...markedWorld().sectors.values()].flatMap((sector) =>
    sector.monsterSpawns
      .filter((spawn) => counts(sector, spawn.kind, spawn.named))
      .map((spawn) => {
        const area = spawnArea(sector, spawn);
        return { sector, at: rectCenter(area), radius: Math.max(area.width, area.depth) / 2 + SPAWN_MARGIN_METERS };
      }),
  );
}

function pinsOf(ground: MapGround, reader: MapQuestReader): MapPin[] {
  const marking = markedWorld().carriers.flatMap((carrier) => {
    const spots = spotsOf(ground, carrier.sector, carrier.position, 0);
    const mark = spots.length === 0 ? undefined : carrierMark(carrier, reader.quests, reader);
    return mark === undefined || mark.marker === 'inProgress' ? [] : [{ marker: mark.marker, said: saidQuests(mark, carrier.id), spots }];
  });
  marking.sort((a, b) => PIN_MARKERS.indexOf(a.marker) - PIN_MARKERS.indexOf(b.marker));
  const pins = new Map<string, Gathered<Spot & { marker: PinMarker }>>();
  for (const { marker, said, spots } of marking) for (const each of said) for (const spot of spots) gather(pins, { ...spot, marker }, each);
  return [...pins.values()].map(({ spot: { space, at, marker }, said }) => ({ space, at, marker, ...saidBy(said) }));
}

/** The quests a carrier shows its marker for, as the mark's tip says them. */
function saidQuests(mark: CarrierMark, carrierId: string): SaidQuest[] {
  switch (mark.marker) {
    case 'offer':
      return mark.offers.map((questId) => ({ questId, title: questTitle(quest(questId)), lines: [t('%@ has a quest for you.', carrierName(carrierId))] }));
    case 'bountyOffer':
      return mark.bounties.map((bounty) => ({
        questId: bountyIdOf(bounty),
        title: questTitle(bountyQuest(bounty), bounty),
        lines: [questAsks(bountyQuest(bounty))],
      }));
    case 'turnIn':
    case 'bountyTurnIn':
    case 'inProgress':
      return mark.held.map((held) => ({ questId: held.questId, title: questTitle(heldQuest(held), held.definition), lines: heldLines(held) }));
  }
}

/** What a quest held says as the tracker does: the lines that count now, or once done where to turn it in. */
function heldLines(held: ActiveQuest): string[] {
  if (questComplete(held)) return [returnLine(held, carrierName)];
  return objectiveLines(heldQuest(held), held.progress)
    .filter(({ open }) => open)
    .map(countedLine);
}

function carrierName(carrierId: string): string {
  return committedNPCNames().get(carrierId) ?? carrierId;
}

function asksForNightmares({ kind }: QuestObjective): boolean {
  return kind === 'driveOff' || kind === 'collect' || kind === 'lead';
}

/** The sector of a space a point lies in, `undefined` off its sectors and on ground the dreamer has not seen. A room is seen whole. */
export function seenSectorAt(ground: MapGround, at: Point): Sector | undefined {
  const sector = sectorAt(spaceOf(ground.spaceId), at);
  return sector !== undefined && seenIn(ground, sector, at) ? sector : undefined;
}

/** The committed sectors that make up a space: every land outdoors, or the one room, none for a room this build does not know. */
export function spaceOf(spaceId: string): { id: string; sectors: Sector[] } {
  const { sectors, outdoors } = markedWorld();
  if (spaceId === OUTDOOR_SPACE_ID) return outdoors;
  const room = sectors.get(spaceId);
  return { id: spaceId, sectors: room === undefined || room.kind === 'outdoor' ? [] : [room] };
}

/** The quests that ask for a nightmare standing on seen ground. A boss's summon counts for none. */
function questsAskingFor(
  asked: readonly AskedNightmares[],
  ground: MapGround,
  { name, position, named: elite }: Pick<ClientEntity, 'name' | 'position' | 'named'>,
): QuestOrBountyId[] {
  const kind = monsterKindIdNamed(name);
  if (kind === undefined || isSummonedKindId(kind)) return [];
  const sector = seenSectorAt(ground, position);
  if (sector === undefined) return [];
  const counts = (objective: QuestObjective): boolean =>
    objective.kind === 'collect' || objective.kind === 'lead' ? objective.monsterKind === kind : drivesOff(objective, kind, sector.name, elite);
  return [...new Set(asked.filter(({ objective }) => counts(objective)).map(({ questId }) => questId))];
}
