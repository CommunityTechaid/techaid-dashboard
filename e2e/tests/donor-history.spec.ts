/**
 * #234: the donor page gets a History tab, like the referee one, for staff with the admin
 * permission. It lists the donor's revisions, newest first, saying what changed in each.
 *
 * A donor can be a private person, so the personal fields (name, email, phone, address) say only
 * THAT they changed, never the old or new value. Pending a data-protection decision (Tony): if
 * showing the values is fine, drop `personal: true` in donor-audit.strategy.ts and update this spec.
 * The parent donor is an organisation (out of GDPR scope by decision, techaid-server migration
 * V26.08.11.1400), so its change is shown with name and id.
 *
 * Server side is techaid-server#266 (donors part, still open). PROVISIONAL names:
 *   - query:      donorAudits(where: <donor id>)
 *   - permission: admin:donors (or app:admin)
 *
 * @mocked — every GraphQL operation is page.route-stubbed; the Auth0 cache is written directly.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';
import { UNEXPECTED_TEXT } from '../../src/app/shared/utils/error-toast';

const TS = '2026-01-01T00:00:00Z';
const DONOR_ID = 1672;
const LUPITA = { id: 990, name: 'Lupita Ltd' };
// A donor can be moved to another parent donor (the form's "Parent Donor" selector).
const JUANITA = { id: 997, name: 'Juanita Ltd' };

const donor = {
  id: DONOR_ID, name: 'Sam Donor', postCode: 'SW9 0BB', phoneNumber: '07700900222', email: 'new@example.org',
  referral: null, archived: false, isLeadContact: true, donorParent: JUANITA, kits: [],
};

/** The snapshot of the donor at one revision, as the server would send it. */
const snapshot = (over: Record<string, unknown>) => ({
  id: DONOR_ID, name: 'Sam Old', email: 'old@example.org', phoneNumber: '07700900111', postCode: 'SW9 0AA',
  isLeadContact: false, archived: false, donorParentId: LUPITA.id, donorParentName: LUPITA.name, ...over,
});

// Oldest first, as the server sends them. customUser is "email|name"; empty means a system change.
const AUDITS = [
  { type: 'ADD', revision: { id: 201, timestamp: Date.parse('2026-01-01T09:00:00Z'), customUser: 'cat@example.org|Cat Admin' },
    entity: snapshot({}) },
  { type: 'MOD', revision: { id: 202, timestamp: Date.parse('2026-02-01T09:00:00Z'), customUser: 'steve@example.org|Steve Staff' },
    entity: snapshot({ email: 'new@example.org' }) },
  { type: 'MOD', revision: { id: 203, timestamp: Date.parse('2026-03-01T09:00:00Z'), customUser: null },
    entity: snapshot({ email: 'new@example.org', name: 'Sam Donor', phoneNumber: '07700900222' }) },
  { type: 'MOD', revision: { id: 204, timestamp: Date.parse('2026-04-01T09:00:00Z'), customUser: 'cat@example.org|Cat Admin' },
    entity: snapshot({ email: 'new@example.org', name: 'Sam Donor', phoneNumber: '07700900222', isLeadContact: true }) },
  { type: 'MOD', revision: { id: 205, timestamp: Date.parse('2026-05-01T09:00:00Z'), customUser: 'steve@example.org|Steve Staff' },
    entity: snapshot({ email: 'new@example.org', name: 'Sam Donor', phoneNumber: '07700900222', isLeadContact: true,
      donorParentId: JUANITA.id, donorParentName: JUANITA.name }) },
];

const SQL_FAILURE = {
  data: null,
  errors: [{ message: 'could not execute statement; SQL [n/a]; constraint [x]', extensions: { classification: 'DataFetchingException' } }],
};

const fulfill = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/** Stubs the donor page; returns the variables of every audit query sent. */
async function installMocks(page: Page, audits: 'ok' | 'fail' = 'ok'): Promise<unknown[]> {
  const auditCalls: unknown[] = [];
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) return fulfill(route, { data: { buildInfo: { version: 'e2e', commit: 'e2e', time: TS } } });
    if (raw.includes('featureFlagsPublic')) return fulfill(route, { data: { featureFlagsPublic: [] } });
    if (raw.includes('donorAudits')) {
      auditCalls.push(JSON.parse(raw).variables);
      return fulfill(route, audits === 'ok' ? { data: { donorAudits: AUDITS } } : SQL_FAILURE);
    }
    if (raw.includes('findDonor(')) return fulfill(route, { data: { donor } });
    return fulfill(route, { data: {} });
  });
  return auditCalls;
}

async function open(page: Page, permissions: string[]): Promise<void> {
  await loginWith(page, permissions);
  await page.goto(`/dashboard/donors/${DONOR_ID}`);
  await expect(page.locator('.breadcrumb-item.active')).toHaveText('Sam Donor', { timeout: 30_000 });
}

test.describe('donor History tab (#234) @mocked', () => {
  test('admin:donors sees the History tab; personal fields say only that they changed', async ({ page }) => {
    test.setTimeout(60_000);
    const auditCalls = await installMocks(page);
    await open(page, ['read:donors', 'write:donors', 'admin:donors']);

    await page.getByTestId('donor-history-tab').click({ timeout: 15_000 });
    const rows = page.getByTestId('donor-history-row');
    await expect(rows.first(), 'the table must be on screen, not just in the DOM').toBeVisible({ timeout: 15_000 });
    await expect(rows).toHaveCount(5);
    expect(auditCalls[0]).toEqual({ id: DONOR_ID });

    const changes = (i: number) => rows.nth(i).getByTestId('donor-history-changes');
    // The parent donor is an organisation: named, with the id that says which one.
    await expect(rows.nth(0)).toContainText('Steve Staff');
    await expect(changes(0)).toHaveText('Parent donor: Lupita Ltd (#990) → Juanita Ltd (#997)');

    await expect(rows.nth(1)).toContainText('Cat Admin');
    await expect(changes(1)).toHaveText('Lead contact: no → yes');

    await expect(rows.nth(2)).toContainText('System');
    await expect(changes(2)).toContainText('Name changed');
    await expect(changes(2)).toContainText('Phone changed');

    await expect(rows.nth(3)).toContainText('Steve Staff');
    await expect(changes(3)).toHaveText('Email changed');

    await expect(rows.nth(4)).toContainText('Cat Admin');
    await expect(changes(4)).toHaveText('Donor created');

    // No personal value, old or new, anywhere in the table.
    const table = (await page.getByTestId('donor-history').textContent()) ?? '';
    for (const value of ['old@example.org', 'new@example.org', 'Sam Old', '07700900111', '07700900222', 'SW9 0AA']) {
      expect(table, `"${value}" must not be shown`).not.toContain(value);
    }
  });

  test('app:admin sees the History tab too', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await open(page, ['read:donors', 'app:admin']);

    await page.getByTestId('donor-history-tab').click({ timeout: 15_000 });
    await expect(page.getByTestId('donor-history-row').first()).toBeVisible({ timeout: 15_000 });
  });

  test('without an admin permission there is no History tab and no audit query', async ({ page }) => {
    test.setTimeout(60_000);
    const auditCalls = await installMocks(page);
    await open(page, ['read:donors', 'write:donors']);

    await page.waitForTimeout(1500);
    await expect(page.getByTestId('donor-history-tab')).toHaveCount(0);
    expect(auditCalls, 'the audit query must not be sent without the permission').toHaveLength(0);
  });

  test('a failed load shows friendly text, not the server error', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, 'fail');
    await open(page, ['read:donors', 'admin:donors']);

    await page.getByTestId('donor-history-tab').click({ timeout: 15_000 });
    const error = page.getByTestId('donor-history-error');
    await expect(error).toBeVisible({ timeout: 15_000 });
    await expect(error).toContainText(UNEXPECTED_TEXT);
    await expect(error).not.toContainText('constraint');
  });
});
