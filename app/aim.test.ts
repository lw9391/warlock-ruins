import { describe, expect, it } from 'vitest';
import type { Element } from '../game/reactions.ts';
import type { Spell } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { reticleOf } from './aim.ts';

/** The reticle with this spell over something that reacts to these elements. */
function reticle(spell: Spell, affectedBy: readonly Element[], inReach = true): Spell | null {
  const player = { spell } as GameState['player'];
  return reticleOf({ player, aim: { x: 1, y: 1, z: 2, on: 'thing', affectedBy, inReach } });
}

describe('the reticle', () => {
  it('takes the shape of a spell over what it does something to', () => {
    expect(reticle('ember', ['burn'])).toBe('ember');
    expect(reticle('force', ['burn', 'push'])).toBe('force');
    expect(reticle('frost', ['freeze'])).toBe('frost');
  });

  it('stays plain over everything else, and over what the rules tell nothing of', () => {
    expect(reticle('ember', ['push'])).toBeNull();
    expect(reticle('force', ['reveal'])).toBeNull();
    expect(reticle('ember', [])).toBeNull();
  });

  it('stays plain when the rules say that the spell does not reach that far', () => {
    expect(reticle('ember', ['burn'], false)).toBeNull();
  });
});
