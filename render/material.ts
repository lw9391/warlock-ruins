import {
  Color,
  DoubleSide,
  FrontSide,
  MeshLambertMaterial,
  ShaderChunk,
  Vector2,
  type IUniform,
  type Texture,
} from 'three';
import type { RenderSettings } from './settings.ts';

/** Values that every material shares, so that changing them here changes the whole picture. */
export interface SharedUniforms {
  readonly time: IUniform<number>;
  readonly lightPattern: IUniform<Texture | null>;
  /** 0 for plain sunlight, 1 for the full pattern. */
  readonly lightPatternAmount: IUniform<number>;
  /** Metres the sunlight moves sideways for each metre it falls. */
  readonly sunSlant: IUniform<Vector2>;
  /** Radius of the one shaft of light around the middle of the scene, or 0 for open sky. */
  readonly shaftRadius: IUniform<number>;
  /** Colour of everything that glows on a character, chosen by the selected spell. */
  readonly spellColour: IUniform<Color>;
}

export function createSharedUniforms(): SharedUniforms {
  return {
    time: { value: 0 },
    lightPattern: { value: null },
    lightPatternAmount: { value: 0 },
    sunSlant: { value: new Vector2() },
    shaftRadius: { value: 0 },
    spellColour: { value: new Color('#FF8A1F') },
  };
}

/** The five samples of Three's soft shadows, each at its own angle around the point. */
const FIVE_SHADOW_SAMPLES = /shadow = \(\s*texture\( shadowMap[\s\S]*?\) \* 0\.2;/;

/** Three's shadows, with a choice of how many samples they take. */
function shadowChunk(): string {
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  if (!FIVE_SHADOW_SAMPLES.test(chunk)) throw new Error('Three has changed how it draws shadows');
  return chunk.replace(
    FIVE_SHADOW_SAMPLES,
    (five) => /* glsl */ `
      #if SHADOW_SAMPLES == 1
        // The hardware still blends four neighbours into this one.
        shadow = texture( shadowMap, shadowCoord.xyz );
      #else
        ${five}
      #endif`,
  );
}

export interface WorldMaterialOptions {
  readonly shared: SharedUniforms;
  readonly settings: RenderSettings;
  readonly grain: Texture;
  /** Metres covered by one copy of the grain. */
  readonly grainSize?: number;
  readonly doubleSided?: boolean;
  /** Characters get a light edge, and their glow follows the selected spell. */
  readonly character?: boolean;
}

/**
 * The one material of the world: colours from the vertices, one grain texture laid over everything
 * from three sides, sunlight through leaves or water, and glow from the `_glow` attribute.
 */
export class WorldMaterial extends MeshLambertMaterial {
  readonly #shared: SharedUniforms;
  readonly #grain: IUniform<Texture>;
  readonly #character: boolean;

  constructor(options: WorldMaterialOptions) {
    const { shared, settings, grain, grainSize = 3 } = options;
    super({ vertexColors: true, side: options.doubleSided ? DoubleSide : FrontSide });
    this.#shared = shared;
    this.#grain = { value: grain };
    this.#character = options.character ?? false;
    this.configure(settings, grain);
    this.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        time: shared.time,
        lightPattern: shared.lightPattern,
        lightPatternAmount: shared.lightPatternAmount,
        sunSlant: shared.sunSlant,
        shaftRadius: shared.shaftRadius,
        spellColour: shared.spellColour,
        grain: this.#grain,
        grainScale: { value: 1 / grainSize },
      });
      rewrite(shader);
    };
    // Three reuses compiled shaders by their settings and this key, but does not see that the text
    // was replaced. What is replaced is the same for every material.
    this.customProgramCacheKey = () => 'world';
  }

  get grain(): Texture {
    return this.#grain.value;
  }

  /** Slow: the shader is compiled again before the next picture. */
  configure(settings: RenderSettings, grain: Texture): void {
    // Frees the old shader.
    this.dispose();
    this.#grain.value = grain;
    const usesPattern = settings.unusedLightPattern || this.#shared.lightPattern.value !== null;
    this.defines = {
      ...(this.#character && { IS_CHARACTER: '' }),
      ...(usesPattern && { USES_LIGHT_PATTERN: '' }),
      GRAIN_SAMPLES: settings.grain ? settings.grainSamples : 0,
      SHADOW_SAMPLES: settings.shadowSamples,
    };
  }
}

function rewrite(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
        attribute float _glow;
        varying float vGlow;
        varying vec3 vPlace;
        varying vec3 vGrainPlace;
        varying vec3 vGrainNormal;`,
    )
    .replace(
      '#include <project_vertex>',
      /* glsl */ `#include <project_vertex>
        vec4 place = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          place = instanceMatrix * place;
        #endif
        place = modelMatrix * place;
        vPlace = place.xyz;
        vGlow = _glow;
        #ifdef USE_SKINNING
          // On something that moves, the grain has to stick to the body.
          vGrainPlace = position;
          vGrainNormal = normal;
        #else
          vGrainPlace = place.xyz;
          vGrainNormal = inverseTransformDirection(transformedNormal, viewMatrix);
        #endif`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      /* glsl */ `#include <common>
        uniform float time;
        uniform sampler2D grain;
        uniform float grainScale;
        uniform sampler2D lightPattern;
        uniform float lightPatternAmount;
        uniform vec2 sunSlant;
        uniform float shaftRadius;
        uniform vec3 spellColour;
        varying float vGlow;
        varying vec3 vPlace;
        varying vec3 vGrainPlace;
        varying vec3 vGrainNormal;

        float grainAt(vec3 place, vec3 normal) {
        #if GRAIN_SAMPLES == 0
          // The middle value: neither lighter nor darker.
          return 0.5;
        #elif GRAIN_SAMPLES == 1
          vec3 facing = abs(normal);
          vec2 side = facing.y >= max(facing.x, facing.z) ? place.xz
            : facing.x >= facing.z ? place.zy : place.xy;
          return texture2D(grain, side * grainScale).r;
        #else
          vec3 weight = pow(abs(normal), vec3(4.0));
          weight /= weight.x + weight.y + weight.z;
          return texture2D(grain, place.zy * grainScale).r * weight.x
            + texture2D(grain, place.xz * grainScale).r * weight.y
            + texture2D(grain, place.xy * grainScale).r * weight.z;
        #endif
        }

        float sunPattern() {
          // Slide down the slanted light, so that the pattern falls along the sun's rays.
          vec2 ground = vPlace.xz + vPlace.y * sunSlant;
          float shaft = shaftRadius > 0.0
            ? 1.0 - smoothstep(shaftRadius * 0.75, shaftRadius, length(ground - vec2(0.0, -4.0)))
            : 1.0;
        #ifdef USES_LIGHT_PATTERN
          vec2 spot = ground * 0.07;
          float moving = texture2D(lightPattern, spot + vec2(time * 0.012, sin(time * 0.5) * 0.02)).r;
          float slower = texture2D(lightPattern, spot * 0.61 - vec2(time * 0.007, time * 0.004)).r;
          return shaft * mix(1.0, moving * 0.6 + slower * 0.6, lightPatternAmount);
        #else
          return shaft;
        #endif
        }`,
    )
    .replace(
      '#include <lights_pars_begin>',
      // Only the sun is a directional light.
      ShaderChunk.lights_pars_begin.replace(
        'light.color = directionalLight.color;',
        'light.color = directionalLight.color * sunPattern();',
      ),
    )
    .replace('#include <shadowmap_pars_fragment>', shadowChunk())
    .replace(
      '#include <color_fragment>',
      /* glsl */ `#include <color_fragment>
        diffuseColor.rgb *= 0.72 + 0.56 * grainAt(vGrainPlace, vGrainNormal);`,
    )
    .replace(
      '#include <emissivemap_fragment>',
      /* glsl */ `#include <emissivemap_fragment>
        #ifdef IS_CHARACTER
          totalEmissiveRadiance += spellColour * vGlow * 4.0;
          float edge = 1.0 - abs(dot(normal, normalize(vViewPosition)));
          totalEmissiveRadiance += vec3(0.10, 0.11, 0.16) * edge * edge * edge;
        #else
          totalEmissiveRadiance += vColor.rgb * vGlow;
        #endif`,
    );
}
