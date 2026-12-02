# UI guidelines

Read in full before building or changing a screen. Paths are relative to `apps/web/app/` unless they start at the repo root.

## Before you start

- `apps/web` is the only app with a UI. Components, composables and `utils/` are auto-imported (no import line). They build on Nuxt UI 4 (`U*`, themed in `app.config.ts`) and the Tailwind 4 tokens in `assets/css/main.css`.
- Use an existing component; copy markup only from the model screens named here. A missing component, variant, colour or size is a question for the developer, never a one-off in the screen.
- Every string goes through `$t`, in both `apps/web/i18n/locales/en.json` and `pl.json`.
- Check in a browser, not from the source: run the app (`AGENTS.md` Setup), sign in through the stand-in provider, open the screen at 390 px in light and dark, and offline if it uses the server. Restart `vp run dev` after adding an icon (icons are bundled at startup). Make data through the UI; a second person is a `PUT /person` on the stand-in.

## Shape

- Phone first: designed at 390 px, one-handed; one column (`max-w-120`), no breakpoints.
- Each page wraps itself in a layout (`<NuxtLayout name>`, `layouts/`):
  - `default`, a plain header with the page's title and the Account's avatar (signed out, a ⋯ menu with the colour mode): My Trips, sign-in, an Invitation, not found, and a Trip that can't be shown (`pages/trips/[id].vue`, `components/ReadOnlyTrip.vue`).
  - `trip`, the Trip's header (the Trip, who you are, the sync status) over the tab bar Expenses · Balances · Trip: only the three tabs, which set `definePageMeta({ scrollToTop: false, readOnly: true })` and call `useKeptScroll()`.
  - `form`, full screen with back or close: everything else, Your Account and the legal pages included. `title`, `parent` (back from a deep link), `close` for create forms, `#actions` top right, the main action in `#action` fixed at the bottom, and the `viewTransition` meta as in `pages/trips/new.vue`.
- Under `pages/trips/[id]`, `readOnly: true` in the meta shows a page in a Trip seen read-only; it then hides editing while `useOpenTrip().readOnly` is set.
- Cards on a soft canvas (raised in dark mode): related rows share one `card` with `divide-y divide-default overflow-hidden`, each row a `card-row`, under an `h2.section-heading`; sections are `mt-7` apart (`pages/trips/[id]/settings.vue`).
- Tabs lead with: Expenses, newest day first with each day's spending; Balances, yours and its Suggested Repayments, then everyone's; Trip, the People card, then the Trip, then this device.
- The privacy notice and the terms (`LegalLinks`) show only at the bottom of the signed-out screens (`SignInScreen`, every refusal included) and of Your Account: not on My Trips, the Trip tabs or the `form` pages. They open without signing in.
- Forms lead with what is always filled in (the amount, then the title, who paid, for whom); rare options (Money received, Itemise as a Receipt) come last.

## Components

| Component                             | Use for                                                                               | Not for                                                                             | Source                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| `card`, `card-row`, `section-heading` | A group of rows; a tappable row in it; the group's label                              | `UCard` (unused)                                                                    | `assets/css/main.css`                             |
| `card-action`                         | A card's one compact action in its last row: centred primary text (Invite)            | Rows that open a page or a sheet: `card-row`                                        | `assets/css/main.css`                             |
| `AccountAvatar`                       | The Account's initial: My Trips' header, Your Account                                 | Participants: `ParticipantAvatar`                                                   | `components/AccountAvatar.vue`                    |
| `ParticipantAvatar`                   | Beside a Participant's name                                                           | A row of faces: `ParticipantFaces`                                                  | `components/ParticipantAvatar.vue`                |
| `ParticipantFaces`                    | The first faces of a Trip and "+N"                                                    | A list of people with names                                                         | `components/ParticipantFaces.vue`                 |
| `TripTile`                            | A Trip's initial leading its row                                                      | Participants: `ParticipantAvatar`                                                   | `components/TripTile.vue`                         |
| `YouBadge`                            | After your own name                                                                   | Replacing "you" in copy                                                             | `components/YouBadge.vue`                         |
| `RoleBadge`                           | Owner or Admin after a name: neutral `soft`, `text-toned`, a `ring-default` hairline  | Other statuses: `UBadge`                                                            | `components/RoleBadge.vue`                        |
| `UBadge` `subtle`                     | A row's status: Conflict (`warning`), not synced (`neutral`)                          | Roles, "you"                                                                        | `pages/trips/[id]/deleted.vue`                    |
| `SyncMark`                            | The sync status: a cloud, amber dot while not synced                                  | Other statuses                                                                      | `layouts/trip.vue`                                |
| `AttentionNote`                       | Needs attention (amber): a Conflict, unassigned value, a change that would be lost    | Errors, news from sync (`NoticeItem`)                                               | `components/AttentionNote.vue`                    |
| `UAlert` `error`                      | A refused action, next to its button                                                  | A passing failure: toast                                                            | `components/ExpenseForm.vue`                      |
| `useToast()`                          | An action's outcome: `icon: 'i-lucide-check'`, or `color: 'error'`, or an Undo action | What must stay on screen                                                            | `pages/trips/[id]/expenses/[expenseId]/index.vue` |
| `UEmpty`                              | Nothing to show, a failed load; `variant="naked"` in `form`                           | A first-use welcome: `WelcomeState`                                                 | `pages/trips/[id]/deleted.vue`                    |
| `WelcomeState`                        | An empty list's first use, with the action that starts it                             | Nothing to show without a first step: `UEmpty`                                      | `pages/trips/[id]/index.vue`                      |
| `ConfirmSheet`                        | Asking before one action; `destructive` for what can't be taken back                  | A sheet with a form or several steps: its own `*Sheet.vue`                          | `pages/trips/[id]/people/[participantId].vue`     |
| `UDrawer`                             | Every other sheet                                                                     | `UModal`, `USlideover` (unused)                                                     | `components/SignOutSheet.vue`                     |
| `HelpTip`                             | Secondary guidance behind an "i" by a label                                           | Help everyone needs: the field's `help`                                             | `components/HelpTip.vue`                          |
| `SegmentedControl`                    | Pick one of a few short options, on a card (Appearance on Your Account, with icons)   | Participants; a list of rows for a choice                                           | `components/SegmentedControl.vue`                 |
| `ParticipantPicker`                   | Pick one Participant                                                                  | Several: `ParticipantChip` checkboxes with Select all and Clear (`ExpenseForm.vue`) | `components/ParticipantPicker.vue`                |
| `AmountInput`                         | The large amount atop the Expense and Repayment forms                                 | Any other amount: `MoneyInput`                                                      | `components/AmountInput.vue`                      |
| `MoneyInput`                          | Money, percent or rate fields                                                         | Plain numbers: `UInputNumber`                                                       | `components/MoneyInput.vue`                       |
| `DiscardSheet` + `useDiscardConfirm`  | A long form whose typing leaving would lose                                           | Short forms                                                                         | `components/ExpenseForm.vue`                      |

Components not listed belong to a feature (`ExpenseList`, `BalanceCard`, the Expense form's fields, ...); reuse one only for what it already shows.

## How to choose

- Rows: a `card-row` link with a chevron (`size-5 shrink-0 text-dimmed`) opens a page; a `card-row` button acts or opens a sheet, without a chevron (Remove from Trip). A compact button on a row that opens a page sits before its chevron (People's Invite, `neutral` `soft` `size="md"`). A new row takes no other height or hover; the rows with a shape of their own (a Balance with its bar, a Receipt's Line item, a Trip on My Trips with its balance, a card's `card-action`) stay as they are.
- Buttons:
  - Main action: solid primary `block size="xl"` in `#action`; a list's add button floats as in `pages/index.vue` (`shadow-float`).
  - Secondary: `variant="soft"` (Edit, Restore); a text and icon one beside another action or on the canvas is `neutral` `soft` (Remind, Record a Repayment), on the canvas with `bg-default`, as the soft fill is the canvas's own shade. In dark mode a primary `soft` button keeps a faint inset ring (`app.config.ts`). Icon buttons and Cancel: `neutral` `ghost`, Cancel `block` at the default size. Retry: `neutral` `outline`. Done in a sheet: `neutral` `soft` `xl`.
  - Size: the default, or `xl` for main actions and a sheet's action. Controls stay touch-sized and a switch that is off still reads as one; `app.config.ts` does both, so don't shrink them.
  - A sheet ends with Done or Cancel.
  - Red: only a sheet's confirm (`error` solid `xl`; a lesser destructive choice under it `error` `soft`). The row that opens the sheet is a plain row; only the confirm is red.
- A disabled action (offline, a limit) stays visible and says why: `aria-describedby` on a muted line under it (Invite in `pages/trips/[id]/settings.vue`), or an `AttentionNote` above a disabled Save (`components/ExpenseForm.vue`).

## Styles

- Text: `text-highlighted` titles and values, `text-default` body, `text-toned`, `text-muted` secondary, `text-dimmed` chevrons and placeholders.
- Surfaces: `bg-canvas` the page, `bg-default` cards and sheets, `bg-elevated` hover and tracks; `border-default` dividers, `ring-accented` outlines (3:1).
- Meaning:
  - `primary` (deep green): the main action, links and selection. `success`: what is in your favour (you are owed, you lent).
  - `error` (red): what you owe, a field's or the server's refusal, a destructive confirm, and an Expense's Delete row (see Delete); your Share is neutral.
  - `warning` (amber): what needs attention or is held up: `AttentionNote` (the one note style), `bg-attention` for an amber surface, `text-warning` for a flag or a Line item's problem, a `warning` badge (a Conflict, blocked Notifications), the dot of `SyncMark` and on the Account's avatar while the session is expired, the expired session's strip, the test environment's banner.
  - No other hues but the Participants' identity tints in `utils/avatar.ts` (sky, pink, violet, cyan, purple, indigo), which keep clear of green, red, amber and orange and differ within a Trip.
  - Both themes pass contrast (4.5:1 text, 3:1 outlines); the tokens do.
- Colours come only from these tokens, or a theme variable such as `ring-(--ui-bg)`: no palette shade (`bg-stone-200`, `bg-(--color-red-500)`), black, white, hex value or `color-mix` in a class. ESLint (`better-tailwindcss/no-restricted-classes`) fails them and any disable comment for it; only `utils/avatar.ts`, `components/QrCode.vue` and `components/ProviderButton.vue` are exempt.
- Sizes come from the Tailwind scale and the theme's own: `text-caption` (the chips after a name, the tab labels), `text-micro`, `text-amount` (the one large amount), `rounded-tile`, `shadow-float`; a new size, radius or shadow token is also added to `ui.tv` in `app.config.ts`, or Nuxt UI components drop it. In new code an arbitrary value (`text-[...]`) is only for layout (safe areas, `calc` heights, grid tracks); a few one-offs remain in old code.
- Don't repeat what `app.config.ts` sets: button corners, the disabled look, field heights, sheet description and footer.
- Numbers that line up use `tabular-nums`. Icons are Lucide (`i-lucide-*`) only.
- Overlapping faces (`ParticipantFaces`, a Suggested Repayment's pair) are cut apart by a ring in the surface colour, `ring-2 ring-(--ui-bg)`.
- A soft primary circle or tile on the canvas (`WelcomeState`'s icon, `AccountAvatar`, the sign-in welcome) gets `dark:ring-1 dark:ring-primary/25 dark:ring-inset`, so it doesn't sink into the dark canvas.
- A field that can't change (the Trip currency once the Trip has Repayments) reads as a value, not a disabled field: `subtle` on `bg-elevated`, `text-muted`, no outline, a `i-lucide-lock` in place of the chevron, and a short line saying why (`pages/trips/[id]/details.vue`).

## Patterns and states

- Create form: `pages/trips/new.vue`. `UForm` with an `id` and a `validate` that words the domain's zod schemas, fields in `card space-y-4 p-4`, submit in `#action` with `form` set to that id, then `navigateTo(..., { replace: true })`.
- Edit form: `pages/trips/[id]/details.vue`; Save is disabled until something changed.
- Long form: `components/ExpenseForm.vue`, only for the `useDiscardConfirm` wiring and the refusal above the submit.
- List: `pages/trips/[id]/expenses/[expenseId]/history/index.vue` (one card of `card-row`s, with loading, failed and empty states). Grouped: `components/ExpenseList.vue`, a card and a `section-heading` per day; departs: inset dividers instead of `divide-y`.
- Detail: `pages/trips/[id]/expenses/[expenseId]/index.vue`. Edit in `#actions`, a footer card with related pages, Delete last.
- Sheet: `ConfirmSheet` to ask before one action; anything more is a `*Sheet.vue` with `defineModel<boolean>('open')`, a `UDrawer` with `title` and `description`, buttons in `#footer`. The owner of `open` calls `useCloseOnBack(open)`. Models: `components/InvitationEmailSheet.vue` (a form) and `components/LeaveTripSheet.vue` (steps), opened from `pages/trips/[id]/people/[participantId].vue`.
- Delete: a plain row opens a `ConfirmSheet destructive` naming what goes (Revoke Invitation in `pages/trips/[id]/people/[participantId].vue`). An Expense's Delete, a red row with Undo in a toast and no confirm, is the exception: Recently deleted keeps it.
- Loading: local data renders its empty or welcome state only once `useLiveQuery` has a value (`pages/index.vue`); server data shows a centred `i-lucide-loader-circle` `animate-spin` with an `aria-label` (`history/index.vue`); an action in progress is `:loading` on its button.
- Empty: `UEmpty` with an icon and a title (`pages/trips/[id]/deleted.vue`), centred in the page (`my-auto`) where it is all the page shows, its way out a solid primary button with its icon (My Trips with `i-lucide-house` in `pages/[...slug].vue`); first use: `WelcomeState`, what is missing as its title ("No Trips yet"), the main action first and at most a `ghost` second (`pages/trips/[id]/index.vue`). No filters or search exist yet; ask before adding one.
- News on top of a page: a raised `card` with a quiet icon and ✕ level with its first line, never an outlined note on the canvas: a Notice (`NoticeItem`, what happened in `font-semibold text-highlighted`) and the install nudge (`InstallNudge`). The sync status opens as a card floating just under the Trip header (`rounded-xl border border-default bg-default shadow-float`, `mx-4`, `layouts/trip.vue`).
- Error: offline before loading, `UEmpty` with `i-lucide-wifi-off` saying it needs a connection; a failed load, `UEmpty` with `i-lucide-cloud-off` and Try again (`form.tryAgain`, `neutral` `outline`), both in `pages/invitations/[id].vue`; a refused action, a `UAlert`; a passing failure, a toast. The History pages show one state for both.

Not to copy:

- `components/ExpenseForm.vue`, `components/TillLine.vue`: shaped by domain rules, not form templates.
- `components/PendingInvitations.vue`: a dashed card per Invitation on My Trips, the one list of cards (the Trips under it share one card per group, `pages/index.vue`).

## Content and translations

- Keys nest by area, then subject (`people.invitation.revokeTitle`); shared button words are in `form.*`.
- Polish uses each term's _Polish_ word from `GLOSSARY.md`, inflected. A Polish message with a count declines in four forms, `zero | one | few | many` (2-4, 22-24, ... take few; `apps/web/i18n/plural.ts`); messages with three forms still read zero | one | other.
- Buttons name what they act on ("Delete Expense", "Delete Income"). An empty state says how to add; an error says what to do next.
- Every amount carries its currency through `formatMoney` (true minus, "≈" when not exact or at a Provisional rate). Sums add up on screen; a breakdown rounded to the cent says so once.
- "You": `YouBadge` after your own name, "you" in copy instead of the name; Balances read from your side ("Kasia → you").
- Icon-only buttons get an `aria-label` through `$t`.

## What to avoid

- Raw text in a template (ESLint `@intlify/vue-i18n/no-raw-text` fails it).
- Another row height, amber tint, shadow or Cancel style: use the one named here or ask.
- The generic AI look:
  - Gradients (`bg-linear-*`): only the fade under the `form` layout's bottom bar.
  - Glass and glow (`backdrop-blur-*`, coloured `shadow-*`): none.
  - Emoji: none; icons are Lucide.
  - A `card` per row in a `v-for`, or a `card` inside a `card`: rows share one card with `divide-y`.
  - `text-center` on content: only empty states, welcomes, spinners, a header showing one person or amount large, and a short help line under a centred button.

## Keeping this file current

Update it in the same pull request when a shared component, pattern, model screen or token changes, or the developer corrects how a screen is built.
