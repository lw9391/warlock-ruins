import type { ATMOSPHERES } from '../../render/atmosphere.ts';
import { CURRENT_SETTINGS, type RenderSettings } from '../../render/settings.ts';

export type CaseGroup = 'now' | 'off' | 'saving' | 'scale';

export interface CompareCase {
  readonly name: string;
  readonly group: CaseGroup;
  readonly settings: RenderSettings;
  /** Resolution scale. */
  readonly scale: number;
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
type Row = readonly [name: string, changes: Changes, when?: (light: ZoneLight) => boolean];

const inSun = ({ sun }: ZoneLight): boolean => sun;

const OFF: readonly Row[] = [
  ['Without sun shadows', { sunShadows: false }, inSun],
  ['Without bloom', { bloom: false }],
  ['Without point lights', { pointLights: false }],
  ['Without stone grain', { grain: false }],
  ['Without the finish pass', { finish: false }],
  ['Without the world: after-effects only', { world: false }],
];

const SAVINGS: readonly Row[] = [
  ['Near things drawn first', { drawOrder: 'near-first' }],
  ['Grain: 1 sample instead of 3', { grainSamples: 1 }],
  ['Grain: 1 colour channel instead of 4', { grainChannels: 1 }],
  [
    'No light pattern, as this zone has none',
    { unusedLightPattern: false },
    // Without a sun nothing asks for the pattern.
    ({ sun, pattern }) => sun && !pattern,
  ],
  ['Shadows: 1 sample instead of 5', { shadowSamples: 1 }, inSun],
  ['Shadow map: only depths, no colours', { shadowMapColour: false }, inSun],
  ['Bloom from a quarter of the size', { bloomDivisor: 4 }],
  ['Bloom, tones and finish in one pass', { singleLastPass: true }],
  ['After-effects without depth buffers', { spareDepth: false }],
  ['Colours in 4 bytes instead of 8', { colourBytes: 4 }],
];

/**
 * Takes nearly twice the draw calls of the scene, more than its budget, so it is tried on its own
 * and does not belong to the savings measured together.
 */
const DEPTH_FIRST: Row = ['Depth drawn first', { drawOrder: 'depth-first' }];

const LOWER_SCALES = [0.85, 0.7];
const SCALE_WITH_SAVINGS = 0.85;

/** Everything to measure in a zone. The first is the game as it is now. */
export function casesFor(light: ZoneLight): readonly [CompareCase, ...CompareCase[]] {
  const make = (name: string, group: CaseGroup, changes: Changes = {}, scale = 1): CompareCase => ({
    name,
    group,
    settings: { ...CURRENT_SETTINGS, ...changes },
    scale,
  });
  const fitting = (rows: readonly Row[]): readonly Row[] =>
    rows.filter(([, , when]) => when?.(light) ?? true);

  const savings = fitting(SAVINGS);
  const all: Changes = Object.assign({}, ...savings.map(([, changes]) => changes)) as Changes;
  return [
    make('As it is now', 'now'),
    ...fitting(OFF).map(([name, changes]) => make(name, 'off', changes)),
    ...[...savings, DEPTH_FIRST].map(([name, changes]) => make(name, 'saving', changes)),
    make('All savings but depth first', 'saving', all),
    ...LOWER_SCALES.map((scale) => make(`Picture at ${scale} of the size`, 'scale', {}, scale)),
    make(
      `Picture at ${SCALE_WITH_SAVINGS}, all savings but depth first`,
      'scale',
      all,
      SCALE_WITH_SAVINGS,
    ),
  ];
}

/**
 * The order of measuring, as positions in the list of cases: the game as it is now, every other
 * case, now again, every other case backwards, and now once more. So each case is measured twice,
 * at the same distance from the middle, and a chip that slowly gets hotter treats all alike. Without
 * `twice` it ends in the middle.
 */
export function measuringOrder(count: number, twice: boolean): readonly number[] {
  const others = Array.from({ length: count - 1 }, (_, i) => i + 1);
  const once = [0, ...others, 0];
  return twice ? [...once, ...others.toReversed(), 0] : once;
}
