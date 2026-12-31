import { renderChatLine } from '@/i18n';
import { catalogTables, currentLocale } from '@/i18n';
import { inventoryMessage, laidArea, questsMessage, sameSeat, seenCellsOf, seenGrid, thingStanding } from '@somnio/core';
import type {
  AbilityId,
  EffectId,
  EliteTraitId,
  EngageAction,
  NamedEliteId,
  People,
  Point,
  QuestMarker,
  QuestOrBountyId,
  SeenGround,
  TelegraphArea,
  ThingStanding,
} from '@somnio/core';
import type {
  Energy,
  InventoryMessage,
  LootContentsMessage,
  NightmareRank,
  Outfit,
  Posture,
  ProgressionMessage,
  QuestsMessage,
  SeatRef,
  TelegraphKind,
  ThingVerb,
} from '@somnio/protocol';
import type { MapArea, MapDot, MapPin, MarkTip } from '@/ui/mapMarks';
import { committedSectors } from '@/splash/sectors';
import type { AppShell } from '@/ui/appShell';
import type { FrameStatsSummary } from '@/ui/frameStats';
import type { PaintedMap } from '@/ui/mapPainter';
import type { NearbySize } from '@/ui/nearbyPlaces';
import type { SoundEngineState } from '@/audio/soundEngine';
import type { PlaceVoiceState } from '@/audio/placeSound';

/**
 * Read-only introspection surface for automated verification.
 *
 * It reads through `_`-prefixed test seams on `WorldScene` (`scene/worldScene.ts`) and adds
 * controller and session state the scene never sees — connection state, the space and sector, the
 * chat scrollback, the presented overlay, the zoom factor, the player's own pools, progression,
 * inventory, and quests, the quest markers in view, what the quest tracker says, what the maps mark,
 * who has which place among the dreamers near them, where the Character window draws their body, what
 * each dreamer's hands hold, the walk under way, the target, the belt's abilities with their
 * cooldowns, the frames' effects, channels, and raises, the fallen a Mystic senses, the telegraphs in
 * view, the drops lying for the player, and what the sound plays.
 *
 * It exists because a WebGL canvas is opaque to a DOM-driving agent: `agent-browser snapshot` can
 * see the panels and the chat input, but nothing about where the character stands, which sector
 * it is in, or whether a model resolved. Everything here is a getter over state the client already
 * holds; nothing mutates the session, so exposing it cannot change gameplay.
 */

/** A mark of a map: where it stands in the space it names, what its tip says, and the quests and bounties it is there for. */
interface DebugMark {
  space: string;
  x: number;
  z: number;
  says: MarkTip;
  quests: readonly QuestOrBountyId[];
}

interface DebugMap {
  dots: (DebugMark & Pick<MapDot, 'look'>)[];
  pins: (DebugMark & Pick<MapPin, 'marker'>)[];
  areas: (DebugMark & Pick<MapArea, 'radius'>)[];
}

export interface SomnioDebugAPI {
  connectionState(): string;
  /** `undefined` until the entity stream places the player. Meters, in the space's coordinates. */
  player(): { x: number; z: number; facing: number; gait: string; name: string } | undefined;
  /**
   * Where the player is walking: a path's destination and the waypoints left, the point a held pointer steers
   * toward, a finger's stick's heading and gait, under the finger or locked, where a leap ends, or autorun's heading.
   */
  walk():
    | { kind: 'path'; destination: Point; waypoints: Point[] }
    | { kind: 'steer'; toward: Point }
    | { kind: 'stick'; state: 'held' | 'locked'; heading: number; gait: string }
    | { kind: 'leap'; end: Point }
    | { kind: 'autorun'; heading: number }
    | undefined;
  spaceId(): string | undefined;
  /** The sector the predicted position stands in. */
  sectorName(): string | undefined;
  /**
   * `people` is a dreamer's people, or the people whose body an NPC is drawn in, and is absent for
   * anything else. `outfit` is what that body wears and holds: each item by slot, base id, tier, and a
   * set piece's line, and an NPC-only piece by slot and wear id. `posture` is a dreamer's pose, seat,
   * the way a floor sit sat down facing, the quarter turns a sitter's body has taken, sheathed hands,
   * and whether they stand with slot 1 on as Attack. It is absent while they stand with their hands
   * drawn and slot 1 not attacking. `rank` is an elite's or a boss's, and `trait` an elite's; absent
   * for any other entity. `level` is a dreamer's or a nightmare's, or a summon's owner's, and absent for an NPC.
   */
  entities(): {
    id: string;
    kind: string;
    name: string;
    x: number;
    z: number;
    condition: string;
    level?: number;
    people?: People;
    outfit?: Outfit;
    posture?: Posture;
    rank?: NightmareRank;
    trait?: EliteTraitId;
    named?: NamedEliteId;
  }[];
  /** The player's own pools, as last sent. */
  energy(): Energy;
  /** The player's level, the experience gathered since, their role, their path, their talents, and their bar, as last sent. */
  progression(): ProgressionMessage;
  /** What the player carries, as last sent, the bag at its places, without the items this build does not know. */
  inventory(): InventoryMessage;
  /**
   * The quests the player holds, with what they have done toward each objective, those they turned
   * in, and their bounties of the day, each with its definition, as the last `quests` frame said,
   * without the quests this build does not know.
   */
  quests(): QuestsMessage;
  /**
   * The marker each carrier in view shows the player, an NPC by its entity id and a fixture by its
   * carrier id, with where on the page the carrier is drawn, in CSS pixels, so a press can be aimed
   * at it; `screen` is `undefined` for one not drawn.
   */
  questMarkers(): { carrierId: string; marker: QuestMarker; screen: { x: number; y: number } | undefined }[];
  /**
   * What the quest tracker says, as drawn: whether it shows at all, whether its list shows under the
   * heading, and whether a finger's list is folded to its first quest, then each quest in its order
   * with its title. A quest under way has the lines that count now, and `met` counting those met ("2 done")
   * once any is. A line that waits for one before it is left out, though the Quest log and the giver's page
   * list it. A quest done has where to turn it in instead.
   */
  questTracker(): {
    shown: boolean;
    listShown: boolean;
    folded: boolean;
    quests: { questId: string; title: string; lines: string[]; met?: string; returnTo?: string }[];
  };
  /**
   * What the small map and the big one mark as they are painted, each left out while it does not show, and the share
   * of each land's ground the dreamer has seen, without the lands they have seen nothing of. A dot past the
   * edge of its map is left out, and so is a pin of the big map. The small map holds a pin at its rim.
   */
  map(): { small?: DebugMap; big?: DebugMap; seen: { sector: string; share: number }[] };
  /** Who holds each place among the dreamers near the player, by entity id, `undefined` for an empty place, how large their frames are drawn, and whether the list is folded away. */
  nearby(): { places: readonly (string | undefined)[]; size: NearbySize | undefined; folded: boolean };
  /**
   * Where the Character window draws the player's body on the page, in CSS pixels, and how far it
   * is turned from its usual view, in degrees; `undefined` while it is not shown.
   */
  characterBody(): { left: number; top: number; width: number; height: number; turnDegrees: number } | undefined;
  /** Whether Walk is on. */
  walking(): boolean;
  /** Whether slot 1 is on. */
  engaged(): boolean;
  /** What slot 1 does at the target, or `undefined` while it cannot be switched on. */
  engageAction(): EngageAction | undefined;
  /** The id of the carrier, an NPC or a fixture, whose service panel is open. */
  servicePanel(): string | undefined;
  /** The id of the entity the player has selected. */
  target(): string | undefined;
  /** Whether the player's facing is locked on their target: their facing held, and a target that is not themselves there to face. */
  gazeLocked(): boolean;
  /** The nightmares lined up behind the target, in the order they will be taken up. */
  queue(): readonly string[];
  /** The share of its health the server last sent for the target, or from the player's own pools when that is themselves. */
  vitals(entityId: string): number | undefined;
  /**
   * The abilities on the belt's slots after slot 1, in its order: whether the server would act on
   * each now but for its cooldowns, and the seconds left on the cooldown its slot waits on, its own
   * or the global one, whichever ends later; 0 while none runs.
   */
  abilities(): { abilityId: AbilityId; usable: boolean; cooldownSeconds: number }[];
  /** The effects the server last sent of an entity in view, the player included, with the seconds each has left. */
  effects(entityId: string): { effectId: EffectId; seconds?: number }[];
  /** The channel the server last showed the entity has under way, with the seconds it has left; `undefined` while none runs. */
  channel(entityId: string): { abilityId: AbilityId; seconds: number } | undefined;
  /** The raise under way on the fallen dreamer, as its last snapshot states it: the Healers holding on, and the seconds left at their pace; `undefined` while none runs. */
  raise(entityId: string): { healerNames: string[]; seconds: number } | undefined;
  /** Where each fallen dreamer in the space lies, as the server last told a player who senses the fallen; none for anyone else. */
  sensed(): { name: string; x: number; z: number }[];
  /**
   * The moves a nightmare in view has telegraphed and not yet struck, each with where it was cast, the
   * area it strikes (`laidArea`), the lanes of a beach it strikes, and the seconds left before it
   * strikes; one whose caster was driven off or left view is gone.
   */
  telegraphs(): {
    id: string;
    kind: TelegraphKind;
    casterId: string;
    x: number;
    z: number;
    heading: number;
    area: TelegraphArea;
    lanes?: readonly number[];
    seconds: number;
  }[];
  /**
   * The drops lying on the ground for the player, as the server last said, each with what it is (an
   * item's base, tier, rarity, a set piece's line, and a stack's count, a trophy's kind, or how many coins), whether a dreamer
   * dropped it for anyone (`shared`), and where on the page its name and its model are drawn, in CSS pixels, so a press
   * can be aimed at either; `undefined` for one not drawn, and `model` for one drawn without its
   * model.
   */
  loot(): (LootContentsMessage & {
    lootId: string;
    shared: boolean;
    x: number;
    z: number;
    label: { x: number; y: number } | undefined;
    model: { x: number; y: number } | undefined;
  })[];
  /** Where on the page an entity's body is drawn, in CSS pixels, so a click can be aimed at it. */
  screenPoint(entityId: string): { x: number; y: number } | undefined;
  /**
   * The fixtures of the sectors held, each by its carrier id with the service it carries, where it
   * stands in the space, and where on the page its model is drawn, in CSS pixels, so a press can be
   * aimed at it; `screen` is `undefined` for one not drawn.
   */
  fixtures(): { id: string; service: string; x: number; z: number; screen: { x: number; y: number } | undefined }[];
  /**
   * The things of the sectors held a quest may ask for, each by its id with what a dreamer does to it, how
   * it stands for the player, and where. `screen` is where on the page a press picks one open to them, in
   * CSS pixels, and `undefined` for any other and for one not drawn or covered.
   */
  things(): { id: string; verb?: ThingVerb; standing: ThingStanding; x: number; z: number; screen: { x: number; y: number } | undefined }[];
  /**
   * The sights of the sectors held, what says something under a mouse or a tap: each by its id with its title and,
   * on a signpost, the lands its arms name and the headings they point. `screen` is where on the page it does, in CSS
   * pixels, and `undefined` for one not drawn, covered, or silent, as a grave not brushed yet.
   */
  sights(): { title: string; id: string; arms: { land: string; facing: number }[]; screen: { x: number; y: number } | undefined }[];
  /**
   * The places to sit on in the sectors held, each by its seat, its place, and its sector. Each gives
   * its point, the way a sitter looks in degrees, the entries a dreamer stands at to sit on it, the
   * quarter turns its sitter's body may take, and the id of the dreamer sitting on it. `screen` is
   * where on the page a press picks it, in CSS pixels, and `undefined` for one not drawn or covered.
   */
  seats(): (SeatRef & {
    x: number;
    z: number;
    facing: number;
    entries: Point[];
    turns: number[];
    takenBy: string | undefined;
    screen: { x: number; y: number } | undefined;
  })[];
  /**
   * The doors of the sectors held, each by its sector and id, with where on the page its press
   * region is drawn, in CSS pixels, so a press can be aimed at it; `screen` is `undefined` for one
   * not drawn or covered.
   */
  doors(): { sector: string; doorId: string; screen: { x: number; y: number } | undefined }[];
  /** Where on the page a point of the space is drawn on the ground, in CSS pixels, so a tap can be aimed at it. */
  groundScreenPoint(x: number, z: number): { x: number; y: number } | undefined;
  /** How many placed objects are drawn without their model, still to come or missing. */
  placeholderObjectCount(): number;
  /** Whether any model of the pack is still to come. */
  modelsLoading(): boolean;
  /** The retained chat lines, localized as the chat panel renders them. The panel's greeting is not one of them. */
  chatHistory(): string[];
  cameraScale(): number | undefined;
  overlay(): string | undefined;
  zoomFactor(): number;
  /** The id of the splash shot playing, or `undefined` while none is. */
  splashShot(): string | undefined;
  /** What the last few seconds of frames cost the main thread, by part, and what they drew; `undefined` until a second frame is drawn. */
  frameStats(): FrameStatsSummary | undefined;
  /** What the sound plays: whether the engine is live, hidden, and running, the bus levels, the last cues it scheduled, the fliers a wing loop sounds for, and each place voice, ambience and music, current or fading out. */
  sounds(): SoundEngineState & { places: PlaceVoiceState[] };
}

/** The seconds from now until a moment on the session's clock, which is the page's `performance.now()`. */
function secondsUntil(atMs: number): number {
  return Math.max(0, (atMs - performance.now()) / 1000);
}

function marksOn({ dots, pins, areas }: PaintedMap): DebugMap {
  const plain = ({ space, at, says, quests }: MapDot | MapPin | MapArea): DebugMark => ({ space, x: at.x, z: at.z, says, quests });
  return {
    dots: dots.map(({ mark }) => ({ look: mark.look, ...plain(mark) })),
    pins: pins.map(({ mark }) => ({ marker: mark.marker, ...plain(mark) })),
    areas: areas.map(({ mark }) => ({ radius: mark.radius, ...plain(mark) })),
  };
}

function seenShares(seen: SeenGround): { sector: string; share: number }[] {
  return committedSectors()
    .filter(({ kind }) => kind === 'outdoor')
    .map((sector) => {
      const { columns, rows } = seenGrid(sector);
      const isCellSeen = seenCellsOf(seen, sector);
      const cells = Array.from({ length: columns * rows }, (_, index) => isCellSeen(index));
      return { sector: sector.name, share: cells.filter(Boolean).length / cells.length };
    })
    .filter(({ share }) => share > 0);
}

export function makeDebugAPI(shell: AppShell): SomnioDebugAPI {
  return {
    connectionState: () => shell.controller.connectionState,
    player: () => {
      const selfId = shell.controller.selfId;
      if (selfId === undefined) return undefined;
      const entity = shell.controller.entities.get(selfId);
      if (entity === undefined) return undefined;
      return {
        x: entity.position.x,
        z: entity.position.z,
        facing: entity.facing,
        gait: entity.gait,
        name: entity.name,
      };
    },
    walk: () => {
      const walk = shell.session.predictor.walk;
      if (walk === undefined) return undefined;
      const stick = shell.session.stickWalk;
      if (stick !== undefined) return { kind: 'stick', state: stick.state, heading: stick.heading, gait: stick.gait };
      if (walk.kind === 'steer') return { kind: 'steer', toward: { ...walk.toward } };
      if (walk.kind === 'leap') return { kind: 'leap', end: { ...walk.end } };
      if (walk.kind === 'autorun') return { kind: 'autorun', heading: walk.heading };
      return { kind: 'path', destination: { ...walk.destination }, waypoints: walk.waypoints.map((point) => ({ ...point })) };
    },
    spaceId: () => shell.controller.world?.spaceId,
    sectorName: () => shell.controller.world?.predictedSector,
    entities: () =>
      [...shell.controller.entities.values()].map((entity) => ({
        id: entity.id,
        kind: entity.kind,
        name: entity.name,
        x: entity.position.x,
        z: entity.position.z,
        condition: entity.condition,
        ...(entity.level === undefined ? {} : { level: entity.level }),
        ...(entity.people === undefined ? {} : { people: entity.people }),
        ...(entity.outfit === undefined ? {} : { outfit: entity.outfit.map((piece) => ({ ...piece })) }),
        ...(entity.posture === undefined ? {} : { posture: structuredClone(entity.posture) }),
        ...(entity.rank === undefined ? {} : { rank: entity.rank }),
        ...(entity.trait === undefined ? {} : { trait: entity.trait }),
        ...(entity.named === undefined ? {} : { named: entity.named }),
      })),
    energy: () => shell.session.energy,
    progression: () => shell.session.progression,
    inventory: () => inventoryMessage(shell.session.inventory),
    quests: () => questsMessage(shell.session.quests),
    questMarkers: () => {
      const fixtures = new Set((shell.controller.world?.fixtures ?? []).map(({ id }) => id));
      return [...shell.session.questMarkers].flatMap(([carrierId, marker]) => {
        if (shell.controller.entities.has(carrierId)) return [{ carrierId, marker, screen: shell.pagePointOf(carrierId) }];
        return fixtures.has(carrierId) ? [{ carrierId, marker, screen: shell.pagePointOfFixture(carrierId) }] : [];
      });
    },
    questTracker: () => {
      const { quests, ...shown } = shell.hud.questTracker;
      return {
        ...shown,
        quests: quests.map(({ questId, title, lines, met, returnTo }) => ({
          questId,
          title,
          lines: lines.map(({ text, count }) => `${text}: ${count}`),
          ...(met === undefined ? {} : { met }),
          ...(returnTo === undefined ? {} : { returnTo }),
        })),
      };
    },
    map: () => {
      const { small, big } = shell.hud.paintedMaps;
      return {
        ...(small === undefined ? {} : { small: marksOn(small) }),
        ...(big === undefined ? {} : { big: marksOn(big) }),
        seen: seenShares(shell.session.seenGround),
      };
    },
    nearby: () => shell.hud.nearby.laidOut,
    characterBody: () => {
      const { left, top, width, height } = shell.hud.portraits.body.getBoundingClientRect();
      if (width === 0 || height === 0) return undefined;
      return { left, top, width, height, turnDegrees: (shell.hud.bodyTurn(performance.now()) * 180) / Math.PI };
    },
    walking: () => shell.session.walking,
    engaged: () => shell.session.engaged,
    engageAction: () => shell.session.engageAction(),
    servicePanel: () => shell.session.servicePanel?.id,
    target: () => shell.session.target,
    gazeLocked: () => shell.session.gazeLocked,
    queue: () => [...shell.session.queue],
    vitals: (entityId) => shell.session.vitalsOf(entityId),
    abilities: () =>
      shell.session.abilitySlots().flatMap((slot) =>
        slot === undefined
          ? []
          : [
              {
                abilityId: slot.abilityId,
                usable: slot.refusal === undefined,
                cooldownSeconds: slot.cooldown === undefined ? 0 : secondsUntil(slot.cooldown.endsAtMs),
              },
            ],
      ),
    effects: (entityId) =>
      shell.session.effectsOf(entityId).map(({ effectId, endsAtMs }) => ({ effectId, ...(endsAtMs === undefined ? {} : { seconds: secondsUntil(endsAtMs) }) })),
    channel: (entityId) => {
      const channel = shell.session.channelOf(entityId);
      return channel === undefined ? undefined : { abilityId: channel.abilityId, seconds: secondsUntil(channel.endsAtMs) };
    },
    raise: (entityId) => {
      const raise = shell.session.raiseOf(entityId);
      return raise === undefined ? undefined : { healerNames: [...raise.healerNames], seconds: secondsUntil(raise.endsAtMs) };
    },
    sensed: () => shell.session.sensed.map(({ name, x, z }) => ({ name, x, z })),
    telegraphs: () =>
      shell.session.telegraphsUnderWay().map(({ id, kind, casterId, x, z, heading, reach, lanes, endsAtMs }) => ({
        id,
        kind,
        casterId,
        x,
        z,
        heading,
        area: laidArea(kind, reach),
        ...(lanes === undefined ? {} : { lanes }),
        seconds: secondsUntil(endsAtMs),
      })),
    loot: () =>
      [...shell.session.loot.values()].map(({ lootId, x, z, contents, shared }) => ({
        lootId,
        ...contents,
        shared: shared === true,
        x,
        z,
        label: shell.pagePointOfLoot(lootId, 'label'),
        model: shell.pagePointOfLoot(lootId, 'model'),
      })),
    screenPoint: (entityId) => shell.pagePointOf(entityId),
    things: () =>
      (shell.controller.world?.things ?? []).map(({ id, sector, thing, position }) => ({
        id,
        ...(thing.verb === undefined ? {} : { verb: thing.verb }),
        standing: thingStanding(shell.session.quests, sector, thing),
        x: position.x,
        z: position.z,
        screen: shell.pagePointOfThing(id),
      })),
    fixtures: () =>
      (shell.controller.world?.fixtures ?? []).map(({ id, fixture, position }) => ({
        id,
        service: fixture.service,
        x: position.x,
        z: position.z,
        screen: shell.pagePointOfFixture(id),
      })),
    sights: () =>
      (shell.controller.world?.sights ?? []).map(({ id, sight, arms }) => ({
        id,
        title: sight.title,
        arms: arms.map((arm) => ({ ...arm })),
        screen: shell.pagePointOfSight(id),
      })),
    seats: () => {
      const sitters = [...shell.controller.entities.values()].flatMap(({ id, posture }) => (posture?.seat === undefined ? [] : [{ id, seat: posture.seat }]));
      return (shell.controller.world?.seats ?? []).map(({ ref, point, facing, entries, turns }) => ({
        ...ref,
        x: point.x,
        z: point.z,
        facing,
        entries: entries.map(({ point: entry }) => ({ ...entry })),
        turns: [...turns],
        takenBy: sitters.find(({ seat }) => sameSeat(seat, ref))?.id,
        screen: shell.pagePointOfSeat(ref),
      }));
    },
    doors: () => (shell.controller.world?.doors ?? []).map(({ sector, doorId }) => ({ sector, doorId, screen: shell.pagePointOfDoor(sector, doorId) })),
    groundScreenPoint: (x, z) => shell.pagePointOfGround({ x, z }),
    placeholderObjectCount: () => shell.scene?._placeholderObjectCount() ?? 0,
    modelsLoading: () => shell.scene?._modelsLoading() ?? false,
    chatHistory: () => shell.controller.chatHistory.map((line) => renderChatLine(line, catalogTables, currentLocale())),
    cameraScale: () => shell.scene?._cameraScale(),
    overlay: () => shell.controller.presentedOverlay?.kind,
    zoomFactor: () => shell.session.zoom.factor,
    splashShot: () => shell.splash?.currentShotId,
    frameStats: () => shell.frameStats.summary(),
    sounds: () => ({ ...shell.sound.debugState(), places: shell.placeSound.debugState() }),
  };
}

/**
 * Installs the API on `window.somnio`.
 *
 * Gated rather than unconditional: a dev build always exposes it, while a production build requires
 * `?debug=1` on the URL. An always-on introspection surface in production would be a standing
 * information leak — `entities()` reports every peer's name and position, which is
 * more than the rendered view gives away.
 */
export function installDebugAPI(shell: AppShell, options: { isDevelopment: boolean; search?: string } = { isDevelopment: false }): boolean {
  const search = options.search ?? window.location.search;
  const requested = new URLSearchParams(search).get('debug') === '1';
  if (!options.isDevelopment && !requested) return false;
  (window as unknown as { somnio: SomnioDebugAPI }).somnio = makeDebugAPI(shell);
  return true;
}
