import { ROLES } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import {
  COVER_CLIPS,
  BODY_REGIONS,
  CARRIES,
  LIGHT_KINDS,
  carryOf,
  SEAT_SIDES,
  ModelRegistryError,
  PLACEHOLDER_REGISTRY,
  allModelEntries,
  bodyPeople,
  bundledModelRegistry,
  curtainMovement,
  groundModelStem,
  handModelStem,
  hangsOnHand,
  heldInHand,
  missingClips,
  modelForCharacter,
  modelForObjectId,
  movementBetween,
  objectModel,
  parseModelRegistry,
  peopleBody,
  peopleScale,
  placementElevation,
  trophyModelStem,
  wardrobeRow,
  wornLook,
  wornStem,
} from '../src/modelRegistry.ts';
import type { IdleGesture, ModelRegistry } from '../src/modelRegistry.ts';
import { rectOutline } from '../src/geometry.ts';
import { BASE_ITEMS, SET_TIERS, baseItem } from '../src/items.ts';
import type { BaseItemId } from '../src/items.ts';
import { MONSTER_KIND_IDS, MONSTER_KINDS } from '../src/monsterKinds.ts';
import { PEOPLES } from '../src/people.ts';
import registryJSON from '../data/ModelRegistry.json' with { type: 'json' };
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY } from './support/worldFixture.ts';

/**
 * Parses the committed registry: one file describes the pack for the browser, the editor, the
 * server's collision, and the asset pipeline's gates.
 */

/** Where the `Idle` of the character model `id` carries its calm gesture. */
function gestureOf(registry: ModelRegistry, id: string): IdleGesture | undefined {
  return registry.characterModels.find((rule) => rule.id === id)?.idleGesture;
}

describe('the committed registry parses', () => {
  const registry = parseModelRegistry(registryJSON);

  it('is what bundledModelRegistry resolves', () => {
    expect(bundledModelRegistry()).toEqual(registry);
    expect(bundledModelRegistry()).not.toEqual(PLACEHOLDER_REGISTRY);
  });

  it('draws each people in its own body, at its own scale', () => {
    expect(PEOPLES.map((people) => modelForCharacter(registry, peopleBody(registry, people) ?? '')?.stem)).toEqual([
      'DreamerVigils',
      'DreamerSopors',
      'DreamerUmbrae',
      'DreamerLumina',
    ]);
    for (const people of PEOPLES) {
      const model = modelForCharacter(registry, peopleBody(registry, people) ?? '');
      expect(model?.expectedClips).toEqual(modelForCharacter(registry, 'dreamer')?.expectedClips);
    }
    expect(peopleScale(registry, 'sopors')).toEqual([1.27, 1.18, 1.13]);
    expect(peopleBody(registry, 'giants')).toBeUndefined();
  });

  it("tells the people whose body a character model is, and none for a model of an NPC's own", () => {
    expect(PEOPLES.map((people) => bodyPeople(registry, peopleBody(registry, people)!))).toEqual(PEOPLES);
    expect([bodyPeople(registry, 'dreamer'), bodyPeople(registry, 'libus')]).toEqual([undefined, undefined]);
  });

  it('resolves the NPC and monster models by id', () => {
    expect(modelForCharacter(registry, 'libus')?.stem).toBe('Libus');
    expect(modelForCharacter(registry, 'memor')?.stem).toBe('Memor');
    expect(modelForCharacter(registry, 'merchant')?.stem).toBe('Merchant');
    expect(modelForCharacter(registry, 'innkeeper')?.stem).toBe('Quieta');
    expect(modelForCharacter(registry, 'fighter-master')?.stem).toBe('FighterMaster');
    expect(modelForCharacter(registry, 'healer-master')?.stem).toBe('HealerMaster');
    expect(modelForCharacter(registry, 'mystic-master')?.stem).toBe('MysticMaster');
    expect(modelForCharacter(registry, 'ghost')?.stem).toBe('Ghost');
    expect(modelForCharacter(registry, 'wolf')?.stem).toBe('ForestWolf');
    expect(modelForCharacter(registry, 'boar')?.stem).toBe('ForestBoar');
    expect(modelForCharacter(registry, 'bogey')?.stem).toBe('ForestBogey');
    expect(modelForCharacter(registry, 'skeleton-warrior')?.stem).toBe('SkeletonWarrior');
    expect(modelForCharacter(registry, 'skeleton-minion')?.stem).toBe('SkeletonMinion');
    expect(modelForCharacter(registry, 'necromancer')?.stem).toBe('Necromancer');
  });

  /** A calm idle plays its gesture now and then only on a model whose row gives the gesture's window. */
  it("knows where each calm idle carries its gesture: every spring nightmare's but the Petal Wisp's, the Nurse Bee's, and the bosses', summer's that stand still between two gestures and never lie hidden, and the persons' in bodies made for them", () => {
    const withGesture = registry.characterModels.filter((rule) => rule.idleGesture !== undefined).map((rule) => rule.id);
    expect(withGesture.sort()).toEqual(
      [
        'bloom-mantis',
        'bloom-thrall',
        'blossom-stag',
        'briar-fox',
        'bronze-sentinel',
        'bud-shaman',
        'chaff-rat',
        'comb-drone',
        'custos',
        'den-lioness',
        'drowned-deckhand',
        'dusk-chafer',
        'dust-rhino',
        'field-bee',
        'fighter-master',
        'grass-hyena',
        'healer-master',
        'hive-guard',
        'innkeeper',
        'lantern-moth',
        'libus',
        'lupinus',
        'meadow-hare',
        'melt-newt',
        'merchant',
        'mirage',
        'moon-scorpion',
        'moss-troll',
        'mud-toad',
        'mystic-master',
        'nettle-sprite',
        'noon-witch',
        'orchard-crow',
        'plume-warden',
        'pomaria',
        'reef-crab',
        'sarcina',
        'scythe-cricket',
        'strangler-vine',
        'sun-scarab',
        'swarm-scout',
        'thorn-warden',
        'thornling',
        'troll-raider',
        'wax-golem',
        'werewolf',
        'wrecker',
      ].sort(),
    );
    expect(gestureOf(registry, 'nettle-sprite')).toEqual({ from: 40, to: 106 });
    expect(gestureOf(registry, 'wolf')).toBeUndefined();
  });

  it("holds each keeper's and townsperson's tool in a hand, covering nothing", () => {
    const tools = registry.npcWear.filter((row) => row.slot === 'mainHand' || row.slot === 'offHand');
    expect(tools.map((row) => [row.id, row.wear.default, row.covers, row.hairFit])).toEqual([
      ['lentus-smoker', 'HandLentusSmoker', [], undefined],
      ['rivus-pole', 'HandRivusPole', [], undefined],
      ['lucilla-horn', 'HandLucillaHorn', [], undefined],
      ['semita-machete', 'HandSemitaMachete', [], undefined],
      ['faenia-rake', 'HandFaeniaRake', [], undefined],
      ['flammea-bell', 'HandFlammeaBell', [], undefined],
      ['messor-scythe', 'HandMessorScythe', [], undefined],
      ['venator-spear', 'HandVenatorSpear', [], undefined],
      ['harena-shovel', 'HandHarenaShovel', [], undefined],
      ['salinus-rake', 'HandSalinusRake', [], undefined],
      ['candela-lamp', 'HandCandelaLamp', [], undefined],
      ['incus-hammer', 'HandIncusHammer', [], undefined],
      ['clamor-horn', 'HandClamorHorn', [], undefined],
      ['imago-brush', 'HandImagoBrush', [], undefined],
      ['radix-hoe', 'HandRadixHoe', [], undefined],
      ['pertinax-crutch', 'HandPertinaxCrutch', [], undefined],
    ]);
  });

  it('returns undefined for an unmapped character so the loader renders a placeholder', () => {
    expect(modelForCharacter(registry, 'not-a-character')).toBeUndefined();
  });

  it('resolves object ids', () => {
    expect(modelForObjectId(registry, 'timber-room-threshold')?.stem).toBe('TimberRoomThreshold');
    expect(modelForObjectId(registry, 'town-wall-corner')?.stem).toBe('TownWallCorner');
    expect(modelForObjectId(registry, 'not-a-prop')).toBeUndefined();
  });

  /**
   * An unmapped id renders a placeholder rather than failing the load, so this is the only
   * detector for a registry edit that orphans an id a committed sector or a monster kind
   * references.
   */
  it('resolves every model id the committed sectors and the monster kinds reference', () => {
    const unresolved: string[] = [];
    for (const sector of loadSectorFixtures()) {
      for (const placement of sector.placements) {
        if (objectModel(registry, placement.modelId) === undefined) unresolved.push(`${sector.name}: placement ${placement.modelId}`);
      }
      for (const npc of sector.npcs) {
        if (modelForCharacter(registry, npc.characterModelId) === undefined) unresolved.push(`${sector.name}: npc ${npc.characterModelId}`);
      }
    }
    for (const kind of Object.values(MONSTER_KINDS)) {
      if (modelForCharacter(registry, kind.characterModelId) === undefined) unresolved.push(`monster kind ${kind.characterModelId}`);
    }
    expect(unresolved).toEqual([]);
  });

  /** An item with no hand model draws nothing in the hand, so a base added without one would go unseen. */
  it('gives every item a hand holds a hand model, and none to anything worn elsewhere', () => {
    for (const baseId of Object.keys(BASE_ITEMS) as BaseItemId[]) {
      const { slot } = baseItem(baseId);
      const held = slot === 'mainHand' || slot === 'offHand';
      expect(handModelStem(registry, baseId) !== undefined, baseId).toBe(held);
    }
    expect(handModelStem(registry, 'sword')).toBe('HandSword');
  });

  /** A drop of an item with no ground model draws its name alone, so a base added without one would lie unseen. */
  it('gives every item that can drop a ground model, and none to the Moonstone, which never drops', () => {
    for (const [baseId, base] of Object.entries(BASE_ITEMS)) {
      const drops = !('trialOnly' in base);
      expect(groundModelStem(registry, baseId) !== undefined, baseId).toBe(drops);
    }
    expect(groundModelStem(registry, 'cap')).toBe('GroundCap');
  });

  it('names the body regions a worn piece covers', () => {
    expect(BODY_REGIONS).toEqual(['BootL', 'BootR', 'Crown', 'Face', 'HandL', 'HandR', 'SleeveL', 'SleeveR', 'ThighL', 'ThighR', 'Torso']);
  });

  it("wears a bracelet on each wrist as that wrist's own piece", () => {
    // The stems keep the numbers the designs were drawn under, the sea's 5 and the forest's 2.
    [1, 5, 3, 4, 2].forEach((drawn, index) => {
      const row = wardrobeRow(registry, 'bracelet', index + 1)!;
      for (const people of PEOPLES) {
        expect(wornStem(row, people, 'bracelet1')).toBe(`WearBraceletT${drawn}Left`);
        expect(wornStem(row, people, 'bracelet2')).toBe(`WearBraceletT${drawn}Right`);
      }
    });
  });

  it('fits a piece to a people where the design is fitted, and gives every people the one piece otherwise', () => {
    const tunic = wardrobeRow(registry, 'tunic', 3)!;
    expect(PEOPLES.map((people) => wornStem(tunic, people, 'chest'))).toEqual(['WearTunicT3', 'WearTunicT3Sopors', 'WearTunicT3Umbrae', 'WearTunicT3Lumina']);
    const boots = wardrobeRow(registry, 'boots', 2)!;
    expect(PEOPLES.map((people) => wornStem(boots, people, 'feet'))).toEqual(Array(PEOPLES.length).fill('WearBootsT5'));
    expect(wardrobeRow(registry, 'sword', 1)).toBeUndefined();
  });

  it("draws each role's set piece of every armor and jewelry base at each set tier in its line's own design", () => {
    expect(registry.wardrobe.filter((row) => row.line !== undefined)).toHaveLength(8 * ROLES.length * SET_TIERS.length);
    for (const base of ['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet']) {
      for (const tier of SET_TIERS) {
        for (const role of ROLES) {
          const row = wardrobeRow(registry, base, tier, role);
          expect(row, `${role} ${base} at tier ${tier}`).toMatchObject({ base, tier, line: role });
          expect(row!.ground).not.toBe(wardrobeRow(registry, base, tier)!.ground);
        }
      }
      expect(wardrobeRow(registry, base, 4, 'healer'), base).toBeUndefined();
    }
    const wimple = wardrobeRow(registry, 'cap', 3, 'healer')!;
    expect(wimple.ground).toBe('GroundCapHealerT3');
    expect(wimple.hairFit).toBe('Grave vigil');
    expect(PEOPLES.map((people) => wornStem(wimple, people, 'head'))).toEqual([
      'WearCapHealerT3Vigils',
      'WearCapHealerT3Sopors',
      'WearCapHealerT3Umbrae',
      'WearCapHealerT3Lumina',
    ]);
    expect(wornStem(wardrobeRow(registry, 'bracelet', 3, 'mystic')!, 'vigils', 'bracelet2')).toBe('WearBraceletMysticT3Right');
    expect(wardrobeRow(registry, 'gloves', 3, 'fighter')).toMatchObject({ covers: ['HandL', 'HandR'], wear: { default: 'WearGlovesFighterT3' } });
  });

  /** A nightmare kind added without a trophy model would drop its trophy as a bare name. A boss's summons drop no trophy, so they need none. */
  it("lays every nightmare's trophy as its own ground model", () => {
    expect(registry.trophyModels).toEqual([
      { id: 'ghost', stem: 'GroundGhostlyWisp' },
      { id: 'petal-wisp', stem: 'GroundWispPetal' },
      { id: 'meadow-hare', stem: 'GroundHareFoot' },
      { id: 'field-bee', stem: 'GroundBeeSting' },
      { id: 'bloom-mantis', stem: 'GroundMantisHook' },
      { id: 'nettle-sprite', stem: 'GroundNettleBarb' },
      { id: 'blossom-stag', stem: 'GroundBlossomAntler' },
      { id: 'werewolf', stem: 'GroundWerewolfTuft' },
      { id: 'hive-guard', stem: 'GroundGuardMandible' },
      { id: 'wax-golem', stem: 'GroundWaxCore' },
      { id: 'comb-drone', stem: 'GroundWaxPlate' },
      { id: 'orchard-crow', stem: 'GroundCrowFeather' },
      { id: 'melt-newt', stem: 'GroundNewtCrest' },
      { id: 'mud-toad', stem: 'GroundWartStone' },
      { id: 'bud-shaman', stem: 'GroundShamanBud' },
      { id: 'lantern-moth', stem: 'GroundEyespotScale' },
      { id: 'troll-raider', stem: 'GroundTrollTusk' },
      { id: 'thorn-warden', stem: 'GroundWardenThorn' },
      { id: 'moss-troll', stem: 'GroundMossCap' },
      { id: 'plume-warden', stem: 'GroundPlume' },
      { id: 'bloom-thrall', stem: 'GroundThrallBriar' },
      { id: 'strangler-vine', stem: 'GroundVineNectary' },
      { id: 'hive-queen', stem: 'GroundQueenCrown' },
      { id: 'ver', stem: 'GroundHeartbloom' },
      { id: 'swarm-scout', stem: 'GroundScoutWing' },
      { id: 'briar-fox', stem: 'GroundBriarBrush' },
      { id: 'dusk-chafer', stem: 'GroundChaferCase' },
      { id: 'scythe-cricket', stem: 'GroundCricketShank' },
      { id: 'poppy-sleeper', stem: 'GroundSleepersPetal' },
      { id: 'grass-hyena', stem: 'GroundHyenaTooth' },
      { id: 'dust-rhino', stem: 'GroundDustPlate' },
      { id: 'chaff-rat', stem: 'GroundChaffTail' },
      { id: 'noon-witch', stem: 'GroundBrokenSickle' },
      { id: 'den-lioness', stem: 'GroundLionessClaw' },
      { id: 'pride-guard', stem: 'GroundGuardsTuft' },
      { id: 'sunmane', stem: 'GroundEmberLock' },
      { id: 'horned-viper', stem: 'GroundViperHorn' },
      { id: 'dust-devil', stem: 'GroundCaravanRag' },
      { id: 'moon-scorpion', stem: 'GroundMoonSting' },
      { id: 'reed-crocodile', stem: 'GroundCrocodileScute' },
      { id: 'waste-vulture', stem: 'GroundVultureQuill' },
      { id: 'mirage', stem: 'GroundMirrorShard' },
      { id: 'salt-husk', stem: 'GroundSaltCrystal' },
      { id: 'sun-scarab', stem: 'GroundSunDisk' },
      { id: 'bronze-sentinel', stem: 'GroundBronzeRay' },
      { id: 'drowned-cantor', stem: 'GroundWetPsalm' },
      { id: 'wrecker', stem: 'GroundWreckersHook' },
      { id: 'reef-crab', stem: 'GroundCrabPincer' },
      { id: 'drowned-deckhand', stem: 'GroundSoddenKnot' },
      { id: 'surf-stallion', stem: 'GroundSurfCrest' },
      { id: 'aestas', stem: 'GroundSundrop' },
      { id: 'wolf', stem: 'GroundWolfFang' },
      { id: 'boar', stem: 'GroundBoarTusk' },
      { id: 'bogey', stem: 'GroundBogeyKnot' },
      { id: 'skeleton-minion', stem: 'GroundOldBone' },
      { id: 'skeleton-warrior', stem: 'GroundCrackedSkull' },
      { id: 'necromancer', stem: 'GroundNecromancerSigil' },
    ]);
    expect(MONSTER_KIND_IDS.filter((kind) => trophyModelStem(registry, kind) === undefined)).toEqual([
      'nurse-bee',
      'newt-egg',
      'thornling',
      'brood-egg',
      'brood-grub',
    ]);
  });

  it('draws a coin pile as its own coin and pouch', () => {
    expect(registry.coinModels).toEqual({ coin: 'GroundCoin', pouch: 'GroundCoinPouch' });
  });

  it('says of everything a hand holds how it is held, and names the gaits that go with it', () => {
    expect(CARRIES.map((carry) => [carry, registry.handModels.filter((rule) => rule.carry === carry).map(({ id }) => id)])).toEqual([
      ['light', ['dagger', 'moonstone', 'wand', 'bone-dagger']],
      ['heavy', ['cudgel', 'mace', 'war-axe']],
      ['blade', ['sword', 'sabre']],
      ['staff', ['skull-staff']],
      ['shield', ['buckler', 'shield', 'iron-buckler', 'skull-shield']],
    ]);
    expect(carryOf(registry, 'war-axe')).toBe('heavy');
    expect(carryOf(registry, 'tunic')).toBeUndefined();
    // Every gait of a dreamer's body has its parts, or it would go with empty hands whatever they hold.
    const gaits = modelForCharacter(registry, 'dreamer-vigils')!.expectedClips.filter((clip) => /^(Walking|Running|Sneaking)/.test(clip));
    expect(registry.carryGaits!.expectedClips.toSorted()).toEqual(gaits.toSorted());
    expect(allModelEntries(registry)).toContainEqual(registry.carryGaits);
  });

  it('lists every model once, character models before object models', () => {
    const stems = allModelEntries(registry).map((entry) => entry.stem);
    expect(new Set(stems).size).toBe(stems.length);
    expect(stems[0]).toBe('Dreamer');
    // Every character stem precedes every prop stem: the listing order the pipeline and the
    // editor pickers present.
    const lastCharacterIndex = Math.max(...registry.characterModels.map((rule) => stems.indexOf(rule.model.stem)));
    const firstPropIndex = Math.min(...registry.objectModels.map((rule) => stems.indexOf(rule.model.stem)));
    expect(lastCharacterIndex).toBeLessThan(firstPropIndex);
    // Hand, ground, wardrobe ground, trophy, and coin models are loaded with the rest, in that order,
    // expecting no clip. A tier-1 wardrobe drop is its base's ground model, listed once.
    const staticStems = [
      ...new Set([
        ...registry.handModels.map((rule) => rule.stem),
        ...registry.groundModels.map((rule) => rule.stem),
        ...registry.wardrobe.map((row) => row.ground),
        ...registry.trophyModels.map((rule) => rule.stem),
        registry.coinModels!.coin,
        registry.coinModels!.pouch,
      ]),
    ];
    expect(allModelEntries(registry).filter(({ expectedClips }) => expectedClips.includes('Move'))).toHaveLength(registry.movements.length);
    expect(allModelEntries(registry)).toContainEqual({ stem: 'MoveTurfQuilt', expectedClips: [...COVER_CLIPS] });
    expect(allModelEntries(registry).slice(-staticStems.length)).toEqual(staticStems.map((stem) => ({ stem, expectedClips: [] })));
    expect(stems).toContain('GroundTunicT5');
    expect(stems).toContain('GroundTunicHealerT3');
    // A worn piece loads when a dreamer first wears it.
    expect(stems.some((stem) => stem.startsWith('Wear'))).toBe(false);
  });

  it('gives every prop an empty clip contract and every character a non-empty one', () => {
    for (const rule of registry.objectModels) {
      expect(rule.model.expectedClips).toEqual([]);
    }
    for (const rule of registry.characterModels) {
      expect(rule.model.expectedClips.length).toBeGreaterThan(0);
    }
  });

  it('blocks where a model is solid, and lets a body over what lies flat and under what hangs', () => {
    const solidityOf = (id: string) => objectModel(registry, id)?.solidity;
    expect(['stone-room-wall', 'rug', 'hatch-light', 'wood-fern-a', 'old-stone'].map(solidityOf)).toEqual(['solid', 'flat', 'aloft', 'soft', 'ground']);
    expect(objectModel(registry, 'stone-room-wall')!.colliders.length).toBeGreaterThan(0);
    expect(objectModel(registry, 'rug')!.colliders).toEqual([]);
    expect(objectModel(registry, 'building-tower')?.colliders.length).toBeGreaterThan(1);
  });

  it("gives a door anchor to the buildings with an interior and the rooms behind the town's, to the crypt, the comb mound, the lions' cave, the temple, and the wreck, to the ruin's breach, to the rooms of spring's outposts, and to the room thresholds, the nave's doorway, and the passage in the cave's wall", () => {
    const anchored = registry.objectModels.filter((rule) => rule.doors.length > 0).map((rule) => rule.id);
    expect(anchored.sort()).toEqual([
      'arena-front',
      'bridgewrights-room',
      'building-arena',
      'building-barracks',
      'building-chapel',
      'building-healer-hall',
      'building-house',
      'building-tavern',
      'building-tower',
      'building-townhall',
      'caravanserai',
      'cave-passage',
      'cave-threshold',
      'chieftain-hall',
      'cider-house',
      'clay-room-threshold',
      'comb-drying-room',
      'comb-mound',
      'comb-threshold-a',
      'comb-threshold-b',
      'crypt',
      'date-store',
      'domed-house',
      'domed-house-room',
      'fighters-front',
      'healers-front',
      'hold-threshold',
      'honey-loft-room',
      'horn-watch-room',
      'hut-threshold',
      'inn-front',
      'keeper-shed-a',
      'keeper-shed-b',
      'lamp-loft',
      'library-front',
      'lion-cave-mouth',
      'narrow-house',
      'narrow-house-room',
      'nave-threshold',
      'net-menders-room',
      'pointed-house',
      'pointed-house-room',
      'pomarias-press-room',
      'red-house',
      'red-house-room',
      'reed-cradle-room',
      'ruin-breach',
      'rush-weavers-room',
      'shop-front',
      'smoke-kitchen-room',
      'stone-room-threshold',
      'temple-front-open',
      'threshing-barn',
      'timber-room-threshold',
      'tower-front',
      'turf-house',
      'turf-house-room',
      'turf-hut-a',
      'turf-hut-b',
      'turf-hut-c',
      'two-bridges-room',
      'water-house',
      'wreck-bow',
      'wreckers-hut',
    ]);
  });

  it("seats the chair, the armchair, and the stool once and the bench twice, each looking forward, the stool turning every way, each place of the bench to its own end and to the back, the town's well and the benches round its trees all the way round, the bench by the lime and the Arena's bench twice from their front alone, the divan twice and no way else, the poufs and the keg as the stool, the crew's bench as the bench, the dance's benches twice from every side, the one drawn chair of the long table as a chair, and nothing else", () => {
    const seated = registry.objectModels.flatMap((rule) => (rule.seats === undefined ? [] : [[rule.id, rule.seats]]));
    const allRound = ['front', 'back', 'left', 'right'];
    /** A place looking `facing`, that far out from the middle and that far to its sitter's left. */
    const outward = (facing: number, out: number, left = 0) => {
      const [across, ahead] = [Math.sin((facing * Math.PI) / 180), Math.cos((facing * Math.PI) / 180)];
      return {
        x: expect.closeTo(across * out + ahead * left, 3),
        z: expect.closeTo(ahead * out - across * left, 3),
        y: 0.216,
        facing,
        open: ['front'],
        turns: [],
      };
    };
    expect(Object.fromEntries(seated)).toEqual({
      chair: [{ x: 0, z: 0.035, y: 0.216, facing: 0, open: ['front', 'left', 'right'], turns: [] }],
      armchair: [{ x: 0, z: 0.065, y: 0.216, facing: 0, open: ['front'], turns: [] }],
      stool: [{ x: 0, z: 0, y: 0.216, facing: 0, open: allRound, turns: [1, 2, 3] }],
      bench: [
        { x: -0.18, z: 0, y: 0.216, facing: 0, open: allRound, turns: [2, 3] },
        { x: 0.18, z: 0, y: 0.216, facing: 0, open: allRound, turns: [1, 2] },
      ],
      'lime-bench': [
        { x: -0.2, z: 0, y: 0.216, facing: 0, open: ['front'], turns: [] },
        { x: 0.2, z: 0, y: 0.216, facing: 0, open: ['front'], turns: [] },
      ],
      'town-well': Array.from({ length: 24 }, (_, place) => outward(15 * place, 1.97)),
      'tree-bench': Array.from({ length: 16 }, (_, place) => outward(45 * Math.floor(place / 2), 0.665, place % 2 === 0 ? -0.17 : 0.17)),
      'yard-bench': [
        { x: -0.42, z: 0.22, y: 0.216, facing: 0, open: ['front'], turns: [] },
        { x: 0.42, z: 0.22, y: 0.216, facing: 0, open: ['front'], turns: [] },
      ],
      divan: [
        { x: -0.32, z: 0.088, y: 0.216, facing: 0, open: ['front', 'left', 'right'], turns: [] },
        { x: 0.32, z: 0.088, y: 0.216, facing: 0, open: ['front', 'left', 'right'], turns: [] },
      ],
      'pouf-blue': [{ x: 0, z: 0, y: 0.216, facing: 0, open: allRound, turns: [1, 2, 3] }],
      'pouf-ochre': [{ x: 0, z: 0, y: 0.216, facing: 0, open: allRound, turns: [1, 2, 3] }],
      'crew-bench': [
        { x: -0.26, z: 0, y: 0.217, facing: 0, open: allRound, turns: [2, 3] },
        { x: 0.26, z: 0, y: 0.217, facing: 0, open: allRound, turns: [1, 2] },
      ],
      'keg-seat': [{ x: 0, z: 0, y: 0.226, facing: 0, open: allRound, turns: [1, 2, 3] }],
      'dance-bench-a': [
        { x: -0.263, z: -0.068, y: 0.216, facing: 0, open: allRound, turns: [] },
        { x: 0.217, z: -0.068, y: 0.216, facing: 0, open: allRound, turns: [] },
      ],
      'dance-bench-b': [
        { x: -0.244, z: -0.022, y: 0.216, facing: 0, open: allRound, turns: [] },
        { x: 0.156, z: -0.022, y: 0.216, facing: 0, open: allRound, turns: [] },
      ],
      'table-chair-c': [{ x: 0, z: 0.042, y: 0.216, facing: 0, open: ['front', 'left', 'right'], turns: [] }],
    });
  });

  it('names the sides of a seat as its sitter sees them', () => {
    expect(SEAT_SIDES).toEqual(['front', 'back', 'left', 'right']);
  });

  it("lights the hearth, the lamps, the candles, the torches, the Combs' mouth, the Queen's dais, the Sunmane's slab and what he spilt, the barn's beam, the Oasis' houses and what burns in them, the temple's last lamp, the nave's windows, the false lanterns, the wreck's hold and the wreckers' hut, spring's kettles, fires, ice, bud, and outposts, and the town's houses and rooms, each by its kind", () => {
    expect(LIGHT_KINDS).toEqual(['candle', 'hearth', 'lamp', 'torch', 'skylight', 'daylight']);
    const lit = registry.objectModels.flatMap((rule) => (rule.light === undefined ? [] : [[rule.id, rule.light.kind]]));
    expect(Object.fromEntries(lit)).toEqual({
      candle: 'candle',
      'floor-lamp': 'lamp',
      'wall-torch': 'torch',
      'standing-torch': 'torch',
      lantern: 'candle',
      'stone-hearth': 'hearth',
      'skull-candle': 'candle',
      'small-stove': 'lamp',
      'candle-shrine': 'candle',
      'town-lamp': 'lamp',
      'town-smithy': 'lamp',
      'building-townhall': 'lamp',
      'building-tavern': 'lamp',
      'building-house': 'lamp',
      'building-arena': 'torch',
      'building-barracks': 'lamp',
      'building-healer-hall': 'lamp',
      'coal-bowl': 'torch',
      'domed-house-room': 'daylight',
      'fighters-back': 'daylight',
      'great-hearth': 'hearth',
      'healers-back': 'daylight',
      'inn-back': 'daylight',
      'library-back': 'daylight',
      'narrow-house-room': 'daylight',
      'pointed-house-room': 'daylight',
      'red-house-room': 'daylight',
      'shop-back': 'daylight',
      'tower-back': 'daylight',
      'turf-house-room': 'daylight',
      'wax-lamp': 'candle',
      'ruin-lamp-a-lit': 'lamp',
      'ruin-lamp-b-lit': 'lamp',
      'ruin-lamp-c-lit': 'lamp',
      'village-kettle': 'candle',
      'ice-block-lantern': 'candle',
      'great-bud-open': 'lamp',
      'fire-pit': 'hearth',
      'long-fire': 'hearth',
      'custos-shrine': 'lamp',
      'queen-dais': 'skylight',
      'sun-slab': 'skylight',
      'spilt-sun-a': 'lamp',
      'spilt-sun-b': 'candle',
      'spilt-sun-c': 'candle',
      'threshing-barn': 'lamp',
      'lantern-post': 'lamp',
      'dust-beam': 'daylight',
      'oasis-lantern': 'lamp',
      'water-house': 'lamp',
      caravanserai: 'lamp',
      'lamp-loft': 'lamp',
      'date-store': 'lamp',
      'clay-room-lamp-bay-lit': 'lamp',
      'lamp-stand': 'lamp',
      'lumina-lamp': 'lamp',
      'tea-brazier': 'hearth',
      'lamp-shelf-a': 'lamp',
      'lamp-shelf-b': 'lamp',
      'glass-bench': 'lamp',
      'glass-kiln': 'hearth',
      'spring-basin': 'daylight',
      'sun-lamp-lit': 'lamp',
      'smudge-pot-lit': 'candle',
      'nave-lamp-lit': 'torch',
      'nave-wall-blind': 'daylight',
      'false-lantern': 'lamp',
      'bell-stove': 'hearth',
      'crew-table': 'candle',
      'hatch-light': 'daylight',
      'hold-bow-light': 'daylight',
      'hold-wall-leak': 'daylight',
      'hold-wall-light': 'daylight',
      'hut-ribs': 'lamp',
      'hut-roof-b': 'daylight',
      'bridgewrights-room': 'daylight',
      'comb-drying-room': 'daylight',
      'comb-threshold-a': 'daylight',
      'honey-loft-room': 'daylight',
      'horn-watch-room': 'daylight',
      'net-menders-room': 'daylight',
      'pomarias-press-room': 'daylight',
      'reed-cradle-room': 'daylight',
      'rush-weavers-room': 'daylight',
      'smoke-kitchen-room': 'daylight',
      'two-bridges-room': 'daylight',
    });
  });

  it("burns the street lamp's flame inside its lantern, over the pan and under the cap", () => {
    // The lantern as the model is built: its pan's underside and its roof's.
    const lantern = { bottom: 1.16, top: 1.79 };
    const flame = objectModel(registry, 'town-lamp')!.light!;
    expect(flame.y).toBeGreaterThan(lantern.bottom);
    expect(flame.y).toBeLessThan(lantern.top);
  });

  it("draws the barn's beam by day alone, and every other model at any hour", () => {
    expect(registry.objectModels.filter((rule) => rule.byDay === true).map((rule) => rule.id)).toEqual(['dust-beam']);
  });
});

describe('structural invariants the JSON shape cannot express', () => {
  const wardrobeBases = ['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet'];
  interface RawWardrobeRow {
    base: string;
    tier: number;
    line?: string;
    ground: string;
    covers: string[];
    wear: { default?: string; peoples?: Record<string, string>; wrists?: Record<string, string> };
  }
  function rawRow(base: string, tier: number, line?: string): RawWardrobeRow {
    const design = line === undefined ? `${base}-${tier}` : `${base}-${line}-${tier}`;
    return {
      base,
      tier,
      ...(line === undefined ? {} : { line }),
      ground: `Ground-${design}`,
      covers: base === 'tunic' ? ['Torso'] : [],
      wear: base === 'bracelet' ? { wrists: { bracelet1: `Left-${design}`, bracelet2: `Right-${design}` } } : { default: `Wear-${design}` },
    };
  }
  const valid = {
    characterModels: [{ id: 'hero', model: { stem: 'A', expectedClips: ['Idle'] } }],
    peoples: PEOPLES.map((people: string) => ({ people, model: 'hero', scale: [1, 1, 1] })),
    handModels: [{ id: 'sword', stem: 'HandSword', carry: 'blade' }],
    groundModels: [{ id: 'sword', stem: 'GroundSword' }, ...wardrobeBases.map((base) => ({ id: base, stem: `Ground-${base}-1` }))],
    trophyModels: [{ id: 'ghost', stem: 'GroundGhostlyWisp' }],
    coinModels: { coin: 'GroundCoin', pouch: 'GroundCoinPouch' },
    // The role rows come first, so a lookup that ignored the line would find one of them in place of the neutral row.
    wardrobe: [
      ...wardrobeBases.flatMap((base) => SET_TIERS.flatMap((tier) => ROLES.map((role) => rawRow(base, tier, role)))),
      ...wardrobeBases.flatMap((base) => [1, 2, 3, 4, 5].map((tier) => rawRow(base, tier))),
    ],
    npcWear: [
      {
        id: 'apron',
        slot: 'chest',
        covers: ['Torso'],
        hairFit: 'Kerchief',
        wear: { default: 'WearApron', peoples: { sopors: 'WearApronSopors' } } as RawWardrobeRow['wear'],
      },
      { id: 'rolling-pin', slot: 'mainHand', covers: [] as string[], wear: { default: 'WearRollingPin' } as RawWardrobeRow['wear'] },
    ],
    objectModels: [
      {
        id: 'house',
        model: { stem: 'House', expectedClips: [] as string[] },
        footprint: { width: 4, depth: 3 },
        solidity: 'ground',
        colliders: [rectOutline({ x: -2, z: -1.5, width: 3, depth: 3 })],
        walkSurfaces: [
          { x: 1, z: -0.5, width: 0.5, depth: 1, height: 0.5 },
          { x: 1.5, z: -0.5, width: 0.5, depth: 1, height: 0.25 },
        ],
        doors: [{ id: 'main', x: 1, z: 0, facing: 90, width: 1 }],
        light: { x: 0, y: 1.2, z: 0, kind: 'torch' },
      },
    ],
  };

  /** The valid registry with a bench of a 0.8 by 0.4 m footprint seating `seats`. */
  function withBench(seats: unknown[]): unknown {
    return {
      ...valid,
      objectModels: [
        ...valid.objectModels,
        { id: 'bench', model: { stem: 'Bench', expectedClips: [] }, footprint: { width: 0.8, depth: 0.4 }, solidity: 'soft', seats },
      ],
    };
  }

  /** Sets the house's one collider to the outline of the corners. */
  function withOutline(...corners: number[][]): (registry: typeof valid) => void {
    return (registry) => Object.assign(registry.objectModels[0]!, { colliders: [{ corners }] });
  }

  function broken(mutate: (registry: typeof valid) => void): typeof valid {
    const copy = structuredClone(valid);
    mutate(copy);
    return copy;
  }

  /** The valid registry with three dark models beside its lit house, and two movements among them. */
  const moving = {
    ...valid,
    objectModels: [
      ...valid.objectModels,
      ...['dark-house', 'shed', 'open-shed'].map((id) => ({
        id,
        model: { stem: id, expectedClips: [] as string[] },
        footprint: { width: 1, depth: 1 },
        solidity: 'flat',
      })),
    ],
    movements: [
      { stem: 'MoveShed', from: 'shed', to: 'open-shed', start: 0.5, seconds: 2, contacts: [0.5, 1, 2.5], turn: 'toward' },
      {
        stem: 'MoveHouse',
        from: 'dark-house',
        to: 'house',
        start: 1,
        seconds: 1,
        contacts: [1],
        light: [
          [0, 0],
          [0.5, 1.2],
          [1, 1],
        ],
      },
    ],
  };

  function brokenMovement(mutate: (movements: typeof moving.movements) => void): typeof moving {
    const copy = structuredClone(moving);
    mutate(copy.movements);
    return copy;
  }

  function row(registry: typeof valid, base: string, tier: number, line?: string): RawWardrobeRow {
    return registry.wardrobe.find((candidate) => candidate.base === base && candidate.tier === tier && candidate.line === line)!;
  }

  it('accepts the valid shape, walk surfaces that touch included', () => {
    expect(() => parseModelRegistry(valid)).not.toThrow();
  });

  it('finds the neutral row and each role row apart', () => {
    const registry = parseModelRegistry(valid);
    expect(wardrobeRow(registry, 'cap', 3)?.ground).toBe('Ground-cap-3');
    expect(wardrobeRow(registry, 'cap', 3, 'healer')?.ground).toBe('Ground-cap-healer-3');
    expect(wardrobeRow(registry, 'cap', 3, 'healer')?.line).toBe('healer');
    expect(wardrobeRow(registry, 'cap', 3)).not.toHaveProperty('line');
  });

  it('finds the movement that leads from one model to another, one that takes only its light, and none the other way', () => {
    const registry = parseModelRegistry(brokenMovement(([, house]) => Object.assign(house!, { lends: [{ from: 'shed', to: 'house' }] })));
    const [shed, house] = registry.movements;
    expect(movementBetween(registry, 'shed', 'open-shed')).toEqual({ movement: shed, lent: false });
    expect(movementBetween(registry, 'shed', 'house')).toEqual({ movement: house, lent: true });
    expect(movementBetween(registry, 'open-shed', 'shed')).toBeUndefined();
  });

  it("finds an NPC-only piece by its id beside the wardrobe, in its row's slot alone, worn as its people's fit or else the one for every people", () => {
    const registry = parseModelRegistry(valid);
    const apron = { slot: 'chest', wearId: 'apron' } as const;
    expect(registry.npcWear.map(({ id, slot }) => [id, slot])).toEqual([
      ['apron', 'chest'],
      ['rolling-pin', 'mainHand'],
    ]);
    expect(wornLook(registry, apron, 'sopors')).toEqual({ row: registry.npcWear[0], stem: 'WearApronSopors' });
    expect(wornLook(registry, apron, 'vigils')).toMatchObject({ row: { covers: ['Torso'], hairFit: 'Kerchief' }, stem: 'WearApron' });
    expect(wornLook(registry, { slot: 'chest', baseId: 'tunic', tier: 2 }, 'vigils')).toEqual({ row: wardrobeRow(registry, 'tunic', 2), stem: 'Wear-tunic-2' });
    expect(wornLook(registry, { slot: 'chest', wearId: 'robe' }, 'vigils')).toBeUndefined();
    expect(wornLook(registry, { slot: 'head', wearId: 'apron' }, 'vigils')).toBeUndefined();
  });

  it("holds in a hand whatever is in a hand slot, an NPC's tool too, and hangs a hand model there for an item alone", () => {
    const registry = parseModelRegistry(valid);
    const pin = { slot: 'mainHand', wearId: 'rolling-pin' } as const;
    const sword = { slot: 'mainHand', baseId: 'sword', tier: 1 } as const;
    const apron = { slot: 'chest', wearId: 'apron' } as const;
    expect([pin, sword, apron].map((piece) => [heldInHand(piece), hangsOnHand(piece)])).toEqual([
      [true, false],
      [true, true],
      [false, false],
    ]);
    expect(wornLook(registry, pin, 'umbrae')).toEqual({ row: registry.npcWear[1], stem: 'WearRollingPin' });
  });

  it("reads where a model's Idle carries its gesture, and nothing for a model without one", () => {
    const registry = parseModelRegistry(broken((raw) => Object.assign(raw.characterModels[0]!, { idleGesture: { from: 40, to: 106 } })));
    expect(gestureOf(registry, 'hero')).toEqual({ from: 40, to: 106 });
    expect(gestureOf(parseModelRegistry(valid), 'hero')).toBeUndefined();
  });

  it.each([
    ['an empty stem', (registry: typeof valid) => (registry.objectModels[0]!.model.stem = ''), /non-empty string/],
    ['an empty object id', (registry: typeof valid) => (registry.objectModels[0]!.id = ''), /non-empty string/],
    ['a duplicate object id', (registry: typeof valid) => registry.objectModels.push(registry.objectModels[0]!), /duplicate id "house"/],
    ['an empty clip name', (registry: typeof valid) => (registry.characterModels[0]!.model.expectedClips = ['Idle', '']), /non-empty string/],
    ['a duplicate character id', (registry: typeof valid) => registry.characterModels.push(registry.characterModels[0]!), /duplicate id "hero"/],
    // A character model with no expected clips would pass the pipeline's clip-presence gate
    // vacuously — the exact failure that gate exists to catch.
    ['a character model expecting no clips', (registry: typeof valid) => (registry.characterModels[0]!.model.expectedClips = []), /must expect a clip/],
    ['a body of no people', (registry: typeof valid) => (registry.peoples[0]!.people = 'giants'), /peoples\[0\]\.people: no people "giants"/],
    ['a people without a body', (registry: typeof valid) => registry.peoples.pop(), /no body for "lumina"/],
    ['a duplicate people', (registry: typeof valid) => (registry.peoples[3]!.people = 'vigils'), /duplicate id "vigils"/],
    [
      'a body that is no character model',
      (registry: typeof valid) => (registry.peoples[0]!.model = 'nobody'),
      /peoples\[0\]\.model: no character model "nobody"/,
    ],
    ['a body scale that is not positive', (registry: typeof valid) => (registry.peoples[0]!.scale[1] = 0), /scale\[1\]: expected a positive number/],
    ['a body scale of two axes', (registry: typeof valid) => registry.peoples[0]!.scale.pop(), /scale: expected three axes/],
    ['a hand model of no item', (registry: typeof valid) => (registry.handModels[0]!.id = 'halberd'), /handModels\[0\]\.id: no item "halberd"/],
    ['a hand model without a stem', (registry: typeof valid) => (registry.handModels[0]!.stem = ''), /handModels\[0\]\.stem: expected a non-empty string/],
    ['a hand model held in no known way', (registry: typeof valid) => (registry.handModels[0]!.carry = 'fist'), /handModels\[0\]\.carry/],
    ['a duplicate hand model', (registry: typeof valid) => registry.handModels.push(registry.handModels[0]!), /duplicate id "sword"/],
    ['a ground model of no item', (registry: typeof valid) => (registry.groundModels[0]!.id = 'halberd'), /groundModels\[0\]\.id: no item "halberd"/],
    [
      'a trophy model of no nightmare kind',
      (registry: typeof valid) => (registry.trophyModels[0]!.id = 'dragon'),
      /trophyModels\[0\]\.id: no nightmare kind "dragon"/,
    ],
    ['coin models without a pouch', (registry: typeof valid) => (registry.coinModels.pouch = ''), /coinModels\.pouch: expected a non-empty string/],
    [
      'a wardrobe missing a tier',
      (registry: typeof valid) => (registry.wardrobe = registry.wardrobe.filter((candidate) => candidate !== row(registry, 'tunic', 3))),
      /no row for tunic at tier 3/,
    ],
    ['a duplicate wardrobe row', (registry: typeof valid) => registry.wardrobe.push(row(registry, 'cap', 2)), /duplicate row for cap at tier 2/],
    [
      "a wardrobe missing a role's row",
      (registry: typeof valid) => (registry.wardrobe = registry.wardrobe.filter((candidate) => candidate !== row(registry, 'tunic', 3, 'healer'))),
      /no row for healer tunic at tier 3/,
    ],
    [
      'a role row outside the set tiers',
      (registry: typeof valid) => registry.wardrobe.push(rawRow('boots', 4, 'fighter')),
      /wardrobe\[112\]\.line: no set piece is made at tier 4/,
    ],
    ['a row of no role', (registry: typeof valid) => (row(registry, 'cap', 3, 'mystic').line = 'bard'), /wardrobe\[8\]\.line: no role "bard"/],
    ['a wardrobe row of no tier', (registry: typeof valid) => (row(registry, 'cap', 5).tier = 6), /wardrobe\[76\]\.tier: expected a tier from 1 to 5/],
    [
      'a wardrobe row of a held item',
      (registry: typeof valid) => (row(registry, 'cap', 1).base = 'sword'),
      /wardrobe\[72\]\.base: no armor or jewelry "sword"/,
    ],
    [
      'a bracelet row missing a wrist',
      (registry: typeof valid) => delete row(registry, 'bracelet', 2).wear.wrists!['bracelet2'],
      /wear\.wrists\.bracelet2: expected a non-empty string/,
    ],
    [
      'a bracelet row worn as one piece',
      (registry: typeof valid) => (row(registry, 'bracelet', 1).wear = { default: 'WearBracelet' }),
      /a bracelet is worn as a piece for each wrist alone/,
    ],
    [
      'a row with wrists that is no bracelet',
      (registry: typeof valid) => (row(registry, 'gloves', 1).wear.wrists = { bracelet1: 'L', bracelet2: 'R' }),
      /only a bracelet is worn per wrist/,
    ],
    [
      'a row that leaves a people without a piece',
      (registry: typeof valid) => (row(registry, 'cap', 1).wear = { peoples: { vigils: 'WearCapVigils' } }),
      /wardrobe\[72\]\.wear: no piece for sopors in head/,
    ],
    [
      'a piece fitted to no people',
      (registry: typeof valid) => (row(registry, 'cap', 1).wear.peoples = { giants: 'WearCapGiants' }),
      /wear\.peoples: no people "giants"/,
    ],
    ['a cover of no body region', (registry: typeof valid) => (row(registry, 'tunic', 1).covers = ['Tail']), /covers\[0\]: no body region "Tail"/],
    [
      'a wardrobe base with no tier-1 ground model',
      (registry: typeof valid) => (registry.groundModels = registry.groundModels.filter((rule) => rule.id !== 'cap')),
      /groundModels: cap must lie as its tier-1 wardrobe row, "Ground-cap-1"/,
    ],
    [
      'a tier-1 ground model other than its wardrobe row',
      (registry: typeof valid) => (registry.groundModels.find((rule) => rule.id === 'boots')!.stem = 'GroundBootsT2'),
      /groundModels: boots must lie as its tier-1 wardrobe row, "Ground-boots-1"/,
    ],
    ['a duplicate NPC-only piece', (registry: typeof valid) => registry.npcWear.push(registry.npcWear[0]!), /npcWear: duplicate id "apron"/],
    ['an NPC-only piece in no slot', (registry: typeof valid) => (registry.npcWear[0]!.slot = 'ring1'), /npcWear\[0\]\.slot: expected one of mainHand/],
    [
      'an NPC-only piece worn per wrist',
      (registry: typeof valid) => (registry.npcWear[0]!.wear = { wrists: { bracelet1: 'L', bracelet2: 'R' } }),
      /npcWear\[0\]\.wear: only a bracelet is worn per wrist/,
    ],
    [
      'an NPC-only piece that leaves a people without a piece',
      (registry: typeof valid) => (registry.npcWear[0]!.wear = { peoples: { vigils: 'WearApronVigils' } }),
      /npcWear\[0\]\.wear: no piece for sopors/,
    ],
    [
      'an NPC-only piece covering no body region',
      (registry: typeof valid) => (registry.npcWear[0]!.covers = ['Tail']),
      /npcWear\[0\]\.covers\[0\]: no body region "Tail"/,
    ],
    [
      'a tool in a hand that covers a body region',
      (registry: typeof valid) => (registry.npcWear[1]!.covers = ['HandR']),
      /npcWear\[1\]: a tool in a hand is held there, so it covers nothing and tucks no hair/,
    ],
    [
      'a tool in a hand that tucks the hair',
      (registry: typeof valid) => Object.assign(registry.npcWear[1]!, { hairFit: 'Kerchief' }),
      /npcWear\[1\]: a tool in a hand is held there/,
    ],
    [
      'an idle gesture on a model that expects no Idle',
      (registry: typeof valid) =>
        Object.assign(registry.characterModels[0]!, { model: { stem: 'A', expectedClips: ['Fly'] }, idleGesture: { from: 1, to: 2 } }),
      /characterModels\[0\]\.idleGesture: the model expects no Idle/,
    ],
    [
      'an idle gesture ending where it starts',
      (registry: typeof valid) => Object.assign(registry.characterModels[0]!, { idleGesture: { from: 40, to: 40 } }),
      /characterModels\[0\]\.idleGesture: expected two whole frames, from before to/,
    ],
    [
      'an idle gesture between parts of frames',
      (registry: typeof valid) => Object.assign(registry.characterModels[0]!, { idleGesture: { from: 40.5, to: 106 } }),
      /idleGesture: expected two whole frames/,
    ],
    [
      'an idle gesture before the loop',
      (registry: typeof valid) => Object.assign(registry.characterModels[0]!, { idleGesture: { from: -1, to: 106 } }),
      /idleGesture: expected two whole frames/,
    ],
    [
      'an idle gesture without its end',
      (registry: typeof valid) => Object.assign(registry.characterModels[0]!, { idleGesture: { from: 1 } }),
      /idleGesture\.to: expected a number/,
    ],
    ['a footprint without extent', (registry: typeof valid) => (registry.objectModels[0]!.footprint.depth = 0), /footprint\.depth: expected a positive number/],
    [
      'a solidity of no kind',
      (registry: typeof valid) => (registry.objectModels[0]!.solidity = 'hard'),
      /objectModels\[0\]\.solidity: expected one of solid, soft, flat, aloft, ground/,
    ],
    [
      'a level said twice',
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { levels: [-0.5, -0.5].map((elevation) => ({ elevation, colliders: [] })) }),
      /objectModels\[0\]\.levels\[1\]\.elevation: -0\.5 is said already/,
    ],
    [
      'levels on a model nobody bumps into',
      (registry: typeof valid) =>
        Object.assign(registry.objectModels[0]!, {
          solidity: 'flat',
          colliders: undefined,
          walkSurfaces: undefined,
          levels: [{ elevation: -1, colliders: [] }],
        }),
      /objectModels\[0\]\.levels: only a solid model has them/,
    ],
    [
      'a solid model that blocks nowhere',
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { solidity: undefined, colliders: undefined, walkSurfaces: undefined }),
      /objectModels\[0\]\.colliders: a solid model needs at least one/,
    ],
    ...['soft', 'flat', 'aloft'].map((solidity): [string, (registry: typeof valid) => void, RegExp] => [
      `a ${solidity} model that blocks`,
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { solidity, walkSurfaces: undefined }),
      new RegExp(`objectModels\\[0\\]\\.colliders: a ${solidity} model has none`),
    ]),
    [
      'ground nothing stands on',
      (registry: typeof valid) => (registry.objectModels[0]!.walkSurfaces = []),
      /objectModels\[0\]\.solidity: a ground model has walk surfaces or a mound/,
    ],
    [
      'walk surfaces on a model that is no ground',
      (registry: typeof valid) => (registry.objectModels[0]!.solidity = 'solid'),
      /objectModels\[0\]\.solidity: a model with walk surfaces or a mound is ground/,
    ],
    ['an outline of two corners', withOutline([-1, 0], [1, 0]), /colliders\[0\]\.corners: expected from 3 to 12 corners, got 2/],
    [
      'an outline of thirteen corners',
      withOutline(...Array.from({ length: 13 }, (_, index) => [Math.cos((index * Math.PI * 2) / 13), -Math.sin((index * Math.PI * 2) / 13)])),
      /corners: expected from 3 to 12 corners, got 13/,
    ],
    ['a corner that is no pair', withOutline([-1, 1], [1, 1, 0], [0, -1]), /corners\[1\]: expected \[x, z\]/],
    ['an outline run clockwise', withOutline([0, -1], [1, 1], [-1, 1]), /corners: must run counterclockwise, seen from above with north up/],
    ['an outline that bends inward', withOutline([-1, 1], [0, 0.5], [1, 1], [0, -1]), /corners\[1\]: must turn left there/],
    ['an outline with a corner inside a side', withOutline([-1, 1], [0, 1], [1, 1], [0, -1]), /corners\[1\]: must turn left there/],
    // A star turns left at every point, and goes round twice.
    [
      'an outline that crosses itself',
      withOutline(...[0, 2, 4, 1, 3].map((point) => [Math.cos((point * Math.PI * 2) / 5), -Math.sin((point * Math.PI * 2) / 5)])),
      /corners: must go round once, without crossing itself/,
    ],
    ['a walk surface at floor height', (registry: typeof valid) => (registry.objectModels[0]!.walkSurfaces[0]!.height = 0), /walkSurfaces\[0\]\.height/],
    // Steps cut into a plinth must be cut out of it, or the point resolves to the plinth's height.
    [
      'walk surfaces that overlap',
      (registry: typeof valid) => (registry.objectModels[0]!.walkSurfaces[1]!.x = 1.4),
      /walkSurfaces\[1\]: overlaps .*walkSurfaces\[0\]/,
    ],
    ['a door facing off the axes', (registry: typeof valid) => (registry.objectModels[0]!.doors[0]!.facing = 45), /facing: expected 0, 90, 180, or 270/],
    ['a door without width', (registry: typeof valid) => (registry.objectModels[0]!.doors[0]!.width = 0), /doors\[0\]\.width/],
    ['a duplicate door id', (registry: typeof valid) => registry.objectModels[0]!.doors.push(registry.objectModels[0]!.doors[0]!), /duplicate id "main"/],
    [
      'a light of a kind no client lights',
      (registry: typeof valid) => (registry.objectModels[0]!.light.kind = 'sun'),
      /light\.kind: expected one of candle, hearth, lamp, torch, skylight, daylight/,
    ],
    [
      'a daylight of no color',
      (registry: typeof valid) =>
        Object.assign(registry.objectModels[0]!, { light: { x: 0, y: 1, z: 0, kind: 'daylight', color: 'blue', intensity: 5, distance: 4, night: 0 } }),
      /light\.color: expected a color as #rrggbb/,
    ],
    [
      'a daylight brighter by night than by day',
      (registry: typeof valid) =>
        Object.assign(registry.objectModels[0]!, { light: { x: 0, y: 1, z: 0, kind: 'daylight', color: '#9ccdeb', intensity: 5, distance: 4, night: 1.5 } }),
      /light\.night: expected a share from 0 to 1/,
    ],
    [
      'a model drawn by day alone that carries no daylight',
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { byDay: true }),
      /objectModels\[0\]\.byDay: the model carries no daylight to go by/,
    ],
    [
      'a blanket whose sleeper it lacks',
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { cover: { sleeper: 'nobody', stem: 'MoveBlanket' } }),
      /objectModels\[0\]\.cover\.sleeper: unknown character model "nobody"/,
    ],
    [
      'a blanket whose sleeper cannot lie down',
      (registry: typeof valid) => Object.assign(registry.objectModels[0]!, { cover: { sleeper: registry.characterModels[0]!.id, stem: 'MoveBlanket' } }),
      /objectModels\[0\]\.cover\.sleeper: expected ".+" to carry Lie_Down, Lie_Idle, Lie_StandUp/,
    ],
    [
      'a curtain drawn to a model it lacks',
      (registry: typeof valid) => {
        registry.characterModels[0]!.model.expectedClips.push('Lie_Down', 'Lie_Idle', 'Lie_StandUp');
        Object.assign(registry.objectModels[0]!, { drawn: { sleeper: registry.characterModels[0]!.id, as: 'shut' } });
      },
      /objectModels\[0\]\.drawn\.as: no object model "shut"/,
    ],
    [
      'a curtain drawn to itself',
      (registry: typeof valid) => {
        registry.characterModels[0]!.model.expectedClips.push('Lie_Down', 'Lie_Idle', 'Lie_StandUp');
        Object.assign(registry.objectModels[0]!, { drawn: { sleeper: registry.characterModels[0]!.id, as: registry.objectModels[0]!.id } });
      },
      /objectModels\[0\]\.drawn\.as: ".+" is a curtain to be drawn itself/,
    ],
    ['a light below the ground', (registry: typeof valid) => (registry.objectModels[0]!.light.y = -0.1), /light\.y: expected a number not below the ground/],
  ])('rejects %s', (_name, mutate, message) => {
    expect(() => parseModelRegistry(broken(mutate))).toThrow(message);
  });

  it.each([
    [
      'a movement of a model it lacks',
      (movements: typeof moving.movements) => (movements[0]!.to = 'barn'),
      /registry\.movements\[0\]\.to: no object model "barn"/,
    ],
    [
      'a movement that leads nowhere',
      (movements: typeof moving.movements) => (movements[0]!.to = 'shed'),
      /registry\.movements\[0\]\.to: expected another model/,
    ],
    [
      'two movements between the same models',
      (movements: typeof moving.movements) => movements.push({ ...movements[0]!, stem: 'MoveAgain' }),
      /duplicate id "shed to open-shed"/,
    ],
    ['a contact past its movement', (movements: typeof moving.movements) => (movements[0]!.contacts = [2.6]), /contacts: expected them in order, within/],
    ['contacts out of order', (movements: typeof moving.movements) => (movements[0]!.contacts = [1, 0.6]), /contacts: expected them in order, within/],
    ['a turn it does not know', (movements: typeof moving.movements) => (movements[0]!.turn = 'away'), /registry\.movements\[0\]\.turn: expected one of/],
    // A lamp whose light does not end as its lit model burns would jump as its movement ends.
    [
      'a light that ends brighter than the lit model burns',
      (movements: typeof moving.movements) => (movements[1]!.light!.at(-1)![1] = 1.2),
      /light: expected it to go from how "dark-house" burns/,
    ],
    ['a lamp lit without its light', (movements: typeof moving.movements) => delete movements[1]!.light, /light: expected it to go from how/],
    [
      'a light on a movement between two dark models',
      (movements: typeof moving.movements) => Object.assign(movements[0]!, { light: movements[1]!.light!.map(([at, level]) => [2 * at!, level]) }),
      /light: expected it to go from how/,
    ],
    [
      'a light that stops before its movement',
      (movements: typeof moving.movements) => movements[1]!.light!.pop(),
      /light: expected it from the movement's start/,
    ],
  ])('rejects %s', (_label, mutate, message) => {
    expect(() => parseModelRegistry(brokenMovement(mutate))).toThrow(message);
  });

  /** Three places round something in the bench's footprint, the second with what `second` says of it. */
  const round = (second: object = {}) => [
    { x: 0, z: 0.1, y: 0.2, facing: 0, open: ['front'], turns: [] },
    { x: 0.3, z: 0, y: 0.2, facing: 90, open: ['front'], turns: [], ...second },
    { x: -0.2, z: -0.1, y: 0.2, facing: 215, open: ['front'], turns: [] },
  ];

  it('seats more than two places that run round something, each its own way outward and in front alone', () => {
    expect(parseModelRegistry(withBench(round())).objectModels[1]!.seats).toEqual(round());
  });

  it('seats one or two places side by side across their facing, on the footprint edge and the floor included, each open on the same sides in any order and turning its own ways', () => {
    const seats = [
      { x: -0.4, z: 0, y: 0, facing: 90, open: ['front', 'left'], turns: [1, 2] },
      { x: 0.2, z: 0.2, y: 0.25, facing: 90, open: ['left', 'front'], turns: [] },
    ];
    expect(parseModelRegistry(withBench(seats)).objectModels[1]!.seats).toEqual(seats);
    expect(parseModelRegistry(withBench([{ x: 0, z: 0, y: 0.2, facing: 180, open: ['back'] }])).objectModels[1]!.seats).toHaveLength(1);
  });

  it.each([
    ['no places', [], /seats: expected from 1 to 24 places/],
    [
      'three places in a row, as only a seat running round something has more than two',
      [
        { x: -0.3, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0.3, z: 0, y: 0.2, facing: 0, open: ['front'] },
      ],
      /seats\[0\]\.facing: expected a way outward/,
    ],
    [
      'places round something open on another side than in front',
      round({ open: ['front', 'back'] }),
      /seats\[1\]\.open: expected the front alone on a seat of more than two places/,
    ],
    ['places round something that turn', round({ turns: [2] }), /seats\[1\]\.turns: expected no turn on a seat of more than two places/],
    ['places round something facing a whole turn or more', round({ facing: 360 + 90 }), /seats\[1\]\.facing: expected a heading from 0 to below 360/],
    ['a place facing off the axes', [{ x: 0, z: 0, y: 0.2, facing: 45, open: ['front'] }], /seats\[0\]\.facing: expected 0, 90, 180, or 270/],
    ['a place below the ground', [{ x: 0, z: 0, y: -0.01, facing: 0, open: ['front'] }], /seats\[0\]\.y: expected a number not below the ground/],
    ['a place outside the footprint', [{ x: 0, z: 0.21, y: 0.2, facing: 0, open: ['front'] }], /seats\[0\]: expected a point inside the footprint/],
    [
      'two places facing different ways',
      [
        { x: -0.2, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0.2, z: 0, y: 0.2, facing: 180, open: ['front'] },
      ],
      /seats\[1\]\.facing: expected the facing of .*seats\[0\]/,
    ],
    ['a place open on no side', [{ x: 0, z: 0, y: 0.2, facing: 0, open: [] }], /seats\[0\]\.open: expected at least one side/],
    ['a place open on a side twice', [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['front', 'front'] }], /seats\[0\]\.open: expected each side at most once/],
    ['a place open on an unknown side', [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['top'] }], /seats\[0\]\.open\[0\]: expected one of front, back, left, right/],
    ['a place without open sides', [{ x: 0, z: 0, y: 0.2, facing: 0 }], /seats\[0\]\.open: expected an array/],
    ['a place turning a whole turn', [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['front'], turns: [4] }], /seats\[0\]\.turns\[0\]: expected 1, 2, or 3/],
    ['a place turning by none', [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['front'], turns: [0] }], /seats\[0\]\.turns\[0\]: expected 1, 2, or 3/],
    [
      'a place turning one way twice',
      [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['front'], turns: [1, 1] }],
      /seats\[0\]\.turns: expected each turn at most once/,
    ],
    [
      'a place turning toward the other place',
      [
        { x: -0.2, z: 0, y: 0.2, facing: 0, open: ['front'], turns: [2, 3] },
        { x: 0.2, z: 0, y: 0.2, facing: 0, open: ['front'], turns: [2, 3] },
      ],
      /seats\[1\]\.turns: expected no turn toward the other place, got 3/,
    ],
    [
      'two places open on different sides',
      [
        { x: -0.2, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0.2, z: 0, y: 0.2, facing: 0, open: ['front', 'back'] },
      ],
      /seats\[1\]\.open: expected the open sides of .*seats\[0\]/,
    ],
    [
      'two places one behind the other',
      [
        { x: 0.1, z: -0.1, y: 0.2, facing: 90, open: ['front'] },
        { x: 0.3, z: -0.1, y: 0.2, facing: 90, open: ['front'] },
      ],
      /seats\[1\]: expected beside .*seats\[0\], across its facing/,
    ],
  ])('rejects a seat of %s', (_name, seats, message) => {
    expect(() => parseModelRegistry(withBench(seats))).toThrow(message);
  });

  it('reads absent colliders, walk surfaces, doors, seats, and movements as none, and an absent solidity as solid', () => {
    const rug = { id: 'rug', model: { stem: 'Rug', expectedClips: [] }, footprint: { width: 1, depth: 1 }, solidity: 'flat' };
    const crate = {
      id: 'crate',
      model: { stem: 'Crate', expectedClips: [] },
      footprint: { width: 1, depth: 1 },
      colliders: [rectOutline({ x: 0, z: 0, width: 1, depth: 1 })],
    };
    const bare = { ...valid, objectModels: [rug, crate] };
    expect(parseModelRegistry(bare).objectModels).toMatchObject([
      { solidity: 'flat', colliders: [], walkSurfaces: [], doors: [] },
      { solidity: 'solid', walkSurfaces: [] },
    ]);
    expect(parseModelRegistry(bare).objectModels[0]).not.toHaveProperty('seats');
    expect(parseModelRegistry(bare).movements).toEqual([]);
  });

  it('reads absent hand, ground, and trophy models, an absent or empty wardrobe, and absent NPC-only pieces as none', () => {
    expect(parseModelRegistry({ ...valid, wardrobe: [] }).wardrobe).toEqual([]);
    expect(
      parseModelRegistry({ ...valid, handModels: undefined, groundModels: undefined, trophyModels: undefined, wardrobe: undefined, npcWear: undefined }),
    ).toMatchObject({
      handModels: [],
      groundModels: [],
      trophyModels: [],
      wardrobe: [],
      npcWear: [],
    });
  });

  it('rejects a non-object root', () => {
    expect(() => parseModelRegistry([])).toThrow(ModelRegistryError);
    expect(() => parseModelRegistry(null)).toThrow(ModelRegistryError);
  });
});

it('has the curtain of a bed block alike open and drawn, and a movement between the two that leads back too', () => {
  const registry = bundledModelRegistry();
  const curtains = registry.objectModels.flatMap(({ id, colliders, drawn }) => (drawn === undefined ? [] : [{ id, colliders, as: drawn.as }]));
  expect(curtains.map(({ id }) => id)).toEqual(['bed-curtain-open']);
  for (const { id, colliders, as } of curtains) {
    expect(objectModel(registry, as)!.colliders).toEqual(colliders);
    const { movement } = movementBetween(registry, id, as)!;
    expect(curtainMovement(registry, id, as)).toEqual({ movement, lent: false });
    expect(curtainMovement(registry, as, id)).toEqual({ movement: { ...movement, start: 0, contacts: [movement.seconds] }, lent: false, backward: true });
  }
});

describe('missingClips', () => {
  it('reports only the absent clips', () => {
    expect(missingClips(['Idle', 'Walking_A'], ['Idle'])).toEqual(['Walking_A']);
    expect(missingClips(['Idle'], ['Idle', 'Extra'])).toEqual([]);
    expect(missingClips([], ['Idle'])).toEqual([]);
  });
});

describe('placement elevation', () => {
  const placement = { id: 'p', modelId: 'rug', x: 1, z: 2, yaw: 0, elevation: 0.5 };

  it('lifts a model that has no walk surfaces', () => {
    expect(placementElevation(placement, objectModel(TEST_REGISTRY, 'rug'))).toBe(0.5);
  });

  /** Bodies walk on those surfaces and collision never lifts them, so the drawn model must not either. */
  it('keeps a model with walk surfaces on the ground whatever its record says', () => {
    expect(placementElevation({ ...placement, modelId: 'dais' }, objectModel(TEST_REGISTRY, 'dais'))).toBe(0);
  });

  it('lifts a model the registry does not know', () => {
    expect(placementElevation({ ...placement, modelId: 'unmapped' }, undefined)).toBe(0.5);
  });
});
