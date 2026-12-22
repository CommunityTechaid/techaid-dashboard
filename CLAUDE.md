# techaid-dashboard

Angular dashboard for [CommunityTechAid](https://communitytechaid.org.uk), a charity that collects, refurbishes, and distributes tech donations to people in need.

## Building

```bash
npm install
ng build
ng build --configuration production   # use this to verify correctness — it's stricter
```

## Running Locally

```bash
ng serve
```

The dev server proxies `/api` → `http://localhost:8080` (the techaid-server API run via its `docker compose`; see README). To load data you need that API running. Without it:
- Auth0 login still works — it uses the real `techaid-auth.eu.auth0.com` tenant, no API required
- All GraphQL queries will fail with network errors — lists and tables will be empty or error

Auth is configured in `src/app/shared/services/authentication.service.ts`. The Auth0 client ID and domain are hardcoded there.

## Architecture

| Concern | Implementation | Key files |
|---|---|---|
| Change detection | **Zoneless** — `provideZonelessChangeDetection()`, no zone.js (#115). Async template state must be a signal or call `markForCheck()`; see the architecture-contract skill §6 | `src/main.ts` |
| GraphQL client | Apollo Angular v14 (`@apollo/client@4`) | `src/app/graphql.module.ts` |
| State management | NGXS v22 | `src/app/state/` |
| UI components | ng-bootstrap v21 + Bootstrap 5 | throughout |
| Tables | Native signal-based shell `cta-table` (no jQuery / DataTables). The host passes a `source` function and a `ctaRow` template; it keeps DataTables' class names (`dt-container`, `dt-paging`, `table.dataTable`, ...) so styles and specs still match | `src/app/shared/modules/native-table/` (styles: `native-table.css`) |
| Page chrome | Collapsed sidebar and scroll-to-top button (was `sb-admin-2.min.js`) | `src/app/shared/services/layout.service.ts` |
| Dynamic forms | ngx-formly v11 (11 custom field types) | `src/app/shared/modules/formly/` |
| Auth | `@auth0/auth0-angular` v2 (`AuthModule.forRoot`) | `src/app/shared/services/authentication.service.ts`, `src/app/app.module.ts` |
| Feature components | 36 components | `src/app/views/corewidgets/components/` |
| Shared services | 3 services | `src/app/shared/services/` |

Environment configs live in `src/environments/` (dev, prod, uat, local).

`workers/cta-places-proxy/` is the source of truth for the Cloudflare Worker that proxies Google Places for the address fields — it is deployed **manually** (`npx wrangler deploy` from that directory), so keep repo and deployed state in sync when editing it.

`workers/uat-graphql-proxy/` serves `app-testing.communitytechaid.org.uk/graphql` and forwards it to the UAT API, so the UAT dashboard calls its own origin (`environment.uat.ts`). Also deployed **manually**. Tests: `node --test test/*.test.mjs` from its directory.

## Release Workflow

`main` represents the latest state deployed to production. Releases are
driven by [release-please](https://github.com/googleapis/release-please)
running on `dev` (see `.github/workflows/release-please.yml` and
`release-please-config.json`).

How it works:

1. Work merges into `dev` via PR. `dev` auto-deploys to UAT
   (`deploy-dev.yml`). UAT builds carry the **last released** semver from
   `package.json` plus a unique `build` datestamp and `commit` SHA in
   `src/environments/version.ts` — together those three fields identify
   the exact UAT build, even though the semver itself only changes when
   a release ships.
2. release-please watches `dev` and maintains a single open "release PR"
   that bumps `package.json` and updates `CHANGELOG.md` based on
   conventional commit titles (`fix:` → patch, `feat:` → minor, `feat!:`
   or a `BREAKING CHANGE:` footer → major). It updates that PR as more
   commits land.
3. When ready to ship, **merge the release PR into `dev`**. This is the
   explicit "we're shipping this" gate. release-please then tags the
   merge commit `vX.Y.Z` and creates a GitHub Release using the new
   changelog section as the body.
4. Run the `Deploy to Production SWA` workflow (`workflow_dispatch`) to
   deploy the new version from `dev` to production. **Select `dev` in the
   branch dropdown** — GitHub runs the workflow *file* from the ref you
   dispatch on, which on `main` is always the previously deployed copy.
   The workflow fails fast with an explanatory error if dispatched from
   anything other than `dev`. The run then pauses for an approval in the
   `production` GitHub environment (required reviewers: Tony's two accounts)
   before it deploys. On success the
   workflow itself fast-forwards `main` to the deployed commit and
   pushes — no manual step required. The push is a plain (non-force)
   push, so if `main` has somehow diverged from `dev` the workflow
   will fail at that step (the prod deploy itself will have already
   succeeded; recover by inspecting why `main` diverged and fixing it
   by hand).

   Manual fallback, if you ever need to FF `main` yourself:
   ```bash
   git fetch origin
   git checkout main
   git merge --ff-only origin/dev
   git push origin main
   ```

### Release cut runbook (cross-repo order of operations)

The release-please PR is pure paperwork — merging it never deploys anything.
Deploys only happen when a workflow is dispatched manually. Paperwork first,
then ship; API before UI:

1. **Server** ([techaid-server](https://github.com/CommunityTechaid/techaid-server)):
   merge its open release-please PR into `dev`. release-please tags the release;
   the merge push triggers CI/CD which builds the new image and deploys it to
   api-testing (~6 min). Wait for green.
2. **Server**: run the `promote.yml` workflow (`workflow_dispatch`), leaving
   `image_tag` blank — blank promotes the image UAT is currently running, i.e.
   the freshly tagged build. This is the prod API deploy.
3. **Dashboard** (this repo): merge its open release-please PR into `dev`.
   release-please tags; `deploy-dev.yml` redeploys UAT with the bumped version.
4. **Dashboard**: run `Deploy to Production SWA` (`deploy-prod.yml`,
   `workflow_dispatch`), selecting **`dev`** in the branch dropdown. The run
   pauses for an approval in the `production` environment (reviewers: Tony's two
   accounts) before deploying. On success it fast-forwards `main` itself.
5. Post-deploy: `CSP_PROBE_REF=<id> node e2e/csp-probe.mjs https://app.communitytechaid.org.uk`
   verifies the booking page's Turnstile/CSP on the prod origin. `<id>` is a production
   device request in status `PROCESSING_EQUALITIES_DATA_COMPLETE`; the probe cannot look one
   up on production (the saved E2E token is for the Dev & UAT Auth0 app) and submits nothing.
   `node e2e/typeform-probe.mjs https://app.communitytechaid.org.uk` does the same for the public
   request form's equalities Typeform (real embed script + CSP; needs no token, submits nothing) —
   the Playwright suite never reaches the real Typeform host.

Why this order: deploying before merging the release PR ships a build stamped
with the old version, and the tag lands on a commit that isn't what's deployed.
Server before dashboard because UI features depend on API mutations.

Conventional commits matter here: release-please reads them to pick the
version bump and to build the changelog. When squash-merging a PR, give
it a conventional title (`fix: …`, `feat: …`, `chore: …`, `docs: …`,
`feat!: …`) so the next release reflects the change correctly. `refactor:`
appears in the changelog under "Code Refactoring" (`release-please-config.json`
`changelog-sections`) and on its own triggers a patch release, so use it for
rewrites staff will notice (e.g. the native-table migration). Test-only
changes, docs and CI tweaks (`chore:`, `test:`, `docs:`, `ci:`) won't trigger
a version bump or appear in the changelog.

Safety rails:
- Never push to `main` other than the fast-forward described above.
- The `master` branch was renamed to `main` on 2026-10-27; `dev` is the default branch.
- Never create `v*` tags manually — release-please owns those.
- The `deploy/dev/*` and `deploy/prod/*` tags created by the deploy
  workflows are deployment markers (separate from release tags) and
  remain useful for "which build went out when".

## Testing

Run the full e2e suite against the UAT backend (requires a valid token in `e2e/.auth/user.json`):

```bash
# Save a fresh token first (obtain bearer token from DevTools → Application → localStorage)
E2E_BEARER_TOKEN=<token> node e2e/save-token.mjs

# Run all tests
npx playwright test

# Run a specific suite
npx playwright test tabs
```

The dev server is started automatically (`ng serve --configuration uat-local`). The `uat-local`
config uses a local proxy to forward `/graphql` to `api-testing.communitytechaid.org.uk`, which
avoids CORS issues. The Playwright tests additionally inject an `Authorization` header via
`page.route()` to guarantee every request is authenticated even before the Auth0 SDK initialises.

`ng build --configuration production` remains the primary structural signal — if it compiles
cleanly, the code is sound.

### Getting a bearer token for live-UAT e2e

The live suite needs a real token in `e2e/.auth/user.json`. Get one by logging in at the running
dashboard, then DevTools → Application → Local Storage → copy the Auth0 access token, then:

```bash
E2E_BEARER_TOKEN=<token> node e2e/save-token.mjs
```

Tokens last 24h (measured from the JWT: `exp - iat` is exactly 86400). The `@mocked` subset (`npm run e2e:fast`) needs **no** token — it stubs all
GraphQL and mints a fake JWT (this is what CI runs). Never commit anything under `e2e/.auth/`.

### Where each test tier runs (PR → UAT → prod)

The PR gate is kept short so fixes reach UAT fast; UAT is where the thorough run happens.

| Stage | Workflow / job | What runs |
|---|---|---|
| PR → `dev` | `ci.yml`: `lint`, `build`, `e2e-smoke`, `dependency-review` | eslint, production build, the `@smoke` subset (`npm run e2e:smoke`, 20 `@mocked` tests, ~30 s), dependency review (fails on high-severity advisories) |
| PR, on demand | `ci.yml` dispatched with `full_e2e: true` | the whole `@mocked` suite, sharded — for big refactors before merge |
| merge → UAT | `deploy-dev.yml`: `deploy`, then `uat-verify` (3 shards) + `uat-verify-report` | deploys, then runs the whole `@mocked` suite against the **deployed** UAT site (real CSP), merges the shards into one report, sets commit status `uat-verify` on the deployed sha, and opens/updates/closes the `UAT verification failing` issue |
| merge → UAT (live API) | `deploy-dev.yml`: `uat-verify-live` | the read-only `@uat-anon` spec (`uat-anon-live.spec.ts`): public request + booking pages as an anonymous visitor against the **real** UAT API; its blob joins the same merged report, and `uat-verify` is `success` only if this and the mocked shards both passed |
| merge → UAT (live API, M2M token) | `deploy-dev.yml`: `uat-verify-m2m` | the read-only `@uat-m2m` subset of the live specs (list pages from `uat-list-pages-live.spec.ts` except the admin-only audit tabs, plus navigation, smoke, the Age-column check, and `audit-permission-gate-live`, which asserts audit history is refused to a token without `admin:*`) against the **real** UAT API, signed in with an Auth0 machine-to-machine token (7 `read:*` authorities, no `read:users`) minted from the `uat` environment's `AUTH0_E2E_CLIENT_ID` / `AUTH0_E2E_CLIENT_SECRET`. **Informational for now** (`continue-on-error`): it does not feed the `uat-verify` status or the issue, cannot turn the run red, and its blob is a separate artifact (`blob-report-m2m`) |
| UAT → prod | `deploy-prod.yml` | refuses unless dev HEAD has `uat-verify` = success (emergency input `skip_uat_verify`) |

A red `uat-verify` does not roll UAT back; it flags the build and blocks prod. A newer deploy
cancels the older verification, so the result always describes what UAT is serving now.
Other live-UAT specs (non-`@mocked`, not `@uat-anon` / `@uat-m2m`) still run locally with a hand-copied token; they are not in CI.
When adding a spec, tag it `@smoke` only if it is fast and guards something fundamental.

## Issue Triage Workflow

When asked to triage open GitHub issues (manually or via a scheduled task), follow this loop for
each open `bug`-labelled issue. The repo is `CommunityTechaid/techaid-dashboard` — use `gh` for
all GitHub interactions.

1. **Read the issue.** `gh issue view <num> --comments`. If a previous triage comment exists
   from you (look for the "🤖 Triage" header), skip — don't re-triage the same issue.

2. **Attempt to replicate against UAT.** The UAT-backed local server (`ng serve --configuration
   uat-local`, started automatically by Playwright) talks to `api-testing.communitytechaid.org.uk`,
   so reproductions exercise real UAT data. Prefer driving the repro through a Playwright spec
   under `e2e/tests/` — that doubles as the red test for step 4. A fresh bearer token in
   `e2e/.auth/user.json` is required (see the Testing section above).

3. **Branch on outcome.**
   - **Cannot replicate / not enough info:** post a comment on the issue listing the specific
     details still needed (exact steps, browser, role/permissions, screenshots, console errors,
     network traces, affected record IDs). Do not open a PR. Add label `needs-info` if it does
     not exist, create it (`gh label create needs-info`).
   - **Can replicate:** continue to step 4.

4. **Red/green test + fix.** Every fix MUST land alongside an automated E2E test that fails
   before the fix and passes after — this is non-negotiable, it's how the suite grows.
   - Write the failing Playwright spec first under `e2e/tests/` (commit it red if helpful for
     review clarity).
   - Implement the minimum fix. Verify `ng build --configuration production` and the new test
     both pass.
   - Branch name: `claude/issue-<num>-<short-slug>`. One commit per logical change; reference
     the issue in the commit body (`Refs #<num>`).
   - **Stay in scope.** Fix the file(s) the issue actually names. Do not refactor adjacent
     forms, extract shared helpers across components, or sweep "the same pattern elsewhere"
     into this PR even if you spot it — see step 7.

5. **Open the PR and update the issue.**
   - `gh pr create --base dev --title "fix: <summary> (#<num>)" --body ...`. Base is `dev`,
     not `main` — every prior `claude/*` PR has merged into `dev` and main is reserved
     for release cuts. PR body must include `Fixes #<num>`, a one-paragraph root-cause
     explanation, and a "Test plan" section pointing at the new spec.
   - Post a comment on the issue: short summary of the cause, link to the PR, note that it
     awaits human review before merge. Do NOT merge the PR yourself.

6. **Extreme cases (won't fix / by design / external).** If the issue cannot be fixed in this
   codebase (e.g. Cloudflare edge config, upstream API behaviour, an Auth0 tenant setting),
   skip the PR and instead post a comment explaining the root cause and the actionable guidance
   needed to avoid recurrence. Add label `wontfix` only if the maintainers have already agreed
   in-thread — otherwise leave it for a human.

7. **Adjacent-pattern findings — flag, don't fix.** If, while investigating, you notice the
   same root-cause pattern exists in other files that the issue does *not* name (e.g. issue
   #49 was kit-info, but `[disabled]="form.invalid"` exists across many other forms), do
   **not** fan out into them and do **not** open a second PR. Instead, append a clearly-marked
   section to your triage comment on the issue using this exact header so a human can find it:

   ```markdown
   ---

   ## ⚠️ Adjacent-pattern findings — not addressed in PR #<num>

   The same root cause appears in N other places that were **not** touched by this PR. Listed
   for a maintainer to decide whether to schedule a follow-up sweep:

   - `path/to/file.ts:<line>` — short note on why it's the same pattern
   - `path/to/other.html:<line>` — …

   _Skipped because the triage workflow keeps each PR scoped to the reported issue. To act on
   this, open a separate ticket or instruct me to do a sweep PR._
   ```

   Keep the list concrete (file + line + one-line reason). Don't include speculative finds —
   only places where the same root cause clearly applies.

Safety rails for the scheduled task:
- Never force-push, never push to `main` or `dev`, never merge a PR.
- Never commit a bearer token, `.auth/user.json`, or anything under `e2e/.auth/`.
- One PR per issue. Do not open follow-up / sweep / refactor PRs autonomously — see step 7.
- If the build is already broken on `dev` before you start, stop and post a comment on the
  oldest open issue saying triage is paused; don't pile fixes on top of a broken base.

---

