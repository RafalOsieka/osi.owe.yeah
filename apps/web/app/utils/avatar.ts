import type { ServerTrip } from '@osi/owe-yeah-domain';

/**
 * The avatar colors a Participant can get, in an order that keeps neighbours far apart on the
 * colour wheel: an opaque soft tint with the initial in a deeper shade of the same hue (orange's
 * a brown, so it never reads as the owing red), and in
 * dark mode the hue mixed into the card colour with a light initial. Written out in full so
 * Tailwind finds the classes. Identity tints are the one exception to the app's few colours,
 * so none is green or red (money coming back, owing), amber (needs attention) or grey (Settled).
 */
export const AVATAR_COLORS = [
  'bg-sky-100 text-sky-800 dark:bg-[color-mix(in_oklab,var(--color-sky-500)_28%,var(--ui-bg))] dark:text-sky-200',
  'bg-orange-100 text-amber-900 dark:bg-[color-mix(in_oklab,var(--color-orange-500)_28%,var(--ui-bg))] dark:text-orange-200',
  'bg-violet-100 text-violet-800 dark:bg-[color-mix(in_oklab,var(--color-violet-500)_28%,var(--ui-bg))] dark:text-violet-200',
  'bg-cyan-100 text-cyan-800 dark:bg-[color-mix(in_oklab,var(--color-cyan-500)_28%,var(--ui-bg))] dark:text-cyan-200',
  'bg-purple-100 text-purple-800 dark:bg-[color-mix(in_oklab,var(--color-purple-500)_28%,var(--ui-bg))] dark:text-purple-200',
  'bg-indigo-100 text-indigo-800 dark:bg-[color-mix(in_oklab,var(--color-indigo-500)_28%,var(--ui-bg))] dark:text-indigo-200',
] as const;

export type AvatarColor = (typeof AVATAR_COLORS)[number];

/** The first character of a name, uppercased, as an avatar or a tile shows it. */
export function initialOf(name: string): string {
  return Array.from(name)[0]?.toLocaleUpperCase() ?? '';
}

/**
 * The avatar color picked from an id alone, so every device shows the same one: for a
 * Participant the Trip doesn't know, or one shown outside a Trip. The whole id is hashed: ids
 * created in the same millisecond share their start.
 */
export function avatarColor(id: string): AvatarColor {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]!;
}

/**
 * Tints for a set of ids that don't repeat while a free one is left, e.g. the Trip tiles on
 * My Trips. The ids go in order (UUIDv7s, so oldest first, the same on every device) and take
 * the palette in its order, so the first few are as far apart in hue as it allows, then the
 * palette again. A newer id never changes the tint of an older one.
 */
export function distinctAvatarColors(ids: readonly string[]): Map<string, AvatarColor> {
  return new Map(
    ids.toSorted().map((id, index) => [id, AVATAR_COLORS[index % AVATAR_COLORS.length]!]),
  );
}

/**
 * The avatar colors of a Trip's Participants, by their place among everyone the Trip has had,
 * removed ones included (`distinctAvatarColors`): removing or restoring someone recolours
 * nobody, and every device shows the same colors once synced.
 */
export function participantAvatarColors({
  participants,
  removedParticipants,
}: Pick<ServerTrip, 'participants' | 'removedParticipants'>): Map<string, AvatarColor> {
  return distinctAvatarColors([...participants, ...removedParticipants].map(({ id }) => id));
}
