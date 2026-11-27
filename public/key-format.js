const MAJOR_CAMELOT = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const MINOR_CAMELOT = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

const PITCH_CLASSES = {
  C: 0,
  'B#': 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  'E#': 5,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

export function toCamelotKey(value) {
  if (value === undefined || value === null) return '';

  const normalized = String(value).trim();
  if (!normalized) return '';

  const camelotMatch = normalized.match(/^(1[0-2]|[1-9])\s*([AB])$/i);
  if (camelotMatch) return `${camelotMatch[1]}${camelotMatch[2].toUpperCase()}`;

  const keyText = normalized
    .replace(/[♭]/g, 'b')
    .replace(/[♯]/g, '#')
    .replace(/\s*[-–—]\s*/g, ' ')
    .trim();
  const keyMatch = keyText.match(/^([A-Ga-g])\s*([#b]?)\s*(major|maj\.?|minor|min\.?|m)?$/i);
  if (!keyMatch || !keyMatch[3]) return normalized;

  const note = `${keyMatch[1].toUpperCase()}${keyMatch[2]}`;
  const pitchClass = PITCH_CLASSES[note];
  if (pitchClass === undefined) return normalized;

  const mode = keyMatch[3].toLowerCase();
  const isMinor = mode === 'minor' || mode === 'min' || mode === 'min.' || mode === 'm';
  return (isMinor ? MINOR_CAMELOT : MAJOR_CAMELOT)[pitchClass];
}
