import { readFile } from 'node:fs/promises';
import { MeshBasicMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { Warlock } from '../render/characters/warlock.ts';

const FRAME = 1 / 60;

async function loadWarlock(): Promise<Warlock> {
  const file = await readFile('public/assets/characters/warlock.glb');
  const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '');
  return new Warlock(scene, animations, new MeshBasicMaterial());
}

/** Plays `first`, starts `second` this long before `first` ends, and times `second`. */
async function secondsShown(first: string, second: string, before: number): Promise<number> {
  const warlock = await loadWarlock();
  warlock.playOnce(first);
  const { timeScale } = warlock.clip(first);
  const length = warlock.clip(first).getClip().duration / timeScale;
  for (let time = 0; time < length - before; time += FRAME) warlock.update(FRAME, 0);
  warlock.playOnce(second);
  let shown = 0;
  while (warlock.playing === second && shown < 5) {
    warlock.update(FRAME, 0);
    shown += FRAME;
  }
  return shown;
}

describe("the warlock's movements", () => {
  it.each([0.3, 0.1, 0.05])('shows the whole roll, %s s before a cast ends', async (before) => {
    expect(await secondsShown('cast', 'roll', before)).toBeCloseTo(0.6, 1);
  });

  it('goes back to idle, and to running while the player moves', async () => {
    const warlock = await loadWarlock();
    warlock.playOnce('roll');
    for (let i = 0; i < 45; i++) warlock.update(FRAME, 0);
    expect(warlock.playing).toBe('idle');
    warlock.update(FRAME, 5);
    expect(warlock.playing).toBe('run');
  });
});
