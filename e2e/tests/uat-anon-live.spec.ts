/**
 * Anonymous checks against the REAL UAT API, run after every UAT deploy (deploy-dev.yml,
 * job `uat-verify-live`).
 *
 * Every @mocked spec fakes the API, so none of them can notice the deployed dashboard and the
 * deployed API disagreeing (schema drift, a renamed field, an edge rule blocking the browser).
 * Live staff specs need a hand-copied token, which CI does not have. The public pages need no
 * token: they call the real API as an anonymous visitor, which is exactly what this spec does.
 *
 * Deliberately NOT @mocked: no GraphQL is stubbed, so it must never join the mocked suite, and
 * `--grep @mocked` / `npm run e2e:fast` do not select it. Select it with `--grep @uat-anon`:
 *
 *   npx playwright test --config playwright.config.uat.ts --grep @uat-anon
 *
 * Read-only by design. The one write-adjacent call is a single delivery-booking eligibility
 * lookup of an obviously non-existent reference; the API rate-limits that query to
 * 20 requests / 600 s per IP, so this spec makes exactly ONE (no loops) and never submits a
 * booking (Turnstile is on that page).
 *
 * Assertions use stable structure (a rendered page and form, error-free HTTP 200 GraphQL
 * responses), never exact CMS copy, which staff edit freely.
 *
 * A 403 on /graphql here is always the Cloudflare edge (challenge / bot rule), never the app.
 */
import { Page } from '@playwright/test';
import { test, expect } from '../helpers/csp';

test.use({ storageState: { cookies: [], origins: [] } });

interface GraphqlTraffic {
  /** Non-200 responses, GraphQL `errors`, and failed requests. Must stay empty. */
  problems: string[];
  /** Operation names of every /graphql POST answered. */
  seen: string[];
}

/** Watches every GraphQL response: non-200 or a body with `errors` is recorded as a problem. */
function watchGraphql(page: Page): GraphqlTraffic {
  const traffic: GraphqlTraffic = { problems: [], seen: [] };
  page.on('response', async (response) => {
    if (!response.url().includes('/graphql') || response.request().method() !== 'POST') {
      return;
    }
    const post = response.request().postData() ?? '';
    const op =
      /"operationName":"(\w+)"/.exec(post)?.[1] ??
      /\b(adminConfig|featureFlagsPublic|buildInfo|deliveryBookingEligibilityPublic|deliveryAvailabilityPublic)\b/.exec(post)?.[1] ??
      'unnamed';
    traffic.seen.push(op);
    if (response.status() !== 200) {
      traffic.problems.push(`${op}: HTTP ${response.status()}`);
      return;
    }
    try {
      const body = await response.json();
      if (body?.errors?.length) {
        traffic.problems.push(`${op}: ${JSON.stringify(body.errors).slice(0, 300)}`);
      }
    } catch (e) {
      traffic.problems.push(`${op}: unreadable body (${(e as Error).message})`);
    }
  });
  page.on('requestfailed', (req) => {
    if (req.url().includes('/graphql')) {
      traffic.problems.push(`graphql request failed: ${req.failure()?.errorText}`);
    }
  });
  return traffic;
}

/** Records any request touching the Auth0 tenant: an anonymous visitor must make none. */
function watchAuth0(page: Page): { hits: string[] } {
  const state = { hits: [] as string[] };
  page.on('request', (req) => {
    if (/auth0\.com/.test(req.url())) {
      state.hits.push(req.url());
    }
  });
  return state;
}

test.describe('anonymous visitor against the real UAT API @uat-anon', () => {
  test('public device-request page renders real content and its form', async ({ page }) => {
    const traffic = watchGraphql(page);
    const auth0 = watchAuth0(page);

    await page.goto('/organisation-device-request');

    // adminConfig answering flips the page to its ready state, which renders the CMS post
    // (findContent) above the form. Wait on structure, not copy.
    await expect(page.locator('form').first()).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => (await page.locator('body').innerText()).trim().length, { timeout: 15_000 })
      .toBeGreaterThan(200);
    await expect(page.getByText(/server is starting up/i)).toHaveCount(0);

    // Let any late redirect or in-flight query land before judging.
    await page.waitForTimeout(1_500);

    await expect(page).toHaveURL(/organisation-device-request/);
    expect(auth0.hits, 'an anonymous visitor must never reach Auth0').toEqual([]);
    expect(traffic.seen, 'the page should have queried the real API').toContain('adminConfig');
    expect(traffic.problems, 'every GraphQL response must be HTTP 200 with no errors').toEqual([]);
  });

  test('public delivery booking page renders; one lookup of a non-existent reference gets the not-eligible message', async ({ page }) => {
    const traffic = watchGraphql(page);
    const auth0 = watchAuth0(page);

    await page.goto('/delivery-booking');

    const reference = page.locator('input[formControlName="ctaReference"]');
    await expect(reference).toBeVisible({ timeout: 30_000 });

    // Exactly ONE eligibility lookup (20 / 600 s per IP limit). Not a real request id.
    await reference.fill('999999999');
    const lookup = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('deliveryBookingEligibilityPublic'),
    );
    await page.locator('button[type="submit"]').click();
    const response = await lookup;

    expect(response.status(), 'eligibility lookup must reach the app, not be blocked at the edge').toBe(200);
    const body = await response.json();
    expect(body.errors, 'an unknown reference is a normal answer, not a GraphQL error').toBeUndefined();
    expect(body.data.deliveryBookingEligibilityPublic.eligible).toBe(false);

    // The app shows the server's message and stays on the reference step. (A transport failure
    // would instead let the visitor through to the day step, so this also proves a real answer.)
    const message = page.locator('.status--error');
    await expect(message).toBeVisible();
    await expect(message).not.toBeEmpty();
    await expect(message).not.toContainText(/something went wrong/i);
    await expect(reference).toBeVisible();

    expect(auth0.hits, 'an anonymous visitor must never reach Auth0').toEqual([]);
    expect(traffic.problems, 'every GraphQL response must be HTTP 200 with no errors').toEqual([]);
  });
});
