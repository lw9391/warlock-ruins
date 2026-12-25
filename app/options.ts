import type { ZoneName } from '../render/atmosphere.ts';
import type { HeroName } from '../render/heroes/load.ts';
import type { SceneName } from '../render/view.ts';

export interface Options {
  /** Shows the measurements and draws at exactly 1920 by 1080, whatever the window's size. */
  readonly perf: boolean;
  /** Instead of the game, runs the speed test: what each effect costs and each saving gains. */
  readonly compare: boolean;
  /** Lets tests and tools drive the game. */
  readonly test: boolean;
  /**
   * Waits for a click, holds the mouse and pauses without it. Not for the stress scene, which is
   * only measured, nor for tests, unless they ask for it with `?test=start`.
   */
  readonly front: boolean;
  /**
   * What is shown. The room is the game; the stress scene is for measuring. Without `?scene=`, the
   * options that belong to measuring and comparing open the stress scene.
   */
  readonly scene: SceneName;
  readonly zone: ZoneName;
  /** Resolution scale, from 0.7 to 1. */
  readonly scale: number;
  /** One of the bodies being compared, or undefined for the present warlock. */
  readonly hero: HeroName | undefined;
}

const ZONES: ReadonlySet<string> = new Set<ZoneName>(['plaza', 'jungle', 'cenote', 'pyramid']);

function isZone(name: string): name is ZoneName {
  return ZONES.has(name);
}

const SCENES: readonly SceneName[] = ['room', 'stress'];
const MEASURING = ['perf', 'zone', 'hero'];

const HEROES: readonly HeroName[] = ['own', 'makehuman', 'quaternius'];

/** Reads the part of the address after the question mark. Anything it cannot read is ignored. */
export function readOptions(search: string): Options {
  const query = new URLSearchParams(search);
  const zone = query.get('zone') ?? '';
  const scale = Number(query.get('scale') ?? 1);
  const scene =
    SCENES.find((name) => name === query.get('scene')) ??
    (MEASURING.some((name) => query.has(name)) ? 'stress' : 'room');
  return {
    perf: query.has('perf'),
    compare: query.get('perf') === 'compare',
    test: query.has('test'),
    front: scene === 'room' && (!query.has('test') || query.get('test') === 'start'),
    scene,
    zone: isZone(zone) ? zone : 'plaza',
    scale: Number.isFinite(scale) ? Math.min(1, Math.max(0.7, scale)) : 1,
    hero: HEROES.find((name) => name === query.get('hero')),
  };
}
