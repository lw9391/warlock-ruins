import { render } from 'preact';
import { useRef } from 'preact/hooks';

/** What stands in front of the game while it does not run. */
export type ScreenName = 'start' | 'asking' | 'refused' | 'paused';

/** The settings that the pause screen offers, with the ends of their sliders. */
export interface Choices {
  readonly sensitivity: number;
  readonly invertY: boolean;
  readonly volume: number;
}

type Range = readonly [least: number, most: number];

export interface ScreenProps {
  readonly name: ScreenName;
  readonly choices: Choices;
  readonly range: { readonly sensitivity: Range; readonly volume: Range };
  readonly onChoice: (choices: Choices) => void;
  /** A click anywhere but on the settings. */
  readonly onPlay: () => void;
}

const HEADING: Readonly<Record<ScreenName, string>> = {
  start: 'Click to start',
  asking: 'One moment…',
  refused: 'The browser kept the mouse. Click again',
  paused: 'Paused. Click to go on',
};

/** DESIGN, section 9. */
const KEYS: readonly (readonly [key: string, does: string])[] = [
  ['W A S D, mouse', 'Move, look'],
  ['Left button', 'Cast'],
  ['Right button', 'Spirit Sight'],
  ['Space', 'Roll'],
  ['Shift', 'Sprint'],
  ['1 to 3, wheel, Q', 'Choose a spell'],
  ['R', 'Drink'],
  ['E', 'Rest at a shrine'],
  ['Esc', 'Pause'],
];

function Slider(props: {
  readonly label: string;
  readonly value: number;
  readonly range: Range;
  readonly step: number;
  readonly shown: string;
  readonly onValue: (value: number) => void;
}) {
  const [min, max] = props.range;
  return (
    <label>
      <span>{props.label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={props.step}
        value={props.value}
        onInput={(event) => {
          props.onValue(event.currentTarget.valueAsNumber);
        }}
      />
      <output>{props.shown}</output>
    </label>
  );
}

function Screen({ name, choices, range, onChoice, onPlay }: ScreenProps) {
  const settings = useRef<HTMLFormElement>(null);
  const pressedOnSettings = useRef(false);
  return (
    <div
      class="screen"
      data-name={name}
      onPointerDown={({ target }) => {
        pressedOnSettings.current = settings.current?.contains(target as Node) ?? false;
      }}
      onClick={({ detail }) => {
        // Pressed on a slider and let go beside it. A key presses the button without a pointer.
        if (detail > 0 && pressedOnSettings.current) return;
        onPlay();
      }}
    >
      <h1>{document.title}</h1>
      <button type="button">{HEADING[name]}</button>
      <div class="panels">
        <dl>
          {KEYS.map(([key, does]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
        <form
          ref={settings}
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          <Slider
            label="Mouse sensitivity"
            value={choices.sensitivity}
            range={range.sensitivity}
            step={0.05}
            shown={choices.sensitivity.toFixed(2)}
            onValue={(sensitivity) => {
              onChoice({ ...choices, sensitivity });
            }}
          />
          <Slider
            label="Volume"
            value={choices.volume}
            range={range.volume}
            step={0.05}
            shown={`${Math.round(choices.volume * 100)}%`}
            onValue={(volume) => {
              onChoice({ ...choices, volume });
            }}
          />
          <label>
            <span>Invert up and down</span>
            <input
              type="checkbox"
              checked={choices.invertY}
              onChange={(event) => {
                onChoice({ ...choices, invertY: event.currentTarget.checked });
              }}
            />
          </label>
        </form>
      </div>
    </div>
  );
}

export function showScreen(parent: HTMLElement, props: ScreenProps | null): void {
  render(props && <Screen {...props} />, parent);
}
