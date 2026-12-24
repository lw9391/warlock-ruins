import type { GameEvent } from './events.ts';
import type { Game } from './game.ts';
import { IDLE, type Action, type Intent } from './intent.ts';
import type { GameState, Player } from './state.ts';

/** Plays one intent for each tick. `states` begins with the one it starts from. */
export function play(game: Game, from: GameState, intents: readonly Partial<Intent>[]) {
  const events: GameEvent[] = [];
  const states = [from];
  let state = from;
  for (const intent of intents) {
    const result = game.step(state, { ...IDLE, ...intent });
    state = result.state;
    states.push(state);
    events.push(...result.events);
  }
  return { state, states, events, types: events.map(({ type }) => type) };
}

export const hold = (ticks: number, intent: Partial<Intent>): Partial<Intent>[] =>
  Array.from({ length: ticks }, () => intent);

export const still = (ticks: number): Partial<Intent>[] => hold(ticks, {});

export const press = (...pressed: Action[]): Partial<Intent> => ({ pressed });

export const withPlayer = (state: GameState, change: Partial<Player>): GameState => ({
  ...state,
  player: { ...state.player, ...change },
});
