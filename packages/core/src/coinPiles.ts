import pilesJSON from '../data/coinPiles.json' with { type: 'json' };
import type { Point } from './geometry.ts';
import type { CoinPileSize } from './loot.ts';

/**
 * How coin piles lie, poured with physics and written into `coinPiles.json` by the asset pack's
 * `Pipeline/pour_coins.py`, from the coin and the pouch of `Pipeline/purse_pieces.py`. Never edit the
 * file by hand: pour again.
 *
 * All is in meters, +X east, +Y up, and +Z south, from the pile's point on the ground, which is
 * the middle of the smallest circle round it. The file holds a coin as `[x, y, z, qx, qy, qz, qw]`:
 * where the middle of its underside lies, `y` over the ground, and the turn that brings the coin model,
 * lying flat with its face up, to how it lies, as a unit quaternion. Its face always looks up, tipped by at
 * most 46 degrees. A coin's rim touches the ground at 0, so one that leans has its middle over it.
 */

/** A coin of a pile at rest. */
export interface CoinRest {
  position: { x: number; y: number; z: number };
  turn: { x: number; y: number; z: number; w: number };
}

/** A pile at rest: its coins, the lowest first, and where the pouch stands upright and unturned, in a pile that has one. */
export interface PouredPile {
  coins: CoinRest[];
  pouch?: Point;
}

/** A coin's radius and thickness, in meters. */
export const COIN = pilesJSON.coin;

/** How far the pouch reaches from its origin over the ground, in meters. */
export const POUCH_RADIUS = pilesJSON.pouch.radius;

/** The piles each size may lie as, any of them as good as another. */
export const POURED_PILES: Record<CoinPileSize['id'], PouredPile[]> = {
  few: pilesJSON.piles.few.map(poured),
  handful: pilesJSON.piles.handful.map(poured),
  heap: pilesJSON.piles.heap.map(poured),
  pouch: pilesJSON.piles.pouch.map(poured),
};

function poured({ coins, pouch }: { coins: number[][]; pouch?: number[] }): PouredPile {
  return {
    coins: coins.map((coin) => {
      const [x, y, z, qx, qy, qz, qw] = coin as [number, number, number, number, number, number, number];
      return { position: { x, y, z }, turn: { x: qx, y: qy, z: qz, w: qw } };
    }),
    ...(pouch === undefined ? {} : { pouch: { x: pouch[0]!, z: pouch[1]! } }),
  };
}
