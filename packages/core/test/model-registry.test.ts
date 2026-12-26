import { ROLES } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import {
  BODY_REGIONS,
  LIGHT_KINDS,
  SEAT_SIDES,
  ModelRegistryError,
  PLACEHOLDER_REGISTRY,
  allModelEntries,
  bodyPeople,
  bundledModelRegistry,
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
import { BASE_ITEMS, SET_TIERS } from '../src/items.ts';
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
    expect(modelForCharacter(registry, 'merchant')?.stem).toBe('Merchant');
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
  it("knows where each calm idle carries its gesture: every spring nightmare's but the Petal Wisp's, the Nurse Bee's, and the bosses', summer's that stand still between two gestures and never lie hidden, and the four keepers' in bodies of their own", () => {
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
        'grass-hyena',
        'hive-guard',
        'lantern-moth',
        'lupinus',
        'meadow-hare',
        'melt-newt',
        'mirage',
        'moon-scorpion',
        'moss-troll',
        'mud-toad',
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

  it("holds each keeper's tool in a hand, covering nothing", () => {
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
    ]);
  });

  it('returns undefined for an unmapped character so the loader renders a placeholder', () => {
    expect(modelForCharacter(registry, 'not-a-character')).toBeUndefined();
  });

  it('resolves object ids', () => {
    expect(modelForObjectId(registry, 'timber-room-threshold')?.stem).toBe('TimberRoomThreshold');
    expect(modelForObjectId(registry, 'stone-wall-corner')?.stem).toBe('StoneWallCorner');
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
    for (const [baseId, base] of Object.entries(BASE_ITEMS)) {
      const held = base.slot === 'mainHand' || base.slot === 'offHand';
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
    expect(MONSTER_KIND_IDS.filter((kind) => trophyModelStem(registry, kind) === undefined)).toEqual(['nurse-bee', 'thornling', 'brood-egg', 'brood-grub']);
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
    // Hand, ground, wardrobe ground, and trophy models are loaded with the rest, in that order,
    // expecting no clip. A tier-1 wardrobe drop is its base's ground model, listed once.
    const staticStems = [
      ...new Set([
        ...registry.handModels.map((rule) => rule.stem),
        ...registry.groundModels.map((rule) => rule.stem),
        ...registry.wardrobe.map((row) => row.ground),
        ...registry.trophyModels.map((rule) => rule.stem),
      ]),
    ];
    expect(allModelEntries(registry).filter(({ expectedClips }) => expectedClips.includes('Move'))).toHaveLength(registry.movements.length);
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

  it('blocks by the footprint unless the model says otherwise', () => {
    const wall = objectModel(registry, 'stone-wall')!;
    expect(wall.colliders).toEqual([{ x: -wall.footprint.width / 2, z: -wall.footprint.depth / 2, ...wall.footprint }]);
    for (const id of ['rug', 'candle', 'door-mat']) expect(objectModel(registry, id)?.colliders).toEqual([]);
    expect(objectModel(registry, 'stone-wall-corner')?.colliders).toHaveLength(2);
  });

  it("gives a door anchor to the buildings with an interior, to the crypt, the comb mound, the lions' cave, the temple, and the wreck, to the ruin's breach, and to the room thresholds, the nave's doorway, and the passage in the cave's wall", () => {
    const anchored = registry.objectModels.filter((rule) => rule.doors.length > 0).map((rule) => rule.id);
    expect(anchored.sort()).toEqual([
      'building-barracks',
      'building-chapel',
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
      'comb-mound',
      'comb-threshold-a',
      'comb-threshold-b',
      'crypt',
      'date-store',
      'hold-threshold',
      'hut-threshold',
      'keeper-shed-a',
      'keeper-shed-b',
      'lamp-loft',
      'lion-cave-mouth',
      'nave-doorway',
      'ruin-breach',
      'stone-room-threshold',
      'temple-front-open',
      'threshing-barn',
      'timber-room-threshold',
      'turf-hut-a',
      'turf-hut-b',
      'turf-hut-c',
      'water-house',
      'wreck-bow',
      'wreckers-hut',
    ]);
  });

  it("seats the chair, the armchair, and the stool once and the bench twice, each looking forward, the stool turning every way, each place of the bench to its own end and to the back, the bench round the lime twice from its front alone, the divan twice and no way else, the poufs and the keg as the stool, the crew's bench as the bench, and nothing else", () => {
    const seated = registry.objectModels.flatMap((rule) => (rule.seats === undefined ? [] : [[rule.id, rule.seats]]));
    const allRound = ['front', 'back', 'left', 'right'];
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
    });
  });

  it('names the sides of a seat as its sitter sees them', () => {
    expect(SEAT_SIDES).toEqual(['front', 'back', 'left', 'right']);
  });

  it("lights the hearth, the lamps, the candles, the torches, the Queen's dais, the Sunmane's slab and what he spilt, the barn's beam, the Oasis' houses and what burns in them, the temple's last lamp, the nave's windows, the false lanterns, and the wreck's hold and the wreckers' hut, each by its kind", () => {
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
      'candle-shrine': 'candle',
      'town-lamp': 'lamp',
      'wax-lamp': 'candle',
      'ruin-lamp-a': 'lamp',
      'ruin-lamp-b': 'lamp',
      'ruin-lamp-c': 'lamp',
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
    });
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
    handModels: [{ id: 'sword', stem: 'HandSword' }],
    groundModels: [{ id: 'sword', stem: 'GroundSword' }, ...wardrobeBases.map((base) => ({ id: base, stem: `Ground-${base}-1` }))],
    trophyModels: [{ id: 'ghost', stem: 'GroundGhostlyWisp' }],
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
        colliders: [{ x: -2, z: -1.5, width: 3, depth: 3 }],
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
      objectModels: [...valid.objectModels, { id: 'bench', model: { stem: 'Bench', expectedClips: [] }, footprint: { width: 0.8, depth: 0.4 }, seats }],
    };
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
      ...['dark-house', 'shed', 'open-shed'].map((id) => ({ id, model: { stem: id, expectedClips: [] as string[] }, footprint: { width: 1, depth: 1 } })),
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
    ['a duplicate hand model', (registry: typeof valid) => registry.handModels.push(registry.handModels[0]!), /duplicate id "sword"/],
    ['a ground model of no item', (registry: typeof valid) => (registry.groundModels[0]!.id = 'halberd'), /groundModels\[0\]\.id: no item "halberd"/],
    [
      'a trophy model of no nightmare kind',
      (registry: typeof valid) => (registry.trophyModels[0]!.id = 'dragon'),
      /trophyModels\[0\]\.id: no nightmare kind "dragon"/,
    ],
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
      'a collider without extent',
      (registry: typeof valid) => (registry.objectModels[0]!.colliders[0]!.width = -1),
      /colliders\[0\]\.width: expected a positive number/,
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

  it('seats one or two places side by side across their facing, on the footprint edge and the floor included, each open on the same sides in any order and turning its own ways', () => {
    const seats = [
      { x: -0.4, z: 0, y: 0, facing: 90, open: ['front', 'left'], turns: [1, 2] },
      { x: 0.2, z: 0.2, y: 0.25, facing: 90, open: ['left', 'front'], turns: [] },
    ];
    expect(parseModelRegistry(withBench(seats)).objectModels[1]!.seats).toEqual(seats);
    expect(parseModelRegistry(withBench([{ x: 0, z: 0, y: 0.2, facing: 180, open: ['back'] }])).objectModels[1]!.seats).toHaveLength(1);
  });

  it.each([
    ['no places', [], /seats: expected from 1 to 2 places/],
    [
      'three places',
      [
        { x: -0.3, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0, z: 0, y: 0.2, facing: 0, open: ['front'] },
        { x: 0.3, z: 0, y: 0.2, facing: 0, open: ['front'] },
      ],
      /seats: expected from 1 to 2 places/,
    ],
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

  it('reads absent walk surfaces, doors, seats, and movements as none', () => {
    const bare = { ...valid, objectModels: [{ id: 'crate', model: { stem: 'Crate', expectedClips: [] }, footprint: { width: 1, depth: 1 } }] };
    expect(parseModelRegistry(bare).objectModels[0]).toMatchObject({ walkSurfaces: [], doors: [] });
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
