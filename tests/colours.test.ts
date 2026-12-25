import { readdir, readFile } from 'node:fs/promises';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHT_OF } from '../render/effects/signs.ts';
import { PALETTE } from '../render/palette.ts';

/** The files of the game's own pictures that mention a colour of the palette. */
async function usersOf(name: keyof typeof PALETTE): Promise<string[]> {
  const files = await readdir('render', { recursive: true });
  const found = await Promise.all(
    files
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .map(async (file) => ({ file, text: await readFile(`render/${file}`, 'utf8') })),
  );
  return found
    .filter(
      ({ file, text }) =>
        text.includes(`PALETTE.${name}`) ||
        // Also as a number that somebody copied.
        (file !== 'palette.ts' && text.toUpperCase().includes(PALETTE[name].slice(1))),
    )
    .map(({ file }) => file)
    .sort();
}

describe('colours that mean something', () => {
  it('uses red only for what is about to hurt', async () => {
    expect(await usersOf('danger')).toEqual([
      'characters/beast/beast.ts',
      'characters/guardian/guardian.ts',
      'characters/sentinel/sentinel.ts',
      'characters/wraith/wraith.ts',
      'effects/lanes.ts',
      'room/traps.ts',
    ]);
  });

  it('uses jade only for shrines', async () => {
    expect(await usersOf('jade')).toEqual(['effects/effects.ts', 'room/scene.ts']);
  });

  it('gives no spell a light that could be taken for danger or for a reward', () => {
    const hue = (colour: Color) => colour.getHSL({ h: 0, s: 0, l: 0 }).h * 360;
    const [red, jade] = [hue(new Color(PALETTE.danger)), hue(new Color(PALETTE.jade))];
    for (const [spell, colour] of Object.entries({
      ...LIGHT_OF,
      sight: new Color(PALETTE.sight),
    })) {
      if (spell === 'force') continue; // Nearly white.
      for (const meant of [red, jade]) {
        const apart = Math.abs(((hue(colour) - meant + 540) % 360) - 180);
        expect(apart, spell).toBeGreaterThan(20);
      }
    }
  });
});
