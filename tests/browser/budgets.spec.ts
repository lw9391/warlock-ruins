import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { framesOf, MOMENTS } from '../../tools/moments.ts';
import { game, openGame } from './open-game.ts';

/** ART_DIRECTION, section 8. Shadows and after-effects are included. */
const LIMIT = { drawCalls: 150, triangles: 350_000, textureMegabytes: 128, downloadMegabytes: 15 };

const VIEWS = [
  ['plaza', ['play', 'start', 'overview', 'warlock', 'jaguar']],
  ['jungle', ['play', 'start', 'overview']],
  ['cenote', ['play', 'start', 'overview']],
  ['pyramid', ['play', 'start', 'overview']],
] as const;

for (const [zone, cameras] of VIEWS) {
  test(`the ${zone} stays within the budgets from every camera`, async ({ page }) => {
    const { errors } = await openGame(page, `?test&zone=${zone}`);
    for (const camera of cameras) {
      await game(page, 'photograph', camera);
      const stats = await game(page, 'stats');
      const where = `${zone}, ${camera}`;
      expect(stats.drawCalls, where).toBeLessThanOrEqual(LIMIT.drawCalls);
      expect(stats.triangles, where).toBeLessThanOrEqual(LIMIT.triangles);
      expect(stats.textureMegabytes, where).toBeLessThanOrEqual(LIMIT.textureMegabytes);
    }
    expect(errors).toEqual([]);
  });
}

test('the stress scene is as heavy as the budgets allow', async ({ page }) => {
  await openGame(page, '?test&scene=stress');
  await game(page, 'photograph', 'play');
  const stats = await game(page, 'stats');
  expect(stats.drawCalls).toBeGreaterThanOrEqual(LIMIT.drawCalls * 0.9);
  expect(stats.triangles).toBeGreaterThan(LIMIT.triangles * 0.9);
  expect(stats.textureMegabytes).toBeGreaterThan(LIMIT.textureMegabytes * 0.9);
});

test('the grey room stays far below the budgets', async ({ page }) => {
  const { errors } = await openGame(page, '?test');
  for (const camera of ['play', 'room'] as const) {
    await game(page, 'photograph', camera);
    const stats = await game(page, 'stats');
    expect(stats.drawCalls, camera).toBeLessThan(LIMIT.drawCalls / 2);
    expect(stats.triangles, camera).toBeLessThan(LIMIT.triangles / 10);
  }
  expect(errors).toEqual([]);
});

/** So many that each part is done long before a slow machine runs out of time. */
const PARTS = 5;

for (let part = 0; part < PARTS; part++) {
  test(`a fight stays within the budgets and compiles nothing, part ${part + 1}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const moments = MOMENTS.filter((_, i) => i % PARTS === part);
    expect(moments).not.toEqual([]);
    const { errors } = await openGame(page, '?test');
    const start = await game(page, 'state');
    const { existing } = await game(page, 'stats');
    for (const moment of moments) {
      for (const frame of framesOf(moment, start)) await game(page, 'show', ...frame);
      const stats = await game(page, 'stats');
      expect(stats.drawCalls, moment.name).toBeLessThan(LIMIT.drawCalls / 2);
      expect(stats.triangles, moment.name).toBeLessThan(LIMIT.triangles / 5);
      // A shader that is first needed in a fight makes the picture stand still for a moment.
      expect(stats.existing.programs, moment.name).toBe(existing.programs);
    }
    expect(errors).toEqual([]);
  });
}

test('the first download is small enough', async () => {
  const files = await readdir('dist', { recursive: true, withFileTypes: true });
  const sizes = await Promise.all(
    files
      .filter((file) => file.isFile())
      .map(async (file) => gzipSync(await readFile(path.join(file.parentPath, file.name))).length),
  );
  const megabytes = sizes.reduce((sum, size) => sum + size, 0) / 2 ** 20;
  expect(megabytes).toBeGreaterThan(0.1);
  expect(megabytes).toBeLessThanOrEqual(LIMIT.downloadMegabytes);
});
