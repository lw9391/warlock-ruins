import { expect, type Page } from '@playwright/test';
import type { TestHook } from '../../app/test-hook.ts';

/** Collects everything that goes wrong on the page from now on. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

/** Opens the built game and collects everything that goes wrong on the page. */
export async function openGame(page: Page, query: string): Promise<{ readonly errors: string[] }> {
  const errors = collectErrors(page);
  await page.goto(`./${query}`);
  await page.waitForFunction(() => window.warlockTest !== undefined);
  return { errors };
}

/** Calls the running game. Only what can be sent as JSON goes in and out. */
export function game<K extends keyof TestHook>(
  page: Page,
  name: K,
  ...args: Parameters<TestHook[K]>
): Promise<Awaited<ReturnType<TestHook[K]>>> {
  return page.evaluate(
    ([key, values]) => {
      const hook = window.warlockTest;
      if (!hook) throw new Error('The game has no test hook');
      const call = hook[key] as (...list: unknown[]) => unknown;
      return call(...values);
    },
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<TestHook[K]>>>;
}

/** Waits until the game has played this many more ticks. */
export async function waitTicks(page: Page, ticks: number): Promise<void> {
  const { tick } = await game(page, 'state');
  await expect
    .poll(async () => (await game(page, 'state')).tick)
    .toBeGreaterThanOrEqual(tick + ticks);
}
