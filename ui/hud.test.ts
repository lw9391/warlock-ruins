import { describe, expect, it } from 'vitest';
import type { GameState, Player } from '../game/state.ts';
import { shownOf } from './hud.tsx';

const COSTS = { ember: 12, force: 20, frost: 15 };
const PLAYER = {
  ...{ health: 5, maxHealth: 5, mana: 100, maxMana: 100, healCharges: 2, maxHealCharges: 2 },
  ...{ spell: 'ember', doing: null },
  waits: { cast: 0, sight: 0, roll: 0, mana: 0 },
  waitLengths: { cast: 0, sight: 0, roll: 0, mana: 0 },
};

const shown = (player: Partial<Player> = {}) =>
  shownOf({ player: { ...PLAYER, ...player } } as GameState, null, COSTS, 0);
const wait = (cast: number, length: number) =>
  shown({
    waits: { ...PLAYER.waits, cast },
    waitLengths: { ...PLAYER.waitLengths, cast: length },
  }).castWait;

describe('the display', () => {
  it('shows a wait as full at its first tick and as over at none', () => {
    expect(wait(40, 40)).toBe(1);
    expect(wait(20, 40)).toBe(0.5);
    // Too little to see is still not over: the spell cannot be cast yet.
    expect(wait(1, 400)).toBeGreaterThan(0);
    expect(wait(0, 40)).toBe(0);
  });

  it('dims exactly the spells that the mana is too little for', () => {
    expect(shown({ mana: 20 }).short).toEqual([]);
    expect(shown({ mana: 19.9 }).short).toEqual(['force']);
    expect(shown({ mana: 11 }).short).toEqual(['ember', 'force', 'frost']);
  });

  it('shows mana as a share of the most, whatever that is', () => {
    expect(shown({ mana: 60, maxMana: 120 }).mana).toBe(50);
  });

  it('has no reticle for the dead', () => {
    expect(shown().alive).toBe(true);
    const doing = { kind: 'die', tick: 3, length: 90 } as unknown as Player['doing'];
    expect(shown({ doing }).alive).toBe(false);
  });
});
