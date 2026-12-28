import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import {
  expenseKind,
  expenseProblems,
  expenseSchema,
  expenseTimeFromLocal,
  groupByLocalDay,
  localDateTime,
  tripCurrencyLocked,
} from '@osi/owe-yeah-domain';
import type {
  Expense,
  LineItem,
  Repayment,
  SplitExpense,
  TripWithParticipants,
} from '@osi/owe-yeah-domain';
import { localDay } from '../src/expense.ts';

const kasia = { id: '019a2b3c-4d5e-7f00-8a1b-000000000001', name: 'Kasia' };
const ania = { id: '019a2b3c-4d5e-7f00-8a1b-000000000002', name: 'Ania' };
const trip: TripWithParticipants = {
  id: '019a2b3c-4d5e-7f00-8a1b-2c3d4e5f6a7b',
  name: 'Croatia 2026',
  currency: 'EUR',
  participants: [kasia, ania],
};

const both = { mode: 'even' as const, participantIds: [kasia.id, ania.id] };

const lidl: Expense = {
  id: '019a2b3c-4d5e-7f00-8a1b-0000000000e1',
  title: 'Lidl Rovinj',
  currency: 'EUR',
  time: { instant: '2026-07-14T21:30:00Z', zone: 'Europe/Zagreb' },
  mainPayerId: kasia.id,
  lineItems: [
    {
      name: '',
      unitPrice: 2450,
      quantity: 1,
      split: { mode: 'even', participantIds: [kasia.id, ania.id] },
    },
  ],
};

const repayment: Expense = {
  id: '019a2b3c-4d5e-7f00-8a1b-0000000000e5',
  title: 'Repayment',
  currency: 'EUR',
  time: { instant: '2026-07-15T08:00:00Z', zone: 'Europe/Zagreb' },
  mainPayerId: ania.id,
  recipientId: kasia.id,
  amount: 1225,
};

describe('tripCurrencyLocked', () => {
  it('locks the Trip currency once the Trip has a Repayment', () => {
    expect(tripCurrencyLocked([lidl, repayment])).toBe(true);
  });

  it('leaves the Trip currency free while the Trip has no Repayment', () => {
    expect(tripCurrencyLocked([lidl])).toBe(false);
    expect(tripCurrencyLocked([])).toBe(false);
  });
});

describe('expenseSchema', () => {
  it('accepts a plain Expense and keeps its instant in UTC', () => {
    const sent = { ...lidl, time: { instant: '2026-07-14T23:30:00+02:00', zone: 'Europe/Zagreb' } };
    expect(expenseSchema.parse(sent)).toEqual(lidl);
  });

  it('accepts Income: a plain Expense whose amount is negative', () => {
    const refund: Expense = {
      ...lidl,
      lineItems: [{ ...lidl.lineItems[0]!, unitPrice: -480 }],
    };
    expect(expenseSchema.parse(refund)).toEqual(refund);
  });

  it('reads an Expense saved before Receipts as one unnamed unit', () => {
    const { name: _name, quantity: _quantity, ...saved } = lidl.lineItems[0]!;
    expect(expenseSchema.parse({ ...lidl, lineItems: [saved] })).toEqual(lidl);
  });

  it('keeps a Line discount and a Receipt discount as entered', () => {
    const discounted: Expense = {
      ...lidl,
      lineItems: [{ ...lidl.lineItems[0]!, discount: { kind: 'amount', amount: 100 } }],
      discount: { kind: 'percent', basisPoints: 1250 },
    };
    expect(expenseSchema.parse(discounted)).toEqual(discounted);
  });

  it('accepts a Repayment: one payer, one recipient and an amount, with no Line items', () => {
    expect(expenseSchema.parse(repayment)).toEqual(repayment);
  });

  it.each([
    ['a blank title', { ...lidl, title: '  ' }],
    ['an unknown time zone', { ...lidl, time: { ...lidl.time, zone: 'Mars/Olympus' } }],
    ['a time without an offset', { ...lidl, time: { ...lidl.time, instant: '2026-07-14T21:30' } }],
    ['no Line item', { ...lidl, lineItems: [] }],
    ['a fractional amount', { ...lidl, lineItems: [{ ...lidl.lineItems[0], unitPrice: 24.5 }] }],
    ['a zero amount', { ...lidl, lineItems: [{ ...lidl.lineItems[0], unitPrice: 0 }] }],
    ['a zero discount', { ...lidl, discount: { kind: 'amount', amount: 0 } }],
    ['a fractional percent', { ...lidl, discount: { kind: 'percent', basisPoints: 12.5 } }],
    ['a quantity of zero', { ...lidl, lineItems: [{ ...lidl.lineItems[0], quantity: 0 }] }],
    ['a fractional quantity', { ...lidl, lineItems: [{ ...lidl.lineItems[0], quantity: 1.5 }] }],
    [
      'a Participant ticked twice',
      {
        ...lidl,
        lineItems: [
          {
            name: '',
            unitPrice: 2450,
            quantity: 1,
            split: { mode: 'even', participantIds: [ania.id, ania.id] },
          },
        ],
      },
    ],
    ['a Repayment of nothing', { ...repayment, amount: 0 }],
    ['a Repayment without a recipient', { ...repayment, recipientId: undefined }],
  ])('rejects %s', (_, sent) => {
    expect(expenseSchema.safeParse(sent).success).toBe(false);
  });
});

describe('expenseKind', () => {
  const income: Expense = { ...lidl, lineItems: [{ ...lidl.lineItems[0]!, unitPrice: -480 }] };
  const shopping: Expense = {
    ...lidl,
    lineItems: [
      { name: 'Water 1.5l', unitPrice: 29, quantity: 6, split: both },
      { name: 'Bread', unitPrice: 250, quantity: 1, split: both },
    ],
  };
  const refunds: Expense = {
    ...lidl,
    lineItems: [
      { name: 'Water 1.5l', unitPrice: 29, quantity: 1, split: both },
      { name: '', unitPrice: -500, quantity: 1, split: both },
    ],
  };

  it.each([
    ['a plain Expense', lidl, 'plain'],
    ['Income: one Line item of negative amount', income, 'income'],
    ['a Receipt', shopping, 'receipt'],
    ['a Receipt whose Deposit refunds outweigh its goods', refunds, 'receipt'],
    ['a Repayment', repayment, 'repayment'],
  ])('names %s', (_, expense, kind) => {
    expect(expenseKind(expense).kind).toBe(kind);
  });

  it('narrows the Expense to its kind, keeping what else it carries', () => {
    type Read = Expense & { deleted: boolean };
    const narrowed = (read: Read) => {
      const kinded = expenseKind(read);
      if (kinded.kind === 'repayment') {
        expectTypeOf(kinded.expense).toExtend<Repayment & { deleted: boolean }>();
      } else if (kinded.kind === 'receipt') {
        expectTypeOf(kinded.expense).toExtend<SplitExpense & { deleted: boolean }>();
      } else {
        expectTypeOf(kinded.expense).toExtend<{ lineItems: [LineItem]; deleted: boolean }>();
      }
      return kinded;
    };
    expect(narrowed({ ...repayment, deleted: true })).toEqual({
      kind: 'repayment',
      expense: { ...repayment, deleted: true },
    });
  });
});

const inZagreb = (instant: string): Expense => ({
  ...lidl,
  time: { instant, zone: 'Europe/Zagreb' },
});

describe('expenseProblems', () => {
  it('finds nothing wrong with an Expense that fits the Trip', () => {
    expect(expenseProblems(lidl, trip)).toEqual([]);
  });

  it('refuses a Main payer or a ticked Participant who is not in the Trip', () => {
    const stranger = '019a2b3c-4d5e-7f00-8a1b-000000000099';
    const expense: Expense = {
      ...lidl,
      mainPayerId: stranger,
      lineItems: [
        {
          name: '',
          unitPrice: 2450,
          quantity: 1,
          split: { mode: 'even', participantIds: [stranger] },
        },
      ],
    };
    expect(expenseProblems(expense, trip)).toEqual(['unknownMainPayer', 'unknownParticipant']);
  });

  it('refuses a Repayment to someone not in the Trip, or to its own payer', () => {
    const stranger = '019a2b3c-4d5e-7f00-8a1b-000000000099';
    expect(expenseProblems(repayment, trip)).toEqual([]);
    expect(expenseProblems({ ...repayment, recipientId: stranger }, trip)).toEqual([
      'unknownParticipant',
    ]);
    expect(expenseProblems({ ...repayment, recipientId: ania.id }, trip)).toEqual([
      'repaymentToSelf',
    ]);
  });

  describe('when an Expense can have happened', () => {
    const now = '2026-07-15T12:00:00Z';
    it("takes Frankfurter's first day, 4 January 1999, in the Expense's own zone", () => {
      // 00:30 on 4 January in Zagreb, still 3 January in UTC.
      expect(expenseProblems(inZagreb('1999-01-03T23:30:00Z'), trip, now)).toEqual([]);
      expect(expenseProblems(inZagreb('1999-01-03T22:30:00Z'), trip, now)).toEqual([
        'timeOutOfRange',
      ]);
    });

    it('takes a time up to a year ahead, and no later', () => {
      expect(expenseProblems(inZagreb('2027-07-15T12:00:00Z'), trip, now)).toEqual([]);
      expect(expenseProblems(inZagreb('2027-07-15T12:01:00Z'), trip, now)).toEqual([
        'timeOutOfRange',
      ]);
      expect(
        expenseProblems({ ...repayment, time: inZagreb('2030-01-01T00:00:00Z').time }, trip, now),
      ).toEqual(['timeOutOfRange']);
    });
  });

  describe('a Manual rate no rate can make', () => {
    const inDollars: Expense = { ...lidl, currency: 'USD' };
    const charged = { kind: 'charged' as const, amount: 2100, currency: 'EUR' as const };

    it('is fine targeting the Trip currency on a foreign Expense', () => {
      expect(expenseProblems({ ...inDollars, manualRate: charged }, trip)).toEqual([]);
      const rate = { kind: 'rate' as const, rate: '0.86', currency: 'EUR' as const };
      expect(expenseProblems({ ...inDollars, manualRate: rate }, trip)).toEqual([]);
    });

    it('refuses an amount charged when the total is zero', () => {
      const evenedOut: Expense = {
        ...inDollars,
        manualRate: charged,
        lineItems: [
          { name: 'Water', unitPrice: 500, quantity: 1, split: both },
          { name: '', unitPrice: -500, quantity: 1, split: both },
        ],
      };
      expect(expenseProblems(evenedOut, trip)).toEqual(['chargedWithoutTotal']);
    });

    it("refuses one targeting the Expense's own currency", () => {
      const rate = { kind: 'rate' as const, rate: '1.1', currency: 'EUR' as const };
      expect(expenseProblems({ ...lidl, manualRate: rate }, trip)).toEqual([
        'manualRateToOwnCurrency',
      ]);
      expect(expenseProblems({ ...repayment, manualRate: charged }, trip)).toEqual([
        'manualRateToOwnCurrency',
      ]);
    });
  });
});

const at = (id: string, instant: string, zone: string): Expense => ({
  ...lidl,
  id,
  time: { instant, zone },
});

describe('Expense time', () => {
  it("reads the Expense's local day in its own zone, not the device's", () => {
    // 21:30 UTC is already the next day in Tokyo.
    expect(localDay(lidl.time)).toBe('2026-07-14');
    expect(localDay({ ...lidl.time, zone: 'Asia/Tokyo' })).toBe('2026-07-15');
  });

  it('groups Expenses by their own local day, newest first', () => {
    const lunch = at(
      '019a2b3c-4d5e-7f00-8a1b-0000000000e2',
      '2026-07-14T10:00:00Z',
      'Europe/Zagreb',
    );
    const dinner = at(
      '019a2b3c-4d5e-7f00-8a1b-0000000000e3',
      '2026-07-14T18:00:00.5Z',
      'Europe/Zagreb',
    );
    // Earlier than dinner in UTC, but already 15 July where it happened.
    const tokyo = at('019a2b3c-4d5e-7f00-8a1b-0000000000e4', '2026-07-14T16:00:00Z', 'Asia/Tokyo');

    expect(groupByLocalDay([lunch, tokyo, dinner])).toEqual([
      { day: '2026-07-15', expenses: [tokyo] },
      { day: '2026-07-14', expenses: [dinner, lunch] },
    ]);
  });

  it('turns a local date and time in a zone into a UTC instant, and back', () => {
    const time = expenseTimeFromLocal('2026-07-14T23:30', 'Europe/Zagreb');
    expect(time).toEqual(lidl.time);
    expect(localDateTime(time)).toBe('2026-07-14T23:30');
  });
});
