/**
 * #449 — a flagged device must not be moved to another status by Bulk Update, and a device that
 * already sits at a status where its flag checkbox is hidden must still be releasable on the form.
 *
 * Root cause: kit-info locks the status radios while ANY blocking flag is ticked, but (a) the Update
 * Scanner only honoured that for 2 of its 3 modes, (b) Bulk Update had no check at all, and (c) each
 * flag's checkbox only renders at one status, so once a flagged device was moved elsewhere the form
 * kept it locked while hiding the only control that releases it.
 *
 * Bulk decision (conservative): flagged devices are skipped, the rest are updated, and the modal says
 * which were left out. Nothing is sent for a flagged device.
 *
 * @mocked — every GraphQL operation is stubbed; the bulk UI needs `app:bulkedit`, which the CI fake
 * token lacks, so the Auth0 cache is written directly.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const CLEAR = {
  wipeFailed: false,
  installationOfOSFailed: false,
  needsFurtherInvestigation: false,
  needsSparePart: false,
  lockedToUser: false,
};

const kitRow = (id: number, subStatus: Record<string, boolean>) => ({
  id,
  make: 'Dell',
  model: `Latitude ${id}`,
  age: 2,
  type: 'LAPTOP',
  status: 'PROCESSING_START',
  location: 'Brixton store',
  updatedAt: '2026-01-01T00:00:00Z',
  createdAt: '2026-01-01T00:00:00Z',
  lotId: null,
  donor: null,
  deviceRequest: null,
  subStatus,
});

const ROWS = [
  kitRow(5001, CLEAR),
  kitRow(5002, { ...CLEAR, wipeFailed: true }),
  kitRow(5003, CLEAR),
];

const reply = (route: Route, data: any) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });

async function stubBulk(page: Page, rows: any[], captured: any[]): Promise<void> {
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) {
      return reply(route, { buildInfo: { version: '1.0.0-test', commit: 'abc', time: '2026-01-01T00:00:00Z' } });
    }
    if (raw.includes('updateKits')) {
      const vars = JSON.parse(raw).variables;
      captured.push(vars);
      return reply(route, { updateKits: vars.ids.map((id: string) => ({ id, status: vars.status })) });
    }
    if (raw.includes('findAllKits')) {
      return reply(route, { kitsConnection: { totalElements: rows.length, number: 0, content: rows } });
    }
    if (raw.includes('findAutocomplete')) {
      return reply(route, { deviceRequestConnection: { content: [] }, donorsConnection: { content: [] },
        donorParentsConnection: { content: [] }, kitsConnection: { content: [] } });
    }
    return reply(route, {});
  });
}

async function openBulkModal(page: Page, rowIds: number[]): Promise<void> {
  await loginWith(page, ['app:bulkedit', 'read:kits', 'write:kits'], {
    subject: 'auth0|e2e-bulk-edit',
    localStorage: { 'kitFilters-kit-index': JSON.stringify({ archived: [false] }) },
  });
  await page.goto('/dashboard/devices');
  await expect(page.locator('#kit-index tbody tr').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('label[for="bulkToggle"]').click();
  for (const id of rowIds) {
    await page.locator('#kit-index tbody tr', { hasText: `Latitude ${id}` }).click();
  }
  await page.evaluate(() => document.querySelector('#toast-container')?.remove());
  await page.locator('label .btn-warning', { hasText: 'Bulk Update' }).click();
  await expect(page.locator('.modal-content')).toBeVisible({ timeout: 10_000 });
}

async function pickStatus(page: Page, label: string): Promise<void> {
  await page.locator('.modal-content ng-select').click();
  await page.locator('.ng-dropdown-panel .ng-option', { hasText: label }).first().click();
}

test.describe('bulk update skips flagged devices (#449) @mocked', () => {
  test('flagged devices are named in the modal and never sent; the rest are updated', async ({ page }) => {
    test.setTimeout(90_000);
    const captured: any[] = [];
    await stubBulk(page, ROWS, captured);
    await openBulkModal(page, [5001, 5002, 5003]);

    const skipped = page.getByTestId('bulk-flagged-skip');
    await expect(skipped).toBeVisible();
    await expect(skipped).toContainText('5002');
    await expect(skipped).not.toContainText('5001');

    await pickStatus(page, 'Device received into CTA');
    await page.locator('.modal-footer .btn-warning', { hasText: 'UPDATE' }).click();

    await expect.poll(() => captured.length, { timeout: 10_000 }).toBe(1);
    expect(captured[0].ids.map(String).sort()).toEqual(['5001', '5003']);
    await expect(page.locator('#toast-container')).toContainText('5002', { timeout: 10_000 });
  });

  test('when every selected device is flagged, UPDATE is disabled and nothing is sent', async ({ page }) => {
    test.setTimeout(90_000);
    const captured: any[] = [];
    await stubBulk(page, [kitRow(5002, { ...CLEAR, wipeFailed: true })], captured);
    await openBulkModal(page, [5002]);

    await expect(page.getByTestId('bulk-flagged-skip')).toBeVisible();
    await pickStatus(page, 'Device received into CTA');
    await expect(page.locator('.modal-footer .btn-warning', { hasText: 'UPDATE' })).toBeDisabled();
    expect(captured).toHaveLength(0);
  });
});

test.describe('kit-info: a ticked flag can always be released (#449) @mocked', () => {
  test('wipeFailed on a device already at OS installed still shows its checkbox, and unticking unlocks the status', async ({ page }) => {
    test.setTimeout(60_000);
    await page.route('**/graphql', async route => {
      const raw = route.request().postData() ?? '';
      if (raw.includes('buildInfo')) {
        return reply(route, { buildInfo: { version: '1.0.0-test', commit: 'abc', time: '2026-01-01T00:00:00Z' } });
      }
      if (raw.includes('findKit')) {
        return reply(route, {
          kit: {
            id: 4728, type: 'LAPTOP', status: 'PROCESSING_OS_INSTALLED', model: 'ThinkPad T480', location: 'BANK',
            createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', age: 5, archived: false,
            make: 'Lenovo', deviceVersion: null, serialNo: 'SN-4728', storageCapacity: 256, typeOfStorage: 'SSD',
            ramCapacity: 16, cpuType: 'i7', cpuCores: 4, tpmVersion: 2, batteryHealth: 85, lotId: null,
            locationCode: 'A1', donor: null, deviceRequest: null, notes: [],
            subStatus: { ...CLEAR, wipeFailed: true, network: null, installedOSName: ['WINDOWS_11'] },
          },
        });
      }
      if (raw.includes('autoComplete')) {
        return reply(route, { donorsConnection: { content: [] }, deviceRequestsConnection: { content: [] } });
      }
      return reply(route, {});
    });

    await page.goto('/dashboard/devices/4728');
    await page.locator('formly-form').waitFor({ state: 'visible', timeout: 30_000 });

    const wipe = page.locator('label:has-text("Device wipe failed")');
    await expect(wipe, 'the ticked flag must stay visible so it can be released').toBeVisible({ timeout: 10_000 });
    const radios = page.locator('formly-field', { hasText: 'Status of the device' }).locator('input[type="radio"]');
    await expect(radios.first()).toBeDisabled();

    await page.locator('label:has-text("Device wipe failed") ~ input[type="checkbox"], label:has-text("Device wipe failed") + input[type="checkbox"]').first().click(); // not uncheck(): the box hides itself once cleared, so Playwright can't re-verify it
    await expect(radios.first()).toBeEnabled({ timeout: 5_000 });
  });
});
