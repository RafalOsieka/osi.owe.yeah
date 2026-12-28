import { describe, expect, it } from 'vitest';
import { returnPath } from '../../server/accounts/sign-in';

describe('returnPath', () => {
  it('keeps a path of the app, with its query', () => {
    expect(returnPath('/trips/abc/balances?tab=1')).toBe('/trips/abc/balances?tab=1');
  });

  it.each([
    'https://evil.example/',
    '//evil.example/trips',
    String.raw`/\evil.example`,
    '/.//evil.example',
    '/%2e%2e//evil.example',
    '/a/..//evil.example',
    'trips',
    '',
  ])('turns %s, which leaves the app, into the app itself', (value) => {
    expect(returnPath(value)).toBe('/');
  });
});
