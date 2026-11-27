import lossy from '@audio/measure-lossy';

const MINIMUM_ANALYSIS_SECONDS = 5;
const LOW_BITRATE_BPS = 96_000;
const CLIPPING_RATIO_THRESHOLD = 0.001;

function countClippedSamples(samples) {
  let clipped = 0;
  for (const sample of samples) {
    if (Math.abs(sample) >= 0.999) clipped += 1;
  }
  return clipped;
}

function inferContainer(fileName = '') {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (extension === 'mp3') return 'MP3';
  if (extension === 'flac') return 'FLAC';
  if (extension === 'wav') return 'WAV';
  if (extension === 'm4a' || extension === 'aac') return 'AAC';
  if (extension === 'ogg' || extension === 'opus') return extension.toUpperCase();
  return extension ? extension.toUpperCase() : 'Unknown';
}

export async function analyzeAudioQuality(samples, sampleRate, fileInfo = {}) {
  if (!(samples instanceof Float32Array) || samples.length < 4096 || !Number.isFinite(sampleRate) || sampleRate < 8000) {
    return {
      status: 'UNKNOWN',
      summary: 'Not enough usable audio data for a reliable quality check.',
      format: fileInfo.container || inferContainer(fileInfo.fileName),
      sampleRate: Number.isFinite(sampleRate) ? Math.round(sampleRate) : null,
      duration: fileInfo.duration ?? null,
      bitrate: fileInfo.bitrate ?? null,
      cutoff: null,
      confidence: null,
      clippedRatio: null,
      reasons: ['The decoded audio segment is too short or has an unsupported sample rate.'],
    };
  }

  const duration = Number(fileInfo.duration) || samples.length / sampleRate;
  const mediaFormat = fileInfo.mediaFormat || {};

  const container = mediaFormat.container || fileInfo.container || inferContainer(fileInfo.fileName);
  const codec = mediaFormat.codec || '';
  const bitrate = Number(mediaFormat.bitrate || fileInfo.bitrate || (
    duration > 0 && fileInfo.fileSize ? (fileInfo.fileSize * 8) / duration : 0
  )) || null;
  const originalSampleRate = Number(mediaFormat.sampleRate || fileInfo.originalSampleRate || sampleRate);
  const channels = Number(mediaFormat.numberOfChannels || fileInfo.channels || 1);
  const clippedSamples = countClippedSamples(samples);
  const clippedRatio = clippedSamples / samples.length;

  let lossyResult;
  try {
    lossyResult = lossy(samples, { fs: sampleRate, maxSeconds: 120 });
  } catch (error) {
    return {
      status: 'UNKNOWN',
      summary: 'The spectral quality check could not produce a reliable result.',
      format: codec || container,
      sampleRate: originalSampleRate,
      duration,
      bitrate,
      cutoff: null,
      confidence: null,
      clippedRatio,
      reasons: [error.message || 'The selected audio could not be analyzed.'],
    };
  }

  const reasons = [];
  const isLossyCodec = /mp3|aac|mpeg|opus|vorbis|wma/i.test(`${codec} ${container}`);
  const isLosslessContainer = /flac|wav|wave|aiff/i.test(`${container} ${codec}`) || mediaFormat.lossless === true;
  const lowBitrate = isLossyCodec && bitrate !== null && bitrate < LOW_BITRATE_BPS;
  const clipping = clippedRatio >= CLIPPING_RATIO_THRESHOLD;
  const suspiciousTranscode = Boolean(lossyResult.lossy && (
    isLosslessContainer ||
    lossyResult.evidence.upsampled ||
    isLossyCodec && bitrate !== null && bitrate >= 192_000 && lossyResult.cutoff < 16_000 && lossyResult.evidence.cutoffSharpness > 60
  ));
  const enoughDuration = duration >= MINIMUM_ANALYSIS_SECONDS;

  if (clipping) reasons.push(`${(clippedRatio * 100).toFixed(2)}% of analyzed samples are at or near digital full scale.`);
  if (lowBitrate) reasons.push(`The estimated/declared bitrate is ${Math.round(bitrate / 1000)} kbps, below the 96 kbps screening threshold.`);
  if (suspiciousTranscode) {
    reasons.push(lossyResult.evidence.upsampled
      ? 'The spectrum resembles an upsampled, bandwidth-limited source.'
      : `The spectrum has lossy-source indicators (estimated cutoff ${Math.round(lossyResult.cutoff)} Hz; ${lossyResult.source}).`);
  }
  if (lossyResult.evidence.sfb21) reasons.push('An MP3-like high-frequency scalefactor-band notch was detected.');
  if (!enoughDuration) reasons.push(`Only ${duration.toFixed(1)} seconds are available; this is too short for a confident library audit.`);

  let status;
  let summary;
  if (clipping || lowBitrate) {
    status = 'LOW QUALITY';
    summary = 'One or more measurable issues may affect perceived audio quality.';
  } else if (suspiciousTranscode) {
    status = 'SUSPICIOUS';
    summary = 'The spectrum may indicate a lossy source or an upsampled file; this is not proof of transcoding.';
  } else if (!enoughDuration || !samples.length) {
    status = 'UNKNOWN';
    summary = 'There is not enough audio evidence for a useful quality classification.';
  } else {
    status = 'PASS';
    summary = 'No strong clipping, low-bitrate, or spectral-transcode warning was detected.';
    if (isLossyCodec) reasons.push('The file format itself is lossy; PASS only means this scan found no additional strong warning signs.');
    else reasons.push('A clean scan does not prove that the file is an original lossless master.');
  }

  return {
    status,
    summary,
    format: codec || container,
    sampleRate: originalSampleRate,
    channels,
    duration: Number.isFinite(duration) ? duration : null,
    bitrate: bitrate ? Math.round(bitrate) : null,
    cutoff: Number.isFinite(lossyResult.cutoff) ? Math.round(lossyResult.cutoff) : null,
    confidence: Math.round(lossyResult.confidence * 100),
    clippedRatio,
    sourceGuess: lossyResult.source,
    evidence: {
      sfb21: lossyResult.evidence.sfb21,
      cutoffSharpness: Number(lossyResult.evidence.cutoffSharpness.toFixed(1)),
      spectralHolesPerSecond: Number(lossyResult.evidence.holes.toFixed(2)),
      upsampled: lossyResult.evidence.upsampled,
    },
    reasons,
  };
}
