import { analyzeAudioSamples } from './audio-analysis.js';
import Essentia from '/essentia-assets/essentia.js-core.es.js';
import { EssentiaWASM } from '/essentia-assets/essentia-wasm.es.js';

const essentia = new Essentia(EssentiaWASM);

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: analyzeAudioSamples(data.segments || [], essentia) });
  } catch (error) {
    self.postMessage({ error: error.message || 'Audio analysis failed.' });
  } finally {
    essentia.shutdown();
  }
};
