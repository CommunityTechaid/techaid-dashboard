/**
 * #448: the device form's "Status locked" banner names the flags that are actually ticked.
 *
 * Before, it always said "Status changes are disabled while one or more flags are enabled (Device
 * wipe failed, OS Installation failed, Needs further investigation, or Needs spare part)": the same
 * whatever was ticked, listing flags that weren't, and leaving out Locked to user, which also locks
 * the status. Now it names only the ticked ones, with the checkbox names (without the "?").
 *
 * It also names a ticked flag whose checkbox isn't shown at the device's current status (#449: a
 * device moved on by the Update Scanner with a flag still set), so staff can at least see what's
 * locking it.
 *
 * @mocked — every GraphQL operation is page.route-stubbed; the Auth0 cache is written directly.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const KIT_ID = 2448;
const PREFIX = 'Status locked: Status changes are disabled while the';

type Flags = Partial<Record<'wipeFailed' | 'installationOfOSFailed' | 'needsFurtherInvestigation' | 'needsSparePart' | 'lockedToUser', boolean>>;

const kit = (type: string, status: string, flags: Flags) => ({
  id: KIT_ID, type, status, model: 'ThinkPad T480', location: 'BANK',
  createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z', age: 5, archived: false, make: 'Lenovo',
  deviceVersion: null, serialNo: `SN-${KIT_ID}`, storageCapacity: 256, typeOfStorage: 'SSD', ramCapacity: 16,
  cpuType: 'i7', cpuCores: 4, tpmVersion: '2.0', batteryHealth: 80, lotId: null, locationCode: 'A1',
  donor: null, deviceRequest: null, notes: [],
  subStatus: {
    installationOfOSFailed: false, wipeFailed: false, needsSparePart: false, needsFurtherInvestigation: false,
    network: null, installedOSName: ['WINDOWS_11'], lockedToUser: false, ...flags,
  },
});

const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

async function openKit(page: Page, type: string, status: string, flags: Flags) {
  await loginWith(page, ['read:kits', 'write:kits']);
  await page.route('**/graphql', async route => {
    const body = route.request().postData() ?? '';
    if (body.includes('buildInfo')) return json(route, { data: { buildInfo: { version: 't', commit: 'c', time: '2026-01-01T00:00:00Z' } } });
    if (body.includes('findKit(')) return json(route, { data: { kit: kit(type, status, flags) } });
    return json(route, { data: { donorsConnection: { content: [] }, deviceRequestsConnection: { content: [] } } });
  });
  await page.goto(`/dashboard/devices/${KIT_ID}`);
  await page.locator('label:has-text("Status of the device")').waitFor({ state: 'visible', timeout: 30_000 });
}

const banner = (page: Page) => page.locator('.alert-warning', { hasText: 'Status locked' });

test.describe('"Status locked" banner names the ticked flags (#448) @mocked', () => {
  test('one flag: names it, in the singular', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'LAPTOP', 'PROCESSING_START', { wipeFailed: true });
    await expect(banner(page)).toHaveText(`${PREFIX} 'Device wipe failed' flag is ticked.`, { timeout: 15_000 });
  });

  test('two flags: names both, joined with "and", in the plural', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'LAPTOP', 'PROCESSING_OS_INSTALLED', { needsFurtherInvestigation: true, needsSparePart: true });
    await expect(banner(page)).toHaveText(
      `${PREFIX} 'Needs further investigation' and 'Needs spare part' flags are ticked.`, { timeout: 15_000 });
  });

  test('one of two: names only the ticked one', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'LAPTOP', 'PROCESSING_OS_INSTALLED', { needsSparePart: true });
    await expect(banner(page)).toHaveText(`${PREFIX} 'Needs spare part' flag is ticked.`, { timeout: 15_000 });
    await expect(banner(page)).not.toContainText('Needs further investigation');
  });

  test('Locked to user is named too', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'SMARTPHONE', 'PROCESSING_START', { lockedToUser: true });
    await expect(banner(page)).toHaveText(`${PREFIX} 'Locked to user' flag is ticked.`, { timeout: 15_000 });
  });

  test('names ticked flags whose checkbox is not shown at this status (#449)', async ({ page }) => {
    test.setTimeout(60_000);
    // Moved on to "OS installed" with wipe and OS flags still set: only the investigation and
    // spare-part checkboxes show at this status, so the banner is the only place that says why.
    await openKit(page, 'LAPTOP', 'PROCESSING_OS_INSTALLED',
      { wipeFailed: true, installationOfOSFailed: true, needsSparePart: true });
    await expect(banner(page)).toHaveText(
      `${PREFIX} 'Device wipe failed', 'OS Installation failed' and 'Needs spare part' flags are ticked.`,
      { timeout: 15_000 });
  });

  test('follows the checkboxes live, before saving', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'LAPTOP', 'PROCESSING_OS_INSTALLED', { needsSparePart: true });
    await expect(banner(page)).toHaveText(`${PREFIX} 'Needs spare part' flag is ticked.`, { timeout: 15_000 });

    const checkbox = (label: string) => page.locator('formly-field')
      .filter({ has: page.locator(`label:has-text("${label}")`) })
      .filter({ has: page.locator('input[type="checkbox"]') })
      .last().locator('input[type="checkbox"]').first();

    await checkbox('Needs further investigation?').click();
    await expect(banner(page)).toHaveText(
      `${PREFIX} 'Needs further investigation' and 'Needs spare part' flags are ticked.`);

    await checkbox('Needs spare part?').click();
    await expect(banner(page)).toHaveText(`${PREFIX} 'Needs further investigation' flag is ticked.`);

    await checkbox('Needs further investigation?').click();
    await expect(banner(page)).toHaveCount(0);
  });

  test('no flag ticked: no banner', async ({ page }) => {
    test.setTimeout(60_000);
    await openKit(page, 'LAPTOP', 'PROCESSING_OS_INSTALLED', {});
    await page.waitForTimeout(1000);
    await expect(banner(page)).toHaveCount(0);
  });
});
