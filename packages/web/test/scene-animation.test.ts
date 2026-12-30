import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ABILITIES, MONSTER_KINDS, PEOPLES, bundledModelRegistry, modelForCharacter, peopleBody } from '@somnio/core';
import type { AbilityId } from '@somnio/core';
import { EMOTES, GAITS, POSES } from '@somnio/protocol';
import {
  CLIP_PREFERENCES,
  DANCE_PHRASES,
  DRAW_CLIP,
  ONE_SHOT_CLIPS,
  POSE_CLIPS,
  SEAT_SHUFFLE_CLIPS,
  SHEATHE_CLIP,
  isGesture,
  movementPose,
  resolveClipName,
  resolveOneShotClipName,
} from '@/scene/animation';
import { worldMovement } from '@/scene/cameraRig';
import { doorLightState, lampLevel, nightFloorHemisphere, sunState } from '@/scene/dayNightSun';
import { BUBBLE_TEXT_WIDTH, wrapSpeech } from '@/scene/speechBubbleText';
import { NIGHT_GROUND_LIGHT, luminance } from './helpers/groundLight';

describe('movementPose', () => {
  it.each([
    ['walk', 'forward', 'sneaking'],
    ['jog', 'forward', 'walking'],
    ['run', 'forward', 'running'],
  ] as const)('player at a %s moving %s uses %s', (gait, direction, pose) => {
    expect(movementPose('player', gait, direction)).toBe(pose);
  });

  /** No tier-specific backpedal or strafe clips exist, so those collapse regardless of gait. */
  it.each(GAITS)('backpedal collapses to one clip at a %s', (gait) => {
    expect(movementPose('player', gait, 'backward')).toBe('backpedal');
  });

  it.each(GAITS)('strafing collapses to one clip per side at a %s', (gait) => {
    expect(movementPose('player', gait, 'strafeLeft')).toBe('strafeLeft');
    expect(movementPose('player', gait, 'strafeRight')).toBe('strafeRight');
  });

  it('shares the player pose set with peers', () => {
    expect(movementPose('peer', 'run', 'forward')).toBe('running');
  });

  /** The librarian must not skulk through its own room, so NPCs ignore gait and direction. */
  it.each([
    ['walk', 'backward'],
    ['run', 'forward'],
  ] as const)('npc at a %s moving %s always walks', (gait, direction) => {
    expect(movementPose('npc', gait, direction)).toBe('walking');
  });

  /** A nightmare strolls as it wanders and runs as it chases, whichever way it faces. */
  it.each([
    ['walk', 'backward', 'walking'],
    ['run', 'strafeLeft', 'running'],
  ] as const)('monster at a %s moving %s uses %s', (gait, direction, pose) => {
    expect(movementPose('monster', gait, direction)).toBe(pose);
  });
});

describe('clip preference chains', () => {
  it('prefers the exact clip when present', () => {
    expect(resolveClipName('running', ['Idle', 'Walking_A', 'Running_A'])).toBe('Running_A');
  });

  it('falls back to the walk clip for a model converted before the tier existed', () => {
    expect(resolveClipName('sneaking', ['Idle', 'Walking_A'])).toBe('Walking_A');
    expect(resolveClipName('strafeLeft', ['Idle', 'Walking_A'])).toBe('Walking_A');
  });

  /**
   * A model that carries only `Flying_Idle`, as the Ghost does for every pose but a run, must reach
   * it from every pose, or its drift freezes on any pose whose chain runs out.
   */
  it.each(Object.keys(CLIP_PREFERENCES) as (keyof typeof CLIP_PREFERENCES)[])('pose %s reaches Flying_Idle for a ghost-like model', (pose) => {
    expect(resolveClipName(pose, ['Flying_Idle'])).toBe('Flying_Idle');
  });

  it('runs the Ghost on its fast flight, as the registry expects of it', () => {
    const clips = modelForCharacter(bundledModelRegistry(), 'ghost')?.expectedClips ?? [];
    expect(resolveClipName('running', clips)).toBe('Fast_Flying');
  });

  it('flies the Nurse Bee on its one flight at either gait, as the registry expects of it', () => {
    const clips = modelForCharacter(bundledModelRegistry(), 'nurse-bee')?.expectedClips ?? [];
    expect([resolveClipName('walking', clips), resolveClipName('running', clips)]).toEqual(['Fly', 'Fly']);
  });

  /** By name, since the stance falls back to `Idle` on a model without it. */
  it("finds the combat stance's clip on every people's body, as the registry expects of it", () => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      expect(modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips, people).toContain('Combat_Idle');
    }
  });

  it('resolves nothing when the model has no usable clip', () => {
    expect(resolveClipName('idle', ['Unrelated'])).toBeUndefined();
  });
});

describe('one-shot clips', () => {
  /** The one-shot clips the player's model and the Ghost carry, as the registry expects of each, beside some of their looping clips. */
  const DREAMER = ['Idle', 'Walking_A', 'Death_A', 'Hit_A', 'Melee_1H_Attack_Slice_Horizontal'];
  const GHOST = ['Flying_Idle', 'Death', 'HitReact', 'Punch'];

  it.each([
    ['fallen', 'Death_A', 'Death'],
    ['swing', 'Melee_1H_Attack_Slice_Horizontal', 'Punch'],
    ['flinch', 'Hit_A', 'HitReact'],
  ] as const)('resolves %s to %s on a dreamer and %s on a Ghost', (oneShot, dreamer, ghost) => {
    expect(resolveOneShotClipName(oneShot, DREAMER)).toBe(dreamer);
    expect(resolveOneShotClipName(oneShot, GHOST)).toBe(ghost);
  });

  it.each(Object.keys(ABILITIES) as AbilityId[])("resolves %s on every people's body, as the registry expects of it", (abilityId) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      const clips = modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips ?? [];
      expect(resolveOneShotClipName(abilityId, clips), people).toBeDefined();
    }
  });

  it.each([
    ['mainHandChop', 'Dualwield_Chop_Main'],
    ['offHandChop', 'Dualwield_Chop_Off'],
  ] as const)("resolves a Twinblade's %s to %s on every people's body, as the registry expects of it", (oneShot, clip) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      expect(resolveOneShotClipName(oneShot, modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips ?? []), people).toBe(clip);
    }
  });

  /** Every emote that plays once is a gesture, so one added without its clip fails here. */
  it.each(EMOTES.filter(isGesture))("finds every clip of the %s gesture on every people's body, as the registry expects of it, and plays one", (gesture) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      const expected = modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips ?? [];
      expect(
        ONE_SHOT_CLIPS[gesture].filter((name) => !expected.includes(name)),
        people,
      ).toEqual([]);
      expect(resolveOneShotClipName(gesture, expected), people).toBeDefined();
    }
  });

  /** Not one-shots, since they play over the upper body alone, but events with no fallback all the same. */
  it.each([SHEATHE_CLIP, DRAW_CLIP])("finds %s on every people's body, as the registry expects of it", (clip) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      expect(modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips, people).toContain(clip);
    }
  });

  it.each([
    ['fallen', []],
    ['flinch', []],
    ['swing', ['brood-egg', 'newt-egg', 'nurse-bee']],
  ] as const)('resolves %s on every nightmare but %j, as the registry expects of it', (oneShot, without) => {
    const registry = bundledModelRegistry();
    const missing = Object.entries(MONSTER_KINDS).flatMap(([kind, { characterModelId }]) =>
      resolveOneShotClipName(oneShot, modelForCharacter(registry, characterModelId)?.expectedClips ?? []) === undefined ? [kind] : [],
    );
    expect(missing.sort()).toEqual(without);
  });

  it.each(['wail', 'summon'] as const)("resolves the Necromancer's %s, as the registry expects of it", (oneShot) => {
    const clips = modelForCharacter(bundledModelRegistry(), 'necromancer')?.expectedClips ?? [];
    expect(resolveOneShotClipName(oneShot, clips)).toBeDefined();
  });

  it.each([
    ['swing', 'Punch'],
    ['flinch', 'HitReact'],
    ['fallen', 'Death'],
    ['arrive', 'Arrive'],
    ['recalled', 'Recall'],
  ] as const)("resolves the Shade's %s to its own %s, as the registry expects of it", (oneShot, clip) => {
    const clips = modelForCharacter(bundledModelRegistry(), 'shade')?.expectedClips ?? [];
    expect(resolveOneShotClipName(oneShot, clips)).toBe(clip);
  });

  /** An event has no fallback: a model without the clip keeps the pose it is looping. */
  it.each(Object.keys(ONE_SHOT_CLIPS) as (keyof typeof ONE_SHOT_CLIPS)[])('resolves nothing for %s on a model that carries only looping clips', (oneShot) => {
    expect(resolveOneShotClipName(oneShot, ['Idle', 'Walking_A', 'Flying_Idle'])).toBeUndefined();
  });
});

describe('pose clips', () => {
  /** A pose has to reach its clips by name on every body a dreamer can be drawn in, since a pose has no fallback. */
  it.each(POSES)("finds every clip of %s on every people's body, as the registry expects of it", (pose) => {
    const registry = bundledModelRegistry();
    const { down, idle, standUp } = POSE_CLIPS[pose];
    for (const people of PEOPLES) {
      const expected = modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips ?? [];
      expect(
        [down, idle, standUp].filter((name) => name !== undefined && !expected.includes(name)),
        people,
      ).toEqual([]);
    }
  });

  it.each(DANCE_PHRASES)("finds the dance phrase %s on every people's body, as the registry expects of it", (clip) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      expect(modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips, people).toContain(clip);
    }
  });

  it.each(Object.values(SEAT_SHUFFLE_CLIPS))("finds the seated shuffle %s on every people's body, as the registry expects of it", (clip) => {
    const registry = bundledModelRegistry();
    for (const people of PEOPLES) {
      expect(modelForCharacter(registry, peopleBody(registry, people) ?? '')?.expectedClips, people).toContain(clip);
    }
  });
});

/** The plan of the outdoor light: each value's anchors by hour, read with linear interpolation between them. */
const SUN_ANCHORS = [
  [0, 1],
  [6, 1],
  [7, 2.7],
  [8, 2.9],
  [18, 2.9],
  [19, 2.7],
  [20, 1],
  [24, 1],
] as const;
const HEMISPHERE_ANCHORS = [
  [0, 1.05],
  [6, 1.05],
  [7, 1.55],
  [8, 1.55],
  [18, 1.55],
  [19, 1.55],
  [20, 1.05],
  [24, 1.05],
] as const;

function anchored(anchors: readonly (readonly [number, number])[], hour: number): number {
  const next = anchors.findIndex(([at]) => at > hour);
  const [fromHour, from] = anchors[next - 1]!;
  const [toHour, to] = anchors[next]!;
  return from + ((to - from) * (hour - fromHour)) / (toHour - fromHour);
}

/** An sRGB hex color as three.js reads it into its linear working space. */
function linear(hex: number): { r: number; g: number; b: number } {
  const { r, g, b } = new THREE.Color(hex);
  return { r, g, b };
}

function expectColor(actual: { r: number; g: number; b: number }, expected: { r: number; g: number; b: number }): void {
  expect(actual.r).toBeCloseTo(expected.r, 6);
  expect(actual.g).toBeCloseTo(expected.g, 6);
  expect(actual.b).toBeCloseTo(expected.b, 6);
}

describe('outdoor light', () => {
  it.each([
    ['noon', [8, 12.5, 17.99, 18], 0xfff3df, 0xe4eeff, 0xa4957a, 0x8b9a86],
    ['night', [0, 3, 20.5, 23.99], 0xb4c6ff, 0x7088c8, 0x3c3c54, 0x1f2940],
    ['dawn', [7], 0xffbe8c, 0xf2d6cc, 0x8c7868, 0x7a6a64],
    ['dusk', [19], 0xffbe8c, 0xf2d6cc, 0x8c7868, 0x7a6a64],
  ])('holds the %s colors at their anchor hours', (_name, hours, sunColor, sky, ground, backdrop) => {
    for (const hour of hours) {
      const state = sunState(hour, undefined);
      expectColor(state.sunColor, linear(sunColor));
      expectColor(state.skyColor, linear(sky));
      expectColor(state.groundColor, linear(ground));
      expectColor(state.backdropColor, linear(backdrop));
    }
  });

  /** A ramp, not a staircase: any minute sits on the straight line between its hour's two anchors. */
  it('reads every intensity from the one table, interpolating linearly between anchors', () => {
    for (let hour = 0; hour < 24; hour += 0.1) {
      const state = sunState(hour, undefined);
      expect(state.hemisphereIntensity).toBeCloseTo(anchored(HEMISPHERE_ANCHORS, hour), 9);
      if (Math.min(Math.abs(hour - 6), Math.abs(hour - 20)) >= 0.5) expect(state.sunIntensity).toBeCloseTo(anchored(SUN_ANCHORS, hour), 9);
    }
  });

  it('mixes the colors in linear space between anchors', () => {
    const noon = linear(0xe4eeff);
    const dusk = linear(0xf2d6cc);
    expectColor(sunState(18.5, undefined).skyColor, { r: (noon.r + dusk.r) / 2, g: (noon.g + dusk.g) / 2, b: (noon.b + dusk.b) / 2 });
  });
});

describe('the lamps outdoors', () => {
  it('burn whole at night and not by day, lit from 17:48 to 19:24 and put out from 6:00 to 7:36', () => {
    for (const hour of [0, 3, 6, 19.4, 20, 23.99]) expect(lampLevel(hour)).toBeCloseTo(1, 9);
    for (const hour of [7.6, 8, 12, 17.8]) expect(lampLevel(hour)).toBeCloseTo(0, 9);
    // By noon the lamps are out for good, or their halos would still draw.
    expect(lampLevel(12)).toBe(0);
    // Halfway, and a quarter of the way through either, which an even ease has gone 5/32 of.
    for (const hour of [6.8, 18.6]) expect(lampLevel(hour)).toBeCloseTo(0.5, 9);
    expect(lampLevel(18.2)).toBeCloseTo(5 / 32, 9);
    expect(lampLevel(6.4)).toBeCloseTo(27 / 32, 9);
  });
});

describe('sun state', () => {
  it('uses the fixed interior key with no arc', () => {
    const interior = sunState(12, 100);
    const midnightInterior = sunState(0, 100);
    expect(interior).toEqual(midnightInterior);
    expectColor(interior.sunColor, linear(0xffdfba));
    expectColor(interior.skyColor, linear(0xf3dfc6));
    expectColor(interior.groundColor, linear(0x645143));
    expectColor(interior.backdropColor, linear(0x24282c));
  });

  it('scales interior intensity by the authored brightness', () => {
    const bright = sunState(12, 100);
    const dim = sunState(12, 50);
    expect(bright.sunIntensity).toBeCloseTo(1.26, 9);
    expect(bright.hemisphereIntensity).toBeCloseTo(0.55, 9);
    expect(dim.sunIntensity).toBeCloseTo(bright.sunIntensity / 2, 9);
    expect(dim.hemisphereIntensity).toBeCloseTo(bright.hemisphereIntensity / 2, 9);
    expect(dim.backdropColor).toEqual(bright.backdropColor);
  });

  it('lets warm daylight in through a room door at noon and a faint cool light at midnight, passing between them at dusk', () => {
    const noon = doorLightState(12);
    const midnight = doorLightState(0);
    expect(noon.intensity).toBe(14);
    expectColor(noon.color, linear(0xfff1d6));
    expect(midnight.intensity).toBe(2);
    expectColor(midnight.color, linear(0x8fa6e0));
    expect(doorLightState(19).intensity).toBe(6);
    expect(doorLightState(19.5).intensity).toBeCloseTo(4, 9);
  });

  it('holds the sun on or above the horizon through the whole day arc', () => {
    // Elevation is `sin(progress * pi)`, so it is exactly 0 at sunrise — the sun sits *on* the
    // horizon at 06:00 and climbs from there.
    expect(sunState(6, undefined).direction.y).toBe(0);
    for (let hour = 6.25; hour < 20; hour += 0.25) {
      expect(sunState(hour, undefined).direction.y).toBeGreaterThan(0);
    }
  });

  /** Peak elevation stays below 90 degrees so shadows always have a direction to fall in. */
  it('never puts the sun directly overhead', () => {
    for (let hour = 6; hour < 20; hour += 0.25) {
      expect(sunState(hour, undefined).direction.y).toBeLessThan(0.95);
    }
  });

  /** The sun goes round the world: its bearing turns at an even pace, so the shadows it throws wheel round their casters all day. */
  it('turns the sun round the world at an even pace through the day', () => {
    const bearing = (hour: number): number => {
      const { direction } = sunState(hour, undefined);
      return (Math.atan2(direction.z, direction.x) * 180) / Math.PI;
    };
    const turned = (from: number, to: number): number => (((bearing(to) - bearing(from)) % 360) + 360) % 360;
    for (let hour = 7; hour < 19; hour += 1) expect(turned(hour, hour + 1)).toBeCloseTo(240 / 14, 9);
    // The daylight part of the splash reel's time-lapse shot, from four to the day's end.
    expect(turned(16, 19.75)).toBeGreaterThan(60);
  });

  /** Where the camera stands, the ground behind a caster is hidden for as far as the caster is tall. */
  it('keeps the high sun off the camera side, where its short shadows would fall out of sight', () => {
    const toCamera = worldMovement(0, 1);
    for (let hour = 6.25; hour < 20; hour += 0.25) {
      const { direction } = sunState(hour, undefined);
      if (direction.y < Math.sin((30 * Math.PI) / 180)) continue;
      const along = (direction.x * toCamera.dx + direction.z * toCamera.dz) / Math.hypot(direction.x, direction.z);
      expect(along).toBeLessThan(Math.cos((40 * Math.PI) / 180));
    }
  });

  /** At its highest the sun stands to the camera's left, so round midday shadows fall across the screen. */
  it('throws the shadows round midday to one side of their casters as the camera sees them', () => {
    const right = worldMovement(1, 0);
    for (let hour = 12; hour <= 14; hour += 0.25) {
      const { direction } = sunState(hour, undefined);
      expect(Math.abs(direction.x * right.dx + direction.z * right.dz) / direction.y).toBeGreaterThan(0.4);
    }
  });

  it('moves the sun continuously through the day, with no hourly step', () => {
    const before = sunState(13.999, undefined);
    const after = sunState(14.001, undefined);

    expect(after.direction.x).toBeCloseTo(before.direction.x, 2);
    expect(after.direction.y).toBeCloseTo(before.direction.y, 2);
    expect(after.sunIntensity).toBeCloseTo(before.sunIntensity, 6);
    expect(after.sunColor.g).toBeCloseTo(before.sunColor.g, 2);
  });

  it('casts its shadows from no lower than 30°, along its own bearing, and from where it stands above that', () => {
    const floor = Math.sin((30 * Math.PI) / 180);
    for (let hour = 6; hour < 20; hour += 0.25) {
      const { direction, shadowDirection } = sunState(hour, undefined);
      expect(shadowDirection.y).toBeGreaterThanOrEqual(floor - 1e-12);
      expect(Math.hypot(shadowDirection.x, shadowDirection.y, shadowDirection.z)).toBeCloseTo(1, 12);
      expect(Math.atan2(shadowDirection.z, shadowDirection.x)).toBeCloseTo(Math.atan2(direction.z, direction.x), 12);
      if (direction.y >= floor) expect(shadowDirection).toEqual(direction);
    }
  });

  it('fades its shadows out as it sinks below 30°, and keeps them whole above it, at night, and in a room', () => {
    expect(sunState(6, undefined).shadowStrength).toBe(0);
    expect(sunState(20 - 1e-9, undefined).shadowStrength).toBeCloseTo(0, 6);
    let previous = 0;
    for (let hour = 6.25; sunState(hour, undefined).direction.y < 0.5; hour += 0.25) {
      const { shadowStrength } = sunState(hour, undefined);
      expect(shadowStrength).toBeGreaterThan(previous);
      expect(shadowStrength).toBeLessThan(1);
      previous = shadowStrength;
    }
    expect(sunState(12, undefined).shadowStrength).toBe(1);
    expect(sunState(23, undefined).shadowStrength).toBe(1);
    expect(sunState(7, 50).shadowStrength).toBe(1);
  });
});

describe('the day/night switches', () => {
  /** One world-second either side of the switch. */
  const SECOND = 1 / 3600;

  /**
   * Direction jumps at 06:00 and 20:00: the moon stands high, the sun low. The directional light is
   * faded out across the switch so the jump happens while it contributes nothing, and the
   * hemisphere fill, which has no jump, carries the scene.
   */
  it.each([
    ['dawn', 6],
    ['dusk', 20],
  ])('has the directional light off on both sides of %s, where its direction jumps', (_name, hour) => {
    const before = sunState(hour - SECOND, undefined);
    const after = sunState(hour + SECOND, undefined);

    // The jump is real, which is what makes the fade necessary.
    expect(Math.abs(after.direction.y - before.direction.y)).toBeGreaterThan(0.5);
    expect(before.sunIntensity).toBeLessThan(0.01);
    expect(after.sunIntensity).toBeLessThan(0.01);
    expect(sunState(hour, undefined).sunIntensity).toBe(0);
    expect(after.hemisphereIntensity).toBeCloseTo(before.hemisphereIntensity, 3);
    expect(after.backdropColor.b).toBeCloseTo(before.backdropColor.b, 3);
  });

  it.each([
    [5.5, 1],
    [5.75, 0.5],
    [6.25, 0.5],
    [6.5, 1],
    [19.5, 1],
    [19.75, 0.5],
    [20.25, 0.5],
    [20.5, 1],
  ])('fades the directional light linearly over the half hour either side: %s is at %s', (hour, factor) => {
    expect(sunState(hour, undefined).sunIntensity).toBeCloseTo(anchored(SUN_ANCHORS, hour) * factor, 6);
  });
});

describe('the night floor', () => {
  const nightSky = linear(0x7088c8);
  const dusk = { sun: linear(0xffbe8c), sky: linear(0xf2d6cc) };

  it("raises the fill to full night's worth under two dark suns at the horizon", () => {
    const suns = [0, 1].map(() => ({ intensity: 0, color: linear(0xb4c6ff), height: 0 }));
    const lifted = nightFloorHemisphere(0.5, nightSky, suns);
    expect(lifted).toBeGreaterThan(0.5);
    expect(lifted * luminance(nightSky)).toBeCloseTo(NIGHT_GROUND_LIGHT, 12);
  });

  it('leaves the fill alone under a noon sun', () => {
    const noonSun = { intensity: 2.9, color: linear(0xfff3df), height: Math.sin((55 * Math.PI) / 180) };
    expect(nightFloorHemisphere(1.55, linear(0xe4eeff), [noonSun, { ...noonSun, intensity: 0 }])).toBe(1.55);
  });

  it('credits only the sun that stands above the horizon', () => {
    const risen = { intensity: 0.4, color: dusk.sun, height: 0.3 };
    const lifted = nightFloorHemisphere(0.2, dusk.sky, [{ intensity: 1.5, color: dusk.sun, height: 0 }, risen]);
    expect(lifted * luminance(dusk.sky) + 0.4 * 0.3 * luminance(dusk.sun)).toBeCloseTo(NIGHT_GROUND_LIGHT, 12);
  });
});

describe('speech bubble wrap', () => {
  // Fixed-width oracle so the algorithm is tested without font metrics.
  const tenPerChar = (line: string) => line.length * 10;

  it('keeps a short line intact', () => {
    expect(wrapSpeech('hallo', tenPerChar)).toEqual(['hallo']);
  });

  /** 12px short of each side of the 176px bubble. */
  it('wraps greedily inside the bubble', () => {
    expect(BUBBLE_TEXT_WIDTH).toBe(152);
    const lines = wrapSpeech('aaaaa bbbbb ccccc ddddd', tenPerChar);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(tenPerChar(line)).toBeLessThanOrEqual(BUBBLE_TEXT_WIDTH);
    }
  });

  /** Squeezed onto one line by the renderer instead, it would be unreadable. */
  it('breaks a word wider than a line across lines', () => {
    expect(wrapSpeech(`hi ${'x'.repeat(20)} ok`, tenPerChar)).toEqual(['hi', 'x'.repeat(15), `${'x'.repeat(5)} ok`]);
  });

  it('breaks a long word between graphemes, never inside one', () => {
    const lines = wrapSpeech(
      'ü'.repeat(10) + '👍🏽'.repeat(10),
      (line) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line)].length * 10,
    );
    expect(lines.join('')).toBe('ü'.repeat(10) + '👍🏽'.repeat(10));
    expect(lines.map((line) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line)].length)).toEqual([15, 5]);
    // Measured by code unit, a thumb fits where its skin tone does not; split there, the tone would start the next line on its own.
    expect(wrapSpeech('👍🏽'.repeat(10), tenPerChar)).toEqual(['👍🏽'.repeat(3), '👍🏽'.repeat(3), '👍🏽'.repeat(3), '👍🏽']);
  });

  it('keeps every line, however many the text wraps to', () => {
    const words = 'abcdefghijkl'.split('').map((letter) => letter.repeat(14));
    expect(wrapSpeech(words.join(' '), tenPerChar)).toEqual(words);
  });

  /** A text ending in an ellipsis, a speaker's own or a crumble's, keeps it on its last line. */
  it('keeps a trailing ellipsis the text itself ends in', () => {
    const text = 'the dream wears through here and what was buried climbs back out of the graves...';
    const lines = wrapSpeech(text, tenPerChar);
    expect(lines.length).toBeGreaterThan(4);
    expect(lines.join(' ')).toBe(text);
    expect(lines.at(-1)!.endsWith('graves...')).toBe(true);
  });
});
