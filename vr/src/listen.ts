// Reads the song ahead, on a thread of its own, and posts the score as it grows (as src/analysis/worker.ts does for the site).
import { parentPort, workerData } from 'node:worker_threads';
import { Analyzer } from '../../src/analysis/analyzer';
const a = new Analyzer(workerData.pcm, workerData.rate, { chunkSec: 3 });
while (!a.finished) { const d = a.step(); if (d) parentPort!.postMessage(d); }
