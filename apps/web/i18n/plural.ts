/**
 * Which form of a Polish plural message `count` takes. A message with four forms reads
 * "zero | one | few | many": few for 2-4, 22-24, 32-34, ... (but not 12-14), many for 5-21,
 * 25-31, ... A message with fewer forms is picked as vue-i18n picks any other ("zero | one |
 * other", or "one | other"), so the messages written that way still read as before.
 */
export function polishPlural(count: number, forms: number): number {
  const n = Math.abs(count);
  if (forms < 4) {
    if (forms === 2) {
      return n === 1 ? 0 : 1;
    }
    return Math.min(n, 2);
  }
  if (n === 0) {
    return 0;
  }
  if (n === 1) {
    return 1;
  }
  const tens = n % 100;
  const ones = n % 10;
  return ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? 2 : 3;
}
