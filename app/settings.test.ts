import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings.ts';

/** A store that holds this text under every key. */
const holding = (text: string | null) => () => ({ getItem: () => text, setItem: () => undefined });
const broken = (): never => {
  throw new Error('Storage is switched off');
};

describe('settings', () => {
  it('come back as they were saved, under a key of this game', () => {
    const kept = new Map<string, string>();
    const store = () => ({
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    });
    const settings = { sensitivity: 2.5, invertY: true, volume: 0 };
    saveSettings(store, settings);
    expect(loadSettings(store)).toEqual(settings);
    expect([...kept.keys()].every((key) => key.startsWith('warlock-ruins:'))).toBe(true);
  });

  it.each([null, '', '{', '7', 'null', '[]', '{"sensitivity":"fast","volume":null}'])(
    'are the normal ones when the store holds %s',
    (text) => {
      expect(loadSettings(holding(text))).toEqual(DEFAULT_SETTINGS);
    },
  );

  it('stay within what the sliders allow', () => {
    const text = '{"sensitivity":-9,"volume":40,"invertY":1}';
    expect(loadSettings(holding(text))).toEqual({ sensitivity: 0.2, invertY: false, volume: 1 });
  });

  it('do without a store', () => {
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(() => {
      saveSettings(broken, DEFAULT_SETTINGS);
    }).not.toThrow();
  });
});
