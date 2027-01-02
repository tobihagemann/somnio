import { describe, expect, it } from 'vitest';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import { SoundRegistryError, bundledSoundRegistry, hitClassOf, parseSoundRegistry, requiredCueIds } from '../src/soundRegistry.ts';
import registryJSON from '../data/SoundRegistry.json' with { type: 'json' };
import { SECTOR_FIXTURE_NAMES } from './support/sectorFixture.ts';

const models = bundledModelRegistry();

describe('the committed sound registry', () => {
  const registry = parseSoundRegistry(registryJSON, models);

  it('is what bundledSoundRegistry resolves', () => {
    expect(bundledSoundRegistry()).toEqual(registry);
  });

  it('registers exactly the cues a binding plays', () => {
    expect(Object.keys(registry.cues).sort()).toEqual(requiredCueIds().sort());
  });

  it("wants the second its sound starts played back whichever way a curtain's movement leads", () => {
    const otherWay = models.movements.map((movement) =>
      movement.stem === 'MoveBedCurtain' ? { ...movement, from: movement.to, to: movement.from } : movement,
    );
    expect(parseSoundRegistry(registryJSON, { ...models, movements: otherWay }).movements).toEqual(registry.movements);
  });

  /** An unmapped sector is quiet, so this is the only detector for a committed sector left without sound. */
  it('puts every committed sector in a place', () => {
    expect(SECTOR_FIXTURE_NAMES.filter((name) => registry.sectors[name] === undefined)).toEqual([]);
  });

  /** A heavy foot's pitch says how big its body is, so no two of a kind may differ in it. */
  it("varies a heavy body's steps in level alone", () => {
    const steps = Object.entries(registry.cues).filter(([id]) => id.startsWith('step-'));
    expect(steps).toHaveLength(11);
    expect(steps.filter(([, cue]) => cue.vary !== 'level')).toEqual([]);
  });

  /** Most falls hold the moments their body comes down, which a change of pitch would move off the drawn ones. */
  it('varies in pitch only the falls that hold no landing', () => {
    const falls = Object.entries(registry.cues).filter(([id]) => id.startsWith('creature-') && id.endsWith('-death'));
    const loose = ['bogey', 'brood-egg', 'brood-grub', 'necromancer', 'newt-egg', 'skeleton-minion', 'skeleton-warrior'];
    expect(
      falls
        .filter(([, cue]) => cue.vary !== 'level')
        .map(([id]) => id)
        .sort(),
    ).toEqual(loose.map((kind) => `creature-${kind}-death`));
  });

  it('lands a blade and an axe as blades, and a club, a mace, and an empty hand as blunt', () => {
    expect(hitClassOf(registry.equip.sword)).toBe('blade');
    expect(hitClassOf(registry.equip['war-axe'])).toBe('blade');
    expect(hitClassOf(registry.equip.cudgel)).toBe('blunt');
    expect(hitClassOf(registry.equip.mace)).toBe('blunt');
    expect(hitClassOf(undefined)).toBe('blunt');
  });
});

describe('structural invariants the JSON shape cannot express', () => {
  type Raw = Record<string, Record<string, unknown>>;

  function broken(mutate: (registry: Raw) => void): Raw {
    const copy = structuredClone(registryJSON) as unknown as Raw;
    mutate(copy);
    return copy;
  }

  it.each([
    ['a missing derived cue', (registry: Raw) => delete registry['cues']!['creature-wolf-aggro'], /registry\.cues: no cue "creature-wolf-aggro"/],
    ['a missing companion cue', (registry: Raw) => delete registry['cues']!['creature-shade-hurt'], /registry\.cues: no cue "creature-shade-hurt"/],
    [
      'a companion aggro cue, which no binding plays',
      (registry: Raw) => (registry['cues']!['creature-shade-aggro'] = { clips: ['creature-shade-hurt-1'], vary: 'pitch' }),
      /cues\.creature-shade-aggro: no binding plays it/,
    ],
    ['a companion without its body', (registry: Raw) => delete registry['monsters']!['shade'], /registry\.monsters: nothing for "shade"/],
    ["a people's voice left out", (registry: Raw) => delete registry['cues']!['action-laugh-umbrae'], /registry\.cues: no cue "action-laugh-umbrae"/],
    ['a blade that is no item', (registry: Raw) => (registry['blades'] as unknown as string[]).push('halberd'), /registry\.blades\[3\]: no item "halberd"/],
    ['a blade named twice', (registry: Raw) => (registry['blades'] as unknown as string[]).push('sword'), /registry\.blades: duplicate id "sword"/],
    ['a missing fixed cue', (registry: Raw) => delete registry['cues']!['ui-open'], /registry\.cues: no cue "ui-open"/],
    [
      'a cue no binding plays',
      (registry: Raw) => (registry['cues']!['boss-necromancer-feed'] = { clips: ['necromancer-call-1'], vary: 'none' }),
      /cues\.boss-necromancer-feed: no binding plays it/,
    ],
    [
      'a cue of an unknown ability',
      (registry: Raw) => (registry['cues']!['ability-fireball'] = { clips: ['ability-fireball-1'], vary: 'level' }),
      /cues\.ability-fireball: no binding plays it/,
    ],
    ['a cue without a clip', (registry: Raw) => (registry['cues']!['swing'] = { clips: [], vary: 'pitch' }), /cues\.swing\.clips: expected a clip/],
    [
      'a cue naming a take twice',
      (registry: Raw) => (registry['cues']!['swing'] = { clips: ['swing-1', 'swing-1'], vary: 'pitch' }),
      /cues\.swing\.clips: duplicate id "swing-1"/,
    ],
    ['a cue of an unknown variation', (registry: Raw) => (registry['cues']!['swing'] = { clips: ['swing-1'], vary: 'wild' }), /cues\.swing\.vary/],
    ['an unknown base', (registry: Raw) => (registry['equip']!['halberd'] = 'blade'), /equip\.halberd: no item "halberd"/],
    ['an unmapped base', (registry: Raw) => delete registry['equip']!['dagger'], /registry\.equip: nothing for "dagger"/],
    ['an unknown equip kind', (registry: Raw) => (registry['equip']!['dagger'] = 'spoon'), /equip\.dagger: expected one of/],
    [
      'an unknown monster kind',
      (registry: Raw) => (registry['monsters']!['dragon'] = { material: 'flesh', blow: 'bite' }),
      /monsters\.dragon: no nightmare or companion kind/,
    ],
    ['an unmapped monster kind', (registry: Raw) => delete registry['monsters']!['ghost'], /registry\.monsters: nothing for "ghost"/],
    [
      'a flight of an unknown kind',
      (registry: Raw) => (registry['flights']!['dragon'] = { hover: 'flight-field-bee', stop: 0.2 }),
      /flights\.dragon: no nightmare kind/,
    ],
    [
      'wings that stop past the fall',
      (registry: Raw) => ((registry['flights']!['field-bee'] as Raw)['stop'] = 1 as never),
      /flights\.field-bee\.stop: expected a fraction/,
    ],
    ['wings whose travel loop is blank', (registry: Raw) => ((registry['flights']!['field-bee'] as Raw)['travel'] = '' as never), /flights\.field-bee\.travel/],
    [
      'a fall of an unbound cue',
      (registry: Raw) =>
        (registry['falls']!['wolf'] = [
          { cue: 'creature-wolf-death', at: 0 },
          { cue: 'drop-wolf-bone', at: 0.5 },
        ]),
      /falls\.wolf\[1\]\.cue: no cue "drop-wolf-bone"/,
    ],
    [
      'a fall without its death cry',
      (registry: Raw) => (registry['falls']!['thorn-warden'] = [{ cue: 'drop-thorn-spear', at: 0.3 }]),
      /falls\.thorn-warden: no "creature-thorn-warden-death"/,
    ],
    ['a fall cue no fall plays', (registry: Raw) => delete registry['falls']!['troll-raider'], /registry\.falls: no fall plays "drop-raider-club"/],
    [
      'a movement the model registry lacks',
      (registry: Raw) => (registry['movements']!['MoveMountain'] = [{ cue: 'handle-dig', at: 1 }]),
      /movements\.MoveMountain: no movement/,
    ],
    [
      'a movement of an unbound cue',
      (registry: Raw) => (registry['movements']!['MoveSheaf'] = [{ cue: 'handle-straw', at: 1 }]),
      /movements\.MoveSheaf\[0\]\.cue: no cue "handle-straw"/,
    ],
    [
      'a movement sound marked with anything but true',
      (registry: Raw) => (registry['movements']!['MoveSheaf'] = [{ cue: 'handle-sheaf', at: 1, own: false }]),
      /movements\.MoveSheaf\[0\]\.own: expected true/,
    ],
    [
      'a movement sound north of anywhere but the thing',
      (registry: Raw) => (registry['movements']!['MoveSheaf'] = [{ cue: 'handle-sheaf', at: 1, north: 12 }]),
      /movements\.MoveSheaf\[0\]\.north: expected a sound at the thing/,
    ],
    [
      'a sound played back before its movement begins',
      (registry: Raw) => (registry['movements']!['MoveSheaf'] = [{ cue: 'handle-sheaf', at: 1, back: -1 }]),
      /movements\.MoveSheaf\[0\]\.back: expected seconds not below 0/,
    ],
    [
      'a curtain drawn back to no sound of its own',
      (registry: Raw) => (registry['movements']!['MoveBedCurtain'] = [{ cue: 'handle-curtain', at: 0.1 }]),
      /movements\.MoveBedCurtain\[0\]\.back: expected it where the movement is played back, and nowhere else/,
    ],
    [
      'a sound for a movement never played back',
      (registry: Raw) => (registry['movements']!['MoveSheaf'] = [{ cue: 'handle-sheaf', at: 1, back: 1 }]),
      /movements\.MoveSheaf\[0\]\.back: expected it where the movement is played back, and nowhere else/,
    ],
    [
      'a handling cue no movement plays',
      (registry: Raw) => delete registry['movements']!['MoveSheaf'],
      /registry\.movements: no movement plays "handle-sheaf"/,
    ],
    ['an unknown material', (registry: Raw) => (registry['monsters']!['wolf'] = { material: 'glass', blow: 'bite' }), /monsters\.wolf\.material/],
    [
      'an unknown footstep model',
      (registry: Raw) => (registry['footsteps']!['models'] as string[]).push('giant'),
      /footsteps\.models\[16\]: no character model "giant"/,
    ],
    [
      'a contact clip no stepping model plays',
      (registry: Raw) => ((registry['footsteps']!['contacts'] as Record<string, number[]>)['Fast_Flying'] = [0.2]),
      /contacts\.Fast_Flying: no stepping model plays/,
    ],
    [
      'a contact past the clip',
      (registry: Raw) => ((registry['footsteps']!['contacts'] as Record<string, number[]>)['Walking_A'] = [0, 1]),
      /contacts\.Walking_A\[1\]: expected a fraction/,
    ],
    [
      'contacts out of order',
      (registry: Raw) => ((registry['footsteps']!['contacts'] as Record<string, number[]>)['Walking_A'] = [0.5, 0]),
      /contacts\.Walking_A: expected ascending contacts/,
    ],
    [
      'a nightmare kind that neither steps nor is named silent',
      (registry: Raw) => (registry['footsteps']!['silent'] as string[]).shift(),
      /registry\.footsteps: expected "ghost" among one of models, bodies, and silent, found it in 0/,
    ],
    [
      'a nightmare kind that steps and is named silent',
      (registry: Raw) => (registry['footsteps']!['silent'] as string[]).push('dust-rhino'),
      /registry\.footsteps: expected "dust-rhino" among one of .* found it in 2/,
    ],
    [
      'a heavy body with a contact and no gain for it',
      (registry: Raw) => ((registry['footsteps']!['bodies'] as Record<string, Raw>)['boar']!['gains']!['Running_A'] = [0]),
      /bodies\.boar\.gains\.Running_A: expected a gain for each contact/,
    ],
    [
      'a heavy body of an unbound cue',
      (registry: Raw) => ((registry['footsteps']!['bodies'] as Raw)['boar']!['cue' as never] = 'step-hog' as never),
      /bodies\.boar\.cue: no cue "step-hog"/,
    ],
    [
      'a soft ground without its sound',
      (registry: Raw) => delete (registry['footsteps']!['grounds'] as Record<string, string>)['water'],
      /footsteps\.grounds: nothing for "water"/,
    ],
    ['a registry without its title', (registry: Raw) => delete (registry as Record<string, unknown>)['title'], /registry\.title/],
    ['a sector of no place', (registry: Raw) => (registry['sectors']!['EdariaInn'] = 'cellar'), /sectors\.EdariaInn: no place "cellar"/],
    ['a place without its night music', (registry: Raw) => delete (registry['places']!['woods'] as Raw)['music']!['night'], /places\.woods\.music\.night/],
  ])('rejects %s', (_label, mutate, message) => {
    expect(() => parseSoundRegistry(broken(mutate), models)).toThrow(SoundRegistryError);
    expect(() => parseSoundRegistry(broken(mutate), models)).toThrow(message);
  });
});
