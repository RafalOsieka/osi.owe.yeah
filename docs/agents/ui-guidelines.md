# UI guidelines

Read in full before building or changing a screen. Paths are relative to `apps/web/app/` unless they start at the repo root.

## Before you start

- `apps/web` is the only app. Components, composables and `utils/` are auto-imported (no import line). They build on Nuxt UI 4 (`U*`, themed in `app.config.ts`) and the Tailwind 4 tokens in `assets/css/main.css`.
- Use an existing component; copy markup only from the model screens named here. A missing component, variant, colour or size is a question for the developer, never a one-off in the screen.
- Every string goes through `$t`, in both `apps/web/i18n/locales/en.json` and `pl.json`.
- Check in a browser, not from the source: run the app (`AGENTS.md` Setup), sign in through the stand-in provider, open the screen at 390 px in light and dark, and offline if it uses the server. Restart `vp run dev` after adding an icon (icons are bundled at startup). Make data through the UI; a second person is a `PUT /person` on the stand-in.

## Shape

- Phone first: designed at 390 px, one-handed, one column (`max-w-120`); no breakpoints.
- Each page wraps itself in a layout (`<NuxtLayout name>`, `layouts/`):
  - `default`: My Trips, sign-in, an Invitation, not found.
  - `trip`: only the three Trip tabs; they set `definePageMeta({ scrollToTop: false, readOnly: true })` and call `useKeptScroll()`.
  - `form`: everything else. `title`, `parent` (back from a deep link), `close` for create forms, `#actions` top right, the main action in `#action` at the bottom, and the `viewTransition` meta as in `pages/trips/new.vue`.
- Under `pages/trips/[id]`, `readOnly: true` in the meta shows a page in a Trip seen read-only; it then hides editing while `useOpenTrip().readOnly` is set.
- Related rows share one `card` with `divide-y divide-default overflow-hidden`, under an `h2.section-heading`; sections are `mt-7` apart (`pages/trips/[id]/settings.vue`).
- Tabs lead with: Expenses, newest day first; Balances, yours and its Suggested Repayments, then everyone's; Trip, People, then the Trip, then this device.
- Forms lead with what is always filled in; rare options (Money received, Itemise as a Receipt) go last.

## Components

| Component                            | Use for                                                                               | Not for                                                                             | Source                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| `card`, `section-heading`            | A group of rows; its label                                                            | `UCard` (unused)                                                                    | `assets/css/main.css`                             |
| `ParticipantAvatar`                  | Beside a Participant's name                                                           | Without the name                                                                    | `components/ParticipantAvatar.vue`                |
| `YouBadge`                           | After your own name                                                                   | Replacing "you" in copy                                                             | `components/YouBadge.vue`                         |
| `RoleBadge`                          | Owner or Admin after a name                                                           | Other statuses: `UBadge`                                                            | `components/RoleBadge.vue`                        |
| `UBadge` `subtle`                    | A row's status: Current, Conflict (`warning`), not synced (`neutral`)                 | Roles, "you"                                                                        | `pages/trips/[id]/deleted.vue`                    |
| `AttentionNote`                      | Needs attention (amber): a Conflict, unassigned value, a change that would be lost    | Errors, news from sync (`NoticeItem`)                                               | `components/AttentionNote.vue`                    |
| `UAlert` `error`                     | A refused action, next to its button                                                  | A passing failure: toast                                                            | `components/ExpenseForm.vue`                      |
| `useToast()`                         | An action's outcome: `icon: 'i-lucide-check'`, or `color: 'error'`, or an Undo action | What must stay on screen                                                            | `pages/trips/[id]/expenses/[expenseId]/index.vue` |
| `UEmpty`                             | Nothing to show, a failed load; `variant="naked"` in `form`                           | A first-use welcome                                                                 | `pages/trips/[id]/deleted.vue`                    |
| `UDrawer`                            | Every sheet                                                                           | `UModal`, `USlideover` (unused)                                                     | `components/SignOutSheet.vue`                     |
| `HelpTip`                            | Secondary guidance behind an "i" by a label                                           | Help everyone needs: the field's `help`                                             | `components/HelpTip.vue`                          |
| `SegmentedControl`                   | Pick one of a few short options                                                       | Participants                                                                        | `components/SegmentedControl.vue`                 |
| `ParticipantPicker`                  | Pick one Participant                                                                  | Several: `ParticipantChip` checkboxes with Select all and Clear (`ExpenseForm.vue`) | `components/ParticipantPicker.vue`                |
| `AmountInput`                        | The large amount atop the Expense and Repayment forms                                 | Any other amount: `MoneyInput`                                                      | `components/AmountInput.vue`                      |
| `MoneyInput`                         | Money, percent or rate fields                                                         | Plain numbers: `UInputNumber`                                                       | `components/MoneyInput.vue`                       |
| `DiscardSheet` + `useDiscardConfirm` | A long form whose typing leaving would lose                                           | Short forms                                                                         | `components/ExpenseForm.vue`                      |

The other components are parts of one screen (`ExpenseList`, `BalanceCard`, ...); reuse one only for what it shows there.

## How to choose

- Rows: a link row with a chevron opens a page, a `button` row in the same style acts. Copy `row` and `chevron` from `pages/trips/[id]/settings.vue`; no other height or hover.
- Buttons:
  - Main action: solid primary `block size="xl"` in `#action`; a list's add button floats as in `pages/index.vue`.
  - Secondary: `variant="soft"` (Edit, Restore). Icon buttons and Cancel: `neutral` `ghost`. Retry: `neutral` `outline`. Done in a sheet: `neutral` `soft` `xl`.
  - Size: the default (44 px), or `xl` for main actions and sheet buttons.
  - Red: only a sheet's confirm (`error` solid `xl`; a lesser destructive choice `error` `soft`). The row that opens it is red text with no fill.
- A disabled action (offline, a limit) stays visible and says why: `aria-describedby` on a muted line under it (Invite in `pages/trips/[id]/settings.vue`), or the alert above a disabled Save.

## Styles

- Text: `text-highlighted` titles and values, `text-default` body, `text-toned`, `text-muted` secondary, `text-dimmed` chevrons and placeholders.
- Surfaces: `bg-canvas` the page, `bg-default` cards and sheets, `bg-elevated` hover and tracks; `border-default` dividers, `ring-accented` outlines (3:1).
- Meaning: primary (deep green) for the main action and what is in your favour; `error` only for what you owe and a destructive confirm (your Share is neutral); `warning` only for "needs attention", through `AttentionNote`. No other hues but the identity tints in `utils/avatar.ts`.
- Never a palette shade (`bg-stone-200`), a hex value or a `color-mix` in a screen; only `utils/avatar.ts`, `components/QrCode.vue` and `components/ProviderButton.vue` may have them.
- No arbitrary values (`text-[...]`, `rounded-[...]`); use the Tailwind scale.
- Don't repeat what `app.config.ts` sets: button corners, the disabled look, field heights, sheet description wrapping.
- Numbers that line up use `tabular-nums`. Icons are Lucide (`i-lucide-*`) only.

## Patterns and states

- Create form: `pages/trips/new.vue`. `UForm` with an `id` and a `validate` that words the domain's zod schemas, fields in `card space-y-4 p-4`, submit in `#action` with `:form="id"`, then `navigateTo(..., { replace: true })`.
- Edit form: `pages/trips/[id]/details.vue`; Save is disabled until something changed. Departs: repeats the disabled classes.
- Long form: `components/ExpenseForm.vue`, only for the `useDiscardConfirm` wiring and the refusal above the submit.
- List: `components/ExpenseList.vue` (a card and a `section-heading` per group). Plain: `pages/trips/[id]/expenses/[expenseId]/history/index.vue`; departs: no `active:` on rows, no spinner while loading.
- Detail: `pages/trips/[id]/expenses/[expenseId]/index.vue`. Edit in `#actions`, a footer card with related pages, Delete last.
- Sheet: a `*Sheet.vue` with `defineModel<boolean>('open')`, `UDrawer` with `title` and `description`, buttons in `#footer`; the owner of `open` calls `useCloseOnBack(open)`. Model: `components/SignOutSheet.vue` with `pages/account.vue`.
- Delete: a quiet row opens a confirm sheet naming what goes (the revoke sheet in `pages/trips/[id]/people/[participantId].vue`). An Expense's Undo toast instead of a confirm is the exception, as Recently deleted keeps it.
- Loading: local data renders nothing until `useLiveQuery` has a value (`pages/index.vue`); server data shows a centred `i-lucide-loader-circle` `animate-spin` with an `aria-label` (`pages/invitations/[id].vue`); an action in progress is `:loading` on its button.
- Empty: `UEmpty` with an icon and a title (`pages/trips/[id]/deleted.vue`); first use with one action to start: the welcome in `pages/trips/[id]/index.vue`. No filters or search exist yet; ask before adding one.
- Error: a failed load is `UEmpty` with `i-lucide-cloud-off` and a Try again (`pages/invitations/[id].vue`); a refused action is a `UAlert`; a passing failure is a toast.

Not to copy:

- `pages/trips/[id]/people/[participantId].vue`: 774 lines, eight sheets inline; copy a sheet, not the page.
- `components/ExpenseForm.vue`, `components/TillLine.vue`: shaped by domain rules, not form templates.
- `components/SignInScreen.vue`: its own amber tile instead of `AttentionNote`.
- `pages/index.vue` as a list: a card per Trip, the only list like that (undecided).

## Content and translations

- Keys nest by area, then subject (`people.invitation.revokeTitle`); shared button words are in `form.*`.
- Polish uses each term's _Polish_ word from `GLOSSARY.md`, inflected. No Polish plural rule is set up (`i18n/i18n.config.ts`): a plural message has only zero, one and other forms.
- Buttons name what they act on ("Delete Expense", "Delete Income"). An empty state says how to add; an error says what to do next.
- Amounts go through `formatMoney` (currency, true minus, "≈" when not exact or at a Provisional rate). A breakdown rounded to the cent says so once.
- "You": `YouBadge` after your name, "you" in copy instead of the name; Balances read from your side ("Kasia → you").
- Icon-only buttons get an `aria-label` through `$t`.

## What to avoid

- Raw text in a template (ESLint `@intlify/vue-i18n/no-raw-text` fails it).
- Another row height, amber tint or Cancel style: use the one named here or ask.
- The generic AI look:
  - Gradients (`bg-linear-*`): only the fade under the `form` layout's bottom bar.
  - Glass and glow (`backdrop-blur-*`, coloured `shadow-*`): don't add; the layouts' blur does nothing.
  - Emoji: none; icons are Lucide.
  - A `card` per row in a `v-for`, or a `card` inside a `card`: rows share one card with `divide-y`.
  - `text-center` on content: only empty states, welcomes, spinners, and a header showing one person or amount large.

## Keeping this file current

Update it in the same pull request when a shared component, pattern, model screen or token changes, or the developer corrects how a screen is built.
