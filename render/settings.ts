/**
 * How the picture is made. The game always uses `CURRENT_SETTINGS`. The speed test (`?perf=compare`)
 * changes one thing at a time, to see what each costs.
 */
export interface RenderSettings {
  // What is drawn.
  readonly sunShadows: boolean;
  readonly bloom: boolean;
  readonly pointLights: boolean;
  readonly grain: boolean;
  /** Edge smoothing, colour and vignette. */
  readonly finish: boolean;
  /** Without it the last picture of the world is kept, and only the after-effects are drawn. */
  readonly world: boolean;

  // How it is drawn. The other values look the same, or nearly.
  /**
   * `material`: Three's order, which draws the floor before what stands on it, so that much of it
   * is worked out for nothing. `near-first`: near things, then those behind them, then the sky.
   * `depth-first`: everything twice, first only its depth, so that nothing hidden is coloured.
   */
  readonly drawOrder: 'material' | 'near-first' | 'depth-first';
  /** Three samples blend the grain from three sides; one takes the side a surface faces most. */
  readonly grainSamples: 3 | 1;
  /** The grain is grey, so one channel holds all of it. */
  readonly grainChannels: 4 | 1;
  /** Reads the light pattern also in zones that have none. */
  readonly unusedLightPattern: boolean;
  readonly shadowSamples: 5 | 1;
  /**
   * Three also fills a colour texture next to the depths of the shadow map. Nothing reads it. Off
   * only stops the drawing: Three cannot do without the texture and still clears it every frame, so
   * a shadow map really without colours could save a little more.
   */
  readonly shadowMapColour: boolean;
  /** The bloom's largest buffer is the picture's size divided by this. */
  readonly bloomDivisor: 2 | 4;
  /** Adds the bloom, maps the tones and finishes in one pass instead of three. */
  readonly singleLastPass: boolean;
  /** Clears, tests and writes depths in the after-effects, where they mean nothing. */
  readonly spareDepth: boolean;
  /** Bytes for the colour of a pixel in the after-effects. */
  readonly colourBytes: 8 | 4;
}

/** Three's ways, as the game was drawn until the measurements of task 0.8 (docs/PLAN.md). */
export const FORMER_SETTINGS: RenderSettings = {
  sunShadows: true,
  bloom: true,
  pointLights: true,
  grain: true,
  finish: true,
  world: true,
  drawOrder: 'material',
  grainSamples: 3,
  grainChannels: 4,
  unusedLightPattern: true,
  shadowSamples: 5,
  shadowMapColour: true,
  bloomDivisor: 2,
  singleLastPass: false,
  spareDepth: true,
  colourBytes: 8,
};

export const CURRENT_SETTINGS: RenderSettings = {
  ...FORMER_SETTINGS,
  drawOrder: 'near-first',
  grainSamples: 1,
  grainChannels: 1,
  unusedLightPattern: false,
  shadowSamples: 1,
  bloomDivisor: 4,
  singleLastPass: true,
  spareDepth: false,
  colourBytes: 4,
};
