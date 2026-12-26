import {
  DoubleSide,
  FrontSide,
  Light,
  Mesh,
  MeshBasicMaterial,
  RGBFormat,
  UnsignedByteType,
  UnsignedInt101111Type,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type RenderItem,
  type Scene,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { WorldMaterial } from './material.ts';
import type { RenderSettings } from './settings.ts';

/** Only things brighter than white bloom, which in this world means only things that glow. */
const BLOOM = { strength: 0.3, radius: 0.5, threshold: 1.05 };

/**
 * Edge smoothing (a short form of FXAA), a little colour and a vignette, in one pass. With
 * MAPS_TONES it also adds the bloom and maps the tones, so that no pass is needed before it.
 */
const FinishShader = {
  name: 'Finish',
  uniforms: {
    tDiffuse: { value: null },
    bloom: { value: null },
    texel: { value: new Vector2() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    varying vec2 vUv;

    float luma(vec3 colour) { return dot(colour, vec3(0.299, 0.587, 0.114)); }

    #ifdef MAPS_TONES
      uniform sampler2D bloom;

      // Bloom is so soft that one sample does for all neighbours.
      vec3 glow = vec3(0.0);
      vec3 at(vec2 offset) { return texture2D(tDiffuse, vUv + offset * texel).rgb + glow; }

      // The colour as it is shown. Costly.
      vec3 shown(vec3 light) {
        return linearToOutputTexel(vec4(toneMapping(light), 1.0)).rgb;
      }

      // About the brightness of the colour as it is shown: Three's tone curve on a single number,
      // with a square root in place of the exact sRGB curve. Good enough to find edges.
      float brightness(vec3 light) {
        float v = luma(light) * toneMappingExposure / 0.6;
        float curve = (v * (v + 0.0245786) - 0.000090537)
          / (v * (0.983729 * v + 0.4329510) + 0.238081);
        return sqrt(clamp(curve, 0.0, 1.0));
      }
    #else
      vec3 at(vec2 offset) { return texture2D(tDiffuse, vUv + offset * texel).rgb; }
      vec3 shown(vec3 colour) { return colour; }
      float brightness(vec3 colour) { return luma(colour); }
    #endif

    vec3 smoothEdges() {
      vec3 middle = at(vec2(0.0));
      float m = brightness(middle);
      float nw = brightness(at(vec2(-1.0, 1.0)));
      float ne = brightness(at(vec2(1.0, 1.0)));
      float sw = brightness(at(vec2(-1.0, -1.0)));
      float se = brightness(at(vec2(1.0, -1.0)));
      float low = min(m, min(min(nw, ne), min(sw, se)));
      float high = max(m, max(max(nw, ne), max(sw, se)));
      if (high - low < max(0.04, high * 0.125)) return shown(middle);

      vec2 along = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
      float least = max((nw + ne + sw + se) * 0.03125, 0.0078125);
      along = clamp(along / (min(abs(along.x), abs(along.y)) + least), -8.0, 8.0);
      vec3 a = at(along * (1.0 / 3.0 - 0.5));
      vec3 b = at(along * (2.0 / 3.0 - 0.5));
      vec3 c = at(along * -0.5);
      vec3 d = at(along * 0.5);
      vec3 near = 0.5 * (shown(a) + shown(b));
      vec3 wide = near * 0.5 + 0.25 * (shown(c) + shown(d));
      #ifdef MAPS_TONES
        float w = 0.25 * (brightness(a) + brightness(b) + brightness(c) + brightness(d));
      #else
        float w = luma(wide);
      #endif
      return (w < low || w > high) ? near : wide;
    }

    void main() {
      #ifdef MAPS_TONES
        glow = texture2D(bloom, vUv).rgb;
      #endif
      #ifdef ONLY_MAPS_TONES
        gl_FragColor = vec4(shown(at(vec2(0.0))), 1.0);
        return;
      #endif
      vec3 colour = smoothEdges();
      // Shadows lean to purple-blue, never to black.
      colour = mix(colour, colour + vec3(0.020, 0.012, 0.045), 1.0 - smoothstep(0.0, 0.45, luma(colour)));
      vec2 fromMiddle = vUv - 0.5;
      colour *= 1.0 - 0.32 * smoothstep(0.18, 0.62, dot(fromMiddle, fromMiddle) * 1.25);
      gl_FragColor = vec4(colour, 1.0);
    }`,
};

/** The layer of things that `DepthFirstPass` draws. */
const SOLID_LAYER = 1;

/** Draws only the depths of the world, so that afterwards no hidden pixel is worked out. */
class DepthFirstPass extends RenderPass {
  readonly #solids: readonly {
    readonly mesh: Mesh;
    readonly own: Material;
    readonly depthOnly: Material;
  }[];

  constructor(scene: Scene, camera: Camera) {
    super(scene, camera);
    // Three's own way to replace materials knows only one for all, but some leave out back faces.
    const [front, both] = [FrontSide, DoubleSide].map(
      (side) =>
        new MeshBasicMaterial({
          colorWrite: false,
          side,
          // A little further away, so that rounding never hides a surface behind its own depth.
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
    );
    if (!front || !both) throw new Error('Two materials expected');
    const solids: { mesh: Mesh; own: Material; depthOnly: Material }[] = [];
    scene.traverse((item) => {
      const solid = item instanceof Mesh && item.material instanceof WorldMaterial;
      if (solid) {
        const mesh = item as Mesh<BufferGeometry, WorldMaterial>;
        const own = mesh.material;
        solids.push({ mesh, own, depthOnly: own.side === DoubleSide ? both : front });
      }
      // With the same lights in both passes, Three does not have to choose the shaders anew.
      if (solid || item instanceof Light) item.layers.enable(SOLID_LAYER);
    });
    this.#solids = solids;
  }

  override render(...args: Parameters<RenderPass['render']>): void {
    const [renderer] = args;
    const { layers } = this.camera;
    const before = layers.mask;
    layers.set(SOLID_LAYER);
    for (const { mesh, depthOnly } of this.#solids) mesh.material = depthOnly;
    // The pass after this one draws the shadow map.
    renderer.shadowMap.autoUpdate = false;
    super.render(...args);
    renderer.shadowMap.autoUpdate = true;
    for (const { mesh, own } of this.#solids) mesh.material = own;
    layers.mask = before;
  }

  override dispose(): void {
    this.scene.traverse((item) => {
      item.layers.disable(SOLID_LAYER);
    });
    for (const { depthOnly } of this.#solids) depthOnly.dispose();
  }
}

/** Three's bloom, which blurs in five steps, each half the size of the last. */
class Bloom extends UnrealBloomPass {
  readonly #divisor: number;

  constructor(settings: RenderSettings) {
    // Without the world the same picture gets its bloom again and again, so it has to be black.
    const strength = settings.world ? BLOOM.strength : 0;
    super(new Vector2(256, 256), strength, BLOOM.radius, BLOOM.threshold);
    this.#divisor = settings.bloomDivisor;
    if (settings.bloomDivisor === 4) {
      // Leave out the first and finest step; the second one takes over its share of the light.
      this.nMips = 4;
      this.separableBlurMaterials.shift()?.dispose();
      this.bloomTintColors = [2, 1, 1, 1, 0].map((share) => new Vector3().setScalar(share));
    }
    if (settings.colourBytes === 4) this.targets.forEach(useSmallColours);
    // The last pass adds the bloom then.
    this.blendMaterial.visible = !settings.singleLastPass;
  }

  /** The finished bloom, before it is added to the picture. */
  get texture(): Texture | null {
    return this.renderTargetsHorizontal[0]?.texture ?? null;
  }

  get targets(): readonly WebGLRenderTarget[] {
    const { renderTargetBright, renderTargetsHorizontal, renderTargetsVertical, nMips } = this;
    return [
      renderTargetBright,
      ...renderTargetsHorizontal.slice(0, nMips),
      ...renderTargetsVertical.slice(0, nMips),
    ];
  }

  override setSize(width: number, height: number): void {
    // Three's own first step is half the size it is given.
    super.setSize((width * 2) / this.#divisor, (height * 2) / this.#divisor);
  }
}

/** Light in 4 bytes instead of 8: no transparency, and coarser steps. */
function useSmallColours({ texture }: WebGLRenderTarget): void {
  texture.format = RGBFormat;
  texture.type = UnsignedInt101111Type;
}

const nearFirst = (a: RenderItem, b: RenderItem): number =>
  a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id;

/** The after-effects of ART_DIRECTION, section 3. */
export class Post {
  readonly #renderer: WebGLRenderer;
  readonly #composer: EffectComposer;
  readonly #settings: RenderSettings;
  readonly #world: RenderPass;
  readonly #bloom: Bloom | undefined;
  readonly #finish: ShaderPass | undefined;
  /** Whether the buffer holds a picture of the world. */
  #hasWorld = false;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, settings: RenderSettings) {
    this.#renderer = renderer;
    this.#settings = settings;
    renderer.setOpaqueSort(settings.drawOrder === 'near-first' ? nearFirst : null);
    // Otherwise Three clears colours and depths before every pass, though each fills the picture.
    renderer.autoClear = settings.spareDepth;

    const composer = new EffectComposer(renderer);
    this.#composer = composer;
    // Nothing is created on the graphics card before the first picture, so this is the time to
    // change the buffers. The world goes into the second one, the mapped tones into the first.
    composer.renderTarget1.depthBuffer = settings.spareDepth;
    if (settings.colourBytes === 4) {
      useSmallColours(composer.renderTarget2);
      composer.renderTarget1.texture.type = UnsignedByteType;
    }

    this.#world = new RenderPass(scene, camera);
    if (settings.drawOrder === 'depth-first') {
      composer.addPass(new DepthFirstPass(scene, camera));
      this.#world.clear = false;
    }
    composer.addPass(this.#world);
    if (settings.bloom) {
      this.#bloom = new Bloom(settings);
      composer.addPass(this.#bloom);
    }

    const toScreen: Material[] = [];
    if (!settings.singleLastPass) {
      const output = new OutputPass();
      composer.addPass(output);
      toScreen.push(output.material);
    }
    if (settings.finish || settings.singleLastPass) {
      this.#finish = new ShaderPass(FinishShader);
      const { defines } = this.#finish.material;
      if (settings.singleLastPass) defines['MAPS_TONES'] = '';
      if (!settings.finish) defines['ONLY_MAPS_TONES'] = '';
      const bloom = this.#finish.uniforms['bloom'];
      if (bloom) bloom.value = this.#bloom?.texture ?? null;
      composer.addPass(this.#finish);
      toScreen.push(this.#finish.material);
    }
    for (const material of toScreen) {
      material.depthTest = settings.spareDepth;
      material.depthWrite = settings.spareDepth;
    }
  }

  setSize(width: number, height: number): void {
    this.#hasWorld = false;
    this.#composer.setPixelRatio(1);
    this.#composer.setSize(width, height);
    const texel: unknown = this.#finish?.uniforms['texel']?.value;
    if (texel instanceof Vector2) texel.set(1 / width, 1 / height);
  }

  /**
   * Compiles the scene's shaders for this chain. Three makes different ones for drawing straight
   * to the page.
   */
  async compile(scene: Scene, camera: Camera): Promise<void> {
    this.#renderer.setRenderTarget(this.#composer.renderTarget2);
    const compiled = this.#renderer.compileAsync(scene, camera);
    this.#renderer.setRenderTarget(null);
    await compiled;
  }

  /** Memory of the screen-sized buffers, in bytes. */
  get bytes(): number {
    const { renderTarget1, renderTarget2 } = this.#composer;
    const { colourBytes, singleLastPass } = this.#settings;
    const colours = [
      renderTarget2,
      // Without a second pass over the whole picture nothing uses the first buffer.
      ...(singleLastPass ? [] : [renderTarget1]),
      ...(this.#bloom?.targets ?? []),
    ];
    return colours.reduce(
      (sum, { width, height, depthBuffer }) =>
        sum + width * height * (colourBytes + (depthBuffer ? 4 : 0)),
      0,
    );
  }

  render(seconds: number): void {
    this.#world.enabled = this.#settings.world || !this.#hasWorld;
    this.#hasWorld = true;
    // Passes swap the two buffers. With an odd number of swaps the world would go into the wrong
    // one in every other picture.
    this.#composer.readBuffer = this.#composer.renderTarget2;
    this.#composer.writeBuffer = this.#composer.renderTarget1;
    this.#composer.render(seconds);
  }

  /** Frees everything that this chain has on the graphics card. */
  dispose(): void {
    for (const pass of this.#composer.passes) pass.dispose();
    this.#composer.dispose();
  }
}
