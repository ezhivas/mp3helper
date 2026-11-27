import { parentPort, workerData } from 'node:worker_threads';
import { analyzeAudioQuality } from './quality-analysis.js';

try {
  const samples = new Float32Array(workerData.samplesBuffer);
  const report = await analyzeAudioQuality(samples, workerData.sampleRate, workerData.fileInfo);
  parentPort.postMessage({ report });
} catch (error) {
  parentPort.postMessage({ error: error.message || 'Audio quality analysis failed.' });
}
