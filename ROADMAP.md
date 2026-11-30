# Roadmap

Ideas Owe Yeah may pursue after the MVP: everything a spec, a map or its tickets postponed, with the constraints already decided and where they were decided. Nothing here is committed or ordered, except that an entry marked _high priority_ comes first. Picking an idea up means charting it as a map or writing a spec in [GitHub Issues](https://github.com/RafalOsieka/osi.owe.yeah/issues), as usual; the linked tickets hold the decisions, this file only points at them.

When a map or spec postpones something, add it here. When one picks an idea up, move it to [On hold or in progress](#on-hold-or-in-progress), and drop it once it ships.

## On hold or in progress

- **Accounts**: sign-in through external providers, an allowlist until prod, Trip admins, and the Trip link no longer a credential; it supersedes [ADR 0001](docs/adr/0001-trip-link-is-the-credential.md). Being charted in [#305](https://github.com/RafalOsieka/osi.owe.yeah/issues/305). [#5](https://github.com/RafalOsieka/osi.owe.yeah/issues/5), [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)

## Trips and Participants

- **Merging duplicate Participants** (two offline phones each add "Kasia"). Workaround today: move the Expenses by hand, then remove the empty duplicate. [#5](https://github.com/RafalOsieka/osi.owe.yeah/issues/5), [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Emailing the Invitation** (_high priority_): the app sends the Invitation link to the email it names. Until then the admin shares the link, and the Invitation waits in My Trips for whoever signs in with that email. [#309](https://github.com/RafalOsieka/osi.owe.yeah/issues/309)
- **Archiving a Trip**: read-only, reversible by anyone; queued edits get a rule rejection ("not synced: Trip archived"). [#16](https://github.com/RafalOsieka/osi.owe.yeah/issues/16), [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Deleting a Trip for everyone**, alongside archiving. Until then the operator does it by hand ([`erase.sql`](deploy/osieka-dev/requests/erase.sql)). Also needed before prod, see [Going public and prod](#going-public-and-prod). [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)
- **Payment details on a Participant** (IBAN, BLIK phone, Revtag). No glossary term yet. [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)

## Accounts

- **Linking sign-ins by hand**: one Account that signs in with Google and Microsoft. Until then an Account has one sign-in, and a sign-in whose verified email belongs to another Account is refused. Linking starts from a signed-in session and re-proves the new provider; never automatically by email ([research](https://github.com/RafalOsieka/osi.owe.yeah/blob/research/account-linking/docs/research/account-linking.md)). [#307](https://github.com/RafalOsieka/osi.owe.yeah/issues/307), [#316](https://github.com/RafalOsieka/osi.owe.yeah/issues/316)
- **Work and school Microsoft accounts**: only personal Microsoft accounts sign in until a real sign-in shows they carry a verified email on our registration. [#307](https://github.com/RafalOsieka/osi.owe.yeah/issues/307), [#316](https://github.com/RafalOsieka/osi.owe.yeah/issues/316)
- **Sign in with Apple**: needs a paid membership and maybe an App Store app; its relay addresses never match a real email, so its Accounts stay separate until linking exists. [#306](https://github.com/RafalOsieka/osi.owe.yeah/issues/306), [#307](https://github.com/RafalOsieka/osi.owe.yeah/issues/307)

## Expenses and the Expense list

- **Shares Split mode** (free weights, e.g. 2:1 for a couple). The weights engine supports it at no cost. [#2](https://github.com/RafalOsieka/osi.owe.yeah/issues/2), [#19](https://github.com/RafalOsieka/osi.owe.yeah/issues/19)
- **Categories** and per-category stats. [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Search and filters** on the Expense list (by payer, by Participant, by currency). [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **"Same again"**: copy an Expense as a new one. [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Export** (CSV/JSON). Losing Tricount's export was one of the reasons for Owe Yeah ([#19](https://github.com/RafalOsieka/osi.owe.yeah/issues/19)); today only the operator can export a Trip ([`export.sql`](deploy/osieka-dev/requests/export.sql)). [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Trip-wide activity feed** ("what changed since I last looked"): a query across Revisions plus a per-device "last seen". [#16](https://github.com/RafalOsieka/osi.owe.yeah/issues/16), [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)

## Photos and Receipt scanning

- **Photos on Expenses and Receipt scanning**: attach pictures to an Expense, then turn a photo of a Receipt into Line items to check and save. Its decisions so far, the scanner in [ADR 0006](docs/adr/0006-receipt-scanning-in-an-optional-stateless-scanner.md) among them, stay as input. ([#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274), first attempt rejected on 2026-11-27)
- **Printed total** with a "matches / off by X" check: an optional field that never affects balances, meant to come with Receipt scanning. [#14](https://github.com/RafalOsieka/osi.owe.yeah/issues/14)
- **Line item translation** on demand: a separate effort after scanning. A printed-text ("as printed") field on a Line item returns only together with it. [#14](https://github.com/RafalOsieka/osi.owe.yeah/issues/14), [#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274)
- **A Draft read from several Photos**, for receipts too long for one shot; a Draft is read from exactly one Photo until then. [#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274), [#280](https://github.com/RafalOsieka/osi.owe.yeah/issues/280)
- **Training on corrected Drafts** to improve the reader: needs consent. [#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274)
- **Recovering diacritics in scanned names**: the scanner (RapidOCR) drops many Polish marks (ł read as t); a second reader on the name strips only could restore them. [#283](https://github.com/RafalOsieka/osi.owe.yeah/issues/283), [ADR 0006](docs/adr/0006-receipt-scanning-in-an-optional-stateless-scanner.md)
- **Turning a sideways Photo upright before reading**: a receipt photographed at 90° reads badly; add it if real Drafts show the need. [#283](https://github.com/RafalOsieka/osi.owe.yeah/issues/283)

## Sync

- **Incremental pull** for large Trips. The app pulls the whole Trip; Expense versions keep the protocol open for it ([ADR 0002](docs/adr/0002-own-sync-whole-expense-conflicts.md)). [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **Live updates** (websockets/SSE). Today the app syncs on open and focus, after a change, on reconnect, every ~30 s while visible and on pull-to-refresh. [#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)
- **A client timeout on sync requests**: optional, not needed for correctness. [#95](https://github.com/RafalOsieka/osi.owe.yeah/issues/95), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)

## Platform

- **Native wrappers** (TWA for Android, Capacitor or similar for iOS), once the PWA has proven itself. [#1](https://github.com/RafalOsieka/osi.owe.yeah/issues/1), [#19](https://github.com/RafalOsieka/osi.owe.yeah/issues/19)
- **Signing in from an app installed to an iPhone's Home Screen**: unchecked, since no one in the group has an iPhone. The installed app has its own cookie jar, and iOS may finish the provider's page in Safari, where the plain redirect's cookies are missing. If it fails, keep the sign-in attempt on the server and let the installed app redeem it when it comes back into view, with a confirmation step against the phishing risk that pattern carries ([research](https://github.com/RafalOsieka/osi.owe.yeah/blob/research/oauth-sign-in/docs/research/oauth-sign-in.md#ios-and-installed-apps)). [#314](https://github.com/RafalOsieka/osi.owe.yeah/issues/314)

## Going public and prod

The MVP optimises for our own group, and public-phase hosting was left past its destination ([#1](https://github.com/RafalOsieka/osi.owe.yeah/issues/1)). The test environment work ([#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)) and its legal research ([#93](https://github.com/RafalOsieka/osi.owe.yeah/issues/93), [#94](https://github.com/RafalOsieka/osi.owe.yeah/issues/94)) named what prod needs on top of test:

- **Deleting an account in the app**: an operator request until then ([#305](https://github.com/RafalOsieka/osi.owe.yeah/issues/305)).
- **Opening sign-up**: until then only emails on the Allowlist create an Account, and the operator adds each one by hand. Opening it needs abuse limits for a public instance first. [#308](https://github.com/RafalOsieka/osi.owe.yeah/issues/308)
- **Signing out everywhere and a list of signed-in devices**: a lost phone is an operator request until then (the Account's sessions are deleted). [#307](https://github.com/RafalOsieka/osi.owe.yeah/issues/307)
- **A Photo limit per person in a Trip**, once accounts exist; until then Photos are limited per Photo, per Expense and per Trip. [#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274), [#279](https://github.com/RafalOsieka/osi.owe.yeah/issues/279)
- **Data retention with automatic deletion**, and a real server-side Trip delete. Purging Revisions and deleted Expenses, which are kept forever today, belongs here too, and so does deleting Accounts that haven't signed in for a long time (until then an Account stays until an erasure request, [#313](https://github.com/RafalOsieka/osi.owe.yeah/issues/313)). [#16](https://github.com/RafalOsieka/osi.owe.yeah/issues/16), [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#93](https://github.com/RafalOsieka/osi.owe.yeah/issues/93), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)
- **Legal review**: a lawyer's review, or else a second pass against official guidance, deciding explicitly the service worker under PKE art. 399 ust. 4, the GPL-2.0 source offer for the Alpine layer, the legal basis, and push services as recipients; plus updates for accounts. [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#93](https://github.com/RafalOsieka/osi.owe.yeah/issues/93), [#94](https://github.com/RafalOsieka/osi.owe.yeah/issues/94)
- **Trusted Types**, enforced through the Content Security Policy, as a guard against script injection: a device holds whole Trips, and script on the page acts with the session of its Account ([ADR 0007](docs/adr/0007-accounts-through-external-sign-in-replace-the-trip-link.md)). Needs a report-only phase first, since Vue and Nuxt UI may write HTML themselves.
- **Abuse control and monetisation** of a public instance. [#1](https://github.com/RafalOsieka/osi.owe.yeah/issues/1), [#19](https://github.com/RafalOsieka/osi.owe.yeah/issues/19)
- **Standing up staging and prod**: a second file on `deploy` changed only by a manual workflow behind a GitHub Environment with required reviewers ([ADR 0005](docs/adr/0005-environments-pull-digest-pinned-images-from-git.md)), protected data, and the cut-over to the reserved prod hostname. [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88)
- **Zero-downtime and safe-failure deploys**: Compose stops the old app before the migrator runs, so a failed migration leaves the app down (accepted for test only). [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#91](https://github.com/RafalOsieka/osi.owe.yeah/issues/91), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)
- **Prod backups**. [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)
- **An uptime monitor** for prod; test relies on Cloudflare's tunnel health emails. [#96](https://github.com/RafalOsieka/osi.owe.yeah/issues/96)
- **An observability stack** (e.g. Grafana) for logs and metrics. [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)
- **PR preview environments**. [#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)

## Engineering

- **The Receipt discount's spread is walked three times in the domain** (the total, the shares, the breakdown). Revisit only if a new kind of part makes a third edit site hurt. [#251](https://github.com/RafalOsieka/osi.owe.yeah/issues/251)
- **Coverage reporting** (Codecov): left out "for now" when the tooling was copied from `osi.time.tracker`. [#13](https://github.com/RafalOsieka/osi.owe.yeah/issues/13)

## Ruled out

Not postponed: decided against, and listed so they aren't raised again without a new reason.

- Trip-level default rates ([#9](https://github.com/RafalOsieka/osi.owe.yeah/issues/9)), an in-app Tricount import ([#12](https://github.com/RafalOsieka/osi.owe.yeah/issues/12)), a pairwise "who owes whom" view, recurring Expenses and in-app payments ([#17](https://github.com/RafalOsieka/osi.owe.yeah/issues/17)).
- Storing printed Line item text and a generic negative Line item ([#14](https://github.com/RafalOsieka/osi.owe.yeah/issues/14)), and locking Expenses ([#16](https://github.com/RafalOsieka/osi.owe.yeah/issues/16)).
- Non-picture files (PDF e-receipts, invoices) and LLM-based reading of receipts ([#274](https://github.com/RafalOsieka/osi.owe.yeah/issues/274)).
- Hosting fully on Cloudflare, Cloudflare Access in front of test, and rollback tooling: fix forward, or revert the latest `deploy` commit ([#88](https://github.com/RafalOsieka/osi.owe.yeah/issues/88), [#98](https://github.com/RafalOsieka/osi.owe.yeah/issues/98)).
