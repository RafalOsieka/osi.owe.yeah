import { describe, expect, it } from 'vitest';
import { peopleOf } from '../../app/utils/roles';
import { participant } from '../e2e/harness/trip-builders';

describe('peopleOf', () => {
  it('lists the Owner, then Admins, then other Accounts, then those without one, each in Trip order', () => {
    const marta = participant('Marta');
    const kasia = participant('Kasia');
    const tomek = participant('Tomek');
    const ania = participant('Ania');
    const ola = participant('Ola');
    const bartek = participant('Bartek');

    const people = peopleOf({
      participants: [marta, kasia, tomek, ania, ola, bartek],
      accounts: [
        { participantId: marta.id, role: null },
        { participantId: tomek.id, role: 'admin' },
        { participantId: ania.id, role: 'owner' },
        { participantId: bartek.id, role: 'admin' },
      ],
    });

    expect(people.withAccount).toEqual([
      { participant: ania, role: 'owner' },
      { participant: tomek, role: 'admin' },
      { participant: bartek, role: 'admin' },
      { participant: marta, role: null },
    ]);
    expect(people.withoutAccount).toEqual([kasia, ola]);
  });
});
