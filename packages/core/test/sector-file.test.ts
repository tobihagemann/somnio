import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { SectorFileError, readSectorFile, writeSectorFile } from '../src/sectorFile.ts';
import type { MonsterSpawn, SectorNPC } from '../src/sector.ts';
import { SECTOR_FIXTURE_NAMES, readSectorFixture } from './support/sectorFixture.ts';
import { interiorSector, outdoorSector } from './support/worldFixture.ts';

/**
 * The `.somnio-sector` codec against the committed fixtures — a **raw** comparison, not
 * canonicalized JSON: for this format byte identity is exactly right. A failure here means an
 * authored save would rewrite unrelated bytes of every sector the server loads.
 */

function npc(overrides: Partial<SectorNPC> = {}): SectorNPC {
  return { id: 'libus', name: 'Libus', characterModelId: 'libus', x: 1, z: 1, facing: 0, dialog: [], ...overrides };
}

function monsterSpawn(overrides: Partial<MonsterSpawn> = {}): MonsterSpawn {
  return { id: 'spawn-1', kind: 'ghost', x: 1, z: 1, width: 4, depth: 4, maxAlive: 3, eliteChance: 0, ...overrides };
}

/** An interior sector file holding one NPC built from raw JSON, for the reader's refusals of what the model cannot express. */
function roomWithNPC(record: Record<string, unknown>): string {
  const room = JSON.parse(writeSectorFile(interiorSector('Room'))) as Record<string, unknown>;
  return JSON.stringify({ ...room, npcs: [{ id: 'libus', name: 'Libus', characterModelId: 'libus', x: 1, z: 1, facing: 0, ...record }] });
}

/** A committed sector file with one piece of its text replaced, for the reader's refusals. */
function edited(name: (typeof SECTOR_FIXTURE_NAMES)[number], from: string, to: string): string {
  const text = readSectorFixture(name);
  expect(text).toContain(from);
  return text.replace(from, to);
}

describe('fixture byte stability', () => {
  it.each(SECTOR_FIXTURE_NAMES)('%s round-trips byte-identical', (name) => {
    const text = readSectorFixture(name);
    expect(writeSectorFile(readSectorFile(text, name))).toBe(text);
  });
});

describe('the written form', () => {
  it('is 2-space JSON with sorted keys, a trailing newline, and no name', () => {
    expect(writeSectorFile(interiorSector('Room'))).toBe(
      [
        '{',
        '  "brightness": 100,',
        '  "ground": {',
        '    "backgroundMaterialId": "grass"',
        '  },',
        '  "kind": "interior",',
        '  "size": {',
        '    "depth": 10,',
        '    "width": 10',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('leaves out every default and reads it back', () => {
    const sector = outdoorSector('Town', { x: 0, z: 0 }, { placements: [{ id: 'box-1', modelId: 'box', x: 1, z: 2, yaw: 0, elevation: 0 }] });
    const text = writeSectorFile(sector);
    for (const key of ['yaw', 'elevation', 'marks', 'blockers', 'doors', 'npcs', 'monsterSpawns', 'spawn']) {
      expect(text).not.toContain(`"${key}"`);
    }
    expect(readSectorFile(text, 'Town')).toEqual(sector);
  });

  it("writes an NPC's service and reads it back, and writes none for an NPC without one", () => {
    const sector = interiorSector('Inn', { spawn: { x: 3, z: 4, facing: 0 }, npcs: [npc({ id: 'sana', service: 'healerMaster' }), npc()] });
    const text = writeSectorFile(sector);
    expect(text.match(/"service"/g)).toHaveLength(1);
    expect(text).toContain('"service": "healerMaster"');
    expect(readSectorFile(text, 'Inn')).toEqual(sector);
  });

  it("writes a monster spawn's elite chance and reads it back, and writes none at 0", () => {
    const sector = interiorSector('Crypt', { monsterSpawns: [monsterSpawn({ eliteChance: 0.15 }), monsterSpawn({ id: 'spawn-2' })] });
    const text = writeSectorFile(sector);
    expect(text.match(/"eliteChance"/g)).toHaveLength(1);
    expect(text).toContain('"eliteChance": 0.15');
    expect(readSectorFile(text, 'Crypt')).toEqual(sector);
  });

  it("writes a monster spawn's route and hours and reads them back, and writes neither for a spawn without them", () => {
    const route = [
      { x: 0.5, z: 0 },
      { x: 4, z: 2.25 },
      { x: 0, z: 4 },
    ];
    const sector = interiorSector('Crypt', { monsterSpawns: [monsterSpawn({ route, hours: 'night' }), monsterSpawn({ id: 'spawn-2' })] });
    const text = writeSectorFile(sector);
    expect(text.match(/"route"/g)).toHaveLength(1);
    expect(text.match(/"hours": "night"/g)).toHaveLength(1);
    expect(readSectorFile(text, 'Crypt')).toEqual(sector);
    expect(writeSectorFile(readSectorFile(text, 'Crypt'))).toBe(text);
  });

  it("writes a monster spawn's own respawn time and reads it back, and writes none for a spawn without one", () => {
    const sector = interiorSector('Crypt', { monsterSpawns: [monsterSpawn({ respawnSeconds: 750 }), monsterSpawn({ id: 'spawn-2' })] });
    const text = writeSectorFile(sector);
    expect(text.match(/"respawnSeconds"/g)).toHaveLength(1);
    expect(text).toContain('"respawnSeconds": 750');
    expect(readSectorFile(text, 'Crypt')).toEqual(sector);
  });

  it('writes what differs from a default', () => {
    const sector = outdoorSector(
      'Town',
      { x: 0, z: 0 },
      {
        placements: [{ id: 'candle-1', modelId: 'candle', x: 1, z: 2, yaw: 137.5, elevation: 0.76 }],
        spawn: { x: 3, z: 4, facing: 90 },
        npcs: [npc({ greeting: 'Grüß dich, "$name".', dialog: [{ text: 'Bis bald.' }] })],
        monsterSpawns: [monsterSpawn()],
      },
    );
    const text = writeSectorFile(sector);
    expect(text).toContain('"yaw": 137.5');
    expect(text).toContain('"elevation": 0.76');
    expect(text).toContain('"greeting": "Grüß dich, \\"$name\\"."');
    expect(readSectorFile(text, 'Town')).toEqual(sector);
  });

  it("writes an NPC's greetings and each shape of a step's when, and reads them back byte-identical", () => {
    const pugnax = npc({
      id: 'pugnax',
      service: 'fighterMaster',
      greeting: 'Well, $name?',
      greetings: [{ people: 'sopors', text: 'One of the Deep. Well met, $name.' }],
      dialog: [
        { text: 'Whoever would learn from me first drives off a nightmare.', when: { quest: 'fighter-trial', state: 'offered' } },
        { text: 'Meet a blow with your guard.', when: { role: 'own' } },
        { text: 'You walk another path now.', when: { role: 'other' } },
        { text: 'Stand up straight.', when: { role: 'none' } },
        { text: 'The cold remembers you.', when: { people: 'sopors' } },
        { text: 'In the north the dream frays.' },
      ],
    });
    const sector = interiorSector('Hall', { npcs: [pugnax] });
    const text = writeSectorFile(sector);
    expect(text.match(/"when"/g)).toHaveLength(5);
    expect(text).toContain('"greetings"');
    expect(readSectorFile(text, 'Hall')).toEqual(sector);
    expect(writeSectorFile(readSectorFile(text, 'Hall'))).toBe(text);
  });

  it('writes neither a greeting, a dialog, nor an outfit for an NPC with none', () => {
    const text = writeSectorFile(interiorSector('Room', { npcs: [npc()] }));
    expect(text).not.toContain('"greeting"');
    expect(text).not.toContain('"dialog"');
    expect(text).not.toContain('"outfit"');
    expect(readSectorFile(text, 'Room').npcs).toEqual([npc()]);
  });

  it("writes an NPC's outfit of items and NPC-only pieces and reads it back byte-identical", () => {
    const baker = npc({
      id: 'baker',
      characterModelId: 'dreamer-sopors',
      outfit: [
        { slot: 'mainHand', wearId: 'rolling-pin' },
        { slot: 'head', baseId: 'cap', tier: 3, line: 'healer' },
        { slot: 'chest', wearId: 'apron' },
        { slot: 'feet', baseId: 'boots', tier: 2 },
      ],
    });
    const sector = interiorSector('Bakery', { npcs: [baker] });
    const text = writeSectorFile(sector);
    expect(readSectorFile(text, 'Bakery')).toEqual(sector);
    expect(writeSectorFile(readSectorFile(text, 'Bakery'))).toBe(text);
  });
});

it('writes an NPC lying down and the thing that wakes it, a named elite, and what an egg hatches, and reads them back', () => {
  const sector = outdoorSector(
    'Meadow',
    { x: 0, z: 0 },
    {
      placements: [{ id: 'bell', modelId: 'wake-bell', x: 5, z: 5, yaw: 0, elevation: 0 }],
      things: [{ id: 'bell', placement: 'bell', group: 'bells', verb: 'ring' }],
      npcs: [npc({ pose: 'lying', wokenBy: 'bell' }), npc({ id: 'custos', pose: 'sitting' })],
      monsterSpawns: [
        monsterSpawn({ kind: 'scythe-cricket', maxAlive: 1, respawnSeconds: 720, named: 'old-rasp' }),
        monsterSpawn({ id: 'spawn-2', kind: 'brood-egg', hatches: { kind: 'brood-grub', calmedBy: 'bells' } }),
      ],
    },
  );
  const text = writeSectorFile(sector);
  expect(readSectorFile(text, 'Meadow')).toEqual(sector);
  expect(writeSectorFile(readSectorFile(text, 'Meadow'))).toBe(text);
});

describe('reader validation', () => {
  /** The x and z of the Arena's first placement, the refuge's north-west floor tile. No other record stands at this point. */
  const FIRST_PLACEMENT_X = '"x": 8.32,\n      "z": 0.64';

  it('rejects invalid JSON', () => {
    expect(() => readSectorFile('not json', 'X')).toThrow(SectorFileError);
  });

  it('rejects an oversized file before parsing', () => {
    expect(() => readSectorFile(' '.repeat(SOMNIO_CONSTANTS.maxSectorFileBytes + 1), 'X')).toThrow(/file size/);
  });

  it.each([
    ['a missing required field', '"backgroundMaterialId"', '"background"', /sector\.ground\.backgroundMaterialId/],
    ['a non-numeric coordinate', FIRST_PLACEMENT_X, FIRST_PLACEMENT_X.replace('8.32', '"8.32"'), /sector\.placements\[0\]\.x/],
    ['a coordinate out of range', FIRST_PLACEMENT_X, FIRST_PLACEMENT_X.replace('8.32', '1e9'), /exceeds 10000 meters/],
    ['a size beyond the extent cap', '"width": 10.24', '"width": 600', /exceeds 512 meters/],
    ['an unknown kind', '"kind": "interior"', '"kind": "indoor"', /sector\.kind/],
    ['an origin on an interior', '"kind": "interior"', '"kind": "interior", "origin": { "x": 0, "z": 0 }', /origin: not allowed on an interior sector/],
    ['an interior without brightness', '"brightness": 75,', '', /sector\.brightness/],
    ['a duplicate record id', '"id": "floor-boards-2"', '"id": "floor-boards-1"', /duplicate id "floor-boards-1"/],
    ['an id outside the id alphabet', '"id": "bench-1"', '"id": "Bench 1"', /lowercase letters, digits, and hyphens/],
    ['a door on a placement the sector lacks', '"placement": "door-1"', '"placement": "door-9"', /no placement "door-9"/],
    ['an unknown monster kind', '"kind": "ghost"', '"kind": "drache"', /monsterSpawns\[0\]\.kind/],
    ['a spawn of a kind only a boss brings into its fight', '"kind": "ghost"', '"kind": "thornling"', /monsterSpawns\[0\]\.kind: unknown value "thornling"/],
    ['a spawn that keeps nothing alive', '"maxAlive": 3', '"maxAlive": 0', /maxAlive: expected 1 to 16/],
    ['a spawn area without extent', '"width": 2.84', '"width": 0', /expected a positive length/],
    ['a spawn area reaching past the sector', '"width": 2.84', '"width": 9.84', /monsterSpawns\[0\]: its area reaches past the sector/],
    ['an elite chance above 1', '"maxAlive": 3', '"maxAlive": 3, "eliteChance": 1.5', /monsterSpawns\[0\]\.eliteChance: expected a number from 0 to 1/],
    ['an elite chance below 0', '"maxAlive": 3', '"maxAlive": 3, "eliteChance": -0.1', /monsterSpawns\[0\]\.eliteChance: expected a number from 0 to 1/],
    ['a route of one point', '"maxAlive": 3', '"maxAlive": 3, "route": [{ "x": 1, "z": 1 }]', /monsterSpawns\[0\]\.route: needs two points or more/],
    [
      "a route point outside the spawn's area",
      '"maxAlive": 3',
      '"maxAlive": 3, "route": [{ "x": 1, "z": 1 }, { "x": 2.85, "z": 1 }]',
      /monsterSpawns\[0\]\.route\[1\]: lies outside the spawn's area/,
    ],
    ['hours it does not know', '"maxAlive": 3', '"maxAlive": 3, "hours": "day"', /monsterSpawns\[0\]\.hours: unknown value "day"/],
    ['a respawn time of no seconds', '"maxAlive": 3', '"maxAlive": 3, "respawnSeconds": 0', /monsterSpawns\[0\]\.respawnSeconds: expected 1 to 3600, got 0/],
    [
      'a respawn time past an hour',
      '"maxAlive": 3',
      '"maxAlive": 3, "respawnSeconds": 3601',
      /monsterSpawns\[0\]\.respawnSeconds: expected 1 to 3600, got 3601/,
    ],
    ['a respawn time in part of a second', '"maxAlive": 3', '"maxAlive": 3, "respawnSeconds": 60.5', /monsterSpawns\[0\]\.respawnSeconds: expected Int32/],
  ])('rejects %s', (_name, from, to, message) => {
    const text = edited('EdariaArena', from, to);
    expect(() => readSectorFile(text, 'EdariaArena')).toThrow(SectorFileError);
    expect(() => readSectorFile(text, 'EdariaArena')).toThrow(message);
  });

  it.each([
    ['of another kind than its own', { kind: 'ghost' }, /named: "old-rasp" is a scythe-cricket, not a ghost/],
    ['of more than one alive', { maxAlive: 2 }, /maxAlive: a named elite stands alone, got 2/],
    ['with a chance beside its certainty', { eliteChance: 0.1 }, /eliteChance: a named elite is always one/],
    ['back too soon', { respawnSeconds: 599 }, /respawnSeconds: a named elite comes back after 600 to 900/],
    ["back in its kind's time", { respawnSeconds: undefined }, /respawnSeconds: a named elite comes back after 600 to 900/],
  ])("rejects a named elite's spawn %s", (_case, overrides, message) => {
    const spawn = { ...monsterSpawn({ kind: 'scythe-cricket', maxAlive: 1, respawnSeconds: 720, named: 'old-rasp' }), ...overrides };
    const room = JSON.parse(writeSectorFile(interiorSector('Room'))) as Record<string, unknown>;
    expect(() => readSectorFile(JSON.stringify({ ...room, monsterSpawns: [spawn] }), 'Room')).toThrow(message);
  });

  it.each([
    ['a spawn of no egg that hatches', { monsterSpawns: [monsterSpawn({ hatches: { kind: 'brood-grub' } })] }, /hatches: a ghost is no egg/],
    [
      'an egg calmed by things the sector lacks',
      { monsterSpawns: [monsterSpawn({ kind: 'brood-egg', hatches: { kind: 'brood-grub', calmedBy: 'pots' } })] },
      /calmedBy: no thing of the group "pots"/,
    ],
    ['an NPC woken by a thing the sector lacks', { npcs: [npc({ pose: 'lying', wokenBy: 'bell' })] }, /wokenBy: no thing "bell"/],
    ['an NPC woken who does not lie', { npcs: [npc({ pose: 'sitting', wokenBy: 'bell' })] }, /wokenBy: only one lying down is woken/],
    ['an NPC woken who stands', { npcs: [npc({ wokenBy: 'bell' })] }, /wokenBy: only one lying down is woken/],
  ])('rejects %s', (_case, records, message) => {
    const room = JSON.parse(writeSectorFile(interiorSector('Room'))) as Record<string, unknown>;
    expect(() => readSectorFile(JSON.stringify({ ...room, ...records }), 'Room')).toThrow(message);
  });

  it("rejects a calling boss's spawn with a point its summons leave outside the sector, though its area lies inside", () => {
    const text = edited('QueensCell', '"width": 10.08,\n      "x": 2,', '"width": 10.08,\n      "x": 3.5,');
    expect(() => readSectorFile(text, 'QueensCell')).toThrow(/monsterSpawns\[0\]: call point 0 of its hive-queen lies outside the sector at \(14\.94, 0\.60\)/);
  });

  it("rejects a spawn of a boss that keeps a beach whose area is no beach of its lanes' size", () => {
    const text = edited('QueensCell', '"kind": "hive-queen"', '"kind": "aestas"');
    expect(() => readSectorFile(text, 'QueensCell')).toThrow(/monsterSpawns\[0\]: the beach of its aestas measures 10\.08 by .+, not 20 by 16/);
  });

  it('rejects an NPC service it does not know', () => {
    const text = edited('EdariaLibrary', '"id": "libus"', '"id": "libus", "service": "banker"');
    expect(() => readSectorFile(text, 'EdariaLibrary')).toThrow(/npcs\[0\]\.service: unknown value "banker"/);
  });

  it.each([
    ['a script', 'Hello.\n---\nBye.'],
    ['null', null],
  ])('rejects an NPC still carrying a dialogScript of %s, even beside a valid dialog', (_case, dialogScript) => {
    const text = roomWithNPC({ dialogScript, dialog: [{ text: 'Bye.' }] });
    expect(() => readSectorFile(text, 'Room')).toThrow(/npcs\[0\]\.dialogScript: replaced by "dialog"/);
  });

  it('rejects more dialog steps than an NPC may hold before decoding any of them', () => {
    const text = roomWithNPC({ dialog: Array.from({ length: SOMNIO_CONSTANTS.maxNPCDialogSteps + 1 }, () => ({})) });
    expect(() => readSectorFile(text, 'Room')).toThrow(/npcs\[0\]\.dialog: exceeds 32 records/);
  });

  it.each([
    ['an empty greeting', { greeting: '' }, /npcs\[0\]\.greeting: says nothing/],
    ['a greeting of spaces', { greeting: '   ' }, /npcs\[0\]\.greeting: says nothing/],
    ['a greeting past the budget', { greeting: 'a'.repeat(101) }, /npcs\[0\]\.greeting: runs past 100 graphemes/],
    ['an empty step', { dialog: [{ text: '' }] }, /npcs\[0\]\.dialog\[0\]\.text: says nothing/],
    ['a step of spaces', { dialog: [{ text: '   ' }] }, /npcs\[0\]\.dialog\[0\]\.text: says nothing/],
    // 101 bytes, well within the say cap, so only the budget refuses it.
    ['a step of 101 graphemes', { dialog: [{ text: 'a'.repeat(101) }] }, /npcs\[0\]\.dialog\[0\]\.text: runs past 100 graphemes/],
    ['an unknown quest', { dialog: [{ text: 'Hi.', when: { quest: 'dragon-hunt', state: 'held' } }] }, /dialog\[0\]\.when\.quest: unknown value "dragon-hunt"/],
    [
      'an unknown quest standing',
      { dialog: [{ text: 'Hi.', when: { quest: 'fighter-trial', state: 'lost' } }] },
      /dialog\[0\]\.when\.state: unknown value "lost"/,
    ],
    [
      'a when mixing both shapes',
      { dialog: [{ text: 'Hi.', when: { role: 'none', quest: 'fighter-trial', state: 'held' } }] },
      /dialog\[0\]\.when: expected "role" alone/,
    ],
    ['an empty when', { dialog: [{ text: 'Hi.', when: {} }] }, /dialog\[0\]\.when: expected "role" alone/],
    ['an unknown people', { dialog: [{ text: 'Hi.', when: { people: 'giants' } }] }, /dialog\[0\]\.when\.people: unknown value "giants"/],
    ['a greeting for an unknown people', { greetings: [{ people: 'giants', text: 'Hi.' }] }, /greetings\[0\]\.people: unknown value "giants"/],
    ['an empty greeting for a people', { greetings: [{ people: 'lumina', text: ' ' }] }, /greetings\[0\]\.text: says nothing/],
    ["a people's greeting past the budget", { greetings: [{ people: 'lumina', text: 'a'.repeat(101) }] }, /greetings\[0\]\.text: runs past 100 graphemes/],
    [
      'two greetings for one people',
      {
        greetings: [
          { people: 'lumina', text: 'Hi.' },
          { people: 'lumina', text: 'Hello.' },
        ],
      },
      /greetings\[1\]\.people: greets the lumina a second time/,
    ],
    [
      'an outfit of an unknown item',
      { outfit: [{ slot: 'chest', baseId: 'robe', tier: 1 }] },
      /npcs\[0\]\.outfit\[0\]\.baseId: no item "robe" is worn in chest/,
    ],
    [
      'an item worn in a slot it does not fit',
      { outfit: [{ slot: 'head', baseId: 'tunic', tier: 1 }] },
      /outfit\[0\]\.baseId: no item "tunic" is worn in head/,
    ],
    [
      'an item in a design that does not exist',
      { outfit: [{ slot: 'head', baseId: 'cap', tier: 4, line: 'healer' }] },
      /outfit\[0\]: no design of cap at tier 4 in the healer line/,
    ],
    ['an item past the tiers', { outfit: [{ slot: 'head', baseId: 'cap', tier: 6 }] }, /outfit\[0\]: no design of cap at tier 6/],
    [
      'an NPC-only piece with a base',
      { outfit: [{ slot: 'chest', wearId: 'apron', baseId: 'tunic' }] },
      /outfit\[0\]\.baseId: expected nothing beside a wear id/,
    ],
    [
      'two pieces in one slot',
      {
        outfit: [
          { slot: 'chest', baseId: 'tunic', tier: 1 },
          { slot: 'chest', wearId: 'apron' },
        ],
      },
      /outfit\[1\]\.slot: slot "chest" worn twice/,
    ],
  ])('rejects %s', (_name, record, message) => {
    expect(() => readSectorFile(roomWithNPC(record), 'Room')).toThrow(message);
  });

  it.each(['own', 'other'])('rejects a step for the %s role on an NPC that is no master', (role) => {
    for (const service of [{}, { service: 'shopkeeper' }]) {
      const text = roomWithNPC({ ...service, dialog: [{ text: 'Hi.', when: { role } }] });
      expect(() => readSectorFile(text, 'Room')).toThrow(new RegExp(`dialog\\[0\\]\\.when\\.role: "${role}" is for a master's steps`));
    }
  });

  it('reads a step for no role on an NPC that is no master', () => {
    for (const service of [{}, { service: 'shopkeeper' }]) {
      const text = roomWithNPC({ ...service, dialog: [{ text: 'Hi.', when: { role: 'none' } }] });
      expect(readSectorFile(text, 'Room').npcs[0]!.dialog).toEqual([{ text: 'Hi.', when: { role: 'none' } }]);
    }
  });

  it('takes the sector name from the caller, never from the file', () => {
    const text = edited('EdariaArena', '"kind": "interior"', '"kind": "interior", "name": "Elsewhere"');
    expect(readSectorFile(text, 'EdariaArena').name).toBe('EdariaArena');
  });

  it('normalizes an out-of-range facing rather than rejecting it', () => {
    const libus = '"facing": 0,\n      "greeting": "Greetings, $name!"';
    const sector = readSectorFile(edited('EdariaLibrary', libus, libus.replace('0', '450')), 'EdariaLibrary');
    expect(sector.npcs[0]?.facing).toBe(90);
  });
});

/** The editor saves through the writer, so everything the server would refuse at boot is refused at save. */
describe('writer guards', () => {
  it('rejects more NPCs or monster spawns than a sector may hold', () => {
    const npcs = Array.from({ length: SOMNIO_CONSTANTS.maxSectorNPCs + 1 }, (_, index) => npc({ id: `npc-${index}` }));
    expect(() => writeSectorFile(interiorSector('Room', { npcs }))).toThrow(/npcs: exceeds 4096 records/);
    const monsterSpawns = Array.from({ length: SOMNIO_CONSTANTS.maxSectorMonsterSpawns + 1 }, (_, index) => monsterSpawn({ id: `spawn-${index}` }));
    expect(() => writeSectorFile(interiorSector('Room', { monsterSpawns }))).toThrow(/monsterSpawns: exceeds 4096 records/);
  });

  /** 30 m wide and 20 m deep, away from the space's origin: an NPC's position is relative to its sector, and the two extents differ. */
  const field = (npcs: SectorNPC[]) => outdoorSector('Field', { x: 40, z: -20 }, { size: { width: 30, depth: 20 }, npcs });

  it.each([
    ['east', { x: 30.0005, z: 10 }],
    ['west', { x: -0.0005, z: 10 }],
    ['south', { x: 15, z: 20.0005 }],
    ['north', { x: 15, z: -0.0005 }],
  ])('rejects an NPC standing half a millimeter %s of its sector', (_side, at) => {
    expect(() => writeSectorFile(field([npc(at)]))).toThrow(/npcs\[0\]: stands outside the sector/);
  });

  it('accepts an NPC standing on the edge of its sector', () => {
    const npcs = [npc({ id: 'north-west', x: 0, z: 0 }), npc({ id: 'south-east', x: 30, z: 20 })];
    expect(readSectorFile(writeSectorFile(field(npcs)), 'Field').npcs).toEqual(npcs);
  });

  it('rejects a dialog step that could exceed the say cap once it names the longest character name', () => {
    // Four bytes and one grapheme each, so the line reaches the say cap at 60 budgeted graphemes.
    const atCap = `${'🌙'.repeat((SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes - SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes) / 4)}$name`;
    const room = (text: string) => interiorSector('Room', { npcs: [npc({ dialog: [{ text }] })] });
    expect(readSectorFile(writeSectorFile(room(atCap)), 'Room').npcs[0]?.dialog).toEqual([{ text: atCap }]);
    expect(() => writeSectorFile(room(`${atCap}a`))).toThrow(/npcs\[0\]\.dialog\[0\]\.text: can exceed 256 UTF-8 bytes/);
  });

  it('rejects a spawn keeping more alive than the cap', () => {
    const monsterSpawns = [monsterSpawn({ maxAlive: SOMNIO_CONSTANTS.maxSpawnAlive + 1 })];
    expect(() => writeSectorFile(interiorSector('Room', { monsterSpawns }))).toThrow(/maxAlive: expected 1 to 16, got 17/);
  });

  it('rejects brightness on an outdoor sector', () => {
    expect(() => writeSectorFile(outdoorSector('Town', { x: 0, z: 0 }, { brightness: 70 }))).toThrow(/brightness: not allowed on an outdoor sector/);
  });

  it('rejects a coordinate that is not a finite number', () => {
    const blockers = [{ id: 'wall', x: Number.NaN, z: 0, width: 1, depth: 1, yaw: 0 }];
    expect(() => writeSectorFile(interiorSector('Room', { blockers }))).toThrow(SectorFileError);
  });

  it('rejects a serialized file over the byte cap', () => {
    const npcs = [npc({ dialog: [{ text: 'a'.repeat(SOMNIO_CONSTANTS.maxSectorFileBytes) }] })];
    expect(() => writeSectorFile(interiorSector('Room', { npcs }))).toThrow(/file size/);
  });

  it('measures the byte cap in UTF-8 bytes, not UTF-16 code units', () => {
    // An umlaut is one code unit but two UTF-8 bytes, so a `.length` check would pass this.
    const halfCap = Math.trunc(SOMNIO_CONSTANTS.maxSectorFileBytes / 2);
    const npcs = [npc({ dialog: [{ text: 'ü'.repeat(halfCap + 512) }] })];
    expect(() => writeSectorFile(interiorSector('Room', { npcs }))).toThrow(/file size/);
  });
});
