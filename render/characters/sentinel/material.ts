import type { Color, IUniform, Material, MeshStandardMaterial } from 'three';
import { bodyMaterial } from '../../heroes/material.ts';
import type { SharedUniforms } from '../../material.ts';

/** What the light in one sentinel does. */
export interface Light {
  /** Added where the eyes are. Black for none. */
  readonly eyes: Color;
  /** Added to the core and to the seams of its pale stone. */
  readonly core: Color;
  /** How far the light runs from the core along those seams, from 0 to 1. */
  readonly reach: IUniform<number>;
}

/** How much brighter than the core its thin seams are, or nobody would see them. */
const SEAMS = 2.5;

/** Black stone would be a hole in the shade. So more of the light around it reaches its facets: how
 * much brighter the picture is, and the light edge of all characters, which here covers more of a
 * facet that turns away. */
const FACETS = 1.2;
const EDGE = 1.15;
/** Obsidian mirrors: facets that throw the sky at the eye have a cold sheen, and lose it again when
 * the body moves. As light, red, green and blue. */
const SHEEN = [0.06, 0.07, 0.1];
/** The share of its own colour that bone gives back in the dark, so that the mask is still found
 * from 12 m. */
const BONE_SHOWS = 0.1;

/** The line of the characters' material that makes everything glow in the colour of the spell. */
const GLOWS = 'totalEmissiveRadiance += spellColour * vGlow * 4.0;';
const RIM = 'edge * edge * edge;';

/**
 * The game's material for bodies, with a second light. The file says what glows (`glow` in
 * tools/assets/sentinel/build.py): 1 is an eye, 2 the core, and 3 stone, with the distance from the
 * core behind the point, and 0 bone. On the stone only the pale seams of the picture light up.
 */
export function sentinelMaterial(
  shared: SharedUniforms,
  from: MeshStandardMaterial,
  { eyes, core, reach }: Light,
): Material {
  const material = bodyMaterial({ ...shared, spellColour: { value: eyes } }, from);
  const compile = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    if (![GLOWS, RIM].every((line) => shader.fragmentShader.includes(line)))
      throw new Error('The material of the world changed');
    shader.uniforms.coreLight = { value: core };
    shader.uniforms.coreReach = reach;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'uniform vec3 spellColour;',
        'uniform vec3 spellColour, coreLight; uniform float coreReach;',
      )
      .replace(
        GLOWS,
        /* glsl */ `
          if (vGlow > 2.5) {
            // The seams are pale like worn edges, but those are cold.
            float seam = smoothstep(0.07, 0.24, diffuseColor.g)
              * smoothstep(-0.01, 0.05, diffuseColor.r - diffuseColor.b);
            diffuseColor.rgb *= ${FACETS.toFixed(2)};
            vec3 mirrored = inverseTransformDirection(
              reflect(-normalize(vViewPosition), normal), viewMatrix);
            totalEmissiveRadiance += vec3(${SHEEN.map((share) => share.toFixed(2)).join(', ')})
              * smoothstep(0.55, 1.0, mirrored.y);
            totalEmissiveRadiance += coreLight * ${SEAMS.toFixed(1)} * diffuseColor.rgb * seam
              * (1.0 - smoothstep(coreReach - 0.12, coreReach, vGlow - 3.0));
          } else if (vGlow > 1.5) {
            totalEmissiveRadiance += coreLight * diffuseColor.rgb;
          } else {
            totalEmissiveRadiance += spellColour * vGlow * 4.0
              + diffuseColor.rgb * ${BONE_SHOWS.toFixed(2)} * (1.0 - vGlow);
          }`,
      )
      .replace(RIM, `edge * edge * ${EDGE.toFixed(2)};`);
  };
  // Three reuses compiled shaders by this key.
  material.customProgramCacheKey = () => 'sentinel';
  return material;
}
