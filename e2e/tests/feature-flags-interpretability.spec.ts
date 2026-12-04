/**
 * Feature Flags admin tab — every flag must be interpretable (issue #174).
 *
 * The page renders friendly copy from a FLAG_LABELS map keyed by flag key. Before #174
 * only two of the five live flags had an entry, so the rest rendered a raw kebab-case key
 * and — because the description was an empty string behind an @if — no description at all.
 * The failure mode is silent and recurs every time a flag is seeded server-side without
 * matching copy landing here, which is exactly why it went unnoticed.
 *
 * The load-bearing assertion is the LAST one: it walks whatever the server returned and
 * requires a real label and a non-empty description for each. A future flag added without
 * copy fails this spec rather than quietly shipping a blank row.
 *
 * The other assertions pin the meaning-carrying parts that a bare on/off switch cannot
 * convey: that "off" is shadow mode for the three enforcement guards, and that the two
 * ward-lookup flags depend on each other.
 *
 * The `critical` confirm-before-disabling path lost its only user when gdpr-in-app-cleanup
 * was removed (techaid-server #175), so the assertion that a critical flag prompts went with
 * it. What remains is the negative case: an ordinary flag must NOT prompt.
 *
 * @mocked — every GraphQL operation is page.route-stubbed and the Auth0 cache is written
 * directly, so no token is needed.
 */
import { Locator, Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const ADMIN_PANEL_PATH = '/dashboard/admin-panel';

/** The flags seeded in techaid-server. gdpr-in-app-cleanup was removed with the flag itself
 *  (techaid-server #175) once the GDPR job stopped being switchable. */
const SERVER_FLAGS = [
  { key: 'delivery-booking', enabled: false, updatedAt: '2026-08-01T10:00:00Z' },
  { key: 'update-scanner', enabled: false, updatedAt: '2026-08-01T10:00:00Z' },
  { key: 'wipe-cert-enforcement', enabled: false, updatedAt: '2026-08-01T10:00:00Z' },
  { key: 'blocking-flag-enforcement', enabled: false, updatedAt: '2026-08-01T10:00:00Z' },
  { key: 'battery-health-enforcement', enabled: false, updatedAt: '2026-11-10T07:11:55Z' },
  { key: 'tower-hamlets-borough-support', enabled: false, updatedAt: '2026-08-13T10:00:00Z' },
  { key: 'streamlined-ward-lookup', enabled: false, updatedAt: '2026-08-14T10:00:00Z' },
  { key: 'borough-availability-rules', enabled: false, updatedAt: '2026-08-17T10:00:00Z' },
  { key: 'membership-support', enabled: false, updatedAt: '2026-11-02T10:00:00Z' },
  { key: 'native-equalities-form', enabled: false, updatedAt: '2026-11-16T10:00:00Z' },
  { key: 'stock-based-availability', enabled: false, updatedAt: '2026-12-03T10:00:00Z' },
];

/** Permanently on in production and hidden from the tab (see `hidden` in FLAG_LABELS). Their
 *  server rows still exist and the code still reads them, so they stay in SERVER_FLAGS. */
const HIDDEN_FLAGS = ['streamlined-ward-lookup', 'tower-hamlets-borough-support'];

async function fulfillJson(route: Route, body: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

interface MockOpts {
  flags?: { key: string; enabled: boolean; updatedAt?: string }[];
  /** Every updateFeatureFlag mutation body lands here, for "was it sent?" assertions. */
  capturedUpdates?: string[];
  /** When set, updateFeatureFlag replies with this GraphQL error instead of succeeding. */
  updateError?: string;
}

async function installMocks(page: Page, opts: MockOpts = {}): Promise<void> {
  const flags = opts.flags ?? SERVER_FLAGS;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    // The app's backend-status probe: an empty reply makes it show "Server is starting up" and
    // tear down the routed page ~0.5s after it first rendered (the toggle-click flake on
    // WebKit: the row vanished mid-click). Answer it like a healthy server.
    if (body.includes('buildInfo')) {
      return fulfillJson(route, { data: { buildInfo: { version: '0.0.0-e2e', commit: 'e2e', time: '2026-01-01T00:00:00Z' } } });
    }
    if (body.includes('updateFeatureFlag')) {
      opts.capturedUpdates?.push(body);
      if (opts.updateError) {
        return fulfillJson(route, { errors: [{ message: opts.updateError }] });
      }
      const parsed = JSON.parse(body);
      const data = parsed.variables?.data ?? {};
      return fulfillJson(route, {
        data: { updateFeatureFlag: { key: data.key, enabled: data.enabled, updatedAt: '2026-08-13T23:00:00Z' } },
      });
    }
    if (body.includes('featureFlagsPublic')) {
      return fulfillJson(route, { data: { featureFlagsPublic: flags.map(({ key, enabled }) => ({ key, enabled })) } });
    }
    if (body.includes('featureFlags')) {
      return fulfillJson(route, { data: { featureFlags: flags } });
    }
    if (body.includes('adminConfig')) {
      return fulfillJson(route, { data: { adminConfig: { id: '1', canPublicRequestSIMCard: false, canPublicRequestLaptop: false, canPublicRequestPhone: false, canPublicRequestBroadbandHub: false, canPublicRequestTablet: false, canPublicRequestDesktop: false, createdAt: null, updatedAt: null } } });
    }
    return fulfillJson(route, { data: {} });
  });
}

/** Opens the Admin Panel and switches to the Feature Flags tab. */
async function openFlagsTab(page: Page): Promise<void> {
  await page.goto(ADMIN_PANEL_PATH);
  await page.getByRole('link', { name: 'Feature Flags' }).click();
  await expect(page.locator('app-feature-flags')).toBeVisible({ timeout: 15_000 });
  // Rows only exist once the query resolves.
  await expect(page.locator('app-feature-flags .border-bottom').first()).toBeVisible({ timeout: 15_000 });
}

/** The row block for a given flag key, located via the raw key the page now renders. */
function rowFor(page: Page, key: string) {
  return page.locator('app-feature-flags .border-bottom').filter({ has: page.locator('.flag-key', { hasText: key }) });
}

/**
 * Clicks the toggle until the updateFeatureFlag mutation has actually left the page. Under
 * load (WebKit especially) the row's input can be re-created between actionability checks, so
 * a single click may time out or land on a detached node. Never clicks again once a mutation
 * has been captured, so exact-count assertions stay valid.
 */
async function clickUntilSent(toggle: Locator, capturedUpdates: string[]): Promise<void> {
  await expect(async () => {
    if (capturedUpdates.length === 0) await toggle.click({ timeout: 5_000 });
    await expect.poll(() => capturedUpdates.length, { timeout: 3_000 }).toBeGreaterThan(0);
  }).toPass({ timeout: 40_000 });
}

test.describe('feature flags interpretability @mocked', () => {
  test.beforeEach(async ({ page }) => {
    await loginWith(page, ['app:admin']);
  });

  test('renders a human-readable label, not the raw key, for every seeded flag', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openFlagsTab(page);

    // Before #174 these three rendered their kebab key as the heading.
    await expect(rowFor(page, 'wipe-cert-enforcement')).toContainText('Require Wipe Certificate Before Allocation');
    await expect(rowFor(page, 'blocking-flag-enforcement')).toContainText('Block Allocation of Flagged Devices');
    // Seeded by techaid-server V26.10.28.1010 and shipped in 5.1.0 with no copy here.
    await expect(rowFor(page, 'membership-support')).toContainText('Membership Support');
    // Seeded by techaid-server V26.11.16.1000 (6.2.0); shipped to dev with no copy here.
    await expect(rowFor(page, 'native-equalities-form')).toContainText('Native Equalities Form');
    await expect(rowFor(page, 'native-equalities-form')).not.toContainText('No description recorded');
    // Seeded by techaid-server (#71) with the stock-based availability work (#353).
    const stock = rowFor(page, 'stock-based-availability');
    await expect(stock).toContainText('Stock-Based Availability (Auto from stock)');
    await expect(stock).toContainText('Assessment check completed');
    await expect(stock).toContainText('a type with Auto and no minimum stays closed');
    await expect(stock).toContainText('Saved minimums are kept, so switching it back on restores them.');
    await expect(stock).not.toContainText('No description recorded');
    // Seeded by techaid-server V26.11.04.1000 (#264) and live in production with no copy here.
    const battery = rowFor(page, 'battery-health-enforcement');
    await expect(battery).toContainText('Block Allocation of Low-Battery Devices');
    await expect(battery).toContainText('50% or below');
    await expect(battery).not.toContainText('No description recorded');
  });

  test('hides flags that are permanently on, so nobody can switch them off from here', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openFlagsTab(page);

    // The server still returns them; the tab must not render them.
    for (const key of HIDDEN_FLAGS) {
      await expect(rowFor(page, key)).toHaveCount(0);
    }
    await expect(page.locator('app-feature-flags .border-bottom')).toHaveCount(SERVER_FLAGS.length - HIDDEN_FLAGS.length);
    // Hiding must not swallow the live switches next to them.
    await expect(rowFor(page, 'borough-availability-rules')).toHaveCount(1);
    await expect(rowFor(page, 'delivery-booking')).toHaveCount(1);
  });

  test('says that OFF is shadow mode for the three enforcement guards', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openFlagsTab(page);

    // The whole point: a bare on/off switch implies "off = not checked", which is wrong
    // for these. If this wording is lost the page is actively misleading again.
    for (const key of ['wipe-cert-enforcement', 'blocking-flag-enforcement', 'battery-health-enforcement']) {
      await expect(rowFor(page, key)).toContainText('Off does NOT mean unchecked');
      await expect(rowFor(page, key)).toContainText('shadow mode');
    }
  });

  test('a non-critical flag toggles without a confirmation prompt', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedUpdates: string[] = [];
    await installMocks(page, { capturedUpdates });
    await openFlagsTab(page);

    // Guards the confirm from creeping onto every flag: only critical ones prompt.
    let dialogSeen = false;
    page.on('dialog', (dialog) => { dialogSeen = true; return dialog.accept(); });

    await clickUntilSent(rowFor(page, 'delivery-booking').locator('input[type="checkbox"]'), capturedUpdates);
    await expect.poll(() => capturedUpdates.length).toBe(1);
    expect(dialogSeen).toBe(false);
  });

  test('the switch does not lie when the save fails', async ({ page }) => {
    test.setTimeout(60_000);
    // `[checked]` is a one-way binding, so a rejected write leaves the DOM switch flipped
    // while the stored value is unchanged — the switch would report a state the server
    // does not hold. Guards the manual restore in toggle().
    const capturedUpdates: string[] = [];
    await installMocks(page, { updateError: 'nope', capturedUpdates });
    await openFlagsTab(page);

    const row = rowFor(page, 'delivery-booking');
    const toggleInput = row.locator('input[type="checkbox"]');
    await expect(toggleInput).not.toBeChecked();

    // The mutation must really have been sent (and rejected), or the assertion below is vacuous.
    await clickUntilSent(toggleInput, capturedUpdates);
    await expect(toggleInput).not.toBeChecked();
  });

  test('every flag the server returns has a label and a non-empty description', async ({ page }) => {
    test.setTimeout(60_000);
    // An unknown key stands in for a flag seeded server-side before its copy lands here.
    const flags = [...SERVER_FLAGS, { key: 'some-future-flag', enabled: false, updatedAt: '2026-09-01T10:00:00Z' }];
    await installMocks(page, { flags });
    await openFlagsTab(page);

    const visible = flags.filter(({ key }) => !HIDDEN_FLAGS.includes(key));
    const rows = page.locator('app-feature-flags .border-bottom');
    await expect(rows).toHaveCount(visible.length);

    for (const { key } of visible) {
      const row = rowFor(page, key);
      await expect(row).toHaveCount(1);
      // The description sits between the key and the toggle; assert it is real text and
      // not the empty string that used to render as a blank gap.
      const text = (await row.innerText()).replace(key, '').trim();
      expect(text.length, `flag ${key} rendered no descriptive copy`).toBeGreaterThan(40);
      // The fallback is itself longer than 40 characters, so the length check alone let
      // battery-health-enforcement reach production showing it. Only the unknown key may.
      if (key !== 'some-future-flag') {
        await expect(row, `flag ${key} has no copy in FLAG_LABELS`).not.toContainText('No description recorded');
      }
    }

    // The unknown key still gets an explicit fallback rather than a silent blank.
    await expect(rowFor(page, 'some-future-flag')).toContainText('No description recorded for this flag yet');
  });
});
