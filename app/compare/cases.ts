import type { ATMOSPHERES } from '../../render/atmosphere.ts';
import { CURRENT_SETTINGS, FORMER_SETTINGS, type RenderSettings } from '../../render/settings.ts';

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
}

export function zoneLight(zone: (typeof ATMOSPHERES)[keyof typeof ATMOSPHERES]): ZoneLight {
  return { sun: zone.sun !== null };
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

/** All that task 0.8 changed, in one row, so that its worth can be measured again. */
const FORMER: Row = {
  name: 'As it was before the savings',
  changes: FORMER_SETTINGS,
  changesLook: true,
};

/** Ways to save that the game does not use. */
const SAVINGS: readonly Row[] = [
  {
    name: 'Shadow map: only depths, no colours',
    changes: { shadowMapColour: false },
    when: inSun,
  },
  // Takes nearly twice the draw calls of the scene, more than its budget.
  { name: 'Depth drawn first', changes: { drawOrder: 'depth-first' } },
];

const LOWER_SCALES = [0.85, 0.7];

/** Everything to measure in a zone. The first is the game as it is now. */
export function casesFor(light: ZoneLight): readonly [CompareCase, ...CompareCase[]] {
  const fitting = (rows: readonly Row[]): readonly Row[] =>
    rows.filter(({ when }) => when?.(light) ?? true);
  return [
    make({ name: 'As it is now', changes: {} }, 'now'),
    ...fitting(OFF).map((row) => make(row, 'off')),
    ...[...fitting(SAVINGS), FORMER].map((row) => make(row, 'saving')),
    ...LOWER_SCALES.map((scale) =>
      make({ name: `Picture at ${scale} of the size`, changes: {}, light: true }, 'scale', scale),
    ),
  ];
}

/** The game with one saving taken back, for the tests: measured alone, most are lost in noise. */
export const TAKEN_BACK: readonly CompareCase[] = (
  Object.keys(FORMER_SETTINGS) as (keyof RenderSettings)[]
)
  .filter((key) => FORMER_SETTINGS[key] !== CURRENT_SETTINGS[key])
  .map((key) =>
    make({ name: `Former ${key}`, changes: { [key]: FORMER_SETTINGS[key] } }, 'saving'),
  );

function make(row: Row, group: CaseGroup, scale = 1): CompareCase {
  return {
    name: row.name,
    group,
    settings: { ...CURRENT_SETTINGS, ...row.changes },
    scale,
    changesLook: row.changesLook ?? false,
    light: row.light ?? false,
  };
}

/** How the cases are lined up. */
export interface Order {
  /** The most cases from one baseline to the next. */
  readonly atMost: number;
  /** How often every case is measured: there, back, and there again. */
  readonly passes: number;
}

/**
 * The order of measuring, as positions in the list of cases. Case 0, the game as it is now, comes
 * at the start, at the end and between every few others. Light cases never stand next to it, or a
 * chip that has rested would spoil the measurement that all others are compared with. The way back
 * is the same order backwards, so a chip that slowly gets hotter treats all cases alike.
 */
export function measuringOrder(
  cases: readonly { readonly light: boolean }[],
  { atMost, passes }: Order,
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
  return Array.from({ length: passes }, (_, pass) =>
    pass === 0 ? once : (pass % 2 === 0 ? once : once.toReversed()).slice(1),
  ).flat();

  function lightFirst(a: number, b: number): number {
    return Number(cases[b]?.light) - Number(cases[a]?.light);
  }
}
