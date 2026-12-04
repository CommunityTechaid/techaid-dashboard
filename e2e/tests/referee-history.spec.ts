/**
 * #234: the referee page gets a History tab, like the organisation one (#331), for staff with the
 * admin permission. It lists the referee's revisions, newest first, saying what changed in each.
 *
 * Server side is techaid-server#266 (referees and donors part, still open). The query and
 * permission names below are PROVISIONAL until it lands:
 *   - query:      referringOrganisationContactAudits(where: <referee id>)
 *   - permission: admin:referees (or app:admin)
 * If the server picks other names, change the referee audit strategy and these mocks together.
 *
 * A referee is a person, so the personal fields (name, email, phone, address) say only THAT they
 * changed, never the old or new value (agreed with Tony on 4 Dec as a temporary protection until
 * the team settles how GDPR fields are marked). The organisation is shown with name and id.
 *
 * Unlike the #331 spec, the rows are checked to be VISIBLE: the page keeps hidden tab panes in the
 * DOM ([destroyOnHide]="false"), so a count or text check alone passes on an invisible table.
 *
 * @mocked — every GraphQL operation is page.route-stubbed; the Auth0 cache is written directly.
 */
import { Page, Route } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';
import { UNEXPECTED_TEXT } from '../../src/app/shared/utils/error-toast';

const TS = '2026-01-01T00:00:00Z';
const REFEREE_ID = 912;
const ORG = { id: 913, name: 'HISTORY-REFEREE-ORG' };
// A referee can be moved to another organisation (the form's "Referring Organisation" selector).
const NEW_ORG = { id: 914, name: 'NEW-REFEREE-ORG' };

const referee = {
  id: REFEREE_ID, fullName: 'Jo Smith', email: 'b@example.org', phoneNumber: '07700900111',
  address: '1 Test Street', createdAt: TS, updatedAt: TS, archived: true, notes: [], referringOrganisation: ORG,
};

/** The snapshot of the referee at one revision, as the server would send it. */
const snapshot = (over: Record<string, unknown>) => ({
  id: REFEREE_ID, fullName: 'Jo Referee', email: 'a@example.org', phoneNumber: '07700900000',
  address: '1 Test Street', archived: false,
  referringOrganisationId: ORG.id, referringOrganisationName: ORG.name, ...over,
});

// Oldest first, as the server sends them. customUser is "email|name"; empty means a system change.
const AUDITS = [
  { type: 'ADD', revision: { id: 101, timestamp: Date.parse('2026-01-01T09:00:00Z'), customUser: 'cat@example.org|Cat Admin' },
    entity: snapshot({}) },
  { type: 'MOD', revision: { id: 102, timestamp: Date.parse('2026-02-01T09:00:00Z'), customUser: 'steve@example.org|Steve Staff' },
    entity: snapshot({ email: 'b@example.org' }) },
  { type: 'MOD', revision: { id: 103, timestamp: Date.parse('2026-03-01T09:00:00Z'), customUser: null },
    entity: snapshot({ email: 'b@example.org', fullName: 'Jo Smith', phoneNumber: '07700900111' }) },
  { type: 'MOD', revision: { id: 104, timestamp: Date.parse('2026-04-01T09:00:00Z'), customUser: 'cat@example.org|Cat Admin' },
    entity: snapshot({ email: 'b@example.org', fullName: 'Jo Smith', phoneNumber: '07700900111', archived: true }) },
  { type: 'MOD', revision: { id: 105, timestamp: Date.parse('2026-05-01T09:00:00Z'), customUser: 'steve@example.org|Steve Staff' },
    entity: snapshot({ email: 'b@example.org', fullName: 'Jo Smith', phoneNumber: '07700900111', archived: true,
      referringOrganisationId: NEW_ORG.id, referringOrganisationName: NEW_ORG.name }) },
];

const SQL_FAILURE = {
  data: null,
  errors: [{ message: 'could not execute statement; SQL [n/a]; constraint [x]', extensions: { classification: 'DataFetchingException' } }],
};

const fulfill = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

/** Stubs the referee page; returns the variables of every audit query sent. */
async function installMocks(page: Page, audits: 'ok' | 'fail' = 'ok'): Promise<unknown[]> {
  const auditCalls: unknown[] = [];
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) return fulfill(route, { data: { buildInfo: { version: 'e2e', commit: 'e2e', time: TS } } });
    if (raw.includes('featureFlagsPublic')) return fulfill(route, { data: { featureFlagsPublic: [] } });
    if (raw.includes('referringOrganisationContactAudits')) {
      auditCalls.push(JSON.parse(raw).variables);
      return fulfill(route, audits === 'ok' ? { data: { referringOrganisationContactAudits: AUDITS } } : SQL_FAILURE);
    }
    if (raw.includes('query findReferringOrganisationContact')) return fulfill(route, { data: { referringOrganisationContact: referee } });
    if (raw.includes('findAutocompleteReferringOrganisations')) return fulfill(route, { data: { referringOrganisationsPublic: [ORG] } });
    return fulfill(route, { data: {} });
  });
  return auditCalls;
}

async function open(page: Page, permissions: string[]): Promise<void> {
  await loginWith(page, permissions);
  await page.goto(`/dashboard/referring-organisation-contacts/${REFEREE_ID}`);
  await expect(page.getByLabel('Full Name').first()).toHaveValue('Jo Smith', { timeout: 30_000 });
}

test.describe('referee History tab (#234) @mocked', () => {
  test('admin:referees sees the History tab, newest first, with what changed', async ({ page }) => {
    test.setTimeout(60_000);
    const auditCalls = await installMocks(page);
    await open(page, ['read:referees', 'write:referees', 'admin:referees']);

    await page.getByTestId('referee-history-tab').click({ timeout: 15_000 });
    const rows = page.getByTestId('referee-history-row');
    await expect(rows.first(), 'the table must be on screen, not just in the DOM').toBeVisible({ timeout: 15_000 });
    await expect(rows).toHaveCount(5);
    expect(auditCalls[0]).toEqual({ id: REFEREE_ID });

    const changes = (i: number) => rows.nth(i).getByTestId('referee-history-changes');
    // Moved to another organisation: named, with the id that says which one.
    await expect(rows.nth(0)).toContainText('Steve Staff');
    await expect(changes(0)).toHaveText('Organisation: HISTORY-REFEREE-ORG (#913) → NEW-REFEREE-ORG (#914)');

    await expect(rows.nth(1)).toContainText('Cat Admin');
    await expect(changes(1)).toHaveText('Archived: no → yes');

    // A referee is a person: personal details say only that they changed, never the values.
    await expect(rows.nth(2)).toContainText('System');
    await expect(changes(2)).toContainText('Name changed');
    await expect(changes(2)).toContainText('Phone changed');

    await expect(rows.nth(3)).toContainText('Steve Staff');
    await expect(changes(3)).toHaveText('Email changed');

    await expect(rows.nth(4)).toContainText('Cat Admin');
    await expect(changes(4)).toHaveText('Referee created');

    // No personal value, old or new, anywhere in the table.
    const table = (await page.getByTestId('referee-history').textContent()) ?? '';
    for (const value of ['a@example.org', 'b@example.org', 'Jo Referee', '07700900000', '07700900111']) {
      expect(table, `"${value}" must not be shown`).not.toContain(value);
    }
  });

  test('app:admin sees the History tab too', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page);
    await open(page, ['read:referees', 'app:admin']);

    await page.getByTestId('referee-history-tab').click({ timeout: 15_000 });
    await expect(page.getByTestId('referee-history-row').first()).toBeVisible({ timeout: 15_000 });
  });

  test('without an admin permission there is no History tab and no audit query', async ({ page }) => {
    test.setTimeout(60_000);
    const auditCalls = await installMocks(page);
    await open(page, ['read:referees', 'write:referees']);

    // The page has finished loading (open() waited for the form); give any stray query a moment.
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('referee-history-tab')).toHaveCount(0);
    expect(auditCalls, 'the audit query must not be sent without the permission').toHaveLength(0);
  });

  test('a failed load shows friendly text, not the server error', async ({ page }) => {
    test.setTimeout(60_000);
    await installMocks(page, 'fail');
    await open(page, ['read:referees', 'admin:referees']);

    await page.getByTestId('referee-history-tab').click({ timeout: 15_000 });
    const error = page.getByTestId('referee-history-error');
    await expect(error).toBeVisible({ timeout: 15_000 });
    await expect(error).toContainText(UNEXPECTED_TEXT);
    await expect(error).not.toContainText('constraint');
  });
});
