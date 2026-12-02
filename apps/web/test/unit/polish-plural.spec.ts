import { describe, expect, it } from 'vitest';
import { polishPlural } from '../../i18n/plural';

describe('polishPlural', () => {
  it('declines a four-form message: zero | one | few | many', () => {
    const form = (count: number) => polishPlural(count, 4);
    expect([0, 1, 2, 4, 5, 11, 12, 14, 21, 22, 24, 25, 102, 112, 122].map(form)).toEqual([
      0, 1, 2, 2, 3, 3, 3, 3, 3, 2, 2, 3, 2, 3, 2,
    ]);
  });

  it('picks a three-form message as zero | one | other', () => {
    expect([0, 1, 2, 5].map((count) => polishPlural(count, 3))).toEqual([0, 1, 2, 2]);
  });

  it('picks a two-form message as one | other', () => {
    expect([0, 1, 2].map((count) => polishPlural(count, 2))).toEqual([1, 0, 1]);
  });
});
