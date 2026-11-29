// PROTOTYPE, throw away. Seeds one Trip with six Participants into a running dev app and
// prints its Trip link, for trying the people-screen prototype by hand.
//
//   node tools/screenshots/src/prototype-seed.ts [baseUrl=http://localhost:3000]
import { randomBytes } from 'node:crypto';
import {
  SYNC_SCHEMA_HEADER,
  SYNC_SCHEMA_VERSION,
  TRIP_TOKEN_HEADER,
  type SyncChange,
} from '@osi/owe-yeah-domain';
import { v7 as uuidv7 } from 'uuid';

const [base = 'http://localhost:3000'] = process.argv.slice(2);
const id = uuidv7();
const token = randomBytes(32).toString('base64url');
const deviceId = uuidv7();
const people = ['Ania', 'Tomek', 'Marta', 'Kasia', 'Ola', 'Bartek'].map((name) => ({ id: uuidv7(), name }));
const changes: SyncChange[] = [
  { id: uuidv7(), claimId: null, deviceId, kind: 'trip', trip: { name: 'Croatia 2026', currency: 'EUR' } },
  ...people.map((participant) => ({
    id: uuidv7(),
    claimId: null,
    deviceId,
    kind: 'participant' as const,
    participant,
    removed: false,
  })),
];
const response = await fetch(`${base}/api/trips/${id}/push`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    [TRIP_TOKEN_HEADER]: token,
    [SYNC_SCHEMA_HEADER]: String(SYNC_SCHEMA_VERSION),
  },
  body: JSON.stringify({ changes }),
});
if (!response.ok) throw new Error(`push ${response.status}: ${await response.text()}`);
console.log(`${base}/trips/${id}#${token}`);
console.log(id);
