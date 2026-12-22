/**
 * Where the dashboard and its API share a host behind Cloudflare Access, the Access session can end
 * while a page is open. Access then refuses GraphQL calls itself, with a 401 that looks like the
 * API's own apart from its WWW-Authenticate header. Pinned here:
 *
 *   Access's 401 -> a banner asks the user to reload; the page stays, nobody is sent to Auth0
 *   API's 401    -> unchanged: staff go to Auth0 (expired-session-redirects-to-login.spec.ts) and
 *                   no banner appears
 *
 * and that calls carry X-Requested-With, without which Access answers with a redirect the browser
 * cannot follow (measured on UAT 2026-12-22).
 */
import { Page } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const BANNER = 'Your sign-in has expired';

async function openThenRefuse(page: Page, wwwAuthenticate?: string) {
  const state = { refuse: false, refused: 0, authorizeHits: 0, requestedWith: [] as (string | undefined)[] };
  await page.route('**://techaid-auth.eu.auth0.com/**', route => {
    if (route.request().url().includes('/authorize')) state.authorizeHits++;
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stub auth0 login</body></html>' });
  });
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (state.refuse) {
      state.refused++;
      state.requestedWith.push((await route.request().allHeaders())['x-requested-with']);
      return route.fulfill({
        status: 401,
        contentType: 'text/html',
        headers: wwwAuthenticate ? { 'WWW-Authenticate': wwwAuthenticate } : {},
        body: '<html><body>401 Unauthorized</body></html>',
      });
    }
    const data = raw.includes('buildInfo')
      ? { buildInfo: { version: '1.0.0-test', commit: 'abc', time: '2026-01-01T00:00:00Z' } }
      : { kits: [], donors: [], typeCount: [], statusCount: [], volunteerCount: [] };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });

  await loginWith(page, ['read:kits']);
  await page.goto('/dashboard');
  await expect(page.locator('app-header')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(BANNER)).toHaveCount(0);

  state.refuse = true;
  // In-app navigation, not a page load: the next page's queries are the first to be refused.
  await page.evaluate(() => {
    window.history.pushState({}, '', '/dashboard/devices');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect.poll(() => state.refused, { timeout: 20_000 }).toBeGreaterThan(0);
  return state;
}

test.describe('Cloudflare Access session ends while the page is open @mocked', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('asks the user to reload and does not send them to Auth0', async ({ page }) => {
    const state = await openThenRefuse(page, 'Cloudflare-Access resource_metadata="https://example.test/"');

    await expect(page.getByRole('alert').filter({ hasText: BANNER })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload', exact: true })).toBeVisible();
    await page.waitForTimeout(2_000);
    expect(state.authorizeHits).toBe(0);
    expect(page.url()).toContain('/dashboard');
    expect(state.requestedWith[0]).toBe('XMLHttpRequest');

    // Reloading with a renewed session clears it.
    state.refuse = false;
    await page.getByRole('button', { name: 'Reload', exact: true }).click();
    await expect(page.locator('app-header')).toBeVisible();
    await expect(page.getByText(BANNER)).toHaveCount(0);
  });

  test("the API's own 401 still sends staff to Auth0", async ({ page }) => {
    const state = await openThenRefuse(page);
    await page.waitForURL(/auth0\.com/, { timeout: 30_000 });
    expect(state.authorizeHits).toBeGreaterThan(0);
  });
});
