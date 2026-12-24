import { render } from 'preact';

export interface PerfNumbers {
  readonly framesPerSecond: number;
  readonly frameMilliseconds: number;
  readonly slowestMilliseconds: number;
  readonly workMilliseconds: number;
  readonly gpuMilliseconds: number | undefined;
  readonly gpuName: string;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly textureMegabytes: number;
  readonly bufferMegabytes: number;
  readonly width: number;
  readonly height: number;
  readonly zone: string;
}

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });
const oneDigit = new Intl.NumberFormat('en', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function PerfOverlay({ numbers }: { readonly numbers: PerfNumbers }) {
  const milliseconds = (value: number): string => `${oneDigit.format(value)} ms`;
  const rows: readonly (readonly [string, string])[] = [
    ['Frames per second', oneDigit.format(numbers.framesPerSecond)],
    ['Frame time', milliseconds(numbers.frameMilliseconds)],
    ['Slowest 1 in 100', milliseconds(numbers.slowestMilliseconds)],
    ['Processor work', milliseconds(numbers.workMilliseconds)],
    [
      'Graphics card work',
      numbers.gpuMilliseconds === undefined
        ? 'not available'
        : milliseconds(numbers.gpuMilliseconds),
    ],
    ['Draw calls', whole.format(numbers.drawCalls)],
    ['Triangles', whole.format(numbers.triangles)],
    ['Textures', `${whole.format(numbers.textureMegabytes)} MB`],
    ['Screen buffers', `${whole.format(numbers.bufferMegabytes)} MB`],
    ['Picture', `${numbers.width} × ${numbers.height}`],
    ['Zone light', numbers.zone],
    ['Graphics card', numbers.gpuName],
  ];
  return (
    <dl class="perf">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function showPerf(parent: HTMLElement, numbers: PerfNumbers): void {
  render(<PerfOverlay numbers={numbers} />, parent);
}

/** A message in place of the game: while loading, or when it cannot start. */
export function showMessage(parent: HTMLElement, message: string | null): void {
  render(
    message === null ? null : (
      <div class="message" role="status">
        <h1>{document.title}</h1>
        <p>{message}</p>
      </div>
    ),
    parent,
  );
}
