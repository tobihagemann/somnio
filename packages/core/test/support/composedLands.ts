import { CORRIDOR, SPLASH_KEEP_OUTS } from '../../scripts/compose/rules.ts';
import type { KeepOut } from '../../scripts/compose/rules.ts';
import { closestOnSegment, distance, distanceToRect } from '../../src/geometry.ts';
import type { Point, Rect } from '../../src/geometry.ts';
import { sectorPointInSpace } from '../../src/sector.ts';
import type { Sector } from '../../src/sector.ts';

export function nearestOnLine(points: readonly Point[], point: Point): number {
  if (points.length === 1) return distance(point, points[0]!);
  return Math.min(...points.slice(1).map((to, index) => distance(point, closestOnSegment(point, { a: points[index]!, b: to }))));
}

/** The generated route marks of the outdoor lands, every generated stroke but the worn dabs and the glades, in the space's coordinates, each at its painted radius. */
export function routes(sectors: readonly Sector[]): (KeepOut & { id: string })[] {
  return sectors
    .filter((sector) => sector.kind === 'outdoor')
    .flatMap((sector) =>
      sector.ground.marks.flatMap((mark) =>
        mark.shape.kind === 'stroke' && mark.id.startsWith('gen-') && !mark.id.startsWith('gen-worn-') && !mark.id.startsWith('gen-glade-')
          ? [{ id: mark.id, radius: mark.shape.radius, points: mark.shape.points.map((point) => sectorPointInSpace(sector, point)) }]
          : [],
      ),
    );
}

/** Every route at its radius and the corridor, and every splash keep-out at its own. */
export function corridors(sectors: readonly Sector[]): KeepOut[] {
  return [...routes(sectors).map((route) => ({ points: route.points, radius: route.radius + CORRIDOR })), ...SPLASH_KEEP_OUTS];
}

const boundsOfLines = new WeakMap<readonly Point[], Rect>();

/** The rect a line lies in, worked out once. */
function lineBounds(points: readonly Point[]): Rect {
  let bounds = boundsOfLines.get(points);
  if (bounds === undefined) {
    const [xs, zs] = [points.map(({ x }) => x), points.map(({ z }) => z)];
    const [x, z] = [Math.min(...xs), Math.min(...zs)];
    bounds = { x, z, width: Math.max(...xs) - x, depth: Math.max(...zs) - z };
    boundsOfLines.set(points, bounds);
  }
  return bounds;
}

/** How far past the nearest corridor's edge a point stands; negative inside one. A corridor whose bounds alone lie further off than one already measured is passed over. */
export function margin(keepOuts: readonly KeepOut[], point: Point): number {
  let nearest = Infinity;
  for (const { points, radius } of keepOuts) {
    if (distanceToRect(point, lineBounds(points)) - radius < nearest) nearest = Math.min(nearest, nearestOnLine(points, point) - radius);
  }
  return nearest;
}
