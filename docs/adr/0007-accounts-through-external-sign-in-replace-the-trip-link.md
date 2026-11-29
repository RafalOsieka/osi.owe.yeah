# Accounts through external sign-in replace the Trip link as the credential

ADR 0001 made the secret Trip link the only credential and let each device's Claim say who its user is. That stopped fitting once the app was in use: a leaked link gave anyone full edit access, the server took the acting Participant from the request body unchecked, My Trips lived on one device, and no one could manage a Trip's people. So a person now uses Owe Yeah through an **Account**, a sign-in with an external provider (Google, or a personal Microsoft account), with no passwords. The Trip link grants nothing: only Accounts in a Trip see or edit it, and the server decides who is acting from the session.

This contradicts ADR 0001's expectation that accounts would hold Trip links and Claims rather than replace them: both retire. ADR 0002 still holds: the outbox, whole-Trip pulls, idempotent changes and Conflicts are unchanged, and only who a change is attributed to moves from the device to the server.

## Decisions

- **Identity.** An Account is keyed on the provider's issuer and subject (Microsoft: `tid` + `oid`) and has exactly one sign-in and one verified email, unique across Accounts. A sign-in whose verified email already belongs to another Account is refused, never joined to it. It is the one rule that fails safe: a mistake locks someone out, which the operator fixes, instead of handing one person's Account to another.
- **Sessions.** `openid-client` for the protocol, our own accounts and sessions tables, and an HttpOnly server-side session cookie that slides for 180 days without a sync. The cookie brings CSRF protection back.
- **Getting into a Trip.** The creator is the Trip's first **Owner**. An **Admin** brings each person in with an **Invitation** for one Participant without an Account and an optional email: signing in with that email joins the Trip as that Participant. There is no group link and no Claim. Participants without an Account stay, and others enter Expenses for them.
- **Read-only side of an Invitation.** Whoever opens an Invitation without joining sees the whole Trip read-only, online only, as that Participant. The link carries its token in the fragment and the server keeps only its hash, as it did for the Trip link. Revoking or replacing the Invitation closes it.
- **Allowlist.** Until sign-up opens, only emails the operator puts on the Allowlist can create an Account. An existing Account always signs in, and Invitations neither check nor extend it.
- **Server decides who acts.** Every Trip route needs a session and membership, and answers one 404 otherwise. A change no longer carries a Claim or device id: the server takes the acting Participant from the session's Account, for changes, Conflicts and Reminders, and History records that Participant. The pull tells the device which Participant is "you". The change that creates a Trip names the creator's Participant, and the server makes the session's Account its Owner.
- **My Trips follows the Account.** The server lists an Account's Trips and pending Invitations, and each device pulls them and keeps them offline. A device holds one Account's data at a time and clears it on sign-out.

## Considered options

- **Keep the Trip link and add optional accounts**, as ADR 0001 foresaw: the link would still give full access to anyone who got it, and the server would still have to trust what each device says about who it is.
- **Passwords or email links of our own**: we would store credentials or send email, and run account recovery, for a small group that already has Google or Microsoft accounts.
- **An auth framework** (Better Auth, Auth.js, `nuxt-auth-utils`): they own tables in their own shape, or seal the session in a cookie that can't be revoked without a table of our own, and Auth.js has no Nuxt integration and only gets security fixes now.
- **A token kept in IndexedDB**: script can read it, and Safari wipes IndexedDB after 7 days without a visit, which would sign out a phone between trips.
- **Joining sign-ins from different providers by verified email**: no provider flag detects an address that has since passed to someone else, so automatic joining is a takeover path. Linking by hand from a signed-in session is on the Roadmap.

## Consequences

- Signing in needs a connection once per device. After that the app works offline as before, and an expired session keeps the device's Trips and outbox, which send once the same Account signs in again.
- Admin-only changes, joining, leaving and handing over ownership need a connection and never queue. A queued change the server refuses because its Account is no longer an Admin is dropped with a Notice. A device whose Account is no longer in a Trip deletes it and its queued changes and says so on My Trips.
- The operator's requests are keyed on an Account's verified email or a Trip id, no longer on holding the Trip link, and a block is a flag on the Trip instead of a token-hash prefix.
- Sign-in on an iPhone Home Screen app is the plain redirect and has not been tried. If the provider page opens outside the installed app, a server-held hand-off follows (Roadmap, Platform).
- The rollout is a reset, not a migration: the test database is wiped, a new device store link clears local Trips and queued changes, and older apps get "update needed".
