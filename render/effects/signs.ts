import { Color } from 'three';
import type { Spell } from '../../game/spells.ts';
import { PALETTE } from '../palette.ts';

/** What a spark or a mark looks like. The first three are the shapes of the spells. */
export const SIGNS = {
  triangle: 0,
  brokenRing: 1,
  hexagon: 2,
  dot: 3,
  streak: 4,
  smoke: 5,
} as const;
export type SignName = keyof typeof SIGNS;

export const SIGN_OF: Readonly<Record<Spell, SignName>> = {
  ember: 'triangle',
  force: 'brokenRing',
  frost: 'hexagon',
};

/** The colour of a spell as light. Tone mapping turns bright orange into red, so Ember is firelight. */
export const LIGHT_OF: Readonly<Record<Spell, Color>> = {
  ember: new Color(PALETTE.fire),
  force: new Color(PALETTE.force),
  frost: new Color(PALETTE.frost),
};

/** `shapeAt(kind, p)`: how much of a shape covers a point, for `p` from -1 to 1. */
export const SIGN_GLSL = /* glsl */ `
  float corners(vec2 p, float count) {
    float slice = 6.2831853 / count;
    float angle = atan(p.x, p.y);
    return cos(floor(0.5 + angle / slice) * slice - angle) * length(p);
  }
  float shapeAt(float kind, vec2 p) {
    if (kind < 0.5) return 1.0 - smoothstep(0.40, 0.48, corners(vec2(p.x, -p.y), 3.0));
    if (kind < 1.5) {
      float ring = 1.0 - smoothstep(0.10, 0.18, abs(length(p) - 0.74));
      // Clearly broken: only secrets are complete circles.
      return ring * step(0.35, abs(atan(p.x, p.y)) * 0.6);
    }
    if (kind < 2.5) return 1.0 - smoothstep(0.72, 0.82, corners(p, 6.0));
    float soft = max(0.0, 1.0 - length(p));
    if (kind < 3.5) return soft * soft * (3.0 - 2.0 * soft);
    if (kind < 4.5) return (1.0 - smoothstep(0.03, 0.10, abs(p.x))) * (1.0 - p.y * p.y);
    return soft * 0.6;
  }`;

/** The colour of the orb and of everything else on a body that glows in the chosen spell's colour. */
export const GLOW_OF: Readonly<Record<Spell, Color>> = {
  ...LIGHT_OF,
  ember: new Color(PALETTE.ember),
};
