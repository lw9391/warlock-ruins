import { Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Only things brighter than white bloom, which in this world means only things that glow. */
const BLOOM = { strength: 0.3, radius: 0.5, threshold: 1.05 };

/** Edge smoothing (a short form of FXAA), a little colour and a vignette, in one pass. */
const FinishShader = {
  name: 'Finish',
  uniforms: { tDiffuse: { value: null }, texel: { value: new Vector2() } },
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
    vec3 at(vec2 offset) { return texture2D(tDiffuse, vUv + offset * texel).rgb; }

    vec3 smoothEdges() {
      vec3 middle = at(vec2(0.0));
      float m = luma(middle);
      float nw = luma(at(vec2(-1.0, 1.0)));
      float ne = luma(at(vec2(1.0, 1.0)));
      float sw = luma(at(vec2(-1.0, -1.0)));
      float se = luma(at(vec2(1.0, -1.0)));
      float low = min(m, min(min(nw, ne), min(sw, se)));
      float high = max(m, max(max(nw, ne), max(sw, se)));
      if (high - low < max(0.04, high * 0.125)) return middle;

      vec2 along = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
      float least = max((nw + ne + sw + se) * 0.03125, 0.0078125);
      along = clamp(along / (min(abs(along.x), abs(along.y)) + least), -8.0, 8.0);
      vec3 near = 0.5 * (at(along * (1.0 / 3.0 - 0.5)) + at(along * (2.0 / 3.0 - 0.5)));
      vec3 wide = near * 0.5 + 0.25 * (at(along * -0.5) + at(along * 0.5));
      float w = luma(wide);
      return (w < low || w > high) ? near : wide;
    }

    void main() {
      vec3 colour = smoothEdges();
      // Shadows lean to purple-blue, never to black.
      colour = mix(colour, colour + vec3(0.020, 0.012, 0.045), 1.0 - smoothstep(0.0, 0.45, luma(colour)));
      vec2 fromMiddle = vUv - 0.5;
      colour *= 1.0 - 0.32 * smoothstep(0.18, 0.62, dot(fromMiddle, fromMiddle) * 1.25);
      gl_FragColor = vec4(colour, 1.0);
    }`,
};

/** The after-effects of ART_DIRECTION, section 3. */
export class Post {
  readonly #composer: EffectComposer;
  readonly #finish: ShaderPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
    this.#composer = new EffectComposer(renderer);
    this.#composer.addPass(new RenderPass(scene, camera));
    // This pass works at half the size it is given.
    this.#composer.addPass(
      new UnrealBloomPass(new Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold),
    );
    this.#composer.addPass(new OutputPass());
    this.#finish = new ShaderPass(FinishShader);
    this.#composer.addPass(this.#finish);
  }

  setSize(width: number, height: number): void {
    this.#composer.setPixelRatio(1);
    this.#composer.setSize(width, height);
    const texel: unknown = this.#finish.uniforms['texel']?.value;
    if (texel instanceof Vector2) texel.set(1 / width, 1 / height);
  }

  /**
   * Compiles the scene's shaders for this chain. Three makes different ones for drawing straight
   * to the page.
   */
  async compile(renderer: WebGLRenderer, scene: Scene, camera: Camera): Promise<void> {
    renderer.setRenderTarget(this.#composer.renderTarget1);
    const compiled = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await compiled;
  }

  /** Memory of the screen-sized buffers, in bytes. */
  get bytes(): number {
    const { width, height } = this.#composer.renderTarget1;
    // Two full-size buffers with 8 bytes for colour and 4 for depth in each pixel.
    let total = width * height * 2 * (8 + 4);
    // Bloom: one bright buffer and five pairs, each half the size of the last.
    let half = (width / 2) * (height / 2) * 8;
    total += half;
    for (let i = 0; i < 5; i++, half /= 4) total += half * 2;
    return total;
  }

  render(seconds: number): void {
    this.#composer.render(seconds);
  }
}
