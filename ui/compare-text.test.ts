import { describe, expect, it } from 'vitest';
import { COLUMNS, comparisonText, type Comparison, type ComparisonRow } from './compare-text.ts';

const row = (name: string, more: Partial<ComparisonRow> = {}): ComparisonRow => ({
  name,
  group: 'saving',
  gpu: 22.04,
  spread: [21.5, 23],
  changesLook: false,
  difference: undefined,
  limit: 0.52,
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
    row('Slower', { difference: 1.25, changesLook: true }),
    row('Same', { difference: -0.5 }),
    row('Silent', { gpu: undefined, spread: undefined }),
  ],
  basis: 'gpu',
  baselines: [22, 22.4, 22.1],
  hasTimer: true,
  muchDrift: false,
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
    expect(lines).toContain('As it is now: 22.0 ms at first, 22.1 ms at last');
    expect(lines).toContain('All 3 times: 22.0 to 22.4 ms');
    expect(lines.slice(-6)).toEqual([
      COLUMNS.join(' | '),
      'As it is now | 22.0 ms | 21.5 to 23.0 |  | 33.3 ms | 30.0 | 6.2 ms',
      'Faster | 18.0 ms * | 21.5 to 23.0 | −4.0 ± 0.5 ms | 33.3 ms | 30.0 | 6.2 ms',
      'Slower † | 22.0 ms | 21.5 to 23.0 | +1.3 ± 0.5 ms | 33.3 ms | 30.0 | 6.2 ms',
      'Same | 22.0 ms | 21.5 to 23.0 | noise ± 0.5 ms | 33.3 ms | 30.0 | 6.2 ms',
      'Silent | not measured |  |  | 33.3 ms | 30.0 | 6.2 ms',
    ]);
  });

  it('says what the numbers cannot show', () => {
    const now = row('As it is now');
    const plain = comparison({ rows: [now] });
    expect(comparisonText(plain)).toMatch(/± is how far off/);
    expect(comparisonText(plain)).not.toMatch(/refresh|changed a lot|rest|look/);
    expect(comparisonText(comparison())).toMatch(/† Looks slightly different/);
    expect(comparisonText({ ...plain, muchDrift: true })).toMatch(/changed a lot/);
  });

  it('says in which direction rest bends the numbers', () => {
    const now = row('As it is now');
    const rested = row('As it is now', { resting: true });
    const other = row('Other', { resting: true });
    expect(comparisonText(comparison({ rows: [now, other] }))).toMatch(/gain can be larger/);
    expect(comparisonText(comparison({ rows: [rested, now] }))).toMatch(/gains can be smaller/);
    const both = comparisonText(comparison({ rows: [rested, other] }));
    expect(both).toMatch(/gains can be smaller/);
    expect(both).not.toMatch(/gain can be larger/);
  });

  it('gives the true reason for frame times', () => {
    const missing = comparisonText(comparison({ basis: 'frame', hasTimer: false }));
    expect(missing).toMatch(
      /gives no graphics card times[\s\S]*one refresh of the screen, 16\.7 ms/,
    );
    expect(missing).toMatch(/Use Chrome or Edge/);
    const silent = comparisonText(comparison({ basis: 'frame', hasTimer: true }));
    expect(silent).toMatch(/did not answer/);
    expect(silent).not.toMatch(/Use Chrome/);
  });
});
