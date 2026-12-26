/** Draws strips of a hero's movements in the browser, for tools/strips.ts. */
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene as World,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Hero } from '../../render/heroes/hero.ts';
import { loadHero, type HeroName } from '../../render/heroes/load.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { SCENES, type Scene } from './scenes.ts';

const PICTURES = 12;
const SIZE = { width: 240, height: 300 };
/** Metres from the bottom to the top of a picture. */
const TALL = 2.8;
const STEP = 1 / 60;
const BEFORE = 1.5;

/** Where the camera stands, seen from a player who faces -Z. */
const SIDES = [new Vector3(-1, 0.08, 0), new Vector3(-0.55, 0.3, -1), new Vector3(0.2, 0.3, 1)];

declare global {
  interface Window {
    drawStrip?: (hero: HeroName, name: string) => Promise<string>;
  }
}

const shared = createSharedUniforms();
const world = new World();
world.background = new Color('#8FA0A8');
const sun = new DirectionalLight('#FFE2B8', 3);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(1024);
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
const floor = new Mesh(
  new PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
  new MeshLambertMaterial({ color: '#B8A888' }),
);
floor.receiveShadow = true;
// Lines half a metre apart lie still, so that a sliding foot shows.
const across = Array.from({ length: 200 }, (_, i) => [
  -50,
  0.002,
  i / 2 - 50,
  50,
  0.002,
  i / 2 - 50,
]);
const lines = new LineSegments(
  new BufferGeometry().setAttribute('position', new Float32BufferAttribute(across.flat(), 3)),
  new LineBasicMaterial({ color: '#6B5A3E' }),
);
world.add(sun, sun.target, new AmbientLight('#8FB4D0', 1.6), floor, lines);

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.setSize(SIZE.width, SIZE.height, false);
const wide = (TALL * SIZE.width) / SIZE.height;
const camera = new OrthographicCamera(-wide / 2, wide / 2, TALL / 2, -TALL / 2, 0.1, 50);

const heroes = new Map<HeroName, Promise<Hero>>();

function draw(hero: Hero, scene: Scene, side: Vector3, onto: CanvasRenderingContext2D): void {
  const row = SIDES.indexOf(side);
  const { root } = hero;
  const place = new Vector3();
  let picture = 0;
  const steps = Math.round(BEFORE / STEP);
  hero.startAfresh();
  for (let i = 0; picture < PICTURES; i++) {
    const time = (i - steps) * STEP;
    if (time >= picture * scene.every - 1e-6) {
      root.updateMatrixWorld(true);
      const at = new Vector3(place.x, TALL / 2 - 0.3, place.z + (scene.behind ?? 0));
      camera.position.copy(at).addScaledVector(side, 10);
      camera.lookAt(at);
      sun.position.copy(place).add(new Vector3(-3, 5, -2));
      sun.target.position.copy(place);
      renderer.render(world, camera);
      onto.drawImage(renderer.domElement, picture * SIZE.width, row * SIZE.height);
      const label = `${scene.name}  ${time.toFixed(2)} s`;
      onto.fillText(label, picture * SIZE.width + 6, row * SIZE.height + 16);
      picture += 1;
    }
    if (scene.act && Math.abs(time - scene.act[1]) < STEP / 2) hero.play(scene.act[0]);
    const [speed, yaw] = [scene.speed(time + STEP), scene.yaw?.(time + STEP) ?? 0];
    const step = speed * STEP * (scene.backwards ? -1 : 1);
    const way = scene.way ?? 0;
    place.x -= Math.sin(yaw + way) * step;
    place.z -= Math.cos(yaw + way) * step;
    root.position.copy(place);
    root.rotation.y = yaw + Math.PI;
    hero.update(i === 0 ? 0 : STEP, speed, way);
  }
}

window.drawStrip = async (name, wanted) => {
  const scene = SCENES.find((other) => other.name === wanted);
  if (!scene) throw new Error(`No movement "${wanted}"`);
  const loading =
    heroes.get(name) ??
    loadHero(`${import.meta.env.BASE_URL}assets/characters/heroes/`, name, shared);
  heroes.set(name, loading);
  const hero = await loading;
  world.add(hero.root);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE.width * PICTURES;
  canvas.height = SIZE.height * SIDES.length;
  const onto = canvas.getContext('2d');
  if (!onto) throw new Error('No canvas');
  onto.font = '13px sans-serif';
  for (const side of SIDES) draw(hero, scene, side, onto);
  return canvas.toDataURL('image/png');
};
