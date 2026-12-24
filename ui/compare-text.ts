/** One line of the speed test, in milliseconds. */
export interface ComparisonRow {
  readonly name: string;
  /** Rows of one group stand together. */
  readonly group: string;
  readonly gpu: number | undefined;
  readonly spread: readonly [low: number, high: number] | undefined;
  /** A saving that someone who looks closely can see. */
  readonly changesLook: boolean;
  /** Against the first row. Negative is faster. */
  readonly difference: number | undefined;
  /** How far off the difference may be by chance. */
  readonly limit: number;
  readonly frame: number;
  readonly framesPerSecond: number;
  readonly work: number;
  readonly resting: boolean;
}

export interface Comparison {
  readonly rows: readonly ComparisonRow[];
  readonly basis: 'gpu' | 'frame';
  /** Whether the browser says that it can measure the graphics card. */
  readonly hasTimer: boolean;
  readonly baselines: readonly number[];
  readonly muchDrift: boolean;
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
  'JavaScript',
] as const;

const isNoise = ({ difference, limit }: ComparisonRow): boolean =>
  difference !== undefined && Math.abs(difference) <= limit;

function differenceText(row: ComparisonRow): string {
  const { difference, limit } = row;
  if (difference === undefined) return '';
  const range = `± ${oneDigit.format(limit)}`;
  if (isNoise(row)) return `noise ${range} ms`;
  return `${difference > 0 ? '+' : '−'}${oneDigit.format(Math.abs(difference))} ${range} ms`;
}

export interface Cell {
  readonly text: string;
  /** Says nothing, so it should not catch the eye. */
  readonly faint: boolean;
}

/** A row, one cell for each of `COLUMNS`. */
export function cells(row: ComparisonRow): readonly Cell[] {
  const { name, changesLook, gpu, spread, resting, frame, framesPerSecond, work } = row;
  const plain = (text: string): Cell => ({ text, faint: false });
  return [
    plain(`${name}${changesLook ? ' †' : ''}`),
    gpu === undefined
      ? { text: 'not measured', faint: true }
      : plain(`${ms(gpu)}${resting ? ' *' : ''}`),
    plain(spread ? spread.map((value) => oneDigit.format(value)).join(' to ') : ''),
    { text: differenceText(row), faint: isNoise(row) },
    plain(ms(frame)),
    plain(oneDigit.format(framesPerSecond)),
    plain(ms(work)),
  ];
}

/** What was measured, and on what. */
export function facts(comparison: Comparison): readonly (readonly [name: string, value: string])[] {
  const { basis, baselines, gpuName, browser, zone, width, height } = comparison;
  const { seconds, repeats } = comparison;
  const [low, high] = [Math.min(...baselines), Math.max(...baselines)];
  return [
    ['Graphics card', gpuName],
    ['Browser', browser],
    ['Zone light', zone],
    ['Full picture', `${width} × ${height}`],
    [
      basis === 'gpu' ? 'As it is now' : 'As it is now (frame time)',
      `${ms(baselines[0] ?? 0)} at first, ${ms(baselines.at(-1) ?? 0)} at last`,
    ],
    [`All ${baselines.length} times`, `${oneDigit.format(low)} to ${ms(high)}`],
    ['Test took', `${Math.round(seconds)} s, ${repeats} started again`],
  ];
}

function restNote(rows: readonly ComparisonRow[]): string | undefined {
  const [now, ...others] = rows.map(({ resting }) => resting);
  const start = '* The graphics card had time to rest and may have run slower to save power.';
  if (now)
    return `${start} That includes the game as it is now, so gains can be smaller than shown, above all in rows without a star.`;
  return others.includes(true) ? `${start} The real gain can be larger.` : undefined;
}

/** What the reader has to know to trust the numbers, or not to. */
export function notes(comparison: Comparison): readonly string[] {
  const { basis, hasTimer, refresh, muchDrift, rows, short } = comparison;
  const frameTimes =
    'so the differences are of frame times. They cannot show anything smaller than one refresh of ' +
    `the screen, ${ms(refresh)} here.`;
  return [
    short && 'Short run for automatic tests. The numbers mean nothing.',
    basis === 'frame' &&
      (hasTimer
        ? `This browser has a timer for the graphics card, but it did not answer, ${frameTimes} ` +
          'Start the browser again and repeat the test.'
        : `This browser gives no graphics card times, ${frameTimes} ` +
          'Use Chrome or Edge for real numbers.'),
    muchDrift &&
      'The speed changed a lot during the test. Plug the laptop in, close other programs, let it ' +
        'cool down and run the test again.',
    '± is how far off a difference may be by chance. Noise: smaller than that. Against now is ' +
      'corrected for the changing speed of the chip, the other columns are not.',
    restNote(rows),
    rows.some(({ changesLook }) => changesLook) &&
      '† Looks slightly different when you look closely.',
    'JavaScript is only the page’s own work. The browser and the driver add more for every draw ' +
      'call, most of all in “Depth drawn first”.',
  ].filter((note) => typeof note === 'string');
}

/** The whole table as text, for a message. */
export function comparisonText(comparison: Comparison): string {
  return [
    ...facts(comparison).map(([name, value]) => `${name}: ${value}`),
    ...notes(comparison),
    '',
    COLUMNS.join(' | '),
    ...comparison.rows.map((row) =>
      cells(row)
        .map(({ text }) => text)
        .join(' | '),
    ),
  ].join('\n');
}
