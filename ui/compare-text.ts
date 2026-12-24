/** One line of the speed test, in milliseconds. */
export interface ComparisonRow {
  readonly name: string;
  /** Rows of one group stand together. */
  readonly group: string;
  readonly gpu: number | undefined;
  readonly spread: readonly [low: number, high: number] | undefined;
  /** Against the first row. Negative is faster. */
  readonly difference: number | undefined;
  readonly withinNoise: boolean;
  readonly frame: number;
  readonly framesPerSecond: number;
  readonly work: number;
  readonly resting: boolean;
}

export interface Comparison {
  readonly rows: readonly ComparisonRow[];
  readonly basis: 'gpu' | 'frame';
  readonly baselines: readonly number[];
  readonly drift: number;
  readonly muchDrift: boolean;
  readonly noise: number;
  readonly refresh: number;
  readonly gpuName: string;
  readonly browser: string;
  readonly zone: string;
  readonly width: number;
  readonly height: number;
  readonly seconds: number;
  readonly repeats: number;
  readonly short: boolean;
}

const oneDigit = new Intl.NumberFormat('en', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const ms = (value: number): string => `${oneDigit.format(value)} ms`;

export const COLUMNS = [
  'What is different',
  'Graphics card',
  '10% to 90%',
  'Against now',
  'Frame time',
  'Frames per s',
  'Processor',
] as const;

const NOT_AVAILABLE = 'no timer';

function difference({ difference: value, withinNoise }: ComparisonRow): string {
  if (value === undefined) return '';
  if (withinNoise) return 'within noise';
  return `${value > 0 ? '+' : '−'}${ms(Math.abs(value))}`;
}

/** The text of a row, one for each of `COLUMNS`. */
export function cells(row: ComparisonRow): readonly string[] {
  const { name, gpu, spread, resting, frame, framesPerSecond, work } = row;
  return [
    name,
    gpu === undefined ? NOT_AVAILABLE : `${ms(gpu)}${resting ? ' *' : ''}`,
    spread ? spread.map((value) => oneDigit.format(value)).join(' to ') : '',
    difference(row),
    ms(frame),
    oneDigit.format(framesPerSecond),
    ms(work),
  ];
}

/** What was measured, and on what. */
export function facts(comparison: Comparison): readonly (readonly [name: string, value: string])[] {
  const { basis, baselines, drift, noise, gpuName, browser, zone, width, height } = comparison;
  const { seconds, repeats } = comparison;
  return [
    ['Graphics card', gpuName],
    ['Browser', browser],
    ['Zone light', zone],
    ['Full picture', `${width} × ${height}`],
    [
      basis === 'gpu' ? 'As it is now' : 'As it is now (frame time)',
      `${baselines.map((value) => oneDigit.format(value)).join(', then ')} ms`,
    ],
    ['Drift', ms(drift)],
    ['Noise', `up to ${ms(noise)}`],
    ['Test took', `${Math.round(seconds)} s, ${repeats} started again`],
  ];
}

/** What the reader has to know to trust the numbers, or not to. */
export function notes(comparison: Comparison): readonly string[] {
  const { basis, refresh, muchDrift, rows, short } = comparison;
  return [
    ...(short ? ['Short run for automatic tests. The numbers mean nothing.'] : []),
    ...(basis === 'frame'
      ? [
          'This browser gives no graphics card times, so the differences are of frame times. They ' +
            `cannot show anything smaller than one refresh of the screen, ${ms(refresh)} here. ` +
            'Use Chrome or Edge for real numbers.',
        ]
      : []),
    ...(muchDrift
      ? [
          'The speed of the graphics card changed a lot during the test. Plug the laptop in, close ' +
            'other programs, let it cool down and run the test again.',
        ]
      : []),
    ...(rows.some(({ resting }) => resting)
      ? [
          '* The graphics card had time to rest here and may have run slower to save power. The ' +
            'real gain can be larger.',
        ]
      : []),
  ];
}

/** The whole table as text, for a message. */
export function comparisonText(comparison: Comparison): string {
  return [
    ...facts(comparison).map(([name, value]) => `${name}: ${value}`),
    ...notes(comparison),
    '',
    COLUMNS.join(' | '),
    ...comparison.rows.map((row) => cells(row).join(' | ')),
  ].join('\n');
}
