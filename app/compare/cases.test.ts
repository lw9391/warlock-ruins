import { describe, expect, it } from 'vitest';
import { ATMOSPHERES } from '../../render/atmosphere.ts';
import { CURRENT_SETTINGS, FORMER_SETTINGS, type RenderSettings } from '../../render/settings.ts';
import { casesFor, measuringOrder, TAKEN_BACK, zoneLight } from './cases.ts';
import { FULL, SHORT } from './plan.ts';

const plaza = casesFor(zoneLight(ATMOSPHERES.plaza));
const changed = (settings: RenderSettings) =>
  (Object.keys(settings) as (keyof RenderSettings)[]).filter(
    (key) => CURRENT_SETTINGS[key] !== settings[key],
  );

describe('the cases of the speed test', () => {
  it('starts with the game as it is now', () => {
    expect(plaza[0]).toMatchObject({ group: 'now', settings: CURRENT_SETTINGS, scale: 1 });
  });

  it('changes what the name says, and nothing else', () => {
    const changes = plaza.map(({ name, settings, scale }) => [
      name,
      Object.fromEntries(changed(settings).map((key) => [key, settings[key]])),
      scale,
    ]);
    const former = Object.fromEntries(
      changed(FORMER_SETTINGS).map((key) => [key, FORMER_SETTINGS[key]]),
    );
    expect(changes).toEqual([
      ['As it is now', {}, 1],
      ['Without sun shadows', { sunShadows: false }, 1],
      ['Without bloom', { bloom: false }, 1],
      ['Without point lights', { pointLights: false }, 1],
      ['Without stone grain', { grain: false }, 1],
      ['Without the finish pass', { finish: false }, 1],
      ['Without the world: after-effects only', { world: false }, 1],
      ['Shadow map: only depths, no colours', { shadowMapColour: false }, 1],
      ['Depth drawn first', { drawOrder: 'depth-first' }, 1],
      ['As it was before the savings', former, 1],
      ['Picture at 0.85 of the size', {}, 0.85],
      ['Picture at 0.7 of the size', {}, 0.7],
    ]);
  });

  it('can take back every saving by itself', () => {
    expect(TAKEN_BACK.map(({ settings }) => changed(settings))).toEqual(
      changed(FORMER_SETTINGS).map((key) => [key]),
    );
    expect(TAKEN_BACK).not.toHaveLength(0);
  });

  it('leaves out what a zone does not have', () => {
    const names = (zone: keyof typeof ATMOSPHERES): string =>
      casesFor(zoneLight(ATMOSPHERES[zone]))
        .map(({ name }) => name)
        .join();
    expect(names('plaza')).toMatch(/sun shadows.*Shadow map/);
    expect(names('cenote')).toMatch(/sun shadows/);
    expect(names('pyramid')).not.toMatch(/shadow/i);
  });
});

describe('the order of measuring', () => {
  it('goes there and back, with the baseline between every few cases', () => {
    const order = measuringOrder(
      Array.from({ length: 6 }, () => ({ light: false })),
      { atMost: 3, passes: 2 },
    );
    expect(order).toEqual([0, 1, 5, 2, 0, 3, 4, 0, 4, 3, 0, 2, 5, 1, 0]);
  });

  it.each(Object.keys(ATMOSPHERES) as (keyof typeof ATMOSPHERES)[])(
    'measures every case of the %s equally often and keeps light cases away from the baseline',
    (zone) => {
      const cases = casesFor(zoneLight(ATMOSPHERES[zone]));
      const order = measuringOrder(cases, FULL.order);
      for (const i of cases.keys()) {
        if (i > 0) expect(order.filter((index) => index === i)).toHaveLength(FULL.order.passes);
      }
      const blocks = order.join().split(/(?:^|,)0(?:,|$)/);
      for (const block of blocks.filter((text) => text !== '')) {
        const inside = block.split(',').map(Number);
        expect(inside.length).toBeLessThanOrEqual(FULL.order.atMost);
        expect(cases[inside[0] ?? 0]?.light).toBe(false);
        expect(cases[inside.at(-1) ?? 0]?.light).toBe(false);
      }
      // Without the time to prepare a case, which depends on the computer.
      const { settleMilliseconds, measureMilliseconds } = FULL.timing;
      const seconds = (order.length * (settleMilliseconds + measureMilliseconds)) / 1000;
      expect(seconds).toBeLessThan(130);
      // The chip needs this long to find its pace after a change.
      expect(settleMilliseconds).toBeGreaterThanOrEqual(500);
    },
  );

  it('measures once between two baselines for a short run', () => {
    expect(measuringOrder(plaza, SHORT.order).toSorted((a, b) => a - b)).toEqual([
      0,
      ...plaza.keys(),
    ]);
  });
});
