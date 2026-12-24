import { render } from 'preact';
import { useState } from 'preact/hooks';
import { cells, COLUMNS, comparisonText, facts, notes, type Comparison } from './compare-text.ts';

export interface Progress {
  /** What is measured now. */
  readonly name: string;
  readonly step: number;
  readonly steps: number;
  /** The page is hidden, or another window is in front. */
  readonly away: boolean;
  readonly secondsLeft: number | undefined;
}

function timeLeft(seconds: number): string {
  const tens = Math.ceil(seconds / 10) * 10;
  const minutes = Math.floor(tens / 60);
  return `${minutes > 0 ? `${minutes} min ` : ''}${tens % 60} s`;
}

export function showProgress(parent: HTMLElement, progress: Progress): void {
  const { name, step, steps, away, secondsLeft } = progress;
  render(
    <div class="perf progress" role="status">
      {away ? (
        <strong>The test is waiting. Click on the picture to go on.</strong>
      ) : (
        <strong>Speed test running. Please leave this page alone.</strong>
      )}
      <p>
        {step} of {steps}: {name}
        {secondsLeft === undefined ? '' : `. About ${timeLeft(secondsLeft)} left`}
      </p>
      <p>Keep the laptop plugged in. No other windows and no screenshots until the table shows.</p>
    </div>,
    parent,
  );
}

function CopyButton({ text }: { readonly text: string }) {
  const [label, setLabel] = useState('Copy as text');
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copied');
    } catch {
      setLabel('Not allowed here. Take a screenshot');
    }
  };
  return (
    <button type="button" onClick={() => void copy()}>
      {label}
    </button>
  );
}

function ComparisonTable({ comparison }: { readonly comparison: Comparison }) {
  const { rows } = comparison;
  return (
    <div class="comparison">
      <table>
        <thead>
          <tr>
            {COLUMNS.map((name) => (
              <th key={name}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const newGroup = row.group !== rows[i - 1]?.group;
            return (
              <tr key={row.name} class={newGroup ? 'new-group' : undefined}>
                {cells(row).map((text, column) => (
                  <td key={COLUMNS[column]} class={text === 'within noise' ? 'faint' : undefined}>
                    {text}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <section>
        <h1>Speed test finished</h1>
        <dl>
          {facts(comparison).map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {notes(comparison).map((note) => (
          <p key={note}>{note}</p>
        ))}
        <CopyButton text={comparisonText(comparison)} />
      </section>
    </div>
  );
}

export function showComparison(parent: HTMLElement, comparison: Comparison): void {
  render(<ComparisonTable comparison={comparison} />, parent);
}
