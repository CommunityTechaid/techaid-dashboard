/**
 * Borough Availability admin: the "split" link on a linked group and the "Add borough group"
 * button (designed in the #179 handoff, deliberately left out of PR #184, requested by staff).
 *
 * Both are STAGED like every other edit on the screen: they only change the in-memory matrix, the
 * unsaved counter and Discard cover them, and nothing is sent until Save Configuration. The save
 * payload is the contract with the server (`saveBoroughAvailability` creates groups with no id,
 * keeps the ones with an id, deletes the absent), so the payload assertions are the important ones.
 *
 * The mock answers with the real BoroughGroup shape (ids assigned by "the server"), not by echoing
 * the request back.
 *
 * @mocked — GraphQL is page.route-stubbed and Auth0 is a synthetic cache entry; no token needed.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const DEVICE_KEYS = ['laptops', 'phones', 'tablets', 'allInOnes', 'desktops', 'commsDevices', 'broadbandHubs', 'other'];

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

/** Deliberately non-uniform, so "copies the modes" cannot pass by accident of all-ON/all-OFF. */
const LINKED_MODES: Record<string, string> = { laptops: 'ON', phones: 'AUTO', tablets: 'OFF', desktops: 'ON' };

function linkedGroup() {
  return {
    id: '1',
    name: 'Lambeth & Southwark',
    boroughs: ['Lambeth', 'Southwark'],
    status: 'LIVE',
    maxPerReferee: 3,
    availability: DEVICE_KEYS.map((deviceType) => ({ deviceType, mode: LINKED_MODES[deviceType] ?? 'OFF' })),
    updatedAt: '2026-08-01T10:00:00Z',
  };
}

function towerHamletsGroup() {
  return {
    id: '2',
    name: 'Tower Hamlets',
    boroughs: ['Tower Hamlets'],
    status: 'PILOT',
    maxPerReferee: 1,
    availability: DEVICE_KEYS.map((deviceType) => ({ deviceType, mode: deviceType === 'laptops' ? 'ON' : 'OFF' })),
    updatedAt: '2026-08-13T10:00:00Z',
  };
}

const EXCEPTION = {
  id: '5',
  organisationId: '10',
  organisationName: 'Example Org',
  boroughGroupId: '1',
  maxPerReferee: 6,
};

async function fulfillJson(route: Route, body: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
}

async function installMocks(
  page: Page,
  opts: { groups: unknown[]; exceptions?: unknown[]; saves: any[] },
): Promise<void> {
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('SaveBoroughAvailability')) {
      const data = JSON.parse(body).variables.data;
      opts.saves.push(data);
      // The real mutation returns every saved group with its server-assigned id.
      return fulfillJson(route, {
        data: {
          saveBoroughAvailability: data.groups.map((g: any, i: number) => ({
            id: g.id ?? String(100 + i),
            name: g.name,
            boroughs: g.boroughs,
            status: g.status,
            maxPerReferee: g.maxPerReferee,
            availability: g.availability,
            updatedAt: '2026-12-03T10:00:00Z',
          })),
        },
      });
    }
    if (body.includes('BoroughAvailabilityAdmin')) {
      return fulfillJson(route, {
        data: { boroughGroups: opts.groups, referrerLimitExceptions: opts.exceptions ?? [], adminConfig: GLOBALS_ALL_ON },
      });
    }
    if (body.includes('featureFlagsPublic')) return fulfillJson(route, { data: { featureFlagsPublic: [] } });
    if (body.includes('buildInfo')) {
      return fulfillJson(route, { data: { buildInfo: { version: '1.0.0-test', commit: 'abc', time: '2026-01-01T00:00:00Z' } } });
    }
    return fulfillJson(route, { data: { adminConfig: GLOBALS_ALL_ON } });
  });
}

async function openAvailabilityTab(page: Page): Promise<void> {
  await page.goto('/dashboard/admin-panel');
  await page.getByRole('link', { name: 'Device Availability' }).click();
  await expect(page.locator('[data-testid="availability-matrix"]')).toBeVisible({ timeout: 15_000 });
}

const modeLabel = (page: Page, rowKey: string, device: string) =>
  page.locator(`[data-testid="cell-${rowKey}-${device}"]`).getAttribute('aria-label');

test.describe('borough group split / add @mocked', () => {
  test.beforeEach(async ({ page }) => {
    await loginWith(page, ['app:admin']);
  });

  test('split: confirm names who keeps the exceptions; staged, copied, counted, saved with the original id', async ({ page }) => {
    test.setTimeout(90_000);
    const saves: any[] = [];
    await installMocks(page, { groups: [linkedGroup(), towerHamletsGroup()], exceptions: [EXCEPTION], saves });
    await openAvailabilityTab(page);

    await expect(page.locator('[data-testid="group-row-1"]')).toContainText('Linked group · 2 boroughs');
    // Single-borough groups have no split link.
    await expect(page.locator('[data-testid="split-2"]')).toHaveCount(0);

    // Cancelling stages nothing.
    await page.locator('[data-testid="split-1"]').click();
    const dialog = page.locator('[data-testid="split-dialog"]');
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-testid="split-exceptions-note"]')).toContainText('1 organisation exception');
    await expect(page.locator('[data-testid="split-exceptions-note"]')).toContainText('stay with the Lambeth group');
    await page.locator('[data-testid="split-cancel"]').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="group-row-1"]')).toContainText('Linked group');

    // Confirming stages the split.
    await page.locator('[data-testid="split-1"]').click();
    await page.locator('[data-testid="split-confirm"]').click();
    await expect(dialog).toHaveCount(0);

    const lambeth = page.locator('[data-testid="group-row-1"]');
    const southwark = page.locator('[data-testid="group-row-new-1"]');
    await expect(lambeth).toContainText('Lambeth');
    await expect(lambeth).not.toContainText('Linked group');
    await expect(southwark).toContainText('Southwark');
    await expect(southwark).not.toContainText('Linked group');
    for (const [device, mode] of Object.entries({ laptops: 'ON', phones: 'AUTO', tablets: 'OFF', desktops: 'ON' })) {
      expect(await modeLabel(page, '1', device)).toContain(`: ${mode}`);
      expect(await modeLabel(page, 'new-1', device)).toContain(`: ${mode}`);
    }
    await expect(page.locator('[data-testid="max-per-referee-new-1"]')).toHaveValue('3');
    // Original group (rename + membership) + one new group.
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('2 unsaved changes');

    // The exceptions table lists the new group, but it cannot take an exception until saved.
    await page.locator('[data-testid="add-exception"]').click();
    const sel = page.locator('[data-testid="exception-group-1"] option');
    await expect(sel).toHaveCount(3);
    await expect(page.locator('[data-testid="exception-group-1"] option', { hasText: 'Southwark' })).toBeDisabled();
    await page.locator('[data-testid="remove-exception-1"]').click();

    // Nothing has been sent.
    expect(saves).toHaveLength(0);

    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => saves.length).toBe(1);
    const [first, second, third] = saves[0].groups;
    expect(first).toMatchObject({ id: '1', name: 'Lambeth', boroughs: ['Lambeth'], status: 'LIVE', maxPerReferee: 3 });
    expect(second.id).toBeUndefined();
    expect(second).toMatchObject({ name: 'Southwark', boroughs: ['Southwark'], status: 'LIVE', maxPerReferee: 3 });
    expect(third).toMatchObject({ id: '2', boroughs: ['Tower Hamlets'] });
    for (const group of [first, second]) {
      const byType = Object.fromEntries(group.availability.map((a: any) => [a.deviceType, a.mode]));
      expect(byType).toMatchObject({ laptops: 'ON', phones: 'AUTO', tablets: 'OFF', desktops: 'ON' });
    }
    // The exception still points at the original group's id.
    expect(saves[0].exceptions).toEqual([{ organisationId: '10', boroughGroupId: '1', maxPerReferee: 6 }]);
  });

  test('split: Discard restores the linked group and sends nothing', async ({ page }) => {
    test.setTimeout(60_000);
    const saves: any[] = [];
    await installMocks(page, { groups: [linkedGroup(), towerHamletsGroup()], saves });
    await openAvailabilityTab(page);

    await page.locator('[data-testid="split-1"]').click();
    // No exceptions on this group: the dialog says so rather than staying silent.
    await expect(page.locator('[data-testid="split-exceptions-note"]')).toContainText('No organisation exceptions');
    await page.locator('[data-testid="split-confirm"]').click();
    await expect(page.locator('[data-testid="group-row-new-1"]')).toBeVisible();

    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Discard' }).click();

    await expect(page.locator('[data-testid="group-row-new-1"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="group-row-1"]')).toContainText('Linked group · 2 boroughs');
    await expect(page.locator('[data-testid="unsaved-count"]')).toHaveCount(0);
    expect(saves).toHaveLength(0);
  });

  test('add: offers only unassigned boroughs, creates an all-OFF row, saves without an id', async ({ page }) => {
    test.setTimeout(90_000);
    const saves: any[] = [];
    // Only Tower Hamlets is grouped, so Lambeth and Southwark are the unassigned ones.
    await installMocks(page, { groups: [towerHamletsGroup()], saves });
    await openAvailabilityTab(page);

    await page.locator('[data-testid="add-borough-group"]').click();
    const dialog = page.locator('[data-testid="add-group-dialog"]');
    await expect(dialog.locator('input[type="checkbox"]')).toHaveCount(2);
    await expect(dialog.locator('[data-testid="add-borough-Tower Hamlets"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="add-group-confirm"]')).toBeDisabled();

    await dialog.locator('[data-testid="add-borough-Lambeth"]').check();
    await expect(page.locator('[data-testid="add-group-name"]')).toHaveValue('Lambeth');
    await dialog.locator('[data-testid="add-borough-Southwark"]').check();
    await expect(page.locator('[data-testid="add-group-name"]')).toHaveValue('Lambeth & Southwark');
    await expect(page.locator('[data-testid="add-group-status"]')).toHaveValue('PILOT');
    await page.locator('[data-testid="add-group-confirm"]').click();

    const row = page.locator('[data-testid="group-row-new-1"]');
    await expect(row).toContainText('Lambeth & Southwark');
    await expect(row).toContainText('Linked group · 2 boroughs');
    for (const device of ['laptops', 'phones', 'tablets', 'desktops']) {
      expect(await modeLabel(page, 'new-1', device)).toContain(': OFF');
    }
    await expect(page.locator('[data-testid="max-per-referee-new-1"]')).toHaveValue('1');
    await expect(page.locator('[data-testid="unsaved-count"]')).toContainText('1 unsaved change');
    expect(saves).toHaveLength(0);

    // Now everything is grouped, so the button is disabled with the reason beside it.
    await expect(page.locator('[data-testid="add-borough-group"]')).toBeDisabled();
    await expect(page.locator('[data-testid="add-group-none-left"]')).toContainText('already in a group');

    await page.locator('[data-testid="max-per-referee-new-1"]').fill('2');
    await page.locator('[data-testid="save-availability"]').click();
    await expect.poll(() => saves.length).toBe(1);
    const [existing, created] = saves[0].groups;
    expect(existing).toMatchObject({ id: '2', name: 'Tower Hamlets' });
    expect(created.id).toBeUndefined();
    expect(created).toMatchObject({
      name: 'Lambeth & Southwark',
      boroughs: ['Lambeth', 'Southwark'],
      status: 'PILOT',
      maxPerReferee: 2,
    });
    expect(created.availability).toHaveLength(6);
    expect(created.availability.every((a: any) => a.mode === 'OFF')).toBe(true);
  });

  test('add: a custom name and status are sent as chosen', async ({ page }) => {
    test.setTimeout(60_000);
    const saves: any[] = [];
    await installMocks(page, { groups: [linkedGroup()], saves });
    await openAvailabilityTab(page);

    await page.locator('[data-testid="add-borough-group"]').click();
    await page.locator('[data-testid="add-borough-Tower Hamlets"]').check();
    await page.locator('[data-testid="add-group-name"]').fill('East pilot');
    await page.locator('[data-testid="add-group-status"]').selectOption('DRAFT');
    await page.locator('[data-testid="add-group-confirm"]').click();
    await page.locator('[data-testid="save-availability"]').click();

    await expect.poll(() => saves.length).toBe(1);
    expect(saves[0].groups[1]).toMatchObject({ name: 'East pilot', boroughs: ['Tower Hamlets'], status: 'DRAFT' });
  });

  test('add: disabled with an explanation when every borough is already grouped', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, { groups: [linkedGroup(), towerHamletsGroup()], saves: [] });
    await openAvailabilityTab(page);

    const button = page.locator('[data-testid="add-borough-group"]');
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('title', /already in a group/);
    await expect(page.locator('[data-testid="add-group-none-left"]')).toBeVisible();
  });
});
