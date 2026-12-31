import { ROLES } from '@somnio/protocol';
import type { OutfitPiece } from '@somnio/protocol';
import { pointRect, rectCenter } from './geometry.ts';
import type { Rect } from './geometry.ts';
import { isSetTier } from './items.ts';
import { BOSS_SET_SLOTS, droppableBases, setSlotBase } from './loot.ts';
import {
  bodyPeople,
  hangsOnHand,
  handModelStem,
  lyingStem,
  modelForCharacter,
  modelForObjectId,
  objectModelStems,
  trophyModelStem,
  wornLook,
} from './modelRegistry.ts';
import type { ModelRegistry } from './modelRegistry.ts';
import { BUD_MODEL_ID, bossMoves, bossSummons, isBossKindId, monsterKind, rotationMoves } from './monsterKinds.ts';
import type { MonsterKindId } from './monsterKinds.ts';
import type { People } from './people.ts';
import { sectorPointInSpace, spawnArea } from './sector.ts';
import type { Sector, SectorNPC } from './sector.ts';
import { thingChanges } from './things.ts';

/** A model a sector can show, by its stem, and the ground it can show on, in the coordinates of the sector's space: a point's rect has no size. */
export interface ModelPlace {
  stem: string;
  at: Rect;
}

/**
 * Every model the sector can show by itself, each where it can: its placements, what a thing done
 * changes them to, a boss's rocks cracked and brought down, its NPCs with what they wear and hold, and the
 * nightmares of its spawns with what they hatch and what a boss calls up. Who walks in from elsewhere is
 * none of it, nor what a nightmare drops (`sectorDropModels`).
 */
export function sectorModels(sector: Sector, registry: ModelRegistry): ModelPlace[] {
  const rocks = sector.monsterSpawns.flatMap(({ kind }) => {
    const charge = rotationMoves(kind)?.charge;
    return charge === undefined ? [] : [charge.rocks];
  });
  const placements = sector.placements.flatMap((placement) => {
    const done = sector.things.flatMap((thing) => thingChanges(thing).flatMap((change) => (change.placement === placement.id ? [change.doneModelId] : [])));
    const broken = rocks.flatMap((rock) => (rock.whole === placement.modelId ? [rock.cracked, rock.down] : []));
    return placesOf(
      [placement.modelId, ...done, ...broken].flatMap((id) => objectModelStems(registry, id)),
      pointRect(sectorPointInSpace(sector, placement)),
    );
  });
  const nightmares = sector.monsterSpawns.flatMap((spawn) => {
    const kinds = [spawn.kind, ...(spawn.hatches === undefined ? [] : [spawn.hatches.kind])];
    return placesOf(
      kinds.flatMap((kind) => nightmareStems(kind, registry)),
      spawnArea(sector, spawn),
    );
  });
  return [...placements, ...npcPlaces(sector, registry), ...nightmares];
}

/**
 * What stands in the sector as a dreamer comes: its placements as they are placed, its NPCs, and its spawns'
 * nightmares, a boss in the middle of its chamber, though one with a beach rests north of that. It holds
 * nothing a fight or a dreamer's own doing brings.
 */
export function sectorStandingModels(sector: Sector, registry: ModelRegistry): ModelPlace[] {
  const placements = sector.placements.flatMap((placement) => {
    const stem = modelForObjectId(registry, placement.modelId)?.stem;
    return stem === undefined ? [] : placesOf([stem], pointRect(sectorPointInSpace(sector, placement)));
  });
  const nightmares = sector.monsterSpawns.flatMap((spawn) => {
    const area = spawnArea(sector, spawn);
    return placesOf(characterStems(registry, monsterKind(spawn.kind).characterModelId), isBossKindId(spawn.kind) ? pointRect(rectCenter(area)) : area);
  });
  return [...placements, ...npcPlaces(sector, registry), ...nightmares];
}

/**
 * Every model a drop of the sector's nightmares can lie as, round each spawn: their trophies, the
 * neutral designs of their tier with the lower bases that have one design alone, a boss's set pieces, and
 * the coins of those that pay any.
 */
export function sectorDropModels(sector: Sector, registry: ModelRegistry): ModelPlace[] {
  return sector.monsterSpawns.flatMap((spawn) => {
    const { tier, bounty } = monsterKind(spawn.kind);
    const neutral = droppableBases(tier).map((baseId) => lyingStem(registry, baseId, tier));
    const pieces =
      isBossKindId(spawn.kind) && isSetTier(tier)
        ? BOSS_SET_SLOTS[spawn.kind].flatMap((slot) => ROLES.map((role) => lyingStem(registry, setSlotBase(slot), tier, role)))
        : [];
    const coins = bounty === 0 ? [] : [registry.coinModels?.coin, registry.coinModels?.pouch];
    const stems = [trophyModelStem(registry, spawn.kind), ...neutral, ...pieces, ...coins].filter((stem) => stem !== undefined);
    return placesOf(stems, spawnArea(sector, spawn));
  });
}

/** What a body of the people draws for what it wears and holds: each worn piece's stem, an item's hand model, and an NPC's tool. */
export function outfitStems(registry: ModelRegistry, outfit: readonly OutfitPiece[], people: People): string[] {
  return outfit.flatMap((piece) => (hangsOnHand(piece) ? handModelStem(registry, piece.baseId) : wornLook(registry, piece, people)?.stem) ?? []);
}

function npcPlaces(sector: Sector, registry: ModelRegistry): ModelPlace[] {
  return sector.npcs.flatMap((npc) => placesOf(npcStems(npc, registry), pointRect(sectorPointInSpace(sector, npc))));
}

function npcStems({ characterModelId, outfit }: SectorNPC, registry: ModelRegistry): string[] {
  const people = bodyPeople(registry, characterModelId);
  return [...characterStems(registry, characterModelId), ...(people === undefined ? [] : outfitStems(registry, outfit ?? [], people))];
}

/** A nightmare's own model, and for a boss those of what it calls up and of the buds it flings. */
function nightmareStems(kind: MonsterKindId, registry: ModelRegistry): string[] {
  const moves = bossMoves(kind);
  const ids = [kind, ...(moves === undefined ? [] : bossSummons(moves))].map((id) => monsterKind(id).characterModelId);
  const buds = rotationMoves(kind)?.buds === undefined ? [] : [BUD_MODEL_ID];
  return [...ids, ...buds].flatMap((id) => characterStems(registry, id));
}

function characterStems(registry: ModelRegistry, id: string): string[] {
  const stem = modelForCharacter(registry, id)?.stem;
  return stem === undefined ? [] : [stem];
}

function placesOf(stems: readonly string[], at: Rect): ModelPlace[] {
  return stems.map((stem) => ({ stem, at }));
}
