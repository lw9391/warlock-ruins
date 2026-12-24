import { describe, expect, it } from 'vitest';
import { GpuTimer, type GpuTime } from './gpu-timer.ts';

const AVAILABLE = 1;
const RESULT = 2;
const DISJOINT = 3;

/** A graphics card whose results arrive when the test says so. The real one is missing here. */
class FakeCard {
  readonly QUERY_RESULT_AVAILABLE = AVAILABLE;
  readonly QUERY_RESULT = RESULT;
  readonly queries: { milliseconds?: number; deleted: boolean }[] = [];
  disjoint = false;
  open = 0;
  readonly #hasTimer: boolean;

  constructor(hasTimer = true) {
    this.#hasTimer = hasTimer;
  }

  getExtension() {
    return this.#hasTimer ? { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: DISJOINT } : null;
  }
  createQuery() {
    const query = { deleted: false };
    this.queries.push(query);
    return query;
  }
  beginQuery() {
    this.open++;
  }
  endQuery() {
    this.open--;
  }
  getQueryParameter(query: { milliseconds?: number }, name: number) {
    if (name === AVAILABLE) return query.milliseconds !== undefined;
    return (query.milliseconds ?? 0) * 1e6;
  }
  getParameter() {
    const { disjoint } = this;
    // Reading the mark clears it, as in the real one.
    this.disjoint = false;
    return disjoint;
  }
  deleteQuery(query: { deleted: boolean }) {
    query.deleted = true;
  }
  /** The result of the picture with this number is there. */
  finish(picture: number, milliseconds: number) {
    const query = this.queries[picture - 1];
    if (query) query.milliseconds = milliseconds;
  }
}

function set(card: FakeCard) {
  const timer = new GpuTimer(card as unknown as WebGL2RenderingContext);
  const times: GpuTime[] = [];
  timer.onTime = (time) => times.push(time);
  const draw = (picture: number): void => {
    timer.begin(picture);
    timer.end();
  };
  return { timer, times, draw };
}

describe('the GPU timer', () => {
  it('gives late results to the picture they belong to', () => {
    const card = new FakeCard();
    const { timer, times, draw } = set(card);
    [1, 2, 3].forEach(draw);
    expect(times).toEqual([]);
    card.finish(1, 20);
    card.finish(2, 30);
    draw(4);
    expect(times).toEqual([
      { picture: 1, milliseconds: 20 },
      { picture: 2, milliseconds: 30 },
    ]);
    expect(timer.milliseconds).toBe(30);
    expect(card.queries.map(({ deleted }) => deleted)).toEqual([true, true, false, false]);
    expect(card.open).toBe(0);
  });

  it('throws away everything that was on its way when the clock changed', () => {
    const card = new FakeCard();
    const { timer, times, draw } = set(card);
    [1, 2, 3].forEach(draw);
    card.finish(1, 20);
    card.disjoint = true;
    draw(4);
    expect(times).toEqual([1, 2, 3].map((picture) => ({ picture, milliseconds: undefined })));
    expect(timer.milliseconds).toBeUndefined();
    // The next picture is measured again.
    card.finish(4, 21);
    draw(5);
    expect(times.at(-1)).toEqual({ picture: 4, milliseconds: 21 });
  });

  it('stops asking when no results come', () => {
    const card = new FakeCard();
    const { draw } = set(card);
    for (let picture = 1; picture <= 50; picture++) draw(picture);
    expect(card.queries.length).toBeLessThan(12);
    expect(card.open).toBe(0);
  });

  it('does nothing without the extension', () => {
    const card = new FakeCard(false);
    const { timer, times, draw } = set(card);
    [1, 2].forEach(draw);
    expect(timer.available).toBe(false);
    expect(card.queries).toEqual([]);
    expect(times).toEqual([]);
  });
});
