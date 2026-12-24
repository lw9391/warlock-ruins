import { describe, expect, it } from 'vitest';
import { COLUMNS, comparisonText, type Comparison, type ComparisonRow } from './compare-text.ts';

const row = (name: string, more: Partial<ComparisonRow> = {}): ComparisonRow => ({
  name,
  group: 'saving',
  gpu: 22.04,
  spread: [21.5, 23],
  difference: undefined,
  withinNoise: false,
  frame: 33.3,
  framesPerSecond: 30.03,
  work: 6.2,
  resting: false,
  ...more,
});

const comparison = (more: Partial<Comparison> = {}): Comparison => ({
  rows: [
    row('As it is now'),
    row('Faster', { gpu: 18, difference: -4.04, resting: true }),
    row('Slower', { difference: 1.25 }),
    row('Same', { difference: -0.1, withinNoise: true }),
  ],
  basis: 'gpu',
  baselines: [22, 22.4, 22.1],
  drift: 0.4,
  muchDrift: false,
  noise: 0.3,
  refresh: 16.7,
  gpuName: 'Test card',
  browser: 'Edge 143',
  zone: 'plaza',
  width: 1920,
  height: 1080,
  seconds: 131.4,
  repeats: 0,
  short: false,
  ...more,
});

describe('the table as text', () => {
  it('has every number, and never shows noise as a difference', () => {
    const lines = comparisonText(comparison()).split('\n');
    expect(lines).toContain('Graphics card: Test card');
    expect(lines).toContain('As it is now: 22.0, then 22.4, then 22.1 ms');
    expect(lines.slice(-5)).toEqual([
      COLUMNS.join(' | '),
      'As it is now | 22.0 ms | 21.5 to 23.0 |  | 33.3 ms | 30.0 | 6.2 ms',
      'Faster | 18.0 ms * | 21.5 to 23.0 | −4.0 ms | 33.3 ms | 30.0 | 6.2 ms',
      'Slower | 22.0 ms | 21.5 to 23.0 | +1.3 ms | 33.3 ms | 30.0 | 6.2 ms',
      'Same | 22.0 ms | 21.5 to 23.0 | within noise | 33.3 ms | 30.0 | 6.2 ms',
    ]);
  });

  it('says what the numbers cannot show', () => {
    const plain = comparison({ rows: [row('As it is now')] });
    expect(comparisonText(plain)).not.toMatch(/refresh|changed a lot|rest/);
    expect(comparisonText(comparison())).toMatch(/time to rest/);
    expect(comparisonText({ ...plain, muchDrift: true })).toMatch(/changed a lot/);
    expect(
      comparisonText({
        ...plain,
        basis: 'frame',
        rows: [row('As it is now', { gpu: undefined, spread: undefined })],
      }),
    ).toMatch(/one refresh of the screen, 16\.7 ms[\s\S]*As it is now \| no timer/);
  });
});
