import { describe, expect, it } from 'vitest';
import { ATMOSPHERES } from '../../render/atmosphere.ts';
import { CURRENT_SETTINGS } from '../../render/settings.ts';
import { casesFor, measuringOrder, zoneLight } from './cases.ts';

const plaza = casesFor(zoneLight(ATMOSPHERES.plaza));
const changed = (settings: object): string[] =>
  Object.entries(settings)
    .filter(([key, value]) => CURRENT_SETTINGS[key as keyof typeof CURRENT_SETTINGS] !== value)
    .map(([key]) => key);

describe('the cases of the speed test', () => {
  it('starts with the game as it is now', () => {
    expect(plaza[0]).toMatchObject({ group: 'now', settings: CURRENT_SETTINGS, scale: 1 });
  });

  it('changes exactly one thing at a time, apart from the savings together', () => {
    const single = plaza.slice(1).filter(({ name }) => !name.includes('ll savings'));
    for (const { name, settings, scale } of single) {
      expect(changed(settings).length + Number(scale !== 1), name).toBe(1);
    }
    expect(new Set(plaza.map(({ name }) => name)).size).toBe(plaza.length);
  });

  it('puts all savings but the depth pass together', () => {
    const singles = plaza
      .filter(({ group, name }) => group === 'saving' && !name.startsWith('All'))
      .flatMap(({ settings }) => changed(settings));
    const all = plaza.find(({ name }) => name.startsWith('All savings'));
    expect(new Set(changed(all?.settings ?? {}))).toEqual(new Set(singles));
    expect(all?.settings.drawOrder).toBe('near-first');
  });

  it('leaves out what a zone does not have', () => {
    const names = (zone: keyof typeof ATMOSPHERES): string =>
      casesFor(zoneLight(ATMOSPHERES[zone]))
        .map(({ name }) => name)
        .join();
    expect(names('plaza')).toMatch(/sun shadows.*No light pattern/);
    expect(names('cenote')).toMatch(/sun shadows/);
    expect(names('cenote')).not.toMatch(/No light pattern/);
    expect(names('pyramid')).not.toMatch(/shadow|No light pattern/i);
  });
});

describe('the order of measuring', () => {
  it('has the baseline at the start, in the middle and at the end', () => {
    expect(measuringOrder(4, true)).toEqual([0, 1, 2, 3, 0, 3, 2, 1, 0]);
    expect(measuringOrder(4, false)).toEqual([0, 1, 2, 3, 0]);
  });
});
