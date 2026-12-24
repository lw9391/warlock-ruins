import { expect, it } from 'vitest';
import { browserName } from './browser-name.ts';

it('tells browsers apart although they claim to be each other', () => {
  const chrome =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  expect(browserName(chrome)).toBe('Chrome 143');
  expect(browserName(`${chrome} Edg/143.0.0.0`)).toBe('Edge 143');
  expect(browserName('Mozilla/5.0 (Windows NT 10.0; rv:146.0) Gecko/20100101 Firefox/146.0')).toBe(
    'Firefox 146',
  );
  expect(browserName('something else')).toBe('something else');
});
