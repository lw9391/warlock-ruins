import type { ATMOSPHERES } from '../../render/atmosphere.ts';
import { CURRENT_SETTINGS, type RenderSettings } from '../../render/settings.ts';

export type CaseGroup = 'now' | 'off' | 'saving' | 'scale';

export interface CompareCase {
  readonly name: string;
  readonly group: CaseGroup;
  readonly settings: RenderSettings;
  /** Resolution scale. */
  readonly scale: number;
  /** A saving that someone who looks closely can see. */
  readonly changesLook: boolean;
  /** So little work that the chip may slow down to rest, and need a moment to wake up after it. */
  readonly light: boolean;
}

/** What a zone has, since a case that changes nothing there would only waste time. */
export interface ZoneLight {
  readonly sun: boolean;
  readonly pattern: boolean;
}

export function zoneLight(zone: (typeof ATMOSPHERES)[keyof typeof ATMOSPHERES]): ZoneLight {
  return { sun: zone.sun !== null, pattern: zone.pattern !== null };
}

type Changes = Partial<RenderSettings>;

interface Row {
  readonly name: string;
  readonly changes: Changes;
  readonly changesLook?: boolean;
  readonly light?: boolean;
  /** Left out where this says no. */
  readonly when?: (light: ZoneLight) => boolean;
}

const inSun = ({ sun }: ZoneLight): boolean => sun;

const OFF: readonly Row[] = [
  { name: 'Without sun shadows', changes: { sunShadows: false }, when: inSun },
  { name: 'Without bloom', changes: { bloom: false } },
  { name: 'Without point lights', changes: { pointLights: false } },
  { name: 'Without stone grain', changes: { grain: false } },
  { name: 'Without the finish pass', changes: { finish: false } },
  { name: 'Without the world: after-effects only', changes: { world: false }, light: true },
];

const SAVINGS: readonly Row[] = [
  { name: 'Near things drawn first', changes: { drawOrder: 'near-first' } },
  { name: 'Grain: 1 sample instead of 3', changes: { grainSamples: 1 } },
  { name: 'Grain: 1 colour channel instead of 4', changes: { grainChannels: 1 } },
  {
    name: 'No light pattern, as this zone has none',
    changes: { unusedLightPattern: false },
    // Without a sun nothing asks for the pattern.
    when: ({ sun, pattern }) => sun && !pattern,
  },
  {
    name: 'Shadows: 1 sample instead of 5',
    changes: { shadowSamples: 1 },
    changesLook: true,
    when: inSun,
  },
  {
    name: 'Shadow map: only depths, no colours',
    changes: { shadowMapColour: false },
    when: inSun,
  },
  { name: 'Bloom from a quarter of the size', changes: { bloomDivisor: 4 }, changesLook: true },
  {
    name: 'Bloom, tones and finish in one pass',
    changes: { singleLastPass: true },
    changesLook: true,
  },
  { name: 'After-effects without depth buffers', changes: { spareDepth: false } },
  { name: 'Colours in 4 bytes instead of 8', changes: { colourBytes: 4 } },
];

/**
 * Takes nearly twice the draw calls of the scene, more than its budget, so it is tried on its own
 * and does not belong to the savings measured together.
 */
const DEPTH_FIRST: Row = { name: 'Depth drawn first', changes: { drawOrder: 'depth-first' } };

const LOWER_SCALES = [0.85, 0.7];
const SCALE_WITH_SAVINGS = 0.85;

/** Everything to measure in a zone. The first is the game as it is now. */
export function casesFor(light: ZoneLight): readonly [CompareCase, ...CompareCase[]] {
  const make = (row: Row, group: CaseGroup, scale = 1): CompareCase => ({
    name: row.name,
    group,
    settings: { ...CURRENT_SETTINGS, ...row.changes },
    scale,
    changesLook: row.changesLook ?? false,
    light: row.light ?? false,
  });
  const fitting = (rows: readonly Row[]): readonly Row[] =>
    rows.filter(({ when }) => when?.(light) ?? true);

  const savings = fitting(SAVINGS);
  const all: Row = {
    name: 'All savings but depth first',
    changes: Object.assign({}, ...savings.map(({ changes }) => changes)) as Changes,
    changesLook: true,
    light: true,
  };
  return [
    make({ name: 'As it is now', changes: {} }, 'now'),
    ...fitting(OFF).map((row) => make(row, 'off')),
    ...[...savings, DEPTH_FIRST, all].map((row) => make(row, 'saving')),
    ...LOWER_SCALES.map((scale) =>
      make({ name: `Picture at ${scale} of the size`, changes: {}, light: true }, 'scale', scale),
    ),
    make(
      { ...all, name: `Picture at ${SCALE_WITH_SAVINGS}, all savings but depth first` },
      'scale',
      SCALE_WITH_SAVINGS,
    ),
  ];
}

/** How the cases are lined up. */
export interface Order {
  /** The most cases from one baseline to the next. */
  readonly atMost: number;
  /** Measures every case a second time, on the way back. */
  readonly twice: boolean;
}

/**
 * The order of measuring, as positions in the list of cases. Case 0, the game as it is now, comes
 * at the start, at the end and between every few others. Light cases never stand next to it, or a
 * chip that has rested would spoil the measurement that all others are compared with. The way back
 * is the same order backwards, so a chip that slowly gets hotter treats all cases alike.
 */
export function measuringOrder(
  cases: readonly { readonly light: boolean }[],
  { atMost, twice }: Order,
): readonly number[] {
  const others = cases.map((_, i) => i).slice(1);
  const count = Math.max(1, Math.ceil(others.length / atMost));
  // The first and last place of every block go to cases with enough work.
  const outer = others.filter((i) => !cases[i]?.light).slice(0, 2 * count);
  const inner = others.filter((i) => !outer.includes(i)).sort(lightFirst);
  const there = Array.from({ length: count }, (_, block) => [
    ...outer.slice(2 * block, 2 * block + 1),
    // Dealt out like cards, so that blocks are equally long and light cases are kept apart.
    ...inner.filter((_, i) => i % count === block),
    ...outer.slice(2 * block + 1, 2 * block + 2),
    0,
  ]).flat();
  const once = [0, ...there];
  return twice ? [...once, ...once.toReversed().slice(1)] : once;

  function lightFirst(a: number, b: number): number {
    return Number(cases[b]?.light) - Number(cases[a]?.light);
  }
}
