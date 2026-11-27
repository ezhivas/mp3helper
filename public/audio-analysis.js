import { toCamelotKey } from './key-format.js';

const ANALYSIS_SAMPLE_RATE = 11025;
const MAX_ANALYSIS_SECONDS = 90;

function fft(real, imag) {
  const size = real.length;

  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const stepReal = Math.cos(angle);
    const stepImag = Math.sin(angle);

    for (let start = 0; start < size; start += length) {
      let twiddleReal = 1;
      let twiddleImag = 0;
      const half = length >> 1;

      for (let offset = 0; offset < half; offset += 1) {
        const even = start + offset;
        const odd = even + half;
        const oddReal = real[odd] * twiddleReal - imag[odd] * twiddleImag;
        const oddImag = real[odd] * twiddleImag + imag[odd] * twiddleReal;
        real[odd] = real[even] - oddReal;
        imag[odd] = imag[even] - oddImag;
        real[even] += oddReal;
        imag[even] += oddImag;

        const nextTwiddleReal = twiddleReal * stepReal - twiddleImag * stepImag;
        twiddleImag = twiddleReal * stepImag + twiddleImag * stepReal;
        twiddleReal = nextTwiddleReal;
      }
    }
  }
}

function makeWindow(size) {
  return Float32Array.from({ length: size }, (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (size - 1)));
}

function getAnalysisSegments(audioBuffer) {
  const sourceRate = audioBuffer.sampleRate;
  const stride = Math.max(1, Math.round(sourceRate / ANALYSIS_SAMPLE_RATE));
  const actualSampleRate = sourceRate / stride;
  const duration = audioBuffer.duration;
  const segmentDuration = duration > MAX_ANALYSIS_SECONDS ? 15 : duration;
  const segmentCount = duration > MAX_ANALYSIS_SECONDS ? Math.floor(MAX_ANALYSIS_SECONDS / segmentDuration) : 1;
  const lastStart = Math.max(0, duration - segmentDuration);
  const startTimes = segmentCount === 1
    ? [Math.min(Math.max(0, duration / 2 - segmentDuration / 2), lastStart)]
    : Array.from({ length: segmentCount }, (_, index) => (lastStart * index) / (segmentCount - 1));
  const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) => audioBuffer.getChannelData(index));
  const maxSegmentSamples = Math.floor(actualSampleRate * segmentDuration);

  return startTimes.map((startTime) => {
    const sourceStart = Math.min(audioBuffer.length - 1, Math.floor(startTime * sourceRate));
    const sourceEnd = Math.min(audioBuffer.length, Math.ceil((startTime + segmentDuration) * sourceRate));
    const sampleCount = Math.min(Math.ceil((sourceEnd - sourceStart) / stride), maxSegmentSamples);
    const channelSamples = channels.map(() => new Float32Array(sampleCount));

    for (let outputIndex = 0; outputIndex < sampleCount; outputIndex += 1) {
      const start = sourceStart + outputIndex * stride;
      const end = Math.min(start + stride, sourceEnd);
      for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
        let sum = 0;
        for (let inputIndex = start; inputIndex < end; inputIndex += 1) {
          sum += channels[channelIndex][inputIndex];
        }
        channelSamples[channelIndex][outputIndex] = sum / Math.max(1, end - start);
      }
    }

    const mono = new Float32Array(sampleCount);
    let monoPower = 0;
    const channelPowers = channelSamples.map((samples) => {
      let power = 0;
      for (const sample of samples) power += sample * sample;
      return power / Math.max(1, samples.length);
    });

    for (let index = 0; index < sampleCount; index += 1) {
      let sum = 0;
      for (const samples of channelSamples) sum += samples[index];
      mono[index] = sum / channelSamples.length;
      monoPower += mono[index] * mono[index];
    }
    monoPower /= Math.max(1, sampleCount);

    const strongestChannelPower = Math.max(...channelPowers);
    const useBestChannel = strongestChannelPower > 0 && monoPower < strongestChannelPower * 0.25;
    const samples = useBestChannel
      ? channelSamples[channelPowers.indexOf(strongestChannelPower)]
      : mono;

    return { samples, sampleRate: actualSampleRate };
  });
}

function detectTempo(samples, sampleRate) {
  const frameSize = 1024;
  const hopSize = 256;
  const window = makeWindow(frameSize);
  const real = new Float32Array(frameSize);
  const imag = new Float32Array(frameSize);
  const previous = new Float32Array(frameSize / 2);
  const onsets = [];

  for (let start = 0; start + frameSize <= samples.length; start += hopSize) {
    for (let index = 0; index < frameSize; index += 1) {
      real[index] = samples[start + index] * window[index];
      imag[index] = 0;
    }
    fft(real, imag);

    let flux = 0;
    for (let bin = 2; bin < frameSize / 2; bin += 1) {
      const magnitude = Math.hypot(real[bin], imag[bin]);
      const difference = magnitude - previous[bin];
      if (difference > 0) flux += difference;
      previous[bin] = magnitude;
    }
    onsets.push(flux);
  }

  if (onsets.length < 20) return null;

  const baselineRadius = Math.max(1, Math.round((sampleRate / hopSize) * 0.5));
  const enhanced = onsets.map((value, index) => {
    const from = Math.max(0, index - baselineRadius);
    const to = Math.min(onsets.length, index + baselineRadius + 1);
    let baseline = 0;
    for (let cursor = from; cursor < to; cursor += 1) baseline += onsets[cursor];
    baseline /= to - from;
    return Math.max(0, value - baseline);
  });
  const smooth = enhanced.map((_, index) => (
    (enhanced[index - 1] || 0) + enhanced[index] + (enhanced[index + 1] || 0)
  ) / 3);
  const mean = smooth.reduce((sum, value) => sum + value, 0) / smooth.length;
  for (let index = 0; index < smooth.length; index += 1) smooth[index] -= mean;
  const framesPerSecond = sampleRate / hopSize;
  const minLag = Math.max(1, Math.floor((framesPerSecond * 60) / 190));
  const maxLag = Math.min(Math.floor((framesPerSecond * 60) / 55), Math.floor(smooth.length / 2));
  const scores = new Float64Array(maxLag + 1);

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let product = 0;
    let leftPower = 0;
    let rightPower = 0;
    for (let index = lag; index < smooth.length; index += 1) {
      const left = smooth[index];
      const right = smooth[index - lag];
      product += left * right;
      leftPower += left * left;
      rightPower += right * right;
    }
    scores[lag] = product / (Math.sqrt(leftPower * rightPower) || 1);
  }

  const peaks = [];
  for (let lag = minLag + 1; lag < maxLag; lag += 1) {
    if (scores[lag] >= scores[lag - 1] && scores[lag] > scores[lag + 1]) peaks.push(lag);
  }
  if (!peaks.length) return null;

  const candidates = new Map();
  for (const lag of peaks) {
    const left = scores[lag - 1];
    const center = scores[lag];
    const right = scores[lag + 1];
    const denominator = left - 2 * center + right;
    const offset = denominator === 0 ? 0 : Math.max(-0.5, Math.min(0.5, 0.5 * (left - right) / denominator));
    const refinedLag = lag + offset;
    const rawBpm = (framesPerSecond * 60) / refinedLag;

    for (const factor of [0.5, 1, 2]) {
      const bpm = rawBpm * factor;
      if (bpm < 70 || bpm > 160) continue;

      const targetLag = (framesPerSecond * 60) / bpm;
      const nearestLag = Math.round(targetLag);
      const primary = scores[nearestLag] || 0;
      const halfBeat = scores[Math.round(targetLag * 2)] || 0;
      const doubleBeat = scores[Math.max(1, Math.round(targetLag / 2))] || 0;
      const tempoRangeBonus = rawBpm >= 80 && rawBpm <= 160 ? 0.025 : 0;
      const score = primary + 0.35 * halfBeat + 0.2 * doubleBeat + tempoRangeBonus;
      const bucket = Math.round(bpm * 2) / 2;
      candidates.set(bucket, Math.max(candidates.get(bucket) || -Infinity, score));
    }
  }

  const ranked = [...candidates.entries()].sort((left, right) => right[1] - left[1]);
  if (!ranked.length || ranked[0][1] < 0.05) return null;
  const [bpm, confidence] = ranked[0];
  return { bpm, confidence, margin: confidence - (ranked[1]?.[1] || 0) };
}

function detectKey(segments, essentia) {
  if (!essentia) throw new Error('Essentia.js key analysis is unavailable.');

  const votes = new Map();
  for (const { samples, sampleRate } of segments) {
    if (samples.length < 4096) continue;

    const audioVector = essentia.arrayToVector(samples);
    try {
      const result = essentia.KeyExtractor(
        audioVector,
        true,
        4096,
        2048,
        12,
        3500,
        60,
        25,
        0.2,
        'edma',
        sampleRate,
        0.0001,
        440,
        'cosine',
        'hann'
      );
      const key = toCamelotKey(`${result.key} ${result.scale}`);
      const strength = Number(result.strength) || 0;
      if (!/^(?:1[0-2]|[1-9])[AB]$/.test(key) || strength <= 0) continue;

      const current = votes.get(key) || { weight: 0, count: 0, maxStrength: 0 };
      current.weight += strength;
      current.count += 1;
      current.maxStrength = Math.max(current.maxStrength, strength);
      votes.set(key, current);
    } finally {
      audioVector.delete();
    }
  }

  const ranked = [...votes.entries()].sort((left, right) => right[1].weight - left[1].weight);
  if (!ranked.length) return null;

  const [key, best] = ranked[0];
  const totalWeight = ranked.reduce((sum, [, vote]) => sum + vote.weight, 0);
  const share = best.weight / totalWeight;
  const uncertain = best.maxStrength < 0.1 || ranked.length > 1 && share < 0.4;

  return { key, uncertain, confidence: best.maxStrength, consistency: share };
}

function combineTempoEstimates(segments) {
  const estimates = segments
    .map(({ samples, sampleRate }) => detectTempo(samples, sampleRate))
    .filter(Boolean);
  if (!estimates.length) return null;

  estimates.sort((left, right) => right.confidence + right.margin - (left.confidence + left.margin));
  const strongest = estimates[0];
  const nearby = estimates.filter((estimate) => Math.abs(estimate.bpm - strongest.bpm) <= 4);
  const totalWeight = nearby.reduce((sum, estimate) => sum + Math.max(0.01, estimate.confidence), 0);
  const bpm = nearby.reduce((sum, estimate) => sum + estimate.bpm * Math.max(0.01, estimate.confidence), 0) / totalWeight;
  return { bpm: bpm.toFixed(1), confidence: strongest.confidence, margin: strongest.margin };
}

export function analyzeAudioSamples(segments, essentia) {
  const tempo = combineTempoEstimates(segments);
  const key = detectKey(segments, essentia);

  if (!tempo && !key) {
    throw new Error('Could not confidently detect BPM or key. Try a longer or clearer audio file.');
  }

  return {
    bpm: tempo?.bpm ?? '',
    key: key ? `${key.key}${key.uncertain ? '?' : ''}` : '',
    keyUncertain: key?.uncertain ?? false,
  };
}

export async function analyzeAudioFile(file) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('This browser does not support audio analysis.');

  const context = new AudioContextClass();
  try {
    const audioBuffer = await context.decodeAudioData(await file.arrayBuffer());
    const segments = getAnalysisSegments(audioBuffer);
    const worker = new Worker(new URL('./audio-analysis-worker.js', import.meta.url), { type: 'module' });
    const transferables = segments.map((segment) => segment.samples.buffer);

    return await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        worker.terminate();
        if (data.error) {
          reject(new Error(data.error));
          return;
        }
        resolve(data.result);
      };
      worker.onerror = (error) => {
        worker.terminate();
        reject(new Error(error.message || 'Audio analysis worker failed.'));
      };
      worker.postMessage({
        segments: segments.map(({ samples, sampleRate }) => ({ samples, sampleRate })),
      }, transferables);
    });
  } finally {
    await context.close();
  }
}

function makeQualitySample(audioBuffer) {
  const sourceRate = audioBuffer.sampleRate;
  const stride = Math.max(1, Math.floor(sourceRate / 48000));
  const sampleRate = sourceRate / stride;
  const duration = audioBuffer.duration;
  const analysisDuration = Math.min(duration, 120);
  const segmentCount = duration > analysisDuration ? 6 : 1;
  const segmentDuration = analysisDuration / segmentCount;
  const lastStart = Math.max(0, duration - segmentDuration);
  const starts = segmentCount === 1
    ? [0]
    : Array.from({ length: segmentCount }, (_, index) => (lastStart * index) / (segmentCount - 1));
  const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) => audioBuffer.getChannelData(index));
  const gapSize = Math.round(sampleRate * 0.05);
  const segmentSamples = Math.floor(segmentDuration * sampleRate);
  const output = new Float32Array(segmentCount * segmentSamples + Math.max(0, segmentCount - 1) * gapSize);
  let outputOffset = 0;

  for (const startTime of starts) {
    const sourceStart = Math.floor(startTime * sourceRate);
    const sourceLength = Math.min(audioBuffer.length - sourceStart, segmentSamples * stride);
    const channelData = channels.map(() => new Float32Array(segmentSamples));
    const channelPower = new Float64Array(channels.length);

    for (let outputIndex = 0; outputIndex < segmentSamples; outputIndex += 1) {
      const sourceIndex = sourceStart + outputIndex * stride;
      const end = Math.min(sourceStart + sourceLength, sourceIndex + stride);
      if (sourceIndex >= end) break;

      for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
        let sum = 0;
        for (let index = sourceIndex; index < end; index += 1) sum += channels[channelIndex][index];
        const sample = sum / (end - sourceIndex);
        channelData[channelIndex][outputIndex] = sample;
        channelPower[channelIndex] += sample * sample;
      }
    }

    const mono = new Float32Array(segmentSamples);
    let monoPower = 0;
    for (let index = 0; index < segmentSamples; index += 1) {
      let sum = 0;
      for (const samples of channelData) sum += samples[index];
      mono[index] = sum / channels.length;
      monoPower += mono[index] * mono[index];
    }
    const strongestChannel = channelPower.indexOf(Math.max(...channelPower));
    const useBestChannel = channelPower[strongestChannel] > 0 && monoPower < channelPower[strongestChannel] * 0.25;
    output.set(useBestChannel ? channelData[strongestChannel] : mono, outputOffset);
    outputOffset += segmentSamples + gapSize;
  }

  return { samples: output, sampleRate, duration, channels: audioBuffer.numberOfChannels };
}

export async function getQualityAudioSamples(file) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error('This browser does not support audio decoding.');

  const context = new AudioContextClass();
  try {
    const audioBuffer = await context.decodeAudioData(await file.arrayBuffer());
    return makeQualitySample(audioBuffer);
  } finally {
    await context.close();
  }
}
