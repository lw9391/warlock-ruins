/** Draws the wraith's movements in the browser, for tools/wraith-strips.ts. */
import {
  ACESFilmicToneMapping,
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene as World,
  Vector3,
  WebGLRenderer,
} from 'three';
import { loadWraith } from '../../render/characters/wraith/load.ts';
import { createSharedUniforms } from '../../render/material.ts';
import { Post } from '../../render/post.ts';
import { CURRENT_SETTINGS } from '../../render/settings.ts';
import { FIGHT, SCENES, WraithPlay } from './scenes.ts';

declare global {
  interface Window {
    drawWraith?: (order: Order) => string;
    /** The next pictures of the film, or none when it is over. */
    drawFilm?: (count: number) => string[];
    /** Goes on to a picture of the film without drawing those before it. */
    skipFilm?: (pictures: number) => void;
    /** Milliseconds that one update takes, on average. */
    timeUpdates?: () => number;
  }
}

export type View = 'side' | 'front' | 'back' | 'player' | 'above' | 'close';

export interface Order {
  readonly name: string;
  readonly views: readonly View[];
  readonly pictures: number;
  /** Pictures in one line; without it all are in one line and each view has its own. */
  readonly across?: number;
  readonly dark: boolean;
  /** Instead of what the scene says. */
  readonly from?: number;
  readonly every?: number;
}

const SIZE = { width: 480, height: 480 };
const FILM = { width: 1280, height: 720 };
const STEP = 1 / 60;
/** Where each camera stands, seen from the wraith: radians to the left of its front, metres, metres up, and what it looks at. */
const PLACES: Readonly<
  Record<View, { turn: number; away: number; up: number; at: number; angle: number }>
> = {
  side: { turn: Math.PI / 2, away: 14, up: 1.7, at: 1.12, angle: 11.5 },
  front: { turn: 0, away: 14, up: 2, at: 1.12, angle: 11.5 },
  back: { turn: Math.PI - 0.12, away: 14, up: 2.4, at: 1.12, angle: 11.5 },
  /** The camera of the game: some 6 m behind the player, who stands 2 m from it. */
  player: { turn: 0.25, away: 8, up: 2, at: 1.1, angle: 26 },
  above: { turn: 0.5, away: 7, up: 6.5, at: 1.0, angle: 18 },
  close: { turn: 0.45, away: 6, up: 1.8, at: 1.55, angle: 13 },
};
/** The film shows two views, one beside the other. */
const FILM_VIEWS = [
  { turn: Math.PI / 2 - 0.2, away: 8, up: 1.5, at: 1.15, angle: 24 },
  { turn: 0.3, away: 7, up: 2, at: 1.15, angle: 30 },
] as const;

const world = new World();
const renderer = new WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
const eye = new PerspectiveCamera(20, 1, 0.1, 200);
// The game's own after-effects, since they decide whether shards and haze look good.
const post = new Post(renderer, world, eye, CURRENT_SETTINGS);

const sun = new DirectionalLight('#FFD9A0', 4.2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(1024);
sun.shadow.normalBias = 0.03;
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
const sky = new HemisphereLight('#8FB4D0', '#6B5A3E', 1.5);
const everywhere = new AmbientLight('#FFFFFF', 0.15);
const floor = new Mesh(
  new PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  // A little behind the lines, or it would hide them from afar.
  new MeshLambertMaterial({
    color: '#9A8869',
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 8,
  }),
);
floor.receiveShadow = true;
const grid: number[] = [];
for (let i = -120; i <= 120; i++) grid.push(-60, 0.002, i / 2, 60, 0.002, i / 2);
for (let i = -120; i <= 120; i++) grid.push(i / 2, 0.002, -60, i / 2, 0.002, 60);
const lines = new LineSegments(
  new BufferGeometry().setAttribute('position', new Float32BufferAttribute(grid, 3)),
  new LineBasicMaterial({ color: '#7D6D52' }),
);
world.add(sun, sun.target, sky, everywhere, floor, lines);
const day = { back: new Color('#C9B28C'), fog: new Fog('#E0BC8C', 35, 140) };
const night = { back: new Color('#141826'), fog: new Fog('#141826', 6, 30) };

const wraith = await loadWraith(
  `${import.meta.env.BASE_URL}assets/characters/`,
  createSharedUniforms(),
);
world.add(wraith.root);

function light(dark: boolean): void {
  const { back, fog } = dark ? night : day;
  world.background = back;
  world.fog = fog;
  // Moonlight stands for what little there is inside the pyramid.
  sun.color.set(dark ? '#5A6AA0' : '#FFD9A0');
  sun.intensity = dark ? 0.9 : 4.2;
  sky.intensity = dark ? 0.5 : 1.5;
  const { position } = wraith.root;
  sun.position.copy(position).add(new Vector3(-3.6, 5, -3.2));
  sun.target.position.copy(position);
}

function look(
  view: { turn: number; away: number; up: number; at: number; angle: number },
  yaw: number,
): void {
  const { x, y, z } = wraith.root.position;
  const angle = yaw + view.turn;
  eye.fov = view.angle;
  eye.position.set(x - Math.sin(angle) * view.away, y + view.up, z - Math.cos(angle) * view.away);
  eye.lookAt(x, y + view.at, z);
  eye.updateProjectionMatrix();
}

function sized(width: number, height: number): void {
  renderer.setSize(width, height, false);
  post.setSize(width, height);
  eye.aspect = width / height;
}

function canvasOf(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width, height });
  const onto = canvas.getContext('2d');
  if (!onto) throw new Error('No canvas');
  onto.fillStyle = '#FFFFFF';
  return onto;
}

function advance(play: WraithPlay): void {
  play.advance(STEP);
  play.carry(wraith.root.position, STEP);
  wraith.update(STEP, play.shown);
}

function start(play: WraithPlay): void {
  wraith.startAfresh();
  wraith.root.position.set(0, 0, 0);
  wraith.update(0, play.shown);
}

window.drawWraith = ({ name, views, pictures, across, dark, from: begins, every: apart }) => {
  const scene = SCENES.find((other) => other.name === name);
  if (!scene) throw new Error(`No movement "${name}"`);
  const [from, every] = [begins ?? scene.from ?? 0, apart ?? scene.every];
  sized(SIZE.width, SIZE.height);
  const columns = across ?? pictures;
  const down = across === undefined ? views.length : Math.ceil(pictures / across);
  const onto = canvasOf(SIZE.width * columns, SIZE.height * down);
  onto.font = '14px sans-serif';
  const play = new WraithPlay(scene);
  start(play);
  for (let picture = 0; picture < pictures; picture++) {
    while (play.time < from + picture * every - 1e-6) advance(play);
    light(dark);
    views.forEach((view, row) => {
      look(PLACES[view], play.state.yaw);
      post.render(STEP);
      const [column, line] =
        across === undefined ? [picture, row] : [picture % across, Math.floor(picture / across)];
      onto.drawImage(renderer.domElement, column * SIZE.width, line * SIZE.height);
      const { phase, seconds } = play.state;
      const label = `${name}  ${(play.time - from).toFixed(2)} s   ${phase} ${seconds.toFixed(2)}`;
      onto.fillText(label, column * SIZE.width + 8, line * SIZE.height + 17);
    });
  }
  return onto.canvas.toDataURL('image/png');
};

let film:
  { readonly play: WraithPlay; look: number; readonly onto: CanvasRenderingContext2D } | undefined;

function next(): boolean {
  if (!film) {
    film = { play: new WraithPlay(FIGHT), look: 0, onto: canvasOf(FILM.width, FILM.height) };
    film.onto.font = '600 22px sans-serif';
    start(film.play);
  }
  advance(film.play);
  advance(film.play);
  film.look += (film.play.state.yaw - film.look) * 0.05;
  return !film.play.over;
}

window.skipFilm = (pictures) => {
  for (let i = 0; i < pictures; i++) next();
};

window.drawFilm = (count) => {
  const pictures: string[] = [];
  while (pictures.length < count && next()) {
    if (!film) break;
    const { play, onto } = film;
    const width = FILM.width / 2;
    sized(width, FILM.height);
    light(false);
    FILM_VIEWS.forEach((view, i) => {
      look(view, film?.look ?? 0);
      post.render(STEP);
      onto.drawImage(renderer.domElement, i * width, 0);
    });
    const { phase, speed } = play.state;
    onto.fillText(`${phase}   ${speed.toFixed(1)} m/s`, 16, 32);
    const { revealed = 1 } = play.shown;
    onto.fillText(revealed === 0 ? 'unseen' : revealed < 1 ? 'Spirit Sight' : '', 16, 60);
    pictures.push(onto.canvas.toDataURL('image/jpeg', 0.92));
  }
  return pictures;
};

window.timeUpdates = () => {
  const play = new WraithPlay(FIGHT);
  start(play);
  let [spent, count] = [0, 0];
  while (!play.over) {
    play.advance(STEP);
    play.carry(wraith.root.position, STEP);
    const from = performance.now();
    wraith.update(STEP, play.shown);
    wraith.root.updateMatrixWorld(true);
    spent += performance.now() - from;
    count++;
  }
  return spent / count;
};
