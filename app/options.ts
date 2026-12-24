import type { ZoneName } from '../render/atmosphere.ts';

export interface Options {
  /** Shows the measurements and draws at exactly 1920 by 1080, whatever the window's size. */
  readonly perf: boolean;
  /** Instead of the game, runs the speed test: what each effect costs and each saving gains. */
  readonly compare: boolean;
  /** Lets tests and tools drive the game. */
  readonly test: boolean;
  readonly zone: ZoneName;
  /** Resolution scale, from 0.7 to 1. */
  readonly scale: number;
}

const ZONES: ReadonlySet<string> = new Set<ZoneName>(['plaza', 'jungle', 'cenote', 'pyramid']);

function isZone(name: string): name is ZoneName {
  return ZONES.has(name);
}

/** Reads the part of the address after the question mark. Anything it cannot read is ignored. */
export function readOptions(search: string): Options {
  const query = new URLSearchParams(search);
  const zone = query.get('zone') ?? '';
  const scale = Number(query.get('scale') ?? 1);
  return {
    perf: query.has('perf'),
    compare: query.get('perf') === 'compare',
    test: query.has('test'),
    zone: isZone(zone) ? zone : 'plaza',
    scale: Number.isFinite(scale) ? Math.min(1, Math.max(0.7, scale)) : 1,
  };
}
