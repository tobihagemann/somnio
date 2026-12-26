import { serveWorkerJobs } from '@/workerJobs';
import { rasterizeGround } from './groundField';

/** Rasterizes a sector's ground off the main thread and hands the weights and the borders back without a copy. */
serveWorkerJobs(rasterizeGround, (output) =>
  [...output.weights, output.borders, ...(output.shore === undefined ? [] : [output.shore.bytes])].map((bytes) => bytes.buffer),
);
