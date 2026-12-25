/** Draws the sentinel's movements in the browser, for tools/sentinel-strips.ts. */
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
import { loadSentinel } from '../../render/characters/sentinel/load.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { FIGHT, Play, SCENES, type Scene } from './scenes.ts';

declare global {
  interface Window {
    drawSentinel?: (name: string, views: readonly View[], pictures: number) => string;
    /** The next pictures of the film, or none when it is over. */
    drawFilm?: (count: number) => string[];
  }
}

export type View = 'side' | 'front' | 'back' | 'player';

const SIZE = { width: 480, height: 300 };
const FILM = { width: 1280, height: 720 };
const STEP = 1 / 60;
/** Metres from left to right of a picture without perspective. */
const WIDE = 6;
/** The camera of the game: behind the player, who stands between it and the sentinel. */
const PLAYER = { away: 6, eyes: 2, angle: 50, looks: 1.5 };
/** Strips show only the middle of what that camera sees. */
const STRIP_ANGLE = 30;
/** The film shows it from the side, and beside that the middle of what the player sees. */
const BESIDE = { away: 10, eyes: 1.7, angle: 29, looks: 1.5 };

const world = new World();
world.background = new Color('#A89B86');
const sun = new DirectionalLight('#FFE0B0', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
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
// Lines half a metre apart lie still, so that a sliding foot shows.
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

const sentinel = await loadSentinel(
  `${import.meta.env.BASE_URL}assets/characters/`,
  createSharedUniforms(),
);
world.add(sentinel.root);

/** Moves the root as the game does: turned first, then ahead. */
function advance(play: Play): void {
  play.advance(STEP);
  const { speed, yaw } = play.state;
  sentinel.root.position.x -= Math.sin(yaw) * speed * STEP;
  sentinel.root.position.z -= Math.cos(yaw) * speed * STEP;
  sentinel.update(STEP, play.state);
}

function cameraFor(view: View, yaw: number): Camera {
  const { position } = sentinel.root;
  const ahead = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const left = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
  if (view === 'player') {
    eye.position.copy(position).addScaledVector(ahead, PLAYER.away * 0.95);
    eye.position.addScaledVector(left, PLAYER.away * 0.3).setY(PLAYER.eyes);
    eye.lookAt(position.x, 1.15, position.z);
    return eye;
  }
  const at = position.clone().setY(tall / 2 - 0.3);
  const way = { side: left, front: ahead, back: ahead.clone().negate() }[view];
  // The slam reaches far ahead.
  if (view === 'side') at.addScaledVector(ahead, 0.75);
  flat.position
    .copy(at)
    .addScaledVector(way, 10)
    .setY(at.y + 0.9);
  if (view !== 'side') flat.position.y += 1.2;
  flat.lookAt(at);
  return flat;
}

function light(): void {
  const { position } = sentinel.root;
  sun.position.copy(position).add(new Vector3(-3.4, 5, -2.2));
  sun.target.position.copy(position);
  sentinel.root.updateMatrixWorld(true);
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
  sentinel.startAfresh();
  sentinel.root.position.set(0, 0, 0);
}

window.drawSentinel = (name, views, pictures) => {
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
  sentinel.update(0, play.state);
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
    sentinel.update(0, film.play.state);
  }
  const { play, onto } = film;
  advance(play);
  advance(play);
  if (play.over) return undefined;
  const { phase, speed, yaw } = play.state;
  film.look += (yaw - film.look) * 0.05;
  light();
  const { position } = sentinel.root;
  const width = FILM.width / 2;
  renderer.setSize(width, FILM.height, false);
  eye.aspect = width / FILM.height;
  for (const [at, side, { away, eyes, angle: fov, looks }] of [
    [0, Math.PI / 2 + 0.2, BESIDE],
    [width, 0.35, PLAYER],
  ] as const) {
    const angle = film.look + side;
    eye.fov = fov;
    eye.updateProjectionMatrix();
    eye.position
      .copy(position)
      .add(new Vector3(-Math.sin(angle) * away, eyes, -Math.cos(angle) * away));
    // The slam reaches far ahead.
    const ahead = side > 1 ? 0.35 : 0;
    eye.lookAt(
      position.x - Math.sin(film.look) * ahead,
      looks,
      position.z - Math.cos(film.look) * ahead,
    );
    renderer.render(world, eye);
    onto.drawImage(renderer.domElement, at, 0);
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
