# Dependency updates

Dependencies move in a deliberate agent session that ends in one pull request, at least once a month and whenever a Dependabot alert appears. No bot opens version PRs: Vite+ and its couplings can't be bumped one package at a time.

This file holds the rules. Versions held back, and why, belong in the PR body or in the comments next to the holds in `pnpm-workspace.yaml`, never here.

## What moves how

| What                                                                                     | How                                                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| npm packages and catalog entries                                                         | `vp update -r --latest`                                                                                                                                      |
| GitHub Actions in `.github/workflows`                                                    | The same run (`update.githubActions` in `pnpm-workspace.yaml`). Each `uses:` stays pinned by commit SHA with a `# vX.Y.Z` comment.                           |
| `vite-plus`, `vite`, `vitest`, `@vitest/*`, `@voidzero-dev/*`                            | `vp migrate` (see [Vite+](#vite)). Held in `update.ignoreDeps`.                                                                                              |
| `eslint-plugin-oxlint`                                                                   | By hand, to the oxlint version vite-plus bundles (`vp toolchain oxlint`). Held in `update.ignoreDeps`.                                                       |
| Node and pnpm in `devEngines`                                                            | `vp update -r --latest` moves them within their major. A new major moves only when the user picks it.                                                        |
| `ghcr.io/voidzero-dev/vite-plus` in the `Dockerfile` (both stages)                       | By hand, to the same version as the `vite-plus` catalog entry.                                                                                               |
| `cloudflare/cloudflared` in `deploy/osieka-dev/compose.yaml`                             | By hand, to the latest release.                                                                                                                              |
| `node:<major>-alpine` in the `Dockerfile`                                                | Floating tag: patches arrive on every image build. The major follows the Node major in `devEngines`.                                                         |
| `postgres:<major>-alpine` (both compose files, `ci.yml`, `test/e2e/harness/postgres.ts`) | Floating tag. Never moves its major in an update session: a new Postgres major means a data migration on the live instance, so it is its own planned change. |

Dependabot alerts don't cover Actions pinned by SHA or container images, so this session is the only check on them.

## Toolchain steps are the user's

Changes to the machine, not the repo, are for the user to run. After the survey, list them together with the latest versions found, print the commands, and wait:

- the global Vite+ CLI: `vp upgrade` (`vp migrate` upgrades the project to the global `vp` version, so this comes first)
- the global pnpm, run outside the repo: `pnpm self-update`
- a new Node or pnpm major for `devEngines`: ask which, if any
- Playwright browsers, after a Playwright bump: `vp exec playwright install chromium webkit` in `apps/web`

Inside the repo, moving the pinned versions is the session's job.

## Holds, overrides and release-age excludes

- **`update.ignoreDeps`** holds a package durably. Each entry has a comment with its reason, and a temporary hold also says when to drop it. Held packages don't appear in `vp outdated`, even by name, so check each one with `vp pm view <package> dist-tags.latest`.
- **`overrides`**: every entry has a comment with its reason, an upstream link and when to drop it. `vp update --latest` leaves overrides alone.
- **`minimumReleaseAgeExclude`**: pnpm won't install a release younger than a day. Add an exclude only for a version the user names, and remove it in the next session (pnpm prunes only versions gone from the lockfile).

Each session checks every entry in these three against its drop condition.

## Steps

1. Start from a fresh `main`, `vp install`.
2. Survey: `vp outdated -r --long`, `vp pm audit`, open Dependabot alerts (`gh api repos/RafalOsieka/osi.owe.yeah/dependabot/alerts`), the image tags in the table above, and the holds.
3. Hand the user the [toolchain steps](#toolchain-steps-are-the-users) and wait.
4. Read the release notes, and the migration guide if there is one, for every minor and major bump before making it. Note what touches our code.
5. Move in groups, one commit each so a failing group can be reverted on its own:
   1. Vite+ and its couplings (see [Vite+](#vite)).
   2. `vp update -r --latest`. Revert any `devEngines` major the user didn't pick.
   3. The pinned images.
6. `vp dedupe`, then explain every new peer warning in the PR body (fix it, or say why it is harmless).
7. Run `vp pm audit` again. For each advisory left, find the path with `vp why <package>` and bump the package that pulls it in. When no fixed parent exists yet, add an override (with the usual comment), or leave it and say why in the PR body: a dev-only tool that never sees untrusted input is often not exposed.

### Vite+

1. With the global `vp` on the target version, run `vp migrate --no-interactive --no-hooks --no-agent --no-editor`. On a project already on Vite+, it re-pins `vite-plus`, the `vite` alias, `vitest` and `@vitest/*` in the catalog and overrides, then reinstalls.
2. Set both `ghcr.io/voidzero-dev/vite-plus` tags in the `Dockerfile` to the new `vite-plus` version.
3. Set `eslint-plugin-oxlint` to the version `vp toolchain oxlint` shows.
4. `tools/oxlint/anti-slop` imports `vite-plus/lint/plugins` and can't be edited. If its tests break, hold Vite+ instead.

## Couplings

- TypeScript moves only as far as `@typescript-eslint/parser`'s `typescript` peer range allows.
- `@types/node` stays on the Node major in `devEngines`.
- A framework that asks for a newer Vite than vite-plus bundles keeps the peer warning, explained in the PR body. Don't force Vite past vite-plus.

## Verify

- `vp run lint`, `vp run format:check`, `vp run type-check`
- every suite in `AGENTS.md` [Testing](../../AGENTS.md#testing), including the `@webkit` journeys
- `vp run db:generate` writes no new migration (a drizzle-kit bump can change the output)
- `docker build .` and `docker build --target migrator .`

Updates can break these without a type error, so check that their tests ran:

- zod: the wire contract test (`SYNC_SCHEMA_VERSION`)
- Dexie: the device store migration chain in the Nuxt suite
- Workbox and `@vite-pwa/nuxt`: the offline journeys in the UI suite
- licences: CI's image checks fail on a new licence without a notice

## The pull request

One PR: `chore(deps): ...`, naming the notable moves in plain words. The body lists the breaking changes found and how each was handled, the packages held back and why, the peer warnings left, and the audit advisories left with why each is acceptable.
