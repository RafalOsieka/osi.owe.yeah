# UI guidelines

Read in full before building or changing a screen. Paths are relative to `apps/web/app/` unless they start at the repo root.

## Look

How a screen should look, judged on the screen itself; the sections below say how to build it.

- Phone first: 390 px, one-handed. Three frames: a plain header with the Account's avatar (My Trips, sign-in, not found); an open Trip's header (the Trip, who you are, the sync status) over the tab bar Expenses · Balances · Trip; full-screen forms and details with back or close and the main action fixed at the bottom.
- Cards on a soft canvas (raised in dark mode); related rows share a card, its label above it.
- Tabs lead with: Expenses, newest day first with each day's spending; Balances, yours and its Suggested Repayments, then everyone's; Trip, the People card, then the Trip, then this device. Forms lead with what is always filled in; rare options come last.
- Colour: green for the main action and what is in your favour; red only for what you owe, a refusal and a destructive confirm (your Share is neutral, the row opening a confirm is quiet); amber only for what needs attention, plus the "Not syncing" strip and the avatar's dot while the session is expired; no other hues but the identity tints, clear of green, red and amber and distinct within a Trip. Both themes pass contrast.
- Money: every amount has its currency and a true minus; sums add up (a cent-rounded breakdown says so once); an inexact or Provisional-rate amount carries "≈".
- You: one "you" chip after your name; copy says "you"; Balances read from your side ("Kasia → you").
- Controls: touch-sized (44 px), 3:1 outlines, an off switch still reads as a control; pick-one looks unlike pick-several; sheets end with Done or Cancel; secondary help hides behind an "i"; a disabled action says why.

## Before you start

- `apps/web` is the only app with a UI. Components, composables and `utils/` are auto-imported (no import line). They build on Nuxt UI 4 (`U*`, themed in `app.config.ts`) and the Tailwind 4 tokens in `assets/css/main.css`.
- Use an existing component; copy markup only from the model screens named here. A missing component, variant, colour or size is a question for the developer, never a one-off in the screen.
- Every string goes through `$t`, in both `apps/web/i18n/locales/en.json` and `pl.json`.
- Check in a browser, not from the source: run the app (`AGENTS.md` Setup), sign in through the stand-in provider, open the screen at 390 px in light and dark, and offline if it uses the server. Restart `vp run dev` after adding an icon (icons are bundled at startup). Make data through the UI; a second person is a `PUT /person` on the stand-in.

## Shape

- One column (`max-w-120`), no breakpoints.
- Each page wraps itself in a layout (`<NuxtLayout name>`, `layouts/`):
  - `default`: My Trips, sign-in, an Invitation, not found, and a Trip that can't be shown (`pages/trips/[id].vue`, `components/ReadOnlyTrip.vue`).
  - `trip`: only the three Trip tabs; they set `definePageMeta({ scrollToTop: false, readOnly: true })` and call `useKeptScroll()`.
  - `form`: everything else. `title`, `parent` (back from a deep link), `close` for create forms, `#actions` top right, the main action in `#action` at the bottom, and the `viewTransition` meta as in `pages/trips/new.vue`.
- Under `pages/trips/[id]`, `readOnly: true` in the meta shows a page in a Trip seen read-only; it then hides editing while `useOpenTrip().readOnly` is set.
- Related rows share one `card` with `divide-y divide-default overflow-hidden`, each row a `card-row`, under an `h2.section-heading`; sections are `mt-7` apart (`pages/trips/[id]/settings.vue`).

## Components

| Component                             | Use for                                                                               | Not for                                                                             | Source                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| `card`, `card-row`, `section-heading` | A group of rows; a tappable row in it; the group's label                              | `UCard` (unused)                                                                    | `assets/css/main.css`                             |
| `ParticipantAvatar`                   | Beside a Participant's name                                                           | A row of faces: `ParticipantFaces`                                                  | `components/ParticipantAvatar.vue`                |
| `ParticipantFaces`                    | The first faces of a Trip and "+N"                                                    | A list of people with names                                                         | `components/ParticipantFaces.vue`                 |
| `TripTile`                            | A Trip's initial leading its row                                                      | Participants: `ParticipantAvatar`                                                   | `components/TripTile.vue`                         |
| `YouBadge`                            | After your own name                                                                   | Replacing "you" in copy                                                             | `components/YouBadge.vue`                         |
| `RoleBadge`                           | Owner or Admin after a name                                                           | Other statuses: `UBadge`                                                            | `components/RoleBadge.vue`                        |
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
| `SegmentedControl`                    | Pick one of a few short options                                                       | Participants                                                                        | `components/SegmentedControl.vue`                 |
| `ParticipantPicker`                   | Pick one Participant                                                                  | Several: `ParticipantChip` checkboxes with Select all and Clear (`ExpenseForm.vue`) | `components/ParticipantPicker.vue`                |
| `AmountInput`                         | The large amount atop the Expense and Repayment forms                                 | Any other amount: `MoneyInput`                                                      | `components/AmountInput.vue`                      |
| `MoneyInput`                          | Money, percent or rate fields                                                         | Plain numbers: `UInputNumber`                                                       | `components/MoneyInput.vue`                       |
| `DiscardSheet` + `useDiscardConfirm`  | A long form whose typing leaving would lose                                           | Short forms                                                                         | `components/ExpenseForm.vue`                      |

Components not listed belong to a feature (`ExpenseList`, `BalanceCard`, the Expense form's fields, ...); reuse one only for what it already shows.

## How to choose

- Rows: a `card-row` link with a chevron (`size-5 shrink-0 text-dimmed`) opens a page; a `card-row` button acts. A new row takes no other height or hover; the rows with a shape of their own (a Balance with its bar, a Receipt's Line item, the Trip tab's Invite under the People card) stay as they are.
- Buttons:
  - Main action: solid primary `block size="xl"` in `#action`; a list's add button floats as in `pages/index.vue` (`shadow-float`).
  - Secondary: `variant="soft"` (Edit, Restore). Icon buttons and Cancel: `neutral` `ghost`, Cancel `block` at the default size. Retry: `neutral` `outline`. Done in a sheet: `neutral` `soft` `xl`.
  - Size: the default (touch-sized), or `xl` for main actions and a sheet's action.
  - Red: only a sheet's confirm (`error` solid `xl`; a lesser destructive choice under it `error` `soft`). The row that opens the sheet is a plain row; only the confirm is red.
- A disabled action (offline, a limit) stays visible and says why: `aria-describedby` on a muted line under it (Invite in `pages/trips/[id]/settings.vue`), or an `AttentionNote` above a disabled Save (`components/ExpenseForm.vue`).

## Styles

- Text: `text-highlighted` titles and values, `text-default` body, `text-toned`, `text-muted` secondary, `text-dimmed` chevrons and placeholders.
- Surfaces: `bg-canvas` the page, `bg-default` cards and sheets, `bg-elevated` hover and tracks; `border-default` dividers, `ring-accented` outlines (3:1).
- Meaning:
  - `primary` (deep green): the main action, links and selection. `success`: what is in your favour (you are owed, you lent).
  - `error` (red): what you owe, a field's or the server's refusal, and a destructive confirm; your Share is neutral.
  - `warning` (amber): what needs attention or is held up: `AttentionNote`, `bg-attention` for an amber surface, `text-warning` for a flag or a Line item's problem, a `warning` badge (a Conflict, blocked Notifications), the dot of `SyncMark`, the test environment's banner.
  - No other hues but the Participants' identity tints in `utils/avatar.ts`.
- Colours come only from these tokens, or a theme variable such as `ring-(--ui-bg)`: no palette shade (`bg-stone-200`, `bg-(--color-red-500)`), black, white, hex value or `color-mix` in a class. ESLint (`better-tailwindcss/no-restricted-classes`) fails them and any disable comment for it; only `utils/avatar.ts`, `components/QrCode.vue` and `components/ProviderButton.vue` are exempt.
- Sizes come from the Tailwind scale and the theme's own: `text-caption` (the chips after a name, the tab labels), `text-micro`, `text-amount` (the one large amount), `rounded-tile`, `shadow-float`. In new code an arbitrary value (`text-[...]`) is only for layout (safe areas, `calc` heights, grid tracks); a few one-offs remain in old code.
- Don't repeat what `app.config.ts` sets: button corners, the disabled look, field heights, sheet description and footer.
- Numbers that line up use `tabular-nums`. Icons are Lucide (`i-lucide-*`) only.

## Patterns and states

- Create form: `pages/trips/new.vue`. `UForm` with an `id` and a `validate` that words the domain's zod schemas, fields in `card space-y-4 p-4`, submit in `#action` with `form` set to that id, then `navigateTo(..., { replace: true })`.
- Edit form: `pages/trips/[id]/details.vue`; Save is disabled until something changed.
- Long form: `components/ExpenseForm.vue`, only for the `useDiscardConfirm` wiring and the refusal above the submit.
- List: `pages/trips/[id]/expenses/[expenseId]/history/index.vue` (one card of `card-row`s, with loading, failed and empty states). Grouped: `components/ExpenseList.vue`, a card and a `section-heading` per day; departs: inset dividers instead of `divide-y`.
- Detail: `pages/trips/[id]/expenses/[expenseId]/index.vue`. Edit in `#actions`, a footer card with related pages, Delete last.
- Sheet: `ConfirmSheet` to ask before one action; anything more is a `*Sheet.vue` with `defineModel<boolean>('open')`, a `UDrawer` with `title` and `description`, buttons in `#footer`. The owner of `open` calls `useCloseOnBack(open)`. Models: `components/InvitationEmailSheet.vue` (a form) and `components/LeaveTripSheet.vue` (steps), opened from `pages/trips/[id]/people/[participantId].vue`.
- Delete: a plain row opens a `ConfirmSheet destructive` naming what goes (Revoke Invitation in `pages/trips/[id]/people/[participantId].vue`). An Expense's Delete, a red row with Undo in a toast and no confirm, is the exception: Recently deleted keeps it.
- Loading: local data renders its empty or welcome state only once `useLiveQuery` has a value (`pages/index.vue`); server data shows a centred `i-lucide-loader-circle` `animate-spin` with an `aria-label` (`history/index.vue`); an action in progress is `:loading` on its button.
- Empty: `UEmpty` with an icon and a title (`pages/trips/[id]/deleted.vue`); first use: `WelcomeState`, the main action first and at most a `ghost` second (`pages/trips/[id]/index.vue`). No filters or search exist yet; ask before adding one.
- Error: offline before loading, `UEmpty` with `i-lucide-wifi-off` saying it needs a connection; a failed load, `UEmpty` with `i-lucide-cloud-off` and Try again (`form.tryAgain`, `neutral` `outline`), both in `pages/invitations/[id].vue`; a refused action, a `UAlert`; a passing failure, a toast. The History pages show one state for both.

Not to copy:

- `components/ExpenseForm.vue`, `components/TillLine.vue`: shaped by domain rules, not form templates.
- `pages/index.vue` as a list: a card per Trip and per Invitation, the only list like that (undecided).

## Content and translations

- Keys nest by area, then subject (`people.invitation.revokeTitle`); shared button words are in `form.*`.
- Polish uses each term's _Polish_ word from `GLOSSARY.md`, inflected. A Polish message with a count declines in four forms, `zero | one | few | many` (2-4, 22-24, ... take few; `apps/web/i18n/plural.ts`); messages with three forms still read zero | one | other.
- Buttons name what they act on ("Delete Expense", "Delete Income"). An empty state says how to add; an error says what to do next.
- Amounts go through `formatMoney`, which writes the currency, the true minus and "≈". "You" is `YouBadge` after your own name.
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
