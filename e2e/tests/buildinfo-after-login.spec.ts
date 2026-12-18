/**
 * The API version in the footer comes from a signed-in `buildInfo` call, never the anonymous probe.
 *
 * `buildInfo` does two jobs. Before login, BackendStatusService polls it (a raw fetch, no token) to
 * learn the API container is awake. Staff also see the API version in the footer's "Version Info"
 * tooltip. The server now answers anonymous callers with an empty BuildInfo (no version, name, time
 * or commit), so the public can no longer read the exact build of a public repo. That means:
 *
 *   - the probe must not ask for version fields (it only needs an answer), and
 *   - the footer must fetch the version itself once the user is signed in, with the token.
 *
 * The mock plays the new server: no Authorization header, empty BuildInfo; with one, the real values.
 *
 * @mocked: all GraphQL stubbed; the session is synthetic (loginWith).
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

interface BuildInfoCall {
  body: string;
  authorised: boolean;
}

async function fulfill(route: Route, data: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
}

async function installMocks(page: Page): Promise<BuildInfoCall[]> {
  const calls: BuildInfoCall[] = [];
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) {
      const authorised = !!(await route.request().headerValue('authorization'));
      calls.push({ body: raw, authorised });
      return fulfill(route, {
        buildInfo: authorised
          ? { __typename: 'BuildInfo', version: '9.9.9-test', commit: 'abc1234', time: '2026-12-18T10:00:00Z' }
          : { __typename: 'BuildInfo', version: null, commit: null, time: null },
      });
    }
    if (raw.includes('featureFlagsPublic')) return fulfill(route, { featureFlagsPublic: [] });
    return fulfill(route, {
      kits: { totalElements: 0 }, donors: { totalElements: 0 }, typeCount: [], statusCount: [],
      requestCount: { LAPTOP: 0, TABLET: 0, OTHER: 0, SMARTPHONE: 0, ALLINONE: 0, DESKTOP: 0, COMMSDEVICE: 0, BROADBANDHUB: 0 },
      taskAlerts: [],
    });
  });
  return calls;
}

const asksForVersionFields = (body: string) => /\b(version|commit|time|name)\b/.test(body);

test.describe('API version only after login @mocked', () => {
  test('signed in: the footer shows the version from an authorised buildInfo call', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['read:kits']);
    const calls = await installMocks(page);
    await page.goto('/dashboard');

    const versionInfo = page.locator('div[title^="API:"]');
    await expect(versionInfo).toHaveAttribute('title', /^API: 9\.9\.9-test \(abc1234\) 2026-12-18 \//, { timeout: 30_000 });

    const probes = calls.filter(c => !c.authorised);
    expect(probes.length, 'the anonymous readiness probe still runs').toBeGreaterThan(0);
    for (const probe of probes) {
      expect(asksForVersionFields(probe.body), `probe asked for version fields: ${probe.body}`).toBe(false);
    }
    expect(calls.some(c => c.authorised), 'an authorised buildInfo call was made').toBe(true);
  });

  test.describe('anonymous visitor', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('no buildInfo call is authorised or asks for version fields', async ({ page }) => {
      test.setTimeout(60_000);
      const calls = await installMocks(page);
      await page.goto('/organisation-device-request');
      await expect.poll(() => calls.length, { timeout: 30_000 }).toBeGreaterThan(0);
      for (const call of calls) {
        expect(call.authorised).toBe(false);
        expect(asksForVersionFields(call.body), `anonymous call asked for version fields: ${call.body}`).toBe(false);
      }
    });
  });
});
