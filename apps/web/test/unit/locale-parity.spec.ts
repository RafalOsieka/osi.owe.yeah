import { describe, expect, it } from 'vitest';
import { BREAKDOWN_PARTS, expenseProblemSchema } from '@osi/owe-yeah-domain';
import en from '../../i18n/locales/en.json';
import pl from '../../i18n/locales/pl.json';

interface Catalog {
  readonly [key: string]: string | Catalog;
}

function isMessage(entry: string | Catalog): entry is string {
  return typeof entry === 'string';
}

// Dotted paths of every message in a catalog, e.g. `myTrips.title`.
function messagePaths(catalog: Catalog, prefix = ''): Array<string> {
  return Object.entries(catalog).flatMap(([key, entry]) =>
    isMessage(entry) ? [prefix + key] : messagePaths(entry, `${prefix}${key}.`),
  );
}

describe('locale catalogs', () => {
  it('pl has exactly the messages en has', () => {
    expect(messagePaths(pl).toSorted()).toEqual(messagePaths(en).toSorted());
  });

  it('says why for every Trip rule an Expense can break, when saved and when synced', () => {
    const paths = new Set(messagePaths(en));
    const missing = expenseProblemSchema.options.flatMap((problem) =>
      [`expense.refused.${problem}`, `sync.reason.${problem}`].filter((path) => !paths.has(path)),
    );
    expect(missing).toEqual([]);
  });

  it('names every part a share breakdown can have', () => {
    const paths = new Set(messagePaths(en));
    expect(BREAKDOWN_PARTS.filter((part) => !paths.has(`breakdown.part.${part}`))).toEqual([]);
  });
});
