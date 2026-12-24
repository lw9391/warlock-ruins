import { render } from 'preact';
import type { GameEvent } from '../game/events.ts';
import type { Spell } from '../game/spells.ts';
import type { GameState } from '../game/state.ts';
import { COLOUR, Shape, type Sign } from './shapes.tsx';

/** What the display shows, rounded so that it is drawn again only when something can be seen. */
interface Shown {
  readonly health: number;
  readonly maxHealth: number;
  /** In percent. */
  readonly mana: number;
  readonly charges: number;
  readonly maxCharges: number;
  readonly spell: Spell;
  /** How much of the wait is left, from 1 to 0. */
  readonly castWait: number;
  readonly sightWait: number;
  /** The spell that would do something to what is under the reticle. */
  readonly reticle: Spell | null;
  /** Spells for which there is too little mana. */
  readonly short: readonly Spell[];
  readonly alive: boolean;
  /** How often a spell was refused for lack of mana. */
  readonly refusals: number;
}

const SPELLS: readonly (readonly [Spell, name: string])[] = [
  ['ember', 'Ember Bolt'],
  ['force', 'Force'],
  ['frost', 'Frost'],
];
/** Steps in which a wait is shown. */
const STEPS = 40;

/** What is left of a wait, from 1 to 0. */
const share = (left: number, length: number): number =>
  left === 0 ? 0 : Math.ceil((left / Math.max(left, length)) * STEPS) / STEPS;

export function shownOf(
  { player }: GameState,
  reticle: Spell | null,
  costs: Readonly<Record<Spell, number>>,
  refusals: number,
): Shown {
  const { waits, waitLengths } = player;
  return {
    health: player.health,
    maxHealth: player.maxHealth,
    mana: Math.round((player.mana / player.maxMana) * 100),
    charges: player.healCharges,
    maxCharges: player.maxHealCharges,
    spell: player.spell,
    castWait: share(waits.cast, waitLengths.cast),
    sightWait: share(waits.sight, waitLengths.sight),
    reticle,
    short: SPELLS.map(([spell]) => spell).filter((spell) => player.mana < costs[spell]),
    alive: player.doing?.kind !== 'die',
    refusals,
  };
}

/** Health, mana, heal charges, spells and the reticle (DESIGN, section 10). */
export class Hud {
  readonly #parent: HTMLElement;
  readonly #costs: Readonly<Record<Spell, number>>;
  #refusals = 0;
  #last = '';

  /** `costs` is the mana that each spell takes. */
  constructor(parent: HTMLElement, costs: Readonly<Record<Spell, number>>) {
    this.#parent = parent;
    this.#costs = costs;
  }

  handle(events: readonly GameEvent[]): void {
    for (const event of events) {
      if (event.type === 'spell-refused' && event.why === 'mana') this.#refusals++;
    }
  }

  show(state: GameState, reticle: Spell | null): void {
    const shown = shownOf(state, reticle, this.#costs, this.#refusals);
    const text = JSON.stringify(shown);
    if (text === this.#last) return;
    this.#last = text;
    render(<Display {...shown} />, this.#parent);
  }
}

const upTo = (count: number): readonly number[] => Array.from({ length: count }, (_, i) => i);

function Display(shown: Shown) {
  const { health, maxHealth, mana, charges, maxCharges, castWait, reticle } = shown;
  return (
    <>
      {shown.alive && (
        <div class={castWait > 0 ? 'reticle waiting' : 'reticle'} data-sign={reticle ?? ''}>
          {reticle ? <Shape sign={reticle} size={34} /> : null}
          <i />
        </div>
      )}
      <div class="body">
        <div class="health" role="img" aria-label={`Health ${health} of ${maxHealth}`}>
          {upTo(maxHealth).map((i) => (
            <i key={i} class={i < health ? 'full' : ''} />
          ))}
        </div>
        <div
          // A new key starts the shaking again.
          key={shown.refusals}
          class={shown.refusals > 0 ? 'mana refused' : 'mana'}
          role="img"
          aria-label={`Mana ${mana}%`}
        >
          <i style={{ width: `${mana}%` }} />
        </div>
        <div class="charges" role="img" aria-label={`Drinks ${charges} of ${maxCharges}`}>
          {upTo(maxCharges).map((i) => (
            <svg key={i} class={i < charges ? 'full' : ''} viewBox="0 0 16 20">
              <path d="M6 2 H10 M7 2 V7 L2.5 15 Q2 18 5 18 H11 Q14 18 13.5 15 L9 7 V2" />
            </svg>
          ))}
          <kbd>R</kbd>
        </div>
      </div>
      <div class="spells">
        {SPELLS.map(([spell, name], i) => (
          <Slot
            key={spell}
            sign={spell}
            name={name}
            label={String(i + 1)}
            chosen={spell === shown.spell}
            wait={castWait}
            short={shown.short.includes(spell)}
          />
        ))}
        <Slot
          sign="sight"
          name="Spirit Sight"
          label="RMB"
          chosen={false}
          wait={shown.sightWait}
          short={false}
        />
      </div>
    </>
  );
}

function Slot(props: {
  readonly sign: Sign;
  readonly name: string;
  readonly label: string;
  readonly chosen: boolean;
  readonly wait: number;
  readonly short: boolean;
}) {
  const { sign, name, label, chosen, wait, short } = props;
  return (
    <div
      class={`slot ${sign}${chosen ? ' chosen' : ''}${short ? ' short' : ''}`}
      style={{ '--colour': COLOUR[sign], '--wait': `${wait * 360}deg` }}
      role="img"
      aria-label={chosen ? `${name}, chosen` : name}
    >
      <Shape sign={sign} size={chosen ? 36 : 26} />
      <kbd>{label}</kbd>
    </div>
  );
}
