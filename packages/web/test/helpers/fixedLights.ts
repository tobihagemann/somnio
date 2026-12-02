import { PROP_LIGHT_POOL_SIZE } from '@/scene/propLights';

/** The scene's lights, by type, which never change in number or kind: a change would compile every program again. */
export const FIXED_LIGHTS = [
  'DirectionalLight',
  'DirectionalLight',
  'HemisphereLight',
  ...Array<string>(PROP_LIGHT_POOL_SIZE).fill('PointLight'),
  'SpotLight',
].sort();
