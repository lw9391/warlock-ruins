import { BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, type Scene } from 'three';

/** What lies between the player's eyes and the world, each from 0 to 1. */
export interface VeilLook {
  /** The edges of the picture go dark. Never red: that is for what is about to hurt. */
  readonly edges: number;
  /** All of it goes dark. */
  readonly dark: number;
  /** All of it goes white. */
  readonly white: number;
}

/** One triangle over the whole picture, only while there is something to show. */
export class Veil {
  readonly #mesh: Mesh<BufferGeometry, ShaderMaterial>;

  constructor(scene: Scene) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    const material = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { edges: { value: 0 }, dark: { value: 0 }, white: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vPlace;
        void main() {
          vPlace = position.xy;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float edges;
        uniform float dark;
        uniform float white;
        varying vec2 vPlace;
        void main() {
          float rim = smoothstep(0.45, 1.25, length(vPlace * vec2(0.95, 1.0)));
          float black = max(dark, edges * rim);
          float cover = 1.0 - (1.0 - black) * (1.0 - white);
          gl_FragColor = vec4(vec3(white * (1.0 - black) / max(cover, 0.001)), cover);
        }`,
    });
    this.#mesh = new Mesh(geometry, material);
    this.#mesh.name = 'veil';
    this.#mesh.frustumCulled = false;
    this.#mesh.visible = false;
    this.#mesh.renderOrder = 100;
    scene.add(this.#mesh);
  }

  show(look: VeilLook): void {
    const { uniforms } = this.#mesh.material;
    for (const name of ['edges', 'dark', 'white'] as const) {
      const uniform = uniforms[name];
      if (uniform) uniform.value = look[name];
    }
    this.#mesh.visible = look.edges + look.dark + look.white > 0.001;
  }
}
