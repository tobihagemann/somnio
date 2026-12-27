import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ClientWorld } from '@/client';
import { WorldScene } from '@/scene/worldScene';
import type { ModelAssets } from '@/scene/modelAssets';
import { BODY_VIEW, PORTRAIT, PORTRAIT_LAYERS, bodyFraming, portraitFraming, portraitViewport, setPortraitLayer, visiblePart } from '@/scene/portraits';
import type { DeviceRect, PortraitRenderer, PortraitSlot } from '@/scene/portraits';
import { CHARACTER_SCALE } from '@/scene/placement';
import { sunState } from '@/scene/dayNightSun';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { FIXED_LIGHTS, drawnDirection } from './helpers/fixedLights';
import { recordingRenderer } from './helpers/recordingRenderer';
import { stubModelAssets } from './helpers/modelAssets';
import { clientEntity, outfit } from './helpers/worldFixture';

/** A body with the rig's two hand bones, as the pack's characters carry them. */
function rig(): THREE.Object3D {
  const root = new THREE.Object3D();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.4)));
  for (const name of ['handslotr', 'handslotl']) root.add(Object.assign(new THREE.Bone(), { name }));
  return root;
}

function assets(resolves: () => boolean): ModelAssets {
  return stubModelAssets({
    character: () => (resolves() ? rig() : undefined),
    hand: (baseId) => Object.assign(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1)), { name: baseId }),
  });
}

function makeScene(resolves = () => false): WorldScene {
  return new WorldScene(assets(resolves), TEST_REGISTRY, 1, false);
}

/** The models in hand a portrait's camera draws, by the item each is for. */
function heldOn(scene: WorldScene, layer: number): string[] {
  const names: string[] = [];
  scene.scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && object.name !== '' && object.layers.isEnabled(layer)) names.push(object.name);
  });
  return names.sort();
}

/** The meshes a portrait's camera draws, by the x they stand at. */
function drawnOn(scene: WorldScene, layer: number): number[] {
  const xs: number[] = [];
  scene.scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && object.layers.isEnabled(layer)) xs.push(Math.round(object.getWorldPosition(new THREE.Vector3()).x));
  });
  return xs;
}

describe('portrait framing', () => {
  const feet = { x: 4, y: 0.5, z: 7 };

  it('looks at a standing head and shoulders from three-quarters in front and a little above', () => {
    const framing = portraitFraming({ head: { x: 4, y: 1.5, z: 7 }, feet, height: 1, yaw: 0 });
    expect(framing.halfHeight).toBeCloseTo(PORTRAIT.frame / 2);
    expect(framing.focus.y).toBeCloseTo(1.5 - (PORTRAIT.frame / 2 - PORTRAIT.headroom));
    const toward = { x: framing.eye.x - framing.focus.x, y: framing.eye.y - framing.focus.y, z: framing.eye.z - framing.focus.z };
    expect(Math.hypot(toward.x, toward.y, toward.z)).toBeCloseTo(PORTRAIT.distance);
    // Facing south (+z) at yaw 0: in front, and turned round toward the east by the side angle.
    expect(THREE.MathUtils.radToDeg(Math.atan2(toward.x, toward.z))).toBeCloseTo(PORTRAIT.sideDegrees);
    expect(THREE.MathUtils.radToDeg(Math.asin(toward.y / PORTRAIT.distance))).toBeCloseTo(PORTRAIT.elevationDegrees);
  });

  it('turns with the body as it is drawn', () => {
    const facingEast = portraitFraming({ head: { x: 4, y: 1.5, z: 7 }, feet, height: 1, yaw: Math.PI / 2 });
    const bearing = THREE.MathUtils.radToDeg(Math.atan2(facingEast.eye.x - facingEast.focus.x, facingEast.eye.z - facingEast.focus.z));
    expect(bearing).toBeCloseTo(90 + PORTRAIT.sideDegrees);
  });

  it('looks down at the head of a body that lies fallen, at the size it is framed standing', () => {
    const head = { x: 3.4, y: 0.5, z: 7.2 };
    const framing = portraitFraming({ head, feet, height: 1, yaw: 0 });
    expect(framing.focus).toEqual(head);
    expect(framing.halfHeight).toBeCloseTo(PORTRAIT.frame / 2);
    expect(THREE.MathUtils.radToDeg(Math.asin((framing.eye.y - framing.focus.y) / PORTRAIT.distance))).toBeCloseTo(PORTRAIT.lyingElevationDegrees);
  });

  it('frames a head carried low under a high back near the middle, and one carried high by the top of the body', () => {
    const head = { x: 4, y: feet.y + 1, z: 7 };
    const low = portraitFraming({ head, feet, height: 1, yaw: 0, headBone: 0.15 });
    expect(low.focus.y - (feet.y + 0.15)).toBeCloseTo(PORTRAIT.lowHead);
    expect(low.halfHeight).toBeCloseTo(PORTRAIT.frame / 2);
    expect(portraitFraming({ head, feet, height: 1, yaw: 0, headBone: 0.6 })).toEqual(portraitFraming({ head, feet, height: 1, yaw: 0 }));
  });

  it("frames a dreamer's head alone, from its bone to the top of what it wears, with room over it for a brim", () => {
    const framing = portraitFraming({ head: { x: 4, y: 1.5, z: 7 }, feet, height: 1, yaw: 0, headSpan: 0.4 });
    expect(framing.halfHeight).toBeCloseTo((PORTRAIT.headFrame * 0.4) / 2);
    expect(framing.focus.y + framing.halfHeight).toBeCloseTo(1.5 + PORTRAIT.headHeadroom * 0.4);
  });

  it("centers a dreamer's head along the way it points, framed wider as it comes down, so one lying on the ground stays whole in the circle", () => {
    const head = { x: 4.4, y: feet.y, z: 7 };
    const framing = portraitFraming({ head, feet, height: 1, yaw: 0, headSpan: 0.4, headUp: { x: 1, y: 0, z: 0 } });
    const span = 0.4 * PORTRAIT.lyingHeadScale;
    const down = (PORTRAIT.headFrame * span) / 2 - PORTRAIT.headHeadroom * span;
    expect([framing.focus.x, framing.focus.y, framing.focus.z]).toEqual([expect.closeTo(head.x - down), expect.closeTo(head.y), expect.closeTo(head.z)]);
    expect(framing.halfHeight).toBeCloseTo((PORTRAIT.headFrame * span) / 2);

    // Halfway down, half as much wider.
    const halfway = portraitFraming({ head: { ...head, y: feet.y + 0.5 }, feet, height: 1, yaw: 0, headSpan: 0.4, headUp: { x: 1, y: 0, z: 0 } });
    expect(halfway.halfHeight).toBeCloseTo((PORTRAIT.headFrame * 0.4 * (1 + (PORTRAIT.lyingHeadScale - 1) / 2)) / 2);
  });

  it('frames a body measured at nothing by the least height', () => {
    expect(portraitFraming({ head: feet, feet, height: 0, yaw: 0 }).halfHeight).toBeCloseTo((PORTRAIT.frame * PORTRAIT.minHeight) / 2);
  });
});

describe("the Character window's body", () => {
  const feet = { x: 4, y: 0.5, z: 7 };
  const bearingOf = (framing: ReturnType<typeof bodyFraming>): number =>
    THREE.MathUtils.radToDeg(Math.atan2(framing.eye.x - framing.focus.x, framing.eye.z - framing.focus.z));

  it('frames the whole standing body with more room over the head than under the feet, three-quarters from the front, a little above', () => {
    const framing = bodyFraming({ head: { x: 4, y: 2.3, z: 7 }, feet, height: 1.8, yaw: 0 }, 0);
    expect(framing.focus.y + framing.halfHeight).toBeCloseTo(2.3 + BODY_VIEW.headroom * 1.8);
    expect(framing.focus.y - framing.halfHeight).toBeCloseTo(0.5 - BODY_VIEW.footroom * 1.8);
    expect([framing.focus.x, framing.focus.z]).toEqual([4, 7]);
    expect(bearingOf(framing)).toBeCloseTo(BODY_VIEW.sideDegrees);
    expect(THREE.MathUtils.radToDeg(Math.asin((framing.eye.y - framing.focus.y) / PORTRAIT.distance))).toBeCloseTo(BODY_VIEW.elevationDegrees);
  });

  it('turns round the body by the turn the window gives it, from the way the body faces', () => {
    const framing = bodyFraming({ head: { x: 4, y: 2.3, z: 7 }, feet, height: 1.8, yaw: Math.PI / 2 }, THREE.MathUtils.degToRad(30));
    expect(bearingOf(framing)).toBeCloseTo(90 + BODY_VIEW.sideDegrees + 30);
  });

  it('looks down on a body that lies fallen, round its middle', () => {
    const framing = bodyFraming({ head: { x: 3, y: 0.5, z: 7 }, feet, height: 1.8, yaw: 0 }, 0);
    expect(framing.focus).toEqual({ x: 3.5, y: 0.5, z: 7 });
    expect(THREE.MathUtils.radToDeg(Math.asin((framing.eye.y - framing.focus.y) / PORTRAIT.distance))).toBeCloseTo(PORTRAIT.lyingElevationDegrees);
  });
});

describe('portrait viewports', () => {
  const canvas = { left: 0, top: 0, width: 1280, height: 720 };

  it("takes the circle's rect on the page into the drawing buffer by the pixel ratio, counted from the bottom", () => {
    expect(portraitViewport({ left: 24, top: 24, width: 52, height: 52 }, canvas, 1)).toEqual({ x: 24, y: 644, width: 52, height: 52 });
    expect(portraitViewport({ left: 24, top: 24, width: 52, height: 52 }, canvas, 2)).toEqual({ x: 48, y: 1288, width: 104, height: 104 });
    // A fractional rect lands on whole device pixels, and a canvas offset on the page counts from its own corner.
    expect(portraitViewport({ left: 110.25, top: 30.5, width: 40, height: 40 }, { ...canvas, left: 10, top: 10 }, 1.5)).toEqual({
      x: 150,
      y: 989,
      width: 60,
      height: 60,
    });
  });

  it('takes the part of a rect inside another, empty where none is', () => {
    const page = { left: 100, top: 100, width: 300, height: 200 };
    expect(visiblePart({ left: 150, top: 50, width: 100, height: 100 }, page)).toEqual({ left: 150, top: 100, width: 100, height: 50 });
    expect(visiblePart({ left: 150, top: 150, width: 100, height: 100 }, page)).toEqual({ left: 150, top: 150, width: 100, height: 100 });
    expect(visiblePart({ left: 150, top: 350, width: 100, height: 100 }, page)).toMatchObject({ width: 100, height: 0 });
  });

  it('draws nothing for a hidden frame or one off the canvas', () => {
    expect(portraitViewport({ left: 0, top: 0, width: 0, height: 0 }, canvas, 2)).toBeUndefined();
    expect(portraitViewport({ left: 1300, top: 24, width: 52, height: 52 }, canvas, 2)).toBeUndefined();
  });
});

describe('portrait layers', () => {
  it('turns a layer on and off over a whole subtree', () => {
    const root = new THREE.Object3D();
    const child = new THREE.Mesh();
    root.add(child);
    setPortraitLayer(root, 2, true);
    expect([root.layers.isEnabled(2), child.layers.isEnabled(2), child.layers.isEnabled(0)]).toEqual([true, true, true]);
    setPortraitLayer(root, 2, false);
    expect([root.layers.isEnabled(2), child.layers.isEnabled(2), child.layers.isEnabled(0)]).toEqual([false, false, true]);
  });

  it("puts the subject's body alone on its portrait's layer, and moves it when the target changes", () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'a', kind: 'peer', name: 'Ada', position: { x: 2, z: 5 } }));
    scene.placeEntity(clientEntity({ id: 'b', kind: 'monster', name: 'Ghost', condition: 'grazed', position: { x: 8, z: 5 } }));
    scene.showSelection('a', { locked: false, acting: false });
    expect(drawnOn(scene, PORTRAIT_LAYERS.target)).toEqual([]);

    scene.setPortraitSubject('target', 'a');
    // The body's box and nothing hanging off its node: no plaque and no ring.
    expect(drawnOn(scene, PORTRAIT_LAYERS.target)).toEqual([2]);
    scene.setPortraitSubject('target', 'b');
    expect(drawnOn(scene, PORTRAIT_LAYERS.target)).toEqual([8]);
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([]);
    scene.setPortraitSubject('target', undefined);
    expect(drawnOn(scene, PORTRAIT_LAYERS.target)).toEqual([]);
  });

  it("leaves an elite's aura off its portrait, which shows its body alone", () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'b', kind: 'monster', name: 'Ghost', position: { x: 8, z: 5 }, rank: 'elite', trait: 'stony' }));
    scene.setPortraitSubject('target', 'b');
    expect(drawnOn(scene, PORTRAIT_LAYERS.target)).toEqual([8]);
    // The bodies' shades and the marks of wading, which stay off it too, then the body and its aura.
    expect(drawnOn(scene, 0)).toEqual([0, 0, 8, 8]);
  });

  it('keeps the layer on a subject that leaves and comes back, and on a model put in after the prewarm', async () => {
    let resolves = false;
    const scene = makeScene(() => resolves);
    scene.setPortraitSubject('own', 'a');
    scene.placeEntity(clientEntity({ id: 'a', kind: 'peer', position: { x: 2, z: 5 } }));
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([2]);
    scene.removeEntity('a');
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([]);
    scene.placeEntity(clientEntity({ id: 'a', kind: 'peer', position: { x: 3, z: 5 } }));
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([3]);
    resolves = true;
    await scene.prewarm();
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([3]);
  });
});

describe('what a portrait shows in hand', () => {
  it("shows what the own and the target body take in hand, and what they swap it for, on the Character window's body too", () => {
    const scene = makeScene(() => true);
    scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 2, z: 5 } }));
    scene.placeEntity(clientEntity({ id: 'peer', kind: 'peer', position: { x: 8, z: 5 } }));
    scene.setPortraitSubject('own', 'self');
    scene.setPortraitSubject('body', 'self');
    scene.setPortraitSubject('target', 'peer');

    scene.updateOutfit('self', outfit({ mainHand: 'sword' }));
    scene.updateOutfit('peer', outfit({ offHand: 'moonstone' }));
    expect(heldOn(scene, PORTRAIT_LAYERS.own)).toEqual(['sword']);
    expect(heldOn(scene, PORTRAIT_LAYERS.target)).toEqual(['moonstone']);

    scene.updateOutfit('self', outfit({ mainHand: 'mace', offHand: 'shield' }));
    scene.updateOutfit('peer', outfit({ mainHand: 'dagger' }));
    expect(heldOn(scene, PORTRAIT_LAYERS.own)).toEqual(['mace', 'shield']);
    expect(heldOn(scene, PORTRAIT_LAYERS.body)).toEqual(['mace', 'shield']);
    expect(heldOn(scene, PORTRAIT_LAYERS.target)).toEqual(['dagger']);
  });
});

describe('drawing portraits', () => {
  /** A portrait drawn in the whole of where it is framed, as a frame's circle is. */
  const whole = (slot: PortraitSlot, viewport: DeviceRect) => ({ slot, viewport, scissor: viewport });

  /** The world's lights as they stand: both suns, the first's shadow, the fill, the prop lights, and the door spill, with how far the world's look reaches. */
  function lightsOf(scene: WorldScene) {
    const lights = scene.scene.children;
    const suns = lights.filter((light) => light instanceof THREE.DirectionalLight);
    const fill = lights.find((light) => light instanceof THREE.HemisphereLight)!;
    return {
      suns: suns.map((sun) => ({ intensity: sun.intensity, color: sun.color.clone(), direction: drawnDirection(sun) })),
      keyShadow: suns[0]!.shadow.intensity,
      fill: { intensity: fill.intensity, sky: fill.color.clone(), ground: fill.groundColor.clone() },
      props: lights.filter((light) => light instanceof THREE.PointLight).map((light) => light.intensity),
      doorSpill: lights.find((light) => light instanceof THREE.SpotLight)!.intensity,
      lookReach: (scene.scene.fog as THREE.Fog).far,
    };
  }

  /** The lights a camera draws with, by id: those shown and on any of its layers, as three collects them. */
  function litFor(drawn: THREE.Scene, camera: THREE.Camera): number[] {
    const ids: number[] = [];
    drawn.traverseVisible((object) => {
      if ((object as THREE.Light).isLight && object.layers.test(camera.layers)) ids.push(object.id);
    });
    return ids.sort((a, b) => a - b);
  }

  /** Stands in for the renderer, and records what each render was drawn with. */
  function fakeRenderer(scene: WorldScene) {
    const calls: unknown[][] = [];
    const renderer = {
      autoClear: true,
      shadowMap: { autoUpdate: true },
      state: { buffers: { depth: { setMask: (mask: boolean) => calls.push(['depthMask', mask]) } } },
      getPixelRatio: () => 2,
      getSize: (target: THREE.Vector2) => target.set(640, 360),
      setViewport: (...args: number[]) => calls.push(['viewport', ...args]),
      setScissor: (...args: number[]) => calls.push(['scissor', ...args]),
      setScissorTest: (on: boolean) => calls.push(['scissorTest', on]),
      clearDepth: () => calls.push(['clearDepth']),
      render: (drawn: THREE.Scene, camera: THREE.Camera) =>
        calls.push([
          'render',
          {
            world: drawn === scene.scene,
            clip: drawn === scene.scene ? undefined : drawn.children.length,
            layers: camera.layers.mask,
            camera: camera.position.clone(),
            top: (camera as THREE.OrthographicCamera).top,
            right: (camera as THREE.OrthographicCamera).right,
            background: drawn.background,
            matrices: drawn.matrixWorldAutoUpdate,
            shadows: renderer.shadowMap.autoUpdate,
            autoClear: renderer.autoClear,
            lights: drawn === scene.scene ? lightsOf(scene) : undefined,
            lit: litFor(drawn, camera),
          },
        ]),
    };
    return { renderer, calls };
  }

  /** What each render of the world through a portrait's camera was drawn with. */
  const worldRenders = (calls: unknown[][]) =>
    calls
      .filter(([name]) => name === 'render')
      .map(([, drawn]) => drawn as { world: boolean; lights: ReturnType<typeof lightsOf>; lit: number[] })
      .filter((drawn) => drawn.world);

  it('draws the body in the circle after the backdrop, without drawing the shadow maps again, and puts the renderer back as it was', () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'm', kind: 'monster', name: 'Ghost', position: { x: 6, z: 9 } }));
    scene.setPortraitSubject('target', 'm');
    const { renderer, calls } = fakeRenderer(scene);
    const background = scene.scene.background;

    scene.drawPortraits(renderer as unknown as PortraitRenderer, [whole('target', { x: 100, y: 600, width: 104, height: 104 })]);

    const renders = calls.filter(([name]) => name === 'render').map(([, drawn]) => drawn as Record<string, unknown>);
    expect(renders.map((drawn) => drawn['world'])).toEqual([false, true]);
    expect(renders[1]).toMatchObject({
      layers: 1 << PORTRAIT_LAYERS.target,
      background: null,
      matrices: false,
      shadows: false,
      autoClear: false,
    });
    const eye = renders[1]!['camera'] as THREE.Vector3;
    expect(Math.hypot(eye.x - 6, eye.z - 9)).toBeLessThan(PORTRAIT.distance);
    // Framed to the body as tall as it is drawn, a placeholder standing `CHARACTER_SCALE`, in a square viewport.
    expect(renders[1]!['top']).toBeCloseTo((PORTRAIT.frame * CHARACTER_SCALE) / 2, 6);
    expect(renders[1]!['right']).toBeCloseTo(renders[1]!['top'] as number, 6);
    // In CSS pixels, which the renderer scales by its own ratio.
    expect(calls.slice(0, 5)).toEqual([
      ['scissorTest', true],
      ['viewport', 50, 300, 52, 52],
      ['scissor', 50, 300, 52, 52],
      ['depthMask', true],
      ['clearDepth'],
    ]);
    expect(calls.slice(-3)).toEqual([
      ['scissorTest', false],
      ['viewport', 0, 0, 640, 360],
      ['scissor', 0, 0, 640, 360],
    ]);
    expect([renderer.autoClear, renderer.shadowMap.autoUpdate, scene.scene.background, scene.scene.matrixWorldAutoUpdate]).toEqual([
      true,
      true,
      background,
      true,
    ]);
  });

  it("lights every portrait with the world's own lights, and draws nothing else of the world", () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'a', kind: 'peer', position: { x: 2, z: 5 } }));
    scene.placeEntity(clientEntity({ id: 'b', kind: 'monster', name: 'Ghost', position: { x: 8, z: 5 } }));
    expect(drawnOn(scene, PORTRAIT_LAYERS.own)).toEqual([]);
    scene.setPortraitSubject('own', 'a');
    scene.setPortraitSubject('body', 'a');
    scene.setPortraitSubject('target', 'b');
    // The world's lights are those its camera sees; the sun's capture light lights nothing.
    const world: THREE.Light[] = [];
    scene.scene.traverseVisible((object) => {
      if ((object as THREE.Light).isLight && object.layers.isEnabled(0)) world.push(object as THREE.Light);
    });
    expect(world.map((light) => light.type).sort()).toEqual(FIXED_LIGHTS);
    const { renderer, calls } = fakeRenderer(scene);

    scene.drawPortraits(renderer as unknown as PortraitRenderer, [
      whole('own', { x: 0, y: 0, width: 80, height: 80 }),
      whole('target', { x: 100, y: 0, width: 80, height: 80 }),
      whole('body', { x: 200, y: 0, width: 160, height: 240 }),
    ]);

    const renders = worldRenders(calls);
    expect(renders).toHaveLength(3);
    for (const drawn of renders) expect(drawn.lit).toEqual(world.map((light) => light.id).sort((a, b) => a - b));
  });

  /**
   * The way the key shines from onto a body by its facing, worked out by hand: 70° from the body's
   * front toward its right, 40° up. Facing east (90), that is from the south-south-east; facing 200,
   * from the north-east.
   */
  const KEY_FROM: Record<number, THREE.Vector3> = {
    90: new THREE.Vector3(0.2620026, 0.6427876, 0.7198463),
    200: new THREE.Vector3(0.5868241, 0.6427876, -0.4924039),
  };

  function expectPortraitLight(lights: ReturnType<typeof lightsOf>, facing: number): void {
    const [key, second] = lights.suns;
    expect(key!.intensity).toBe(PORTRAIT.keyIntensity);
    expect(key!.color).toEqual(new THREE.Color(PORTRAIT.keyColor));
    expect(key!.direction.distanceTo(KEY_FROM[facing]!)).toBeLessThan(1e-6);
    expect([second!.intensity, lights.keyShadow, lights.doorSpill, ...lights.props]).toEqual(Array<number>(3 + lights.props.length).fill(0));
    expect(lights.fill).toEqual({ intensity: PORTRAIT.fillIntensity, sky: new THREE.Color(PORTRAIT.fillSky), ground: new THREE.Color(PORTRAIT.fillGround) });
    expect(lights.lookReach).toBeLessThan(0);
  }

  /** A scene whose world clock stands still. */
  const clockedScene = (): WorldScene =>
    new WorldScene(
      assets(() => false),
      TEST_REGISTRY,
      1,
      false,
      () => 0,
      undefined,
      undefined,
      () => 0,
    );

  it("lights each body by the portrait's own light at its front-right with none of the world's look, whatever the slot, the turn, the hour, or the place, and puts the world's lights back", () => {
    for (const room of [false, true]) {
      for (const hour of [12, 23]) {
        const scene = clockedScene();
        scene.addSector(room ? interiorSector('EdariaInn') : outdoorSector('Meadow', { x: 0, z: 0 }));
        scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 3, z: 4 }, facing: 90 }));
        scene.placeEntity(clientEntity({ id: 'm', kind: 'monster', name: 'Ghost', position: { x: 6, z: 7 }, facing: 200 }));
        scene.setPortraitSubject('own', 'self');
        scene.setPortraitSubject('body', 'self');
        scene.setPortraitSubject('target', 'm');
        scene.setClock(hour * 3600);
        // The sun's target stands at the snapshot's center, well away from the bodies.
        scene.anchorSunShadow({ x: 40, z: -25 });
        const [first, second] = scene.scene.children.filter((light) => light instanceof THREE.DirectionalLight);
        const target = first!.target.getWorldPosition(new THREE.Vector3());
        expect(Math.hypot(target.x, target.z)).toBeGreaterThan(30);
        // Every light that would compete with the portrait light is on.
        second!.intensity = 0.7;
        scene.scene.children
          .filter((light) => light instanceof THREE.PointLight)
          .forEach((light, index) => {
            light.intensity = 0.4 + index / 10;
          });
        scene.scene.children.find((light) => light instanceof THREE.SpotLight)!.intensity = 1.3;
        const before = lightsOf(scene);
        expect(before.lookReach).toBeGreaterThanOrEqual(0);
        expect([before.suns[1]!.intensity, before.keyShadow, before.doorSpill, ...before.props].every((intensity) => intensity > 0)).toBe(true);
        const { renderer, calls } = fakeRenderer(scene);
        const body = { slot: 'body' as const, viewport: { x: 200, y: 0, width: 160, height: 240 }, scissor: { x: 200, y: 0, width: 160, height: 240 } };

        scene.drawPortraits(renderer as unknown as PortraitRenderer, [
          whole('own', { x: 0, y: 0, width: 80, height: 80 }),
          whole('target', { x: 100, y: 0, width: 80, height: 80 }),
          body,
        ]);
        expect(lightsOf(scene)).toEqual(before);
        scene.drawPortraits(renderer as unknown as PortraitRenderer, [body], Math.PI / 2);
        expect(lightsOf(scene)).toEqual(before);

        // Own, target, and the body at rest and turned a quarter, which the key does not follow.
        const renders = worldRenders(calls);
        expect(renders).toHaveLength(4);
        [90, 200, 90, 90].forEach((facing, index) => expectPortraitLight(renders[index]!.lights, facing));
      }
    }
  });

  it('puts the fill back with the night floor the world was drawn with', () => {
    const scene = clockedScene();
    scene.addSector(outdoorSector('Meadow', { x: 0, z: 0 }));
    scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 3, z: 4 } }));
    scene.setPortraitSubject('own', 'self');
    scene.setClock(20 * 3600);
    scene.drawSunSnapshots(recordingRenderer());
    const before = lightsOf(scene);
    expect(before.fill.intensity).toBeGreaterThan(sunState(20, undefined).hemisphereIntensity);
    const { renderer, calls } = fakeRenderer(scene);

    scene.drawPortraits(renderer as unknown as PortraitRenderer, [whole('own', { x: 0, y: 0, width: 80, height: 80 })]);

    expect(worldRenders(calls)[0]!.lights.fill.intensity).toBe(PORTRAIT.fillIntensity);
    expect(lightsOf(scene)).toEqual(before);
  });

  it("draws the Character window's body on its own layer over a backdrop filling its rect, turned as the window says, framed to the rect", () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 6, z: 9 } }));
    scene.setPortraitSubject('body', 'self');
    const { renderer, calls } = fakeRenderer(scene);
    const draw = (turn: number) => {
      calls.length = 0;
      scene.drawPortraits(
        renderer as unknown as PortraitRenderer,
        [{ slot: 'body', viewport: { x: 100, y: 200, width: 512, height: 344 }, scissor: { x: 100, y: 300, width: 512, height: 244 } }],
        turn,
      );
      return calls.filter(([name]) => name === 'render').map(([, drawn]) => drawn as Record<string, unknown>);
    };
    const renders = draw(0);
    // Framed to its whole rect, and drawn only in the part of it its page shows.
    expect(calls.filter(([name]) => name === 'viewport' || name === 'scissor').slice(0, 2)).toEqual([
      ['viewport', 50, 100, 256, 172],
      ['scissor', 50, 150, 256, 122],
    ]);
    // One backdrop and no circle cut out of it, then the body.
    expect(renders.map((drawn) => [drawn['world'], drawn['clip']])).toEqual([
      [false, 1],
      [true, undefined],
    ]);
    expect(renders[1]).toMatchObject({ layers: 1 << PORTRAIT_LAYERS.body });
    expect(renders[1]!['top']).toBeCloseTo(((1 + BODY_VIEW.headroom + BODY_VIEW.footroom) * CHARACTER_SCALE) / 2, 6);
    expect((renders[1]!['right'] as number) / (renders[1]!['top'] as number)).toBeCloseTo(512 / 344, 6);
    const eye = (turn: number) => draw(turn)[1]!['camera'] as THREE.Vector3;
    const bearing = (point: THREE.Vector3) => THREE.MathUtils.radToDeg(Math.atan2(point.x - 6, point.z - 9));
    expect(bearing(eye(Math.PI / 2)) - bearing(eye(0))).toBeCloseTo(90, 4);
    // A frame's portrait keeps its circle.
    scene.setPortraitSubject('own', 'self');
    scene.drawPortraits(renderer as unknown as PortraitRenderer, [whole('own', { x: 0, y: 0, width: 80, height: 80 })]);
    expect(calls.filter(([name]) => name === 'render').at(-2)?.[1]).toMatchObject({ clip: 2 });
  });

  it("goes on showing the player's body in the space a door holds on screen, until they stand in the next one", () => {
    const scene = makeScene();
    scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 2, z: 5 } }));
    scene.setPortraitSubject('own', 'self');
    scene.setPortraitSubject('body', 'self');
    /** Where the bodies stand that the portraits' cameras draw, by x, after a frame; none for a portrait of the backdrop alone. */
    const shown = (): number[] => {
      const { renderer, calls } = fakeRenderer(scene);
      const at = { x: 0, y: 0, width: 100, height: 100 };
      scene.tick(0.01);
      scene.drawPortraits(renderer as unknown as PortraitRenderer, [whole('own', at), whole('body', at)]);
      return worldRenders(calls).length === 2 ? [...drawnOn(scene, PORTRAIT_LAYERS.own), ...drawnOn(scene, PORTRAIT_LAYERS.body)] : [];
    };
    expect(shown()).toEqual([2, 2]);

    scene.enterSpace(new ClientWorld('Hall', TEST_REGISTRY));
    expect(shown()).toEqual([2, 2]);
    scene.placeEntity(clientEntity({ id: 'self', kind: 'player', position: { x: 7, z: 5 } }));
    expect(shown()).toEqual([7, 7]);

    scene.enterSpace(new ClientWorld('Square', TEST_REGISTRY));
    scene.showSplash();
    expect(shown()).toEqual([]);
  });

  it('draws the backdrop alone while the subject is not in view, and nothing without a frame shown', () => {
    const scene = makeScene();
    scene.setPortraitSubject('own', 'gone');
    const { renderer, calls } = fakeRenderer(scene);
    scene.drawPortraits(renderer as unknown as PortraitRenderer, [whole('own', { x: 0, y: 0, width: 80, height: 80 })]);
    expect(calls.filter(([name]) => name === 'render').map(([, drawn]) => (drawn as Record<string, unknown>)['world'])).toEqual([false]);
    calls.length = 0;
    scene.drawPortraits(renderer as unknown as PortraitRenderer, []);
    expect(calls).toEqual([]);
  });
});
