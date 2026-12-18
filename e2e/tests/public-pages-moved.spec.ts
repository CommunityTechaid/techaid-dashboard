/**
 * The `public-pages-moved` flag retires the dashboard's own public pages.
 *
 * The public request and booking journeys now live in a standalone app (techaid-dashboard-public,
 * request.communitytechaid.org.uk; request-testing on UAT and locally). While the flag is off the
 * dashboard's /organisation-device-request and /delivery-booking work as before. Once an admin turns
 * it on, both send the visitor to the same path on the public app, query string kept, so old links,
 * bookmarks and the Wix iframe still land somewhere that works. Turning it off brings them back.
 * Staff-only routes such as /device-request-admin are never redirected.
 *
 * @mocked: GraphQL stubbed; the public app's host is stubbed too, so nothing leaves the machine.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const PUBLIC_APP = 'https://request-testing.communitytechaid.org.uk';

async function fulfill(route: Route, data: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
}

async function installMocks(page: Page, moved: boolean): Promise<void> {
  await page.route(`${PUBLIC_APP}/**`, route =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<h1 id="public-app">public app</h1>' }),
  );
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) return fulfill(route, { buildInfo: { __typename: 'BuildInfo', version: null, commit: null, time: null } });
    if (raw.includes('featureFlagsPublic')) {
      return fulfill(route, {
        featureFlagsPublic: [
          { key: 'public-pages-moved', enabled: moved },
          { key: 'delivery-booking', enabled: true },
        ],
      });
    }
    return fulfill(route, {
      adminConfig: {
        canPublicRequestSIMCard: true, canPublicRequestLaptop: true, canPublicRequestPhone: true,
        canPublicRequestBroadbandHub: true, canPublicRequestTablet: true, canPublicRequestDesktop: true,
        membershipOverLimitMode: 'OFF', membershipGraceRequests: 0,
      },
      post: null, boroughAvailabilityPublic: [], taskAlerts: [],
      kits: { totalElements: 0 }, donors: { totalElements: 0 }, typeCount: [], statusCount: [],
      requestCount: { LAPTOP: 0, TABLET: 0, OTHER: 0, SMARTPHONE: 0, ALLINONE: 0, DESKTOP: 0, COMMSDEVICE: 0, BROADBANDHUB: 0 },
    });
  });
}

test.describe('public-pages-moved flag @mocked', () => {
  test.describe('anonymous visitor', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('flag on: the request page moves to the public app, query kept', async ({ page }) => {
      test.setTimeout(60_000);
      await installMocks(page, true);
      await page.goto('/organisation-device-request?utm_source=wix');
      await expect(page).toHaveURL(`${PUBLIC_APP}/organisation-device-request?utm_source=wix`, { timeout: 30_000 });
      await expect(page.locator('#public-app')).toBeVisible();
    });

    test('flag on: the booking page moves to the public app, query kept', async ({ page }) => {
      test.setTimeout(60_000);
      await installMocks(page, true);
      await page.goto('/delivery-booking?ref=3283');
      await expect(page).toHaveURL(`${PUBLIC_APP}/delivery-booking?ref=3283`, { timeout: 30_000 });
    });

    test('flag off: the request page stays on the dashboard', async ({ page }) => {
      test.setTimeout(60_000);
      await installMocks(page, false);
      await page.goto('/organisation-device-request');
      await expect(page.locator('#postcode')).toBeVisible({ timeout: 30_000 });
      expect(new URL(page.url()).host).not.toBe(new URL(PUBLIC_APP).host);
    });
  });

  test('flag on: the staff request page is not redirected', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['read:requests', 'write:requests']);
    await installMocks(page, true);
    await page.goto('/device-request-admin');
    await expect(page.locator('#postcode')).toBeVisible({ timeout: 30_000 });
    expect(new URL(page.url()).pathname).toBe('/device-request-admin');
  });
});
