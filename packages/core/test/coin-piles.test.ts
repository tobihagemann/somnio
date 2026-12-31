import { describe, expect, it } from 'vitest';
import { COIN, POUCH_RADIUS, POURED_PILES } from '../src/coinPiles.ts';
import type { CoinRest } from '../src/coinPiles.ts';
import { coinPileSize } from '../src/loot.ts';

type Vector = [number, number, number];

/** A point of the coin model where it lies in the pile. */
function placed({ position, turn }: CoinRest, [x, y, z]: Vector): Vector {
  const { x: a, y: b, z: c, w } = turn;
  const u = 2 * (b * z - c * y);
  const v = 2 * (c * x - a * z);
  const s = 2 * (a * y - b * x);
  return [position.x + x + w * u + b * s - c * v, position.y + y + w * v + c * u - a * s, position.z + z + w * s + a * v - b * u];
}

/** Points all round both edges of a coin as it lies. */
function rim(coin: CoinRest): Vector[] {
  return Array.from({ length: 360 }, (_, degree) => (degree * Math.PI) / 180).flatMap((angle) =>
    [0, COIN.thickness].map((high) => placed(coin, [COIN.radius * Math.cos(angle), high, COIN.radius * Math.sin(angle)])),
  );
}

const piles = [1, 16, 61, 251].flatMap((amount) => {
  const size = coinPileSize(amount);
  return POURED_PILES[size.id].map((pile, index) => ({ name: `${size.id} ${index}`, size, pile }));
});

describe('the poured coin piles', () => {
  it('are three of each size, the pouch in the largest alone', () => {
    expect(piles.map(({ name, pile }) => [name, pile.pouch !== undefined])).toEqual(
      ['few', 'handful', 'heap', 'pouch'].flatMap((id) => [0, 1, 2].map((index) => [`${id} ${index}`, id === 'pouch'])),
    );
  });

  it('lie within the radius their size keeps free, the pouch included', () => {
    const wide = piles.flatMap(({ name, size, pile }) => {
      const pouch = pile.pouch === undefined ? 0 : Math.hypot(pile.pouch.x, pile.pouch.z) + POUCH_RADIUS;
      const reach = Math.max(pouch, ...pile.coins.flatMap(rim).map(([x, , z]) => Math.hypot(x, z)));
      return reach > size.radius ? [`${name}: ${reach.toFixed(3)} of ${size.radius} m`] : [];
    });
    expect(wide).toEqual([]);
  });

  it('stand on the ground, every coin over it, its face up and tipped by at most 46 degrees', () => {
    const wrong = piles.flatMap(({ name, pile }) => [
      ...(Math.min(...pile.coins.flatMap(rim).map(([, y]) => y)) < 0.001 ? [] : [`${name} hangs in the air`]),
      ...pile.coins.flatMap((coin, index) => {
        const lowest = Math.min(...rim(coin).map(([, y]) => y));
        const { x, y, z, w } = coin.turn;
        const upright = 1 - 2 * (x * x + z * z);
        const whole = Math.abs(Math.hypot(x, y, z, w) - 1) < 1e-3 && lowest > -0.001 && upright >= Math.cos((46 * Math.PI) / 180) - 1e-3;
        return whole ? [] : [`${name}, coin ${index}`];
      }),
    ]);
    expect(wrong).toEqual([]);
  });
});
