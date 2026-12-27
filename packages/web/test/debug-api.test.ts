import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell, element } from '@/ui';
import { installDebugAPI, makeDebugAPI } from '@/debugApi';
import { ClientWorld, NO_PROGRESSION_MESSAGE } from '@/client';
import { OUTDOOR_SPACE_ID, seenGrid } from '@somnio/core';
import type { PlacedSeat, Point } from '@somnio/core';
import { encodeBase64 } from '@somnio/protocol';
import { committedSectors } from '@/splash/sectors';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { carrying, inventoryFrame, item } from './helpers/inventory';
import { clientEntity, enterSpaceFrame, entityFrame, outfit, sectorFrame } from './helpers/worldFixture';
import { FakeAudioContext } from './helpers/fakeAudio';
import { seenFrom, stateOf } from './helpers/mapState';
import { ownShell } from './helpers/shells';

/**
 * The `window.somnio` introspection surface.
 *
 * It exists because a WebGL canvas is opaque to a DOM-driving agent: the panels and the chat input
 * are snapshot-able, but the character's position, the sector it stands in, and whether a model resolved
 * are not. These assertions pin the shape agent recipes depend on, and the gating that keeps it off
 * a production page nobody asked to debug.
 */

describe('the debug API', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
  });

  afterEach(() => {
    container.remove();
    delete (window as unknown as Record<string, unknown>).somnio;
    vi.restoreAllMocks();
  });

  function shell(): AppShell {
    return ownShell(
      new AppShell({
        container,
        capabilities: { hasWebGL: true },
        startRendering: false,
      }),
    );
  }

  it('reports a disconnected session without throwing', () => {
    const api = makeDebugAPI(shell());

    expect(api.connectionState()).toBe('disconnected');
    expect(api.player()).toBeUndefined();
    expect(api.spaceId()).toBeUndefined();
    expect(api.sectorName()).toBeUndefined();
    expect(api.entities()).toEqual([]);
    expect(api.chatHistory()).toEqual([]);
    expect(api.walk()).toBeUndefined();
    expect(api.groundScreenPoint(0, 0)).toBeUndefined();
  });

  it("reports the local player once the entity stream has placed it, what a dreamer holds, each level, and an elite's rank and trait", () => {
    const app = shell();
    app.controller.selfId = 'self';
    app.controller.entities.set(
      'self',
      clientEntity({ position: { x: 12.8, z: 9.6 }, facing: 90, level: 3, outfit: outfit({ mainHand: 'sword', offHand: 'moonstone' }) }),
    );
    app.controller.entities.set('npc:EdariaSquare/libus', clientEntity({ id: 'npc:EdariaSquare/libus', kind: 'npc', name: 'Libus', position: { x: 3, z: 4 } }));
    app.controller.entities.set('monster:1', clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 6, z: 7 }, level: 2 }));
    app.controller.entities.set(
      'monster:2',
      clientEntity({ id: 'monster:2', kind: 'monster', name: 'Ghost', position: { x: 8, z: 7 }, rank: 'elite', trait: 'shielded' }),
    );

    const api = makeDebugAPI(app);
    expect(api.player()).toEqual({ x: 12.8, z: 9.6, facing: 90, gait: 'jog', name: 'Tester' });
    expect(api.entities()).toEqual([
      { id: 'self', kind: 'player', name: 'Tester', x: 12.8, z: 9.6, condition: 'hale', level: 3, outfit: outfit({ mainHand: 'sword', offHand: 'moonstone' }) },
      { id: 'npc:EdariaSquare/libus', kind: 'npc', name: 'Libus', x: 3, z: 4, condition: 'hale' },
      { id: 'monster:1', kind: 'monster', name: 'Ghost', x: 6, z: 7, condition: 'hale', level: 2 },
      { id: 'monster:2', kind: 'monster', name: 'Ghost', x: 8, z: 7, condition: 'hale', rank: 'elite', trait: 'shielded' },
    ]);
  });

  it("reports the player's own pools, progression, inventory, and open service panel", () => {
    const app = shell();
    const energy = { healthCurrent: 40, healthMax: 100, balanceCurrent: 0, balanceMax: 100, spiritCurrent: 70, spiritMax: 110 };
    const progression = { ...NO_PROGRESSION_MESSAGE, level: 2, experience: 40, role: 'healer' as const, talents: [{ talentId: 'touch', rank: 1 }] };
    app.controller.dispatch(enterSpaceFrame());
    app.controller.dispatch({ tag: 'energy', payload: energy });
    app.controller.dispatch({ tag: 'progression', payload: progression });
    const inventory = inventoryFrame(carrying({ coins: 12, worn: [item('moonstone')], bag: [item('cap')] }));
    app.controller.dispatch(inventory);
    app.session.servicePanel = clientEntity({ id: 'npc:EdariaHealerHall/sana', kind: 'npc', service: 'healerMaster' });

    const api = makeDebugAPI(app);
    expect(api.energy()).toEqual(energy);
    expect(api.progression()).toEqual(progression);
    expect(api.inventory()).toEqual(inventory.payload);
    expect(api.servicePanel()).toBe('npc:EdariaHealerHall/sana');
    // No scene draws anything in this shell, so there is nowhere to point.
    expect(api.screenPoint('bren')).toBeUndefined();
  });

  it('lists each door of the held sectors with where on the page its press region is drawn', () => {
    const app = shell();
    vi.spyOn(container.querySelector('canvas')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
    const meadow = outdoorSector(
      'Meadow',
      { x: 0, z: 0 },
      {
        placements: [{ id: 'house-1', modelId: 'building-house', x: 14, z: 8, yaw: 270, elevation: 0 }],
        doors: [{ id: 'to-hall', placement: 'house-1', anchor: 'main', target: { sector: 'Hall', door: 'exit' } }],
      },
    );
    app.controller.dispatch(enterSpaceFrame());
    app.controller.dispatch(sectorFrame(meadow));
    app.controller.dispatch(entityFrame());

    const [door] = makeDebugAPI(app).doors();
    expect(door).toEqual({ sector: 'Meadow', doorId: 'to-hall', screen: app.pagePointOfDoor('Meadow', 'to-hall') });
    expect(door!.screen).toEqual({ x: expect.any(Number), y: expect.any(Number) });
  });

  it('lists each place to sit on of the held sectors, who sits on it, and where on the page a press picks it, and reports a posture', () => {
    const app = shell();
    vi.spyOn(container.querySelector('canvas')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
    const meadow = outdoorSector(
      'Meadow',
      { x: 0, z: 0 },
      {
        placements: [
          { id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 },
          { id: 'chair-2', modelId: 'chair', x: 14, z: 12, yaw: 90, elevation: 0 },
        ],
      },
    );
    app.controller.dispatch(enterSpaceFrame());
    app.controller.dispatch(sectorFrame(meadow));
    app.controller.dispatch(entityFrame());
    const [first, second] = app.controller.world!.seats;
    const seated = { pose: 'seated' as const, seat: first!.ref, sheathed: true as const };
    app.controller.dispatch(entityFrame({ id: 'peer', name: 'Mira', x: first!.point.x, z: first!.point.z, posture: seated }));

    const api = makeDebugAPI(app);
    const entries = (seat: PlacedSeat): Point[] => seat.entries.map(({ point }) => point);
    expect(api.seats()).toEqual([
      { ...first!.ref, x: 12, z: 10.035, facing: 0, entries: entries(first!), turns: [], takenBy: 'peer', screen: app.pagePointOfSeat(first!.ref) },
      { ...second!.ref, x: 14.035, z: 12, facing: 90, entries: entries(second!), turns: [], takenBy: undefined, screen: app.pagePointOfSeat(second!.ref) },
    ]);
    expect(entries(first!)).toHaveLength(5);
    expect(api.seats()[1]!.screen).toEqual({ x: expect.any(Number), y: expect.any(Number) });
    expect(api.entities().find(({ id }) => id === 'peer')?.posture).toEqual(seated);
    expect(api.entities().find(({ id }) => id === 'self')).not.toHaveProperty('posture');
  });

  it('reports the quests as the last frame said, and the quest marker of each carrier in view', () => {
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    const world = new ClientWorld('outdoors', TEST_REGISTRY);
    world.addSector(
      outdoorSector(
        'Meadow',
        { x: 0, z: 0 },
        {
          placements: [{ id: 'notice-board-1', modelId: 'box', x: 16, z: 10, yaw: 0, elevation: 0 }],
          fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
        },
      ),
    );
    app.controller.world = world;
    app.controller.entities.set('npc:EdariaLibrary/libus', clientEntity({ id: 'npc:EdariaLibrary/libus', kind: 'npc', name: 'Libus' }));
    const bounty = { day: 3, land: 'Meadow', monsterKind: 'ghost', objective: 'driveOff' as const, count: 4, reward: { coins: 20, gear: 1 } };
    const quests = { active: [{ questId: 'restless-graves', progress: [2] }], done: ['fighter-trial'], bounties: [bounty] };
    app.controller.dispatch({ tag: 'quests', payload: quests });

    const api = makeDebugAPI(app);
    expect(api.quests()).toEqual(quests);
    // Sana and Tacita offer their trials too, but stand out of view; no scene draws anything in this shell.
    expect(api.questMarkers()).toEqual([
      { carrierId: 'npc:EdariaLibrary/libus', marker: 'offer', screen: undefined },
      { carrierId: 'fixture:Meadow/fixture-1', marker: 'bountyOffer', screen: undefined },
    ]);
    // Before the player's body is placed the HUD shows nothing, the tracker included.
    expect(api.questTracker()).toEqual({
      shown: false,
      listShown: true,
      folded: false,
      quests: [{ questId: 'restless-graves', title: 'Restless Graves', lines: ['Drive off 4 Skeletons in the Graveyard: 2/4'] }],
    });

    // A quest taken on is said over the world, and a quest done waits its turn behind it while the tracker lists it first.
    app.controller.dispatch({ tag: 'quests', payload: { ...quests, active: [{ questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] }, ...quests.active] } });
    app.controller.dispatch({
      tag: 'quests',
      payload: {
        ...quests,
        active: [
          { questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] },
          { questId: 'restless-graves', progress: [4] },
        ],
      },
    });
    expect(container.querySelector('.hud-quest-banner')?.textContent).toBe(
      "Quest acceptedA Newcomer's ErrandVisit Mercus in his shop.Read the bounty board on the square.Meet Pugnax and Sana in their halls.Find the Mystics' tower on the square.",
    );
    expect(api.questTracker().quests).toEqual([
      { questId: 'restless-graves', title: 'Restless Graves', lines: [], returnTo: 'Return to Memor.' },
      {
        questId: 'newcomer-errand',
        title: "A Newcomer's Errand",
        lines: [
          'Visit Mercus in his shop: 0/1',
          'Read the bounty board on the square: 0/1',
          'Meet Pugnax and Sana in their halls: 0/2',
          "Find the Mystics' tower on the square: 0/1",
        ],
      },
    ]);

    // The lines met leave the list, said as how many are met.
    app.controller.dispatch({
      tag: 'quests',
      payload: {
        ...quests,
        active: [
          { questId: 'newcomer-errand', progress: [1, 1, 0, 0, 0] },
          { questId: 'restless-graves', progress: [4] },
        ],
      },
    });
    expect(api.questTracker().quests.find(({ questId }) => questId === 'newcomer-errand')).toEqual({
      questId: 'newcomer-errand',
      title: "A Newcomer's Errand",
      lines: ['Meet Pugnax and Sana in their halls: 0/2', "Find the Mystics' tower on the square: 0/1"],
      met: '2 done',
    });
  });

  it('reports the target, its vitals, the gaze lock, Run, and slot 1 with its action', () => {
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    app.controller.entities.set('monster:1', clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost' }));
    const api = makeDebugAPI(app);
    expect(api.target()).toBeUndefined();
    expect(api.gazeLocked()).toBe(false);
    expect(api.engaged()).toBe(false);
    expect(api.engageAction()).toBeUndefined();
    expect(api.walking()).toBe(false);

    app.session.select('monster:1');
    app.controller.dispatch({ tag: 'vitals', payload: { entityId: 'monster:1', health: 0.75 } });
    app.session.toggleEngage();
    app.session.toggleWalk();

    expect(api.target()).toBe('monster:1');
    expect(api.vitals('monster:1')).toBe(0.75);
    expect(api.gazeLocked()).toBe(true);
    expect(api.engaged()).toBe(true);
    expect(api.engageAction()).toBe('attack');
    expect(api.walking()).toBe(true);
  });

  it("reports the belt's abilities with the cooldown each waits on, and the effects of the player and the target in seconds", () => {
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    app.controller.entities.set('self', clientEntity());
    app.controller.entities.set('monster:1', clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 12, z: 30 } }));
    const energy = { healthCurrent: 100, healthMax: 100, balanceCurrent: 100, balanceMax: 100, spiritCurrent: 100, spiritMax: 100 };
    const talents = [
      { talentId: 'brace', rank: 1 },
      { talentId: 'lunge', rank: 1 },
    ];
    app.controller.dispatch({ tag: 'energy', payload: energy });
    app.controller.dispatch({
      tag: 'progression',
      payload: { level: 1, experience: 0, role: 'fighter', talents, bar: [{ abilityId: 'brace' }, { abilityId: 'lunge' }, {}, {}, {}] },
    });
    app.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [{ abilityId: 'brace', seconds: 9 }] } });
    app.session.select('monster:1');
    app.controller.dispatch({ tag: 'effects', payload: { entityId: 'self', effects: [{ effectId: 'braced', seconds: 4 }] } });
    app.controller.dispatch({ tag: 'effects', payload: { entityId: 'monster:1', effects: [{ effectId: 'challenged' }] } });
    const api = makeDebugAPI(app);

    // The nightmare stands too far off to leap to.
    const [brace, lunge] = api.abilities();
    expect([brace!.abilityId, brace!.usable, lunge]).toEqual(['brace', true, { abilityId: 'lunge', usable: false, cooldownSeconds: 0 }]);
    expect(brace!.cooldownSeconds).toBeCloseTo(9, 0);
    const [braced] = api.effects('self');
    expect(braced!.effectId).toBe('braced');
    expect(braced!.seconds).toBeCloseTo(4, 0);
    expect(api.effects('monster:1')).toEqual([{ effectId: 'challenged' }]);
  });

  it('reports a channel under way with the seconds it has left, until it lands', () => {
    // The page's clock stands still, so the seconds left are exact however slowly the test runs.
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    app.controller.entities.set('self', clientEntity());
    const api = makeDebugAPI(app);
    expect(api.channel('self')).toBeUndefined();
    app.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    const channel = api.channel('self');
    expect(channel?.abilityId).toBe('deep-mend');
    expect(channel?.seconds).toBe(1.5);
    app.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
    expect(api.channel('self')).toBeUndefined();
  });

  it('reports a raise under way with its Healers and the seconds it has left, until it ends', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    app.controller.entities.set('self', clientEntity({ condition: 'fallen' }));
    app.controller.entities.set('healer', clientEntity({ id: 'healer', kind: 'peer', name: 'Lumi' }));
    const api = makeDebugAPI(app);
    expect(api.raise('self')).toBeUndefined();
    app.controller.dispatch({ tag: 'raising', payload: { targetId: 'self', healerIds: ['healer'], state: 'holding', progress: 0.5, seconds: 3 } });
    const raise = api.raise('self');
    expect(raise?.healerNames).toEqual(['Lumi']);
    expect(raise?.seconds).toBe(3);
    app.controller.dispatch({ tag: 'raising', payload: { targetId: 'self', healerIds: ['healer'], state: 'done', progress: 1, seconds: 0 } });
    expect(api.raise('self')).toBeUndefined();
  });

  it('reports where each fallen dreamer lies, as the server last told a Mystic who senses them', () => {
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    const api = makeDebugAPI(app);
    expect(api.sensed()).toEqual([]);
    app.controller.dispatch({ tag: 'sensed', payload: { bearings: [{ name: 'Mira', x: 30, z: 10 }] } });
    expect(api.sensed()).toEqual([{ name: 'Mira', x: 30, z: 10 }]);
  });

  it('reports a telegraph in view with the seconds left before it strikes, until it strikes or its caster is driven off or leaves view', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    const boss = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Necromancer', rank: 'boss' });
    app.controller.entities.set('monster:1', boss);
    const api = makeDebugAPI(app);
    const wail = { id: 'telegraph-1', casterId: 'monster:1', kind: 'wail', x: 10, z: 10, heading: 30 } as const;
    expect(api.telegraphs()).toEqual([]);
    app.controller.dispatch({ tag: 'telegraph', payload: { ...wail, seconds: 2.5, totalSeconds: 2.5 } });
    now.mockReturnValue(2000);
    expect(api.telegraphs()).toEqual([{ ...wail, area: { shape: 'circle', radius: 4 }, seconds: 1.5 }]);
    now.mockReturnValue(3500);
    expect(api.telegraphs()).toEqual([]);

    app.controller.dispatch({ tag: 'telegraph', payload: { ...wail, id: 'telegraph-2', seconds: 2.5, totalSeconds: 2.5 } });
    app.controller.entities.set('monster:1', { ...boss, condition: 'fallen' });
    expect(api.telegraphs()).toEqual([]);
    app.controller.entities.set('monster:1', boss);
    app.controller.dispatch({ tag: 'leave', payload: { entityId: 'monster:1', leftGame: false } });
    app.controller.entities.set('monster:1', boss);
    expect(api.telegraphs()).toEqual([]);
  });

  it("reports where the Character window draws the player's body and how far it is turned, and nothing while it is not shown", () => {
    const app = shell();
    const api = makeDebugAPI(app);
    expect(api.characterBody()).toBeUndefined();
    vi.spyOn(app.hud.portraits.body, 'getBoundingClientRect').mockReturnValue(new DOMRect(964, 182, 256, 172));
    expect(api.characterBody()).toEqual({ left: 964, top: 182, width: 256, height: 172, turnDegrees: expect.any(Number) });
  });

  it('reports the gaze lock and the queue as a left press on a nightmare takes the lock, a Shift press lines another up, and the lock toggle lets go', () => {
    const app = shell();
    app.controller.dispatch(enterSpaceFrame());
    app.controller.entities.set('self', clientEntity());
    app.controller.entities.set('monster:1', clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 12, z: 10 } }));
    app.controller.entities.set('monster:2', clientEntity({ id: 'monster:2', kind: 'monster', name: 'Ghost', position: { x: 14, z: 10 } }));
    app.controller.presentedOverlay = undefined;
    const api = makeDebugAPI(app);
    expect(api.queue()).toEqual([]);

    app.session.pressEntity('monster:1');
    app.session.queueEntity('monster:2');
    expect([api.target(), api.gazeLocked(), api.queue()]).toEqual(['monster:1', true, ['monster:2']]);
    app.session.toggleGazeLock();
    expect([api.target(), api.gazeLocked()]).toEqual(['monster:1', false]);
  });

  it('reports the walk under way as plain points', () => {
    const app = shell();
    const api = makeDebugAPI(app);

    app.session.predictor.walkTo({ x: 4, z: 5 });
    expect(api.walk()).toEqual({ kind: 'path', destination: { x: 4, z: 5 }, waypoints: [] });

    app.session.predictor.steerToward({ x: 6, z: 7 });
    expect(api.walk()).toEqual({ kind: 'steer', toward: { x: 6, z: 7 } });
  });

  it("tells a finger's stick held from one locked, by its heading and gait, and a leap under either as a leap", () => {
    const app = shell();
    const api = makeDebugAPI(app);
    app.controller.dispatch(enterSpaceFrame());
    app.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    app.controller.dispatch(entityFrame());
    app.controller.presentedOverlay = undefined;

    app.session.pushStick(90, 'jog');
    app.session.runTick(0);
    expect(api.walk()).toEqual({ kind: 'stick', state: 'held', heading: 90, gait: 'jog' });
    app.session.liftStick(true);
    expect(api.walk()).toEqual({ kind: 'stick', state: 'locked', heading: 90, gait: 'jog' });
    app.session.predictor.leapAt({ x: 10, z: 4, radius: 0.3 }, 3, 6);
    expect(api.walk()).toMatchObject({ kind: 'leap' });
  });

  it('lists what each map that shows marks, in the space it names and with its quests, and the share of each land seen', () => {
    const app = shell();
    const api = makeDebugAPI(app);
    expect(api.map()).toEqual({ seen: [{ sector: 'EdariaSquare', share: 1 }] });

    const meadow = committedSectors().find(({ name }) => name === 'BlossomMeadow')!;
    const { columns, rows } = seenGrid(meadow);
    const cells = new Uint8Array(Math.ceil((columns * rows) / 8));
    cells.set([0xff, 0xff]);
    app.controller.dispatch(enterSpaceFrame());
    app.controller.dispatch({ tag: 'seenGround', payload: { lands: [{ sector: 'BlossomMeadow', cells: encodeBase64(cells) }] } });
    expect(api.map().seen.find(({ sector }) => sector === 'BlossomMeadow')).toEqual({ sector: 'BlossomMeadow', share: 16 / (columns * rows) });

    vi.spyOn(app.controller, 'inWorld', 'get').mockReturnValue(true);
    app.render();
    const mira = { x: 25, z: 24 };
    const state = stateOf({
      seen: seenFrom({ x: 24, z: 24 }),
      quests: { active: [{ questId: 'newcomer-errand', progress: [1, 0, 1, 1, 1] }], done: [], bounties: [] },
      entities: new Map([['mira', clientEntity({ id: 'mira', kind: 'peer', name: 'Mira', position: mira })]]),
    });
    app.hud.tick(1000, { worldSeconds: undefined, place: undefined }, state);
    const { small, big } = api.map();
    expect(big).toBeUndefined();
    expect(small!.dots).toContainEqual({ look: 'dreamer', space: OUTDOOR_SPACE_ID, ...mira, says: { title: 'Mira', lines: [] }, quests: [] });
    expect(small!.areas).toEqual([
      {
        space: OUTDOOR_SPACE_ID,
        x: expect.any(Number),
        z: expect.any(Number),
        radius: 1.5,
        says: { title: "A Newcomer's Errand", lines: ['Read the bounty board on the square: 0/1'] },
        quests: ['newcomer-errand'],
      },
    ]);
    // The trial Tacita offers waits at the door of her tower.
    expect(small!.pins.find(({ quests }) => quests.includes('mystic-trial'))).toMatchObject({ marker: 'offer', space: OUTDOOR_SPACE_ID });

    const ground = app.hud.root.querySelector<HTMLCanvasElement>('.hud-world-map__ground')!;
    vi.spyOn(ground, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(ground, 'clientHeight', 'get').mockReturnValue(500);
    app.hud.toggleWindow('map');
    expect(api.map().big).toBeUndefined();
    app.hud.tick(1100, { worldSeconds: undefined, place: undefined }, state);
    expect(api.map().big?.areas).toEqual(small!.areas);
    app.hud.toggleWindow('map');
    app.hud.showSmallMap(false);
    expect([api.map().small, api.map().big]).toEqual([undefined, undefined]);
  });

  it('lists who has which place among the dreamers near the player, how large their frames are, and whether the list is folded', () => {
    const app = shell();
    const api = makeDebugAPI(app);
    expect(api.nearby()).toEqual({ places: [], size: undefined, folded: true });
    const from = { x: 10, z: 10 };
    const follow = (ids: string[], nowMs: number): void => {
      const dreamers = new Map(ids.map((id) => [id, from]));
      const framed = (id: string) => ({ entity: clientEntity({ id, kind: 'peer' }), health: 1, effects: [] });
      app.hud.followNearby({ from, sector: 'NorthMeadow', spaceId: OUTDOOR_SPACE_ID, dreamers, framed, target: undefined }, nowMs);
    };
    follow(['mira', 'joris'], 1000);
    app.hud.root.querySelector<HTMLButtonElement>('.hud-nearby__head')!.click();
    follow(['joris'], 1100);
    expect(api.nearby()).toEqual({ places: [undefined, 'joris'], size: 'portrait', folded: false });
    localStorage.clear();
  });

  it('reports the space, and the sector the predicted position stands in', () => {
    const app = shell();
    const world = new ClientWorld('outdoors', TEST_REGISTRY);
    world.addSector(outdoorSector('EdariaSquare', { x: 0, z: 0 }));
    world.addSector(outdoorSector('NorthMeadow', { x: 0, z: -20 }));
    app.controller.world = world;
    const api = makeDebugAPI(app);

    expect(api.spaceId()).toBe('outdoors');
    expect(api.sectorName()).toBeUndefined();

    world.follow({ x: 10, z: -5 }, app.controller.renderSurface);
    expect(api.sectorName()).toBe('NorthMeadow');
  });

  it('returns chat lines already localized, as the panel renders them', () => {
    const app = shell();
    app.controller.appendChat({ kind: 'joined', playerName: 'Peer' });

    // An agent asserting on a chat line has to see the same text a player would, not a tag name.
    expect(makeDebugAPI(app).chatHistory()).toEqual(['Peer entered the game.']);
  });

  it("reports nothing before the first frame, then the last few seconds' frames, their script by part, and what they drew", () => {
    const app = shell();
    const api = makeDebugAPI(app);
    expect(api.frameStats()).toBeUndefined();

    const drawn = { drawCalls: 300, triangles: 1_000_000, programs: 40, canvas: { width: 2880, height: 1800, pixelRatio: 2 }, detailStep: 0 };
    const frame = (intervalMs: number, worldMs: number, drew = drawn) => ({
      intervalMs,
      parts: { session: 0.1, layout: 0.1, hud: 0.1, scene: 0.2, world: worldMs, portraits: 0.2, overlays: 0.1 },
      ...drew,
    });
    // A slow frame the window has scrolled past, then 150 frames at 60 a second, one long one, and
    // 149 at 120 a second, the last on a smaller canvas with a program more and every step of detail taken.
    app.frameStats.record(frame(500, 50));
    for (let index = 0; index < 150; index += 1) app.frameStats.record(frame(1000 / 60, 0.8));
    app.frameStats.record(frame(50, 8.8));
    for (let index = 0; index < 148; index += 1) app.frameStats.record(frame(1000 / 120, 0.8));
    app.frameStats.record(
      frame(1000 / 120, 0.8, { drawCalls: 600, triangles: 1_300_000, programs: 41, canvas: { width: 1440, height: 900, pixelRatio: 1 }, detailStep: 4 }),
    );

    const stats = api.frameStats()!;
    expect(stats.frames).toBe(300);
    expect(stats.intervalMs).toEqual({ p50: 16.67, p95: 16.67, max: 50 });
    expect(stats.scriptMs).toEqual({ p50: 1.6, p95: 1.6, max: 9.6 });
    expect(stats.partsMs.world).toBeCloseTo((299 * 0.8 + 8.8) / 300, 2);
    expect(stats.fps).toBeCloseTo(1000 / ((150 * 1000) / 60 / 300 + 50 / 300 + (149 * 1000) / 120 / 300), 1);
    // Draw calls and triangles are the window's mean, beside the most draw calls of any frame, and the programs, the canvas, and the step of detail the last frame's.
    expect([stats.drawCalls, stats.drawCallsMax, stats.triangles, stats.programs, stats.canvas, stats.detailStep]).toEqual([
      301,
      600,
      1_001_000,
      41,
      { width: 1440, height: 900, pixelRatio: 1 },
      4,
    ]);
  });

  it('reports whether the sound engine can play, its bus levels, the cues it scheduled, the fliers voiced, and the places playing', () => {
    const audio = new FakeAudioContext();
    const api = makeDebugAPI(
      ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, createAudioContext: () => audio.asContext() })),
    );

    expect(api.sounds()).toEqual({
      live: false,
      hidden: false,
      running: false,
      gains: { master: 1, visibility: 1, effects: 1, ambience: expect.closeTo(10 ** (-6 / 20)), music: expect.closeTo(10 ** (-12 / 20)) },
      scheduled: [],
      flights: [],
      places: [],
    });
    audio.setState('running');
    expect(api.sounds().running).toBe(true);
  });

  it('installs unconditionally in a dev build', () => {
    expect(installDebugAPI(shell(), { isDevelopment: true, search: '' })).toBe(true);
    expect((window as unknown as Record<string, unknown>).somnio).toBeDefined();
  });

  it('stays off a production page that did not ask for it', () => {
    // `entities()` reports every peer's name and position, which is more than the
    // rendered view gives away — so it is opt-in rather than always present.
    expect(installDebugAPI(shell(), { isDevelopment: false, search: '' })).toBe(false);
    expect((window as unknown as Record<string, unknown>).somnio).toBeUndefined();
  });

  it('installs in production when explicitly requested', () => {
    expect(installDebugAPI(shell(), { isDevelopment: false, search: '?debug=1' })).toBe(true);
  });
});
