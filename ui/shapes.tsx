import type { Spell } from '../game/spells.ts';

/** The shape and the colour that stand for a spell everywhere (DESIGN, section 4). */
export type Sign = Spell | 'sight';

export const COLOUR: Readonly<Record<Sign, string>> = {
  ember: '#FF8A1F',
  force: '#F5EFDC',
  frost: '#7FD4FF',
  sight: '#A66BFF',
};

/** Line drawings in a square from -12 to 12. */
const LINES: Readonly<Record<Sign, string>> = {
  ember: 'M0 -10 L9.5 7 L-9.5 7 Z',
  // Clearly broken: a complete circle always means a secret.
  force: 'M5.2 -7.4 A9 9 0 1 1 -5.2 -7.4',
  frost: 'M0 -10 L8.7 -5 L8.7 5 L0 10 L-8.7 5 L-8.7 -5 Z',
  sight: 'M-11 0 Q0 -10 11 0 Q0 10 -11 0 Z M0 -3.5 L3.5 0 L0 3.5 L-3.5 0 Z',
};

export function Shape({ sign, size }: { readonly sign: Sign; readonly size: number }) {
  return (
    <svg class="shape" viewBox="-12 -12 24 24" width={size} height={size} aria-hidden="true">
      <path d={LINES[sign]} stroke={COLOUR[sign]} />
    </svg>
  );
}
