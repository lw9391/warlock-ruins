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

/** The line of the characters' material that makes everything glow in the colour of the spell. */
const GLOWS = 'totalEmissiveRadiance += spellColour * vGlow * 4.0;';

/**
 * The game's material for bodies, with a second light. The file says what glows (`glow` in
 * tools/assets/sentinel/build.py): 1 is an eye, 2 the core, and 3 stone, with the distance from the
 * core behind the point. On the stone only the pale seams of the picture light up.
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
    if (!shader.fragmentShader.includes(GLOWS))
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
            totalEmissiveRadiance += coreLight * ${SEAMS.toFixed(1)} * diffuseColor.rgb * seam
              * (1.0 - smoothstep(coreReach - 0.12, coreReach, vGlow - 3.0));
          } else if (vGlow > 1.5) {
            totalEmissiveRadiance += coreLight * diffuseColor.rgb;
          } else {
            totalEmissiveRadiance += spellColour * vGlow * 4.0;
          }`,
      );
  };
  // Three reuses compiled shaders by this key.
  material.customProgramCacheKey = () => 'sentinel';
  return material;
}
