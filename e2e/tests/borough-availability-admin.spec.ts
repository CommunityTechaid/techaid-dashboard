/**
 * Borough Availability admin tab (issue #179) — a borough-group x device-type matrix with
 * staged edits, saved wholesale in one mutation.
 *
 * Mirrors feature-flags-interpretability.spec.ts: the Admin Panel is opened, GraphQL is
 * stubbed by inspecting the raw request body, and Auth0 is a synthetic cache entry.
 *
 * Two load-bearing behaviours get their own tests rather than a passing mention:
 *  - the unsaved-change count is derived from a diff against the pristine snapshot, not an
 *    edit counter, so setting a cell back to its original value must clear it again; and
 *  - AUTO is not implemented server-side, so selecting it must surface an explicit warning
 *    rather than silently look like a working third state.
 *
 * Stock-based availability (issue #353, flag `stock-based-availability`) is covered in the second
 * describe at the bottom. The mock plays the PART of the server for it: with the flag off it is a
 * server that predates the feature and rejects `offered`, `stockLevels` and `stockThresholds` as
 * unknown, so the flag-off path cannot start sending them without a test going red.
 *
 * @mocked — every GraphQL operation is page.route-stubbed and the Auth0 cache is written
 * directly, so no token is needed.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const ADMIN_PANEL_PATH = '/dashboard/admin-panel';

const DEVICE_KEYS = [
  'laptops',
  'phones',
  'tablets',
  'allInOnes',
  'desktops',
  'commsDevices',
  'broadbandHubs',
  'other',
];

/** Production-shaped seed: an "all on" live group and a one-device pilot group. */
function seedGroups() {
  return [
    {
      id: '1',
      name: 'Lambeth & Southwark',
      boroughs: ['Lambeth', 'Southwark'],
      status: 'LIVE',
      maxPerReferee: 3,
      availability: DEVICE_KEYS.map((deviceType) => ({ deviceType, mode: 'ON' })),
      updatedAt: '2026-08-01T10:00:00Z',
    },
    {
      id: '2',
      name: 'Tower Hamlets',
      boroughs: ['Tower Hamlets'],
      status: 'PILOT',
      maxPerReferee: 1,
      availability: DEVICE_KEYS.map((deviceType) => ({
        deviceType,
        mode: deviceType === 'laptops' ? 'ON' : 'OFF',
      })),
      updatedAt: '2026-08-13T10:00:00Z',
    },
  ];
}

/**
 * Everything offered service-wide. The default because the borough matrix is only meaningful
 * below a permissive global row — with a switch off, its whole column is disabled by design.
 */
const GLOBALS_ALL_ON = {
  id: '1',
  canPublicRequestLaptop: true,
  canPublicRequestPhone: true,
  canPublicRequestTablet: true,
  canPublicRequestDesktop: true,
  canPublicRequestSIMCard: true,
  canPublicRequestBroadbandHub: true,
  updatedAt: '2026-08-01T10:00:00Z',
};

async function fulfillJson(route: Route, body: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

interface MockOpts {
  groups?: ReturnType<typeof seedGroups>;
  exceptions?: { id: string; organisationId: string; organisationName: string; boroughGroupId: string; maxPerReferee: number }[];
  /** Every SaveBoroughAvailability mutation body lands here, for "was it sent?" assertions. */
  capturedSaves?: string[];
  /** Every SearchReferringOrganisations request body lands here, for "did it ask the right field?" assertions. */
  capturedOrgQueries?: string[];
  /** When set, BoroughAvailabilityAdmin replies with this GraphQL error instead of data. */
  loadError?: string;
  organisations?: { id: string; name: string }[];
  /** The global (service-wide) offer. Defaults to everything on. */
  adminConfig?: Record<string, unknown> | null;
  /** `stock-based-availability`. Off (default) also makes this a server without the stock schema. */
  stockFlag?: boolean;
  /** What `stockLevels` returns. Defaults to STOCK_LEVELS. */
  stockLevels?: StockLevelRow[];
  /** While true `stockLevels` replies with a GraphQL error. May be flipped mid-test. */
  stockFailing?: { value: boolean };
  /** Every request body, in order, for "was X ever asked for?" assertions. */
  capturedBodies?: string[];
}

interface StockLevelRow {
  deviceType: string;
  inStock: number;
  minimum: number | null;
  state: 'OPEN' | 'CLOSED' | 'NO_MINIMUM';
}

/** Server-shaped `stockLevels.levels`, in DeviceType declaration order, all eight types. */
const STOCK_LEVELS: StockLevelRow[] = [
  { deviceType: 'laptops', inStock: 12, minimum: 10, state: 'OPEN' },
  { deviceType: 'phones', inStock: 4, minimum: 10, state: 'CLOSED' },
  { deviceType: 'tablets', inStock: 7, minimum: null, state: 'NO_MINIMUM' },
  // Not shown in the card (no row on the matrix), but it holds a minimum that a save must keep.
  { deviceType: 'allInOnes', inStock: 1, minimum: 3, state: 'CLOSED' },
  { deviceType: 'desktops', inStock: 0, minimum: null, state: 'NO_MINIMUM' },
  { deviceType: 'commsDevices', inStock: 30, minimum: null, state: 'NO_MINIMUM' },
  { deviceType: 'broadbandHubs', inStock: 2, minimum: null, state: 'NO_MINIMUM' },
  { deviceType: 'other', inStock: 0, minimum: null, state: 'NO_MINIMUM' },
];

const STOCK_FIELD_REJECTION = (field: string) => ({
  errors: [{ message: `Validation error (FieldUndefined@[${field}]) : Field '${field}' is undefined` }],
});

async function installMocks(page: Page, opts: MockOpts = {}): Promise<void> {
  const groups = opts.groups ?? seedGroups();
  const exceptions = opts.exceptions ?? [];
  const organisations = opts.organisations ?? [{ id: '10', name: 'Example Org' }];
  const stockLevels = opts.stockLevels ?? STOCK_LEVELS;

  /** `DeviceAvailability.offered`: ON/OFF as stored; AUTO only with a minimum and enough stock. */
  const resolveOffered = (deviceType: string, mode: string): boolean => {
    if (mode === 'ON') return true;
    if (mode !== 'AUTO') return false;
    const level = stockLevels.find((l) => l.deviceType === deviceType);
    return !!level && level.minimum !== null && level.inStock >= level.minimum;
  };

  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    opts.capturedBodies?.push(body);

    if (body.includes('SaveBoroughAvailability')) {
      opts.capturedSaves?.push(body);
      const parsed = JSON.parse(body);
      if (!opts.stockFlag && body.includes('stockThresholds')) {
        return fulfillJson(route, STOCK_FIELD_REJECTION('stockThresholds'));
      }
      return fulfillJson(route, { data: { saveBoroughAvailability: parsed.variables?.data?.groups ?? [] } });
    }
    if (body.includes('SearchReferringOrganisations')) {
      opts.capturedOrgQueries?.push(body);
      // The real schema has NO `content` field on `referringOrganisations` (it resolves to a
      // single ReferringOrganisation) — the field that paginates is `referringOrganisationsConnection`.
      // A component querying the wrong one gets rejected live with:
      //   Validation error (FieldUndefined@[referringOrganisations/content]) : Field 'content' in
      //   type 'ReferringOrganisation' is undefined
      // which meant the picker silently returned zero rows against the real API forever, and no
      // exception could ever be saved. This mock is written to agree with the REAL schema, not to
      // accommodate whatever the client happens to send — mirroring a wrong query back at itself
      // would hide this exact regression again.
      if (!body.includes('referringOrganisationsConnection')) {
        return fulfillJson(route, {
          errors: [
            {
              message:
                "Validation error (FieldUndefined@[referringOrganisations/content]) : Field 'content' in type 'ReferringOrganisation' is undefined",
            },
          ],
        });
      }
      return fulfillJson(route, { data: { referringOrganisationsConnection: { content: organisations } } });
    }
    if (body.includes('StockLevelsAdmin')) {
      if (!opts.stockFlag) return fulfillJson(route, STOCK_FIELD_REJECTION('stockLevels'));
      if (opts.stockFailing?.value) return fulfillJson(route, { errors: [{ message: 'stock boom' }] });
      return fulfillJson(route, {
        data: { stockLevels: { countedAt: '2026-12-03T14:32:00Z', levels: stockLevels } },
      });
    }
    if (body.includes('BoroughAvailabilityAdmin')) {
      if (opts.loadError) {
        return fulfillJson(route, { errors: [{ message: opts.loadError }] });
      }
      // The schema field, not whatever the client asked for: `offered` exists only on a server
      // that has the stock feature, and is returned only when selected.
      const wantsOffered = body.includes('offered');
      if (wantsOffered && !opts.stockFlag) return fulfillJson(route, STOCK_FIELD_REJECTION('availability/offered'));
      return fulfillJson(route, {
        data: {
          boroughGroups: groups.map((g) => ({
            ...g,
            availability: g.availability.map((a) =>
              wantsOffered ? { ...a, offered: resolveOffered(a.deviceType, a.mode) } : a,
            ),
          })),
          referrerLimitExceptions: exceptions,
          adminConfig: opts.adminConfig ?? GLOBALS_ALL_ON,
        },
      });
    }
    if (body.includes('featureFlagsPublic')) {
      return fulfillJson(route, {
        data: {
          featureFlagsPublic: opts.stockFlag ? [{ key: 'stock-based-availability', enabled: true }] : [],
        },
      });
    }
    if (body.includes('adminConfig')) {
      return fulfillJson(route, {
        data: {
          adminConfig: {
            id: '1',
            canPublicRequestSIMCard: false,
            canPublicRequestLaptop: false,
            canPublicRequestPhone: false,
            canPublicRequestBroadbandHub: false,
            canPublicRequestTablet: false,
            canPublicRequestDesktop: false,
            createdAt: null,
            updatedAt: null,
          },
        },
      });
    }
    if (body.includes('buildInfo')) {
      return fulfillJson(route, { data: { buildInfo: { version: '1.0.0-test', commit: 'abc', time: '2026-01-01T00:00:00Z' } } });
    }
    return fulfillJson(route, { data: {} });
  });
}

/** Opens the Admin Panel and switches to the Device Availability tab. */
async function openAvailabilityTab(page: Page): Promise<void> {
  await page.goto(ADMIN_PANEL_PATH);
  await page.getByRole('link', { name: 'Device Availability' }).click();
  await expect(page.locator('[data-testid="availability-matrix"]')).toBeVisible({ timeout: 15_000 });
}

function cell(page: Page, groupId: string, key: string) {
  return page.locator(`[data-testid="cell-${groupId}-${key}"]`);
}

test.describe('borough availability admin @mocked', () => {
  test.beforeEach(async ({ page }) => {
    await loginWith(page, ['app:admin']);
  });

  test('the PILOT status renders as plain text, not a badge', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="group-row-1"]')).toBeVisible();
    await expect(page.locator('[data-testid="group-row-2"]')).toBeVisible();
    await expect(page.locator('[data-testid="group-row-2"]')).toContainText('Tower Hamlets');

    // An amber badge reads as "needs attention"; PILOT is a settled state of the group, not a
    // problem with it, so the status is plain muted text rather than a badge.
    const status = page.locator('[data-testid="group-status-2"]');
    await expect(status).toBeVisible();
    await expect(status).toContainText('PILOT');
    await expect(status).not.toHaveClass(/badge/);
    await expect(status.locator('.badge')).toHaveCount(0);
  });

  test('cells reflect stored modes', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await expect(cell(page, '2', 'laptops')).toHaveAttribute('aria-label', /: ON$/);
    await expect(cell(page, '2', 'phones')).toHaveAttribute('aria-label', /: OFF$/);
  });

  test('clicking a cell opens the in-flow editor, only one at a time', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await cell(page, '2', 'phones').click();
    await expect(page.locator('[data-testid="cell-editor"]')).toBeVisible();
    await expect(page.locator('[data-testid="cell-editor"]')).toHaveCount(1);

    await cell(page, '2', 'laptops').click();
    await expect(page.locator('[data-testid="cell-editor"]')).toHaveCount(1);

    await page.locator('[data-testid="close-editor"]').click();
    await expect(page.locator('[data-testid="cell-editor"]')).toHaveCount(0);
  });

  test('changing a mode stages the change but does not save', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { capturedSaves });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="save-availability"]')).toBeDisabled();

    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-on"]').click();

    await expect(page.locator('[data-testid="unsaved-count"]')).toBeVisible();
    await expect(page.locator('[data-testid="save-availability"]')).toBeEnabled();
    expect(capturedSaves).toHaveLength(0);
  });

  test('setting a value back to its original clears the unsaved state', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-on"]').click();
    await expect(page.locator('[data-testid="unsaved-count"]')).toBeVisible();

    await page.locator('[data-testid="mode-off"]').click();
    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="save-availability"]')).toBeDisabled();
  });

  test('AUTO surfaces its inert warning', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-auto"]').click();

    const warning = page.locator('[data-testid="auto-warning-2"]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(/not yet implemented/i);
    await expect(warning).toContainText(/Off/);
  });

  test('save sends the complete configuration, both groups, wholesale', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { capturedSaves });
    await openAvailabilityTab(page);

    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-on"]').click();
    await page.locator('[data-testid="save-availability"]').click();

    await expect.poll(() => capturedSaves.length).toBe(1);
    const parsed = JSON.parse(capturedSaves[0]);
    const groups = parsed.variables?.data?.groups ?? [];
    expect(groups).toHaveLength(2);
    expect(groups.map((g: any) => g.id).sort()).toEqual(['1', '2']);

    const group2 = groups.find((g: any) => g.id === '2');
    const phonesEntry = group2.availability.find((a: any) => a.deviceType === 'phones');
    expect(phonesEntry.mode).toBe('ON');

    await expect(page.locator('#toast-container')).toContainText('Availability saved');
  });

  test('exceptions table: add, remove, and blocked save when incomplete', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { capturedSaves });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="no-exceptions"]')).toBeVisible();

    await page.locator('[data-testid="add-exception"]').click();
    await expect(page.locator('[data-testid="exceptions-table"]')).toBeVisible();
    await expect(page.locator('[data-testid="exception-org-0"]')).toBeVisible();

    // A row with no organisation selected must block save, with an error toast and no mutation.
    await page.locator('[data-testid="save-availability"]').click();
    await expect(page.locator('#toast-container')).toContainText('Every exception needs an organisation and a borough group');
    expect(capturedSaves).toHaveLength(0);

    await page.locator('[data-testid="remove-exception-0"]').click();
    await expect(page.locator('[data-testid="no-exceptions"]')).toBeVisible();
  });

  test('an organisation picked from the lookup saves as an exception', async ({ page }) => {
    /**
     * The bug this guards: the old control was a native `<input list=datalist>` bound to
     * free-text `organisationName`, and it only recorded `organisationId` when the typed text
     * matched an option's label character-for-character — including the " #10" id suffix nobody
     * would type. An admin who typed the organisation's name and pressed Save Configuration got
     * the toast "Every exception needs an organisation and a borough group" while looking at a
     * box that plainly showed the organisation's name. Selecting from the ng-select typeahead
     * must both silence that toast and stage the real id.
     */
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { capturedSaves });
    await openAvailabilityTab(page);

    await page.locator('[data-testid="add-exception"]').click();

    const orgSelect = page.locator('[data-testid="exception-org-0"]');
    await orgSelect.click();
    const searchResp = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('SearchReferringOrganisations'),
      { timeout: 10_000 },
    );
    await orgSelect.locator('.ng-input input').fill('Exa');
    await searchResp;

    const option = page.locator('.ng-option', { hasText: 'Example Org #10' });
    await option.waitFor({ state: 'visible', timeout: 10_000 });
    await option.click();

    await page.locator('[data-testid="exception-group-0"]').selectOption('2');
    await page.locator('[data-testid="exception-limit-0"]').fill('3');

    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => capturedSaves.length).toBe(1);

    const parsed = JSON.parse(capturedSaves[0]);
    expect(parsed.variables?.data?.exceptions).toEqual([
      { organisationId: '10', boroughGroupId: '2', maxPerReferee: 3 },
    ]);

    await expect(page.locator('#toast-container')).toContainText('Availability saved');
    await expect(page.locator('#toast-container')).not.toContainText('Every exception needs an organisation');
  });

  test('the organisation lookup queries the connection field the server actually exposes', async ({ page }) => {
    /**
     * Live UAT root cause behind the "cannot save an exception" report: the component's search
     * query asked for `referringOrganisations { content { id name } } }`, but on the real schema
     * `referringOrganisations` resolves to a SINGLE ReferringOrganisation with no `content` field.
     * The real API rejected every search with:
     *   Validation error (FieldUndefined@[referringOrganisations/content]) : Field 'content' in
     *   type 'ReferringOrganisation' is undefined
     * so the picker returned zero rows against the real API, always — no organisation id could
     * ever be recorded, and Save could only ever answer "Every exception needs an organisation
     * and a borough group". A mocked test could not see this on its own: the mock mirrored the
     * component's own (wrong) field name, so client and mock agreed with each other and
     * disagreed with the server. This test inspects the raw outgoing query instead of trusting
     * that a mock response arrived at all.
     */
    test.setTimeout(60_000);
    const capturedOrgQueries: string[] = [];
    await installMocks(page, { capturedOrgQueries });
    await openAvailabilityTab(page);

    await page.locator('[data-testid="add-exception"]').click();

    const orgSelect = page.locator('[data-testid="exception-org-0"]');
    await orgSelect.click();
    const searchResp = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('SearchReferringOrganisations'),
      { timeout: 10_000 },
    );
    await orgSelect.locator('.ng-input input').fill('Exa');
    await searchResp;

    expect(capturedOrgQueries.length).toBeGreaterThan(0);
    expect(capturedOrgQueries[0]).toContain('referringOrganisationsConnection');
    expect(capturedOrgQueries[0]).not.toMatch(/referringOrganisations\(/);
  });

  test("searching in one exception row does not blank another row's selection", async ({ page }) => {
    // The old shared results list: a search in the second row replaced the array driving both
    // rows' picker, so a valid earlier selection rendered as blank even though its id was still
    // staged for save. Each row now owns its own options list, seeded from its own last search.
    test.setTimeout(60_000);
    await installMocks(page);
    await openAvailabilityTab(page);

    await page.locator('[data-testid="add-exception"]').click();
    await page.locator('[data-testid="add-exception"]').click();

    const row0 = page.locator('[data-testid="exception-org-0"]');
    await row0.click();
    const row0Search = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('SearchReferringOrganisations'),
      { timeout: 10_000 },
    );
    await row0.locator('.ng-input input').fill('Exa');
    await row0Search;
    const row0Option = page.locator('.ng-option', { hasText: 'Example Org #10' });
    await row0Option.waitFor({ state: 'visible', timeout: 10_000 });
    await row0Option.click();

    await expect(row0.locator('.ng-value-label')).toContainText('Example Org');

    // Registered AFTER installMocks on purpose, same pattern as the global-row test below: a
    // subsequent SearchReferringOrganisations call gets a different organisation list, and
    // everything else falls back to the general mock.
    await page.route('**/graphql', async (route) => {
      const body = route.request().postData() ?? '';
      if (body.includes('SearchReferringOrganisations')) {
        return fulfillJson(route, { data: { referringOrganisationsConnection: { content: [{ id: '20', name: 'Other Org' }] } } });
      }
      return route.fallback();
    });

    const row1 = page.locator('[data-testid="exception-org-1"]');
    await row1.click();
    const row1Search = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('SearchReferringOrganisations'),
      { timeout: 10_000 },
    );
    await row1.locator('.ng-input input').fill('Oth');
    await row1Search;
    await page.locator('.ng-option', { hasText: 'Other Org #20' }).waitFor({ state: 'visible', timeout: 10_000 });

    // Row 0's selection must still be intact: the search in row 1 must not have replaced it.
    await expect(row0.locator('.ng-value-label')).toContainText('Example Org');
  });

  test('searching an exception org does not itself mark the config dirty', async ({ page }) => {
    // Only {organisationId, boroughGroupId, maxPerReferee} are snapshotted for exceptions — the
    // per-row options list and search Subject are not, so merely searching (without changing the
    // selection) must not flip the header into "unsaved changes".
    test.setTimeout(60_000);
    await installMocks(page, {
      exceptions: [
        { id: 'e1', organisationId: '10', organisationName: 'Example Org', boroughGroupId: '1', maxPerReferee: 2 },
      ],
    });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);

    const row0 = page.locator('[data-testid="exception-org-0"]');
    await row0.click();
    const searchResp = page.waitForResponse(
      (r) => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('SearchReferringOrganisations'),
      { timeout: 10_000 },
    );
    await row0.locator('.ng-input input').fill('Exa');
    await searchResp;

    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
  });

  test('a failed load is reported, not silent', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { loadError: 'boom' });
    await page.goto(ADMIN_PANEL_PATH);
    await page.getByRole('link', { name: 'Device Availability' }).click();

    await expect(page.locator('[data-testid="availability-load-error"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-testid="availability-matrix"]')).toHaveCount(0);
  });

  test('a failed load cannot be saved over the top of', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { loadError: 'boom', capturedSaves });
    await page.goto(ADMIN_PANEL_PATH);
    await page.getByRole('link', { name: 'Device Availability' }).click();
    await expect(page.locator('[data-testid="availability-load-error"]')).toBeVisible({ timeout: 15_000 });

    // The regression this guards: a failed load left groups/exceptions empty while `pristine`
    // was still the empty string, so the two differed and the component reported itself dirty.
    // Save was enabled, and pressing it sent {groups: [], exceptions: []} to a mutation that
    // replaces the configuration wholesale — deleting every borough group and every exception.
    // A transient 500 on a routine page open was one click from wiping the config.
    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="save-availability"]')).toBeDisabled();

    // Force the click regardless of the disabled attribute — a future refactor that re-enables
    // the button must still not be able to send an empty configuration.
    await page.locator('[data-testid="save-availability"]').dispatchEvent('click');
    await page.waitForTimeout(500);
    expect(capturedSaves).toHaveLength(0);
  });
});

/**
 * The global row, absorbed from the old Application Configuration tab.
 *
 * It exists because the relationship was invisible while the two lived on separate tabs: the six
 * `canPublicRequest*` switches are the ceiling for the whole matrix, so a device switched off
 * globally cannot be offered by any borough — and an admin who switched a borough on regardless
 * saw a successful save and no change on the request form, with nothing to explain why.
 */
test.describe("device availability global row @mocked", () => {
  test.beforeEach(async ({ page }) => {
    await loginWith(page, ["app:admin"]);
  });

  test("a globally-off device disables that column for every borough", async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { adminConfig: { ...GLOBALS_ALL_ON, canPublicRequestPhone: false } });
    await openAvailabilityTab(page);

    // Disabled, not hidden — the borough setting is still real, just outranked.
    await expect(cell(page, "1", "phones")).toBeDisabled();
    await expect(cell(page, "2", "phones")).toBeDisabled();
    await expect(cell(page, "1", "phones")).toHaveAttribute("aria-label", /switched off for all boroughs/);

    // A column that IS on globally stays editable, so this is the switch talking and not a
    // wholesale lockout.
    await expect(cell(page, "1", "laptops")).toBeEnabled();
  });

  test("toggling a global switch stages a change and sends updateAdminConfig on save", async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    let globalUpdate: string | null = null;

    await installMocks(page, { capturedSaves });
    // Registered AFTER installMocks on purpose: Playwright matches routes in reverse registration
    // order, so the last one wins and everything it does not claim falls back to the general mock.
    await page.route("**/graphql", async (route) => {
      const body = route.request().postData() ?? "";
      if (body.includes("UpdateAdminConfig")) {
        globalUpdate = body;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ data: { updateAdminConfig: GLOBALS_ALL_ON } }),
        });
      }
      return route.fallback();
    });
    await openAvailabilityTab(page);

    await page.locator("[data-testid=\"global-cell-tablets\"]").click();
    await expect(page.locator("[data-testid=\"unsaved-count\"]")).toContainText("1 unsaved change");

    await page.locator("[data-testid=\"save-availability\"]").click();
    await expect(page.locator("#toast-container")).toContainText("Availability saved");

    expect(globalUpdate).toContain("canPublicRequestTablet");
    // The matrix itself did not change, so the borough half must not have been sent — the two
    // records are saved independently to keep the ordinary save a single call.
    expect(capturedSaves).toHaveLength(0);
  });
});


/**
 * Stock-based availability (#353). Contract: techaid-server#71 — `stockLevels`,
 * `DeviceAvailability.offered`, `saveBoroughAvailability(stockThresholds)`.
 *
 * Two things are load-bearing and have their own tests:
 *  - flag off must leave the tab byte-for-byte what a server without the feature can serve: no
 *    `offered`, no `stockLevels` request, no `stockThresholds` (that server rejects unknown fields,
 *    and the mock above rejects them too); and
 *  - a failed `stockLevels` read must not leave Save enabled with blank minimums, because
 *    `stockThresholds` is the complete set and the server clears every type that is not listed.
 */
test.describe('borough availability stock-based @mocked', () => {
  test.beforeEach(async ({ page }) => {
    await loginWith(page, ['app:admin']);
  });

  /** Tower Hamlets with laptops AUTO (12 in stock, minimum 10: open), phones AUTO (4 < 10:
   *  closed) and tablets AUTO (no minimum), the rest as the seed. */
  function autoGroups() {
    const groups = seedGroups();
    const modes: Record<string, string> = { laptops: 'AUTO', phones: 'AUTO', tablets: 'AUTO' };
    groups[1].availability = groups[1].availability.map((a) => ({ ...a, mode: modes[a.deviceType] ?? a.mode }));
    return groups;
  }

  const minInput = (page: Page, key: string) => page.locator(`[data-testid="stock-min-${key}"]`);

  test('flag off: no card, no stockLevels request, nothing new in the load or the save', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedBodies: string[] = [];
    const capturedSaves: string[] = [];
    await installMocks(page, { capturedBodies, capturedSaves });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="stock-card"]')).toHaveCount(0);
    expect(capturedBodies.some((b) => b.includes('StockLevelsAdmin') || b.includes('stockLevels'))).toBe(false);
    const load = capturedBodies.find((b) => b.includes('BoroughAvailabilityAdmin'))!;
    expect(load).not.toContain('offered');

    // The existing wording stands.
    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-auto"]').click();
    await expect(page.locator('[data-testid="cell-editor"]')).toContainText('Not stock-tracked yet');
    await expect(page.locator('[data-testid="auto-warning-2"]')).toContainText(/not yet implemented/i);

    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => capturedSaves.length).toBe(1);
    expect(capturedSaves[0]).not.toContain('stockThresholds');
    await expect(page.locator('#toast-container')).toContainText('Availability saved');
  });

  test('flag on: the card shows counts, states and when they were counted', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { stockFlag: true });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="stock-card"]')).toBeVisible();
    await expect(page.locator('[data-testid="stock-counted-at"]')).toContainText(/Stock counted at \d\d:\d\d/);
    await expect(page.getByRole('button', { name: /Refresh counts/ })).toBeVisible();

    await expect(page.locator('[data-testid="stock-count-laptops"]')).toHaveText('12');
    await expect(page.locator('[data-testid="stock-count-phones"]')).toHaveText('4');
    await expect(minInput(page, 'laptops')).toHaveValue('10');
    await expect(minInput(page, 'tablets')).toHaveValue('');
    await expect(page.locator('[data-testid="stock-state-laptops"]')).toContainText('Open');
    await expect(page.locator('[data-testid="stock-state-phones"]')).toContainText('Closed');
    await expect(page.locator('[data-testid="stock-state-tablets"]')).toContainText('No minimum');

    // One row per matrix column; all-in-ones and other have no column so no row.
    await expect(page.locator('[data-testid^="stock-row-"]')).toHaveCount(6);
    await expect(page.locator('[data-testid="stock-row-allInOnes"]')).toHaveCount(0);
    // Real labelled inputs.
    await expect(page.getByLabel('Minimum Phones in stock needed to offer')).toBeVisible();
  });

  test('editing a minimum stages it; save sends stockThresholds with the groups; hidden types are kept', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { stockFlag: true, capturedSaves });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await minInput(page, 'phones').fill('3');

    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('1 unsaved change');
    await expect(page.locator('[data-testid="save-availability"]')).toBeEnabled();
    // The badge follows the staged minimum (4 in stock >= 3).
    await expect(page.locator('[data-testid="stock-state-phones"]')).toContainText('Open');
    expect(capturedSaves).toHaveLength(0);

    // A matrix edit and a minimum edit count together.
    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-auto"]').click();
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('2 unsaved changes');

    // Clearing it (empty = no minimum) is a staged change too.
    await minInput(page, 'tablets').fill('5');
    await minInput(page, 'laptops').fill('');
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('4 unsaved changes');

    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => capturedSaves.length).toBe(1);
    const data = JSON.parse(capturedSaves[0]).variables.data;
    expect(data.groups.map((g: any) => g.id).sort()).toEqual(['1', '2']);
    expect(data.groups.find((g: any) => g.id === '2').availability.find((a: any) => a.deviceType === 'phones').mode).toBe('AUTO');
    const byType = Object.fromEntries(data.stockThresholds.map((t: any) => [t.deviceType, t.minimum]));
    expect(byType).toMatchObject({
      laptops: null, // emptied
      phones: 3,
      tablets: 5,
      desktops: null,
      commsDevices: null,
      broadbandHubs: null,
      // Not on screen, but the server clears unlisted types: it must be sent back unchanged.
      allInOnes: 3,
    });
    await expect(page.locator('#toast-container')).toContainText('Availability saved');
  });

  test('a minimum-only edit is saveable, and setting it back clears the unsaved state', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { stockFlag: true, capturedSaves });
    await openAvailabilityTab(page);

    await minInput(page, 'phones').fill('11');
    await expect(page.locator('[data-testid="unsaved-count"]')).toBeVisible();
    await minInput(page, 'phones').fill('10');
    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="save-availability"]')).toBeDisabled();

    await minInput(page, 'phones').fill('11');
    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => capturedSaves.length).toBe(1);
    const sent = JSON.parse(capturedSaves[0]).variables.data;
    expect(sent.stockThresholds.find((t: any) => t.deviceType === 'phones').minimum).toBe(11);
  });

  test('Discard reverts staged minimums', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { stockFlag: true, capturedSaves });
    await openAvailabilityTab(page);

    await minInput(page, 'phones').fill('99');
    await expect(page.locator('[data-testid="unsaved-count"]')).toBeVisible();

    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Discard' }).click();

    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(minInput(page, 'phones')).toHaveValue('10');
    expect(capturedSaves).toHaveLength(0);
  });

  test('a negative minimum is rejected client-side and nothing is sent', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    await installMocks(page, { stockFlag: true, capturedSaves });
    await openAvailabilityTab(page);

    await minInput(page, 'phones').fill('-2');
    await expect(minInput(page, 'phones')).toHaveClass(/is-invalid/);
    await page.locator('[data-testid="save-availability"]').click();
    await expect(page.locator('#toast-container')).toContainText('whole number of 0 or more');
    expect(capturedSaves).toHaveLength(0);
  });

  test('Auto cells show open or closed from the server-resolved `offered`', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { stockFlag: true, groups: autoGroups() });
    await openAvailabilityTab(page);

    const laptops = cell(page, '2', 'laptops');
    await expect(laptops).toHaveAttribute('data-auto-state', 'open');
    await expect(laptops).toHaveAttribute('aria-label', 'Laptops in Tower Hamlets: Auto: 12 in stock, minimum 10 \u2014 offered');
    await expect(laptops.locator('.badge')).toHaveClass(/bg-info/);

    const phones = cell(page, '2', 'phones');
    await expect(phones).toHaveAttribute('data-auto-state', 'closed');
    await expect(phones).toHaveAttribute('aria-label', 'Phones in Tower Hamlets: Auto: 4 in stock, minimum 10 \u2014 closed');
    // Closed is a dashed outline, not just a different colour.
    await expect(phones.locator('.badge')).toHaveClass(/chip-auto-closed/);
    await expect(phones.locator('.badge')).toHaveCSS('border-top-style', 'dashed');
    await expect(phones.locator('.badge i')).toHaveClass(/fa-bolt/);

    await expect(cell(page, '2', 'tablets')).toHaveAttribute('aria-label', 'Tablets in Tower Hamlets: Auto: no minimum set \u2014 closed');
    // Non-AUTO cells keep their plain labels.
    await expect(cell(page, '1', 'laptops')).toHaveAttribute('aria-label', /: ON$/);
  });

  test('Auto with no minimum keeps its warnings; Auto with a minimum does not', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { stockFlag: true, groups: autoGroups() });
    await openAvailabilityTab(page);

    // Tablets is AUTO with no minimum: the group alert and the editor line both say so.
    const warning = page.locator('[data-testid="auto-warning-2"]');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText('no minimum');
    await expect(warning).not.toContainText('not yet implemented');
    await cell(page, '2', 'tablets').click();
    await expect(page.locator('[data-testid="auto-no-minimum"]')).toContainText(
      'Set a minimum in Stock-based availability below, or this stays closed.',
    );

    // Giving it one removes both, and the editor explains the live state instead.
    await minInput(page, 'tablets').fill('5');
    await expect(warning).toHaveCount(0);
    await expect(page.locator('[data-testid="auto-no-minimum"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="auto-explainer"]')).toContainText('7 in stock now');
    await expect(page.locator('[data-testid="auto-explainer"]')).toContainText('offered');
    await expect(page.locator('[data-testid="cell-editor"]')).not.toContainText('Not stock-tracked yet');
    // And the chip follows the staged minimum.
    await expect(cell(page, '2', 'tablets')).toHaveAttribute('data-auto-state', 'open');
  });

  test('a failed stockLevels read blocks Save until it is retried', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedSaves: string[] = [];
    const stockFailing = { value: true };
    await installMocks(page, { stockFlag: true, capturedSaves, stockFailing });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="stock-load-error"]')).toBeVisible();
    await expect(page.locator('[data-testid="stock-table"]')).toHaveCount(0);

    // The matrix itself loaded, so it can be edited \u2014 but not saved with unknown minimums.
    await cell(page, '2', 'phones').click();
    await page.locator('[data-testid="mode-on"]').click();
    await expect(page.locator('[data-testid="unsaved-count"]')).toBeVisible();
    await expect(page.locator('[data-testid="save-availability"]')).toBeDisabled();
    await page.locator('[data-testid="save-availability"]').dispatchEvent('click');
    await page.waitForTimeout(500);
    expect(capturedSaves).toHaveLength(0);

    stockFailing.value = false;
    await page.locator('[data-testid="stock-retry"]').click();
    await expect(page.locator('[data-testid="stock-table"]')).toBeVisible();
    await expect(page.locator('[data-testid="save-availability"]')).toBeEnabled();
    // The staged matrix edit survived the retry.
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('1 unsaved change');
  });

  test('Refresh counts re-reads stock without losing a staged minimum', async ({ page }) => {
    test.setTimeout(60_000);
    const capturedBodies: string[] = [];
    await installMocks(page, { stockFlag: true, capturedBodies });
    await openAvailabilityTab(page);

    await minInput(page, 'phones').fill('6');
    const before = capturedBodies.filter((b) => b.includes('StockLevelsAdmin')).length;
    await page.locator('[data-testid="stock-refresh"]').click();
    await expect.poll(() => capturedBodies.filter((b) => b.includes('StockLevelsAdmin')).length).toBe(before + 1);
    await expect(minInput(page, 'phones')).toHaveValue('6');
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('1 unsaved change');
  });
});
