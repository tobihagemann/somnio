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

  /** An unmapped sector is quiet, so this is the only detector for a committed sector left without sound. */
  it('puts every committed sector in a place', () => {
    expect(SECTOR_FIXTURE_NAMES.filter((name) => registry.sectors[name] === undefined)).toEqual([]);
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
      'a fall cue whose gain is no number of dB',
      (registry: Raw) =>
        (registry['falls']!['thorn-warden'] = [
          { cue: 'creature-thorn-warden-death', at: 0.5, gain: 'loud' },
          { cue: 'drop-thorn-spear', at: 0.3 },
        ]),
      /falls\.thorn-warden\[0\]\.gain: expected dB/,
    ],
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
    [
      'a fall cut before its cue lands',
      (registry: Raw) =>
        (registry['falls']!['thorn-warden'] = [
          { cue: 'creature-thorn-warden-death', at: 0.5, until: 0.5 },
          { cue: 'drop-thorn-spear', at: 0.3 },
        ]),
      /falls\.thorn-warden\[0\]\.until: expected a cut after the cue lands/,
    ],
    ['a fall cue no fall plays', (registry: Raw) => delete registry['falls']!['troll-raider'], /registry\.falls: no fall plays "drop-raider-club"/],
    ['an unknown material', (registry: Raw) => (registry['monsters']!['wolf'] = { material: 'glass', blow: 'bite' }), /monsters\.wolf\.material/],
    [
      'an unknown footstep model',
      (registry: Raw) => (registry['footsteps']!['models'] as string[]).push('giant'),
      /footsteps\.models\[15\]: no character model "giant"/,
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
    ['a registry without its title', (registry: Raw) => delete (registry as Record<string, unknown>)['title'], /registry\.title/],
    ['a sector of no place', (registry: Raw) => (registry['sectors']!['EdariaInn'] = 'cellar'), /sectors\.EdariaInn: no place "cellar"/],
    ['a place without its night music', (registry: Raw) => delete (registry['places']!['woods'] as Raw)['music']!['night'], /places\.woods\.music\.night/],
  ])('rejects %s', (_label, mutate, message) => {
    expect(() => parseSoundRegistry(broken(mutate), models)).toThrow(SoundRegistryError);
    expect(() => parseSoundRegistry(broken(mutate), models)).toThrow(message);
  });
});
