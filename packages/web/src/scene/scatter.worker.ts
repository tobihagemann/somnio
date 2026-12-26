import { serveWorkerJobs } from '@/workerJobs';
import { scatterSector } from './scatter';

/** Places a sector's scatter off the main thread and hands its turf back without a copy. */
serveWorkerJobs(scatterSector, ({ turf, plants }) => [
  ...turf.flatMap(({ matrices, floors, roots, index }) => [matrices, floors, roots, index.starts, index.order].map((values) => values.buffer)),
  ...(plants === undefined ? [] : [plants.roots.buffer, plants.index.starts.buffer, plants.index.order.buffer]),
]);
