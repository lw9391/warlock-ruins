import {
  AddEquation,
  Color,
  CustomBlending,
  MeshDepthMaterial,
  OneFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  UniformsLib,
  UniformsUtils,
  ZeroFactor,
  type IUniform,
  type Material,
  type MeshStandardMaterial,
} from 'three';
import { bodyMaterial } from '../../heroes/material.ts';
import type { SharedUniforms } from '../../material.ts';
import { PALETTE } from '../../palette.ts';

/** What changes from picture to picture in how one wraith is seen. */
export interface Veil {
  /** From 0, nearly unseen, to 1, fully there. */
  readonly revealed: IUniform<number>;
  /** How strongly it shimmers, from 0 to 1. */
  readonly charge: IUniform<number>;
  /** How red the eyes are, from 0 to 1. They are gone before they turn black. */
  readonly warning: IUniform<number>;
  /** Seconds, for what drifts. */
  readonly age: IUniform<number>;
}

export const newVeil = (): Veil => ({
  revealed: { value: 1 },
  charge: { value: 0 },
  warning: { value: 0 },
  age: { value: 0 },
});

/** How the wraith appears and hides. Shares unless said otherwise. */
const LOOK = {
  /** Shards of the body in a metre. It appears and goes in triangles, like all that it is made of. */
  shards: 13,
  /** How much the order in which they appear goes from the mask down, and not by chance. */
  downwards: 0.45,
  /** How wide the violet edge is, in the same order, and how bright: above white it glows. */
  edge: 0.09,
  glow: 2.2,
  /** Of the shards of an unseen body, so many can be seen at any moment, each for so many seconds. */
  drifting: { share: 0.022, seconds: 0.8 },
  /** The light that falls on the inside of the cloth. */
  inside: 0.38,
  /** Eyes that are less red than this do not warn any more. */
  warns: 0.35,
  /** The light that they throw on the inside of the hood: how strong, and metres that it reaches. */
  hood: { strong: 0.06, reaches: 0.13 },
} as const;

/** The haze that an unseen body leaves in the air. */
const HAZE = {
  /** What its outline adds to the light behind it, and takes from it. */
  outline: { adds: 0.06, takes: 0.34 },
  /**
   * While it charges, a steady veil over the whole body takes much light and adds a little: that
   * darkens bright stone and lightens dark stone, so its shape stands out from both. Large shards
   * add to it, half of them light and half of them dark. The warning lies in that contrast and never
   * in speed, since quick flicker can bring on a seizure: the shards stay where they are on the
   * body, have soft edges, and no shard changes more than once in a wind-up.
   */
  charge: {
    veil: { adds: 0.05, takes: 0.34 },
    shards: { adds: 0.11, takes: 0.22, size: 3 },
    /** Metres around the eyes that stay free, or their red would turn pink. */
    spares: 0.1,
    /** How often a shard changes from light to dark and back, in 1/s. */
    changes: 0.35,
  },
  tint: '#C9CBE8',
} as const;

/**
 * Metres above the floor below which cloth is pressed flat. Bones move whole sleeves and folds, and
 * without this their lower side would go through the floor. It never reaches 0, whatever comes.
 */
const PRESSED = 0.03;

/** Metres that the picture of the body is wide: see PICTURE in tools/assets/wraith/build.py. */
const PICTURE = 2.2;
/** Below this many metres lie the strips that all splinters share: there every one would show the
 * same shard at the same moment. The first metres of that are the inside of the mask. */
const STRIPS = 0.37;
const MASK_INSIDE = 0.29;
/** Between the eyes, in the resting body. */
const EYES = [0, 1.66, 0.12] as const;

const number = (value: number): string => value.toFixed(4);

const FLATTENS = /* glsl */ `
  if (transformed.y < ${number(PRESSED)}) {
    transformed.y = ${number(PRESSED)} * exp(transformed.y / ${number(PRESSED)} - 1.0);
  }`;
const ON_SKIN = `vSkin = vec3(uv * ${number(PICTURE)}, position.y);`;
const SKINNED = '#include <skinning_vertex>';

/**
 * The body cut into triangles, which stick to it. `skin` is a place in its picture, in metres, where
 * no part of it is stretched, and `high` is how high it lies at rest.
 */
const SHARDS = /* glsl */ `
  uniform float revealed;
  uniform float charge;
  uniform float age;

  float chance(vec2 cell) {
    vec3 p = fract(vec3(cell.xyx) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  // The shard that a place lies in: its number by chance, and how far the place is from its middle.
  vec2 shardAt(vec2 skin) {
    vec2 cells = skin * ${number(LOOK.shards)};
    vec2 skewed = vec2(cells.x + cells.y * 0.5, cells.y);
    vec2 cell = floor(skewed);
    vec2 within = fract(skewed);
    float upper = step(1.0, within.x + within.y);
    vec3 sides = upper > 0.5
      ? vec3(1.0 - within.x, 1.0 - within.y, within.x + within.y - 1.0)
      : vec3(within.x, within.y, 1.0 - within.x - within.y);
    float middle = 3.0 * min(sides.x, min(sides.y, sides.z));
    return vec2(chance(cell + upper * 57.0), 1.0 - middle);
  }

  // When a place appears, between 0 and 1.
  float turnOf(vec2 skin, float high) {
    vec2 shard = shardAt(skin);
    float down = clamp((2.05 - high) / 2.05, 0.0, 1.0);
    float order = mix(shard.x, down, ${number(LOOK.downwards)});
    return clamp(order * 0.8 + shard.y * 0.18, 0.0, 0.98) + 0.01;
  }

  // Now and then a shard of an unseen body can be seen for a moment, and grows and shrinks. While
  // it charges they would only flicker in front of the haze, so they go.
  float drifts(vec2 skin) {
    vec2 shard = shardAt(skin + vec2(0.0, 0.05 * age));
    float turn = fract(age * ${number(LOOK.drifting.share / LOOK.drifting.seconds)} + shard.x * 7.0);
    float size = sin(3.1416 * min(1.0, turn / ${number(LOOK.drifting.share)}));
    return step(${number(STRIPS)}, skin.y) * step(shard.y + 0.01, size * 0.75 * (1.0 - charge));
  }`;

/**
 * The body's own material: the character's of the world, in shards that come and go. It discards
 * instead of blending, so nothing has to be sorted and depth and shadow stay right.
 */
export function clothMaterial(
  shared: SharedUniforms,
  from: MeshStandardMaterial,
  veil: Veil,
): Material {
  const material = bodyMaterial(shared, from);
  const before = material.onBeforeCompile.bind(material);
  const sight = { value: new Color(PALETTE.sight).multiplyScalar(LOOK.glow) };
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, veil, { sight });
    shader.vertexShader = replaced(shader.vertexShader, [[SKINNED, SKINNED + FLATTENS]]);
    shader.fragmentShader = replaced(shader.fragmentShader, [
      [
        '#include <alphatest_fragment>',
        /* glsl */ `
          vec2 skin = vMapUv * ${number(PICTURE)};
          float appears = turnOf(skin, vGrainPlace.y);
          // Who is about to be hurt sees at least the eyes.
          bool warns = gl_FrontFacing && vGlow > 0.5 && warning > ${number(LOOK.warns)};
          if (appears > revealed && !warns && drifts(skin) < 0.5) discard;
          // Whoever looks into the hood from behind sees no second face, only the light of the eyes.
          bool within = !gl_FrontFacing || (skin.y < ${number(STRIPS)} && skin.x < ${number(MASK_INSIDE)});
          float far = distance(vGrainPlace, vec3(${EYES.map(number).join(', ')})) / ${number(LOOK.hood.reaches)};
          float glows = within ? ${number(LOOK.hood.strong)} * exp(-far * far) : vGlow;
          // Nobody is in there: the inside is dark.
          if (!gl_FrontFacing) diffuseColor.rgb *= ${number(LOOK.inside)};`,
      ],
      [
        '#include <lights_lambert_fragment>',
        /* glsl */ `
          if (revealed < 1.0 && !warns) {
            float fresh = smoothstep(${number(LOOK.edge)}, 0.0, revealed - appears) * step(appears, revealed);
            totalEmissiveRadiance += sight * fresh * min(1.0, revealed * 8.0);
          }
          #include <lights_lambert_fragment>`,
      ],
      ['spellColour * vGlow', 'spellColour * glows'],
    ]).replace(
      'void main() {',
      `${SHARDS}\nuniform vec3 sight;\nuniform float warning;\nvoid main() {`,
    );
  };
  material.customProgramCacheKey = () => 'world-wraith';
  return material;
}

/** Draws into the shadow map only what has appeared. */
export function shadowMaterial(veil: Veil): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, veil);
    shader.vertexShader = replaced(shader.vertexShader, [
      ['#include <common>', '#include <common>\nvarying vec3 vSkin;'],
      ['#include <begin_vertex>', `#include <begin_vertex>\n${ON_SKIN}`],
      [SKINNED, SKINNED + FLATTENS],
    ]);
    shader.fragmentShader = replaced(shader.fragmentShader, [
      ['#include <common>', `#include <common>\nvarying vec3 vSkin;\n${SHARDS}`],
      ['#include <alphatest_fragment>', 'if (turnOf(vSkin.xy, vSkin.z) > revealed) discard;'],
    ]);
  };
  material.customProgramCacheKey = () => 'wraith-shadow';
  return material;
}

/** Three might rename its pieces, and then nothing would be put in their place. */
function replaced(text: string, pairs: readonly (readonly [string, string])[]): string {
  return pairs.reduce((result, [piece, other]) => {
    if (!result.includes(piece)) throw new Error(`Three's shader has no "${piece}" any more`);
    return result.replace(piece, other);
  }, text);
}

/**
 * What can be seen of an unseen body: the light behind its outline trembles, and while it charges
 * the whole of it shimmers. It darkens what is behind it and adds a little light, so it shows on
 * bright stone as well as in the dark, and the order of drawing hardly matters.
 */
export function hazeMaterial(veil: Veil): ShaderMaterial {
  const material = new ShaderMaterial({
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    // What is behind is multiplied by the alpha, and the colour is added.
    blendSrc: OneFactor,
    blendDst: SrcAlphaFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      tint: { value: new Color(HAZE.tint) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      #include <fog_pars_vertex>
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vRest;
      varying vec3 vSkin;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <defaultnormal_vertex>
        vNormal = normalize(transformedNormal);
        #include <begin_vertex>
        ${SKINNED}
        ${FLATTENS}
        #include <project_vertex>
        #include <fog_vertex>
        vView = -mvPosition.xyz;
        vRest = position;
        ${ON_SKIN}
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      ${SHARDS}
      uniform vec3 tint;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vRest;
      varying vec3 vSkin;
      void main() {
        float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
        // Slow waves that climb the cloth, as air does over hot stone.
        float climbs = vRest.y * 21.0 - age * 2.3;
        float wave = 0.5 + 0.5 * sin(climbs + 2.0 * sin(vRest.x * 13.0 + vRest.z * 9.0 + age * 0.9));
        float outline = rim * rim * rim * (0.35 + 0.65 * wave);
        vec2 shard = shardAt(vSkin.xy / ${number(HAZE.charge.shards.size)});
        float turns = sin(6.2832 * (shard.x * 5.0 + age * ${number(HAZE.charge.changes)}));
        float inside = 1.0 - smoothstep(0.7, 1.0, shard.y);
        float bright = 0.5 + 0.5 * inside * clamp(1.6 * turns, -1.0, 1.0);
        float eyes = distance(vRest, vec3(${EYES.map(number).join(', ')})) / ${number(HAZE.charge.spares)};
        float charged = charge * (0.8 + 0.2 * rim) * smoothstep(0.6, 1.2, eyes);
        float adds = outline * ${number(HAZE.outline.adds)}
          + charged * (${number(HAZE.charge.veil.adds)} + bright * ${number(HAZE.charge.shards.adds)});
        float takes = outline * ${number(HAZE.outline.takes)}
          + charged * (${number(HAZE.charge.veil.takes)} + (1.0 - bright) * ${number(HAZE.charge.shards.takes)});
        float unseen = 1.0 - revealed;
        #ifdef USE_FOG
          unseen *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
        #endif
        gl_FragColor = vec4(tint * adds * unseen, 1.0 - min(0.9, takes * unseen));
      }`,
  });
  // After the copy above, so that these stay shared.
  Object.assign(material.uniforms, veil);
  return material;
}
