/**
 * Issue #232: on a laptop, tablet or smartphone whose Battery Health is 50% or below, or empty,
 * the device form shows a low-battery note and, when the server enforces it, locks the three
 * ALLOCATION_* statuses.
 *
 * The lock follows the `battery-health-enforcement` feature flag, like the server guard
 * (techaid-server#264, BatteryHealthGuardService), so the form is never stricter than the server
 * (Tony's review of #418):
 *   - flag ON (enforcing): the three statuses are disabled, and the note says
 *     "Status locked: Battery health too low (40%), please see guide for next steps".
 *   - flag OFF (shadow mode, the default): nothing is disabled, and the note still warns:
 *     "Low battery: Battery health too low (40%), please see guide for next steps".
 *   - flag can't be read: treated as OFF (the server still rejects the save when it's ON).
 * The wording matches the server's own message. "(no reading)" replaces the percentage when the
 * field is empty, so devices with no reading are easy to tell apart.
 *
 *   - Threshold: BATTERY_HEALTH_OK_ABOVE (50), shared with the #231 colour coding.
 *   - DISTRIBUTION_DELIVERED is never locked by this rule (Kocycle devices, repair returns,
 *     request automation).
 *   - Empty counts as low, matching the server.
 *   - Desktops and other types without a battery are out of scope, even though they show red.
 * Kept separate from the sub-status flag lock (kit-locked-status.spec.ts), which disables
 * the whole status field.
 */
import { Page } from '@playwright/test';
import { test, expect } from '../helpers/csp';

const KIT = {
  id: 2132,
  type: 'LAPTOP',
  status: 'PROCESSING_OS_INSTALLED',
  model: 'ThinkPad T480',
  location: 'BANK',
  createdAt: '2025-01-01T00:00:00Z',
  updatedAt: '2025-01-01T00:00:00Z',
  age: 5,
  archived: false,
  make: 'Lenovo',
  deviceVersion: null,
  serialNo: 'SN-2132',
  storageCapacity: 256,
  typeOfStorage: 'SSD',
  ramCapacity: 16,
  cpuType: 'i7',
  cpuCores: 4,
  tpmVersion: '2.0',
  batteryHealth: null as number | null,
  lotId: null,
  locationCode: 'A1',
  donor: null,
  deviceRequest: null,
  notes: [],
  subStatus: {
    installationOfOSFailed: false, wipeFailed: false, needsSparePart: false,
    needsFurtherInvestigation: false, network: null, installedOSName: ['WINDOWS_11'], lockedToUser: false,
  },
};

// The three statuses the rule locks, in the order the form lists them.
const LOCKED = ['ALLOCATION_READY', 'ALLOCATION_QC_COMPLETED', 'ALLOCATION_DELIVERY_ARRANGED'];

/** The note's exact text, which depends on the flag and on the reading. */
function noteText(enforced: boolean, battery: number | null): string {
  const reading = battery === null ? 'no reading' : `${battery}%`;
  return `${enforced ? 'Status locked:' : 'Low battery:'} Battery health too low (${reading}), please see guide for next steps`;
}

// A Promise means the flag answer is held until the test resolves it (late-flag case).
type Flag = boolean | 'unreadable' | Promise<boolean>;

// Mocks the API and opens the kit form for a device of this type and battery reading.
async function openKit(page: Page, type: string, batteryHealth: number | null, flag: Flag) {
  await page.route('**/graphql', async route => {
    const body = route.request().postData() ?? '';
    const json = (o: any) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (body.includes('buildInfo')) return json({ data: { buildInfo: { version: 't', commit: 'c', time: '2026-01-01T00:00:00Z' } } });
    if (body.includes('featureFlagsPublic')) {
      if (flag === 'unreadable') return route.fulfill({ status: 500, body: 'flags unavailable' });
      return json({ data: { featureFlagsPublic: [{ key: 'battery-health-enforcement', enabled: await flag }] } });
    }
    if (body.includes('findKit')) return json({ data: { kit: { ...KIT, type, batteryHealth } } });
    return json({ data: { donorsConnection: { content: [] }, deviceRequestsConnection: { content: [] } } });
  });
  await page.goto(`/dashboard/devices/${KIT.id}`);
  await page.locator('formly-form').waitFor({ state: 'visible', timeout: 30_000 });
  await page.locator('label:has-text("Status of the device")').waitFor({ state: 'visible', timeout: 10_000 });
}

// The values of the status radios that are disabled.
function disabledStatuses(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const label = Array.from(document.querySelectorAll('label'))
      .find(l => (l.textContent || '').includes('Status of the device'));
    const field = label?.closest('formly-field');
    const radios = field ? Array.from(field.querySelectorAll<HTMLInputElement>('input[type="radio"]')) : [];
    return radios.filter(r => r.disabled).map(r => r.value);
  });
}

const note = (page: Page) => page.locator('.alert-warning', { hasText: 'Battery health too low' });

test.describe('kit-info battery status lock (#232) @mocked', () => {
  // [device type, battery health, low?, title]
  const CASES: [string, number | null, boolean, string][] = [
    ['LAPTOP', 51, false, 'laptop at 51'],
    ['LAPTOP', 50, true, 'laptop at exactly 50'],
    ['LAPTOP', 40, true, 'laptop at 40'],
    ['LAPTOP', 0, true, 'laptop at 0'],
    ['LAPTOP', null, true, 'laptop with no reading'],
    ['LAPTOP', 103, false, 'laptop over 100'],
    ['SMARTPHONE', 40, true, 'smartphone at 40'],
    ['DESKTOP', null, false, 'desktop with no reading (out of scope)'],
  ];

  for (const enforced of [true, false]) {
    for (const [type, battery, low, title] of CASES) {
      test(`flag ${enforced ? 'ON' : 'OFF'}: ${title}`, async ({ page }) => {
        await openKit(page, type, battery, enforced);
        // toEqual is exact: with the flag ON only the three allocation statuses are disabled,
        // so DISTRIBUTION_DELIVERED (and every other status) stays enabled.
        await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual(low && enforced ? LOCKED : []);
        if (low) {
          await expect(note(page)).toHaveText(noteText(enforced, battery));
        } else {
          await expect(note(page)).toHaveCount(0);
        }
      });
    }
  }

  test('flag unreadable: treated as OFF (warning only, nothing locked)', async ({ page }) => {
    await openKit(page, 'LAPTOP', 40, 'unreadable');
    await expect(note(page)).toHaveText(noteText(false, 40), { timeout: 10_000 });
    await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual([]);
  });

  test('flag ON: raising the battery to 51 unlocks the statuses without saving', async ({ page }) => {
    await openKit(page, 'LAPTOP', 40, true);
    await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual(LOCKED);

    const battery = page.locator('formly-field-kit-info-input').filter({ hasText: 'Battery Health' });
    await battery.locator('i.fa-edit').click();
    await page.getByRole('button', { name: 'YES, EDIT' }).click();
    await battery.locator('input').fill('51');
    await battery.locator('input').blur();

    await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual([]);
    await expect(note(page)).toHaveCount(0);
  });

  test('flag ON arriving after the kit has rendered still locks the statuses', async ({ page }) => {
    // Hold the flag answer until the form is on screen, so the lock has to be applied late.
    let releaseFlag!: (enabled: boolean) => void;
    const flag = new Promise<boolean>(resolve => { releaseFlag = resolve; });
    await openKit(page, 'LAPTOP', 40, flag);

    // Before the flag arrives the form behaves as flag OFF: warning only, nothing locked.
    await expect(note(page)).toHaveText(noteText(false, 40), { timeout: 10_000 });
    await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual([]);

    releaseFlag(true);

    await expect.poll(() => disabledStatuses(page), { timeout: 5_000 }).toEqual(LOCKED);
    await expect(note(page)).toHaveText(noteText(true, 40));
  });
});
