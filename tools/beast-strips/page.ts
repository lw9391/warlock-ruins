/** Draws the jaguar's movements in the browser, for tools/beast-strips.ts. */
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene as World,
  Vector3,
  WebGLRenderer,
  type Camera,
} from 'three';
import { loadJaguar } from '../../render/characters/beast/load.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { asideOf, FIGHT, Play, SCENES, type Scene } from './scenes.ts';

declare global {
  interface Window {
    drawBeast?: (name: string, views: readonly View[], pictures: number) => string;
    /** The next pictures of the film, or none when it is over. */
    drawFilm?: (count: number) => string[];
  }
}

export type View = 'side' | 'front' | 'back' | 'player';

const SIZE = { width: 480, height: 270 };
const FILM = { width: 1280, height: 720 };
const STEP = 1 / 60;
/** Metres from left to right of a picture without perspective. */
const WIDE = 2.75;
/** The camera of the game: behind the player, who stands between it and the animal. */
const PLAYER = { away: 6, eyes: 2, angle: 50 };
/** Strips show only the middle of what that camera sees. */
const STRIP_ANGLE = 22;
/** The film shows two views, one above the other. The lower is the middle half of what the player
 * sees on a screen of the film's size, as large as there. */
const BESIDE = { away: 7.5, eyes: 1.3, angle: 13 };
const HALF_ANGLE = (2 * 180 * Math.atan(Math.tan((PLAYER.angle * Math.PI) / 360) / 2)) / Math.PI;

const world = new World();
world.background = new Color('#A89B86');
const sun = new DirectionalLight('#FFE0B0', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
const floor = new Mesh(
  new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  // A little behind the lines, or it would hide them from afar.
  new MeshLambertMaterial({
    color: '#B8A888',
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  }),
);
floor.receiveShadow = true;
// Lines half a metre apart lie still, so that a sliding paw shows.
const grid: number[] = [];
for (let i = -160; i <= 160; i++) grid.push(-80, 0.002, i / 2, 80, 0.002, i / 2);
for (let i = -160; i <= 160; i++) grid.push(i / 2, 0.002, -80, i / 2, 0.002, 80);
world.add(sun, sun.target, new HemisphereLight('#A8C0E0', '#8A7550', 1.5));
world.add(new AmbientLight('#FFFFFF', 0.2), floor);
world.add(
  new LineSegments(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(grid, 3)),
    new LineBasicMaterial({ color: '#8E7D5F' }),
  ),
);

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
const tall = (WIDE * SIZE.height) / SIZE.width;
const flat = new OrthographicCamera(-WIDE / 2, WIDE / 2, tall / 2, -tall / 2, 0.1, 60);
const eye = new PerspectiveCamera(STRIP_ANGLE, SIZE.width / SIZE.height, 0.1, 100);

const jaguar = await loadJaguar(
  `${import.meta.env.BASE_URL}assets/characters/`,
  createSharedUniforms(),
);
world.add(jaguar.root);

/** Moves the root as the game does: turned first, then ahead. */
function advance(play: Play): void {
  play.advance(STEP);
  const { speed, yaw } = play.state;
  jaguar.root.position.x -= Math.sin(yaw) * speed * STEP;
  jaguar.root.position.z -= Math.cos(yaw) * speed * STEP;
  const aside = asideOf(play.state, STEP);
  jaguar.root.position.x -= Math.cos(yaw) * aside;
  jaguar.root.position.z += Math.sin(yaw) * aside;
  jaguar.update(STEP, play.state);
}

function cameraFor(view: View, yaw: number): Camera {
  const { position } = jaguar.root;
  const ahead = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const left = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
  if (view === 'player') {
    eye.position.copy(position).addScaledVector(ahead, PLAYER.away * 0.95);
    eye.position.addScaledVector(left, PLAYER.away * 0.3).setY(PLAYER.eyes);
    eye.lookAt(position.x, 0.5, position.z);
    return eye;
  }
  const at = position.clone().setY(tall / 2 - 0.25);
  const way = { side: left, front: ahead, back: ahead.clone().negate() }[view];
  if (view === 'side') at.addScaledVector(ahead, -0.15);
  flat.position
    .copy(at)
    .addScaledVector(way, 10)
    .setY(at.y + 0.9);
  if (view !== 'side') flat.position.y += 1.2;
  flat.lookAt(at);
  return flat;
}

function light(): void {
  const { position } = jaguar.root;
  sun.position.copy(position).add(new Vector3(-3.4, 5, -2.2));
  sun.target.position.copy(position);
  jaguar.root.updateMatrixWorld(true);
}

function canvasOf(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const onto = canvas.getContext('2d');
  if (!onto) throw new Error('No canvas');
  onto.fillStyle = '#FFFFFF';
  return onto;
}

function start(): void {
  jaguar.startAfresh();
  jaguar.root.position.set(0, 0, 0);
}

window.drawBeast = (name, views, pictures) => {
  const scene = SCENES.find((other) => other.name === name);
  if (!scene) throw new Error(`No movement "${name}"`);
  renderer.setSize(SIZE.width, SIZE.height, false);
  eye.fov = STRIP_ANGLE;
  eye.aspect = SIZE.width / SIZE.height;
  eye.updateProjectionMatrix();
  // One view alone is laid out in lines of three.
  const across = views.length === 1 ? 3 : pictures;
  const down = views.length === 1 ? Math.ceil(pictures / across) : views.length;
  const onto = canvasOf(SIZE.width * across, SIZE.height * down);
  onto.font = '13px sans-serif';
  start();
  const play = new Play(scene);
  const { from = 0, every } = scene;
  jaguar.update(0, play.state);
  for (let picture = 0; picture < pictures;) {
    if (play.time >= from + picture * every - 1e-6) {
      light();
      views.forEach((view, row) => {
        renderer.render(world, cameraFor(view, play.state.yaw));
        const [column, line] =
          views.length === 1 ? [picture % across, Math.floor(picture / across)] : [picture, row];
        onto.drawImage(renderer.domElement, column * SIZE.width, line * SIZE.height);
        const { phase, seconds } = play.state;
        const label = `${name}  ${(play.time - from).toFixed(2)} s   ${phase} ${seconds.toFixed(2)}`;
        onto.fillText(label, column * SIZE.width + 8, line * SIZE.height + 17);
      });
      picture += 1;
    }
    advance(play);
  }
  return onto.canvas.toDataURL('image/png');
};

let film:
  { readonly play: Play; look: number; readonly onto: CanvasRenderingContext2D } | undefined;

/** Two views at once: from the side, and as the player sees it. */
function drawPicture(scene: Scene): string | undefined {
  if (!film) {
    start();
    film = { play: new Play(scene), look: 0, onto: canvasOf(FILM.width, FILM.height) };
    film.onto.font = '600 24px sans-serif';
    jaguar.update(0, film.play.state);
  }
  const { play, onto } = film;
  advance(play);
  advance(play);
  if (play.over) return undefined;
  const { phase, speed, yaw } = play.state;
  film.look += (yaw - film.look) * 0.05;
  light();
  const { position } = jaguar.root;
  const height = FILM.height / 2;
  renderer.setSize(FILM.width, height, false);
  eye.aspect = FILM.width / height;
  for (const [at, side, { away, eyes }, fov] of [
    [0, Math.PI / 2 + 0.25, BESIDE, BESIDE.angle],
    [height, 0.35, PLAYER, HALF_ANGLE],
  ] as const) {
    const angle = film.look + side;
    eye.fov = fov;
    eye.updateProjectionMatrix();
    eye.position
      .copy(position)
      .add(new Vector3(-Math.sin(angle) * away, eyes, -Math.cos(angle) * away));
    eye.lookAt(position.x, 0.6, position.z);
    renderer.render(world, eye);
    onto.drawImage(renderer.domElement, 0, at);
  }
  onto.fillText(`${phase}   ${speed.toFixed(1)} m/s`, 18, 34);
  return onto.canvas.toDataURL('image/jpeg', 0.92);
}

window.drawFilm = (count) => {
  const pictures: string[] = [];
  while (pictures.length < count) {
    const picture = drawPicture(FIGHT);
    if (picture === undefined) break;
    pictures.push(picture);
  }
  return pictures;
};
