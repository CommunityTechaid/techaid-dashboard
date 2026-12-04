/**
 * Task alerts (dashboard #278, server epic techaid-server#331): the four smart-link cards on the
 * landing page, the PREP_DUE and PREPPED_FEWER_DEVICES banners on Distributions & Deliveries, the `from`/`to` range
 * params there, the `status` / `collectionBefore` / `statusBefore` params on the Device Requests
 * list, and the weekly-email settings tab in the Admin Panel.
 *
 * @mocked — every GraphQL operation is page.route-stubbed; no bearer token required.
 */
import { Page } from '@playwright/test';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';

const WINDOW_START = '2026-12-01T21:00:00.000Z';
const WINDOW_END = '2026-12-11T17:00:00.000Z';
const INCOMPLETE_CUTOFF = '2026-11-24T21:00:00.000Z';
const READY_CUTOFF = '2026-11-10T21:00:00.000Z';

const PREP = { key: 'PREP_DUE', count: 12, windowStart: WINDOW_START, windowEnd: WINDOW_END, cutoff: null, thresholdDays: null, unassignedCount: 3 };
const FEWER = { key: 'PREPPED_FEWER_DEVICES', count: 2, windowStart: WINDOW_START, windowEnd: WINDOW_END, cutoff: null, thresholdDays: null, unassignedCount: null };
const INCOMPLETE = { key: 'INCOMPLETE_COLLECTION_DELIVERY', count: 4, windowStart: null, windowEnd: null, cutoff: INCOMPLETE_CUTOFF, thresholdDays: 7, unassignedCount: null };
const READY = { key: 'READY_NOT_BOOKED', count: 1, windowStart: null, windowEnd: null, cutoff: READY_CUTOFF, thresholdDays: 21, unassignedCount: null };

const REQUEST_ROW = {
  id: 1, status: 'PROCESSING_COLLECTION_DELIVERY_ARRANGED', clientRef: 'REF-01', collectionMethod: 'DELIVERY', collectionDate: null,
  borough: 'Lambeth',
  deviceRequestItems: { phones: 0, tablets: 0, laptops: 1, allInOnes: 0, desktops: 0, commsDevices: 0, other: 0, broadbandHubs: 0 },
  kits: [], isPrepped: false,
  referringOrganisationContact: { id: 7, fullName: 'Referee 01', referringOrganisation: { id: 3, name: 'Org 01' } },
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z', statusUpdatedAt: '2026-03-05T14:30:00Z',
};

interface State { alertQueries: number; requestFilters: any[]; requestSorts: any[]; saves: any[] }

async function installMocks(page: Page, alerts: any[] | 'error'): Promise<State> {
  const st: State = { alertQueries: 0, requestFilters: [], requestSorts: [], saves: [] };
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('cta-test-cleared')) {
        sessionStorage.setItem('cta-test-cleared', '1');
        Object.keys(localStorage)
          .filter(k => k.startsWith('cta-table_') || k.startsWith('distributionsAndDeliveriesFilters') || k.startsWith('deviceRequestFilters'))
          .forEach(k => localStorage.removeItem(k));
      }
    } catch { /* ignore */ }
  });
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    const ok = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (raw.includes('buildInfo')) return ok({ buildInfo: { version: '1', commit: 'a', time: '2026-01-01T00:00:00Z' } });
    if (raw.includes('featureFlagsPublic')) return ok({ featureFlagsPublic: [] });
    let body: any = {};
    try { body = JSON.parse(raw); } catch { /* ignore */ }
    const op = body.operationName ?? '';
    if (op === 'taskAlerts') {
      st.alertQueries++;
      if (alerts === 'error') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ errors: [{ message: 'nope' }], data: null }) });
      }
      return ok({ taskAlerts: alerts });
    }
    if (op === 'findAll') {
      return ok({
        kits: { totalElements: 42 }, donors: { totalElements: 7 },
        typeCount: [{ type: 'LAPTOP', count: 10 }], statusCount: [{ status: 'DONATION_NEW', count: 3 }],
        requestCount: { LAPTOP: 5, TABLET: 0, OTHER: 0, SMARTPHONE: 0, ALLINONE: 0, DESKTOP: 0, COMMSDEVICE: 0, BROADBANDHUB: 0 },
      });
    }
    if (op === 'findAllDeviceRequests') {
      st.requestFilters.push(body.variables?.filter);
      st.requestSorts.push(body.variables?.page?.sort);
      return ok({ deviceRequestConnection: { totalElements: 1, content: [REQUEST_ROW] } });
    }
    if (op === 'findTaskAlertSettings') {
      return ok({ adminConfig: { id: '1', taskAlertDigestEnabled: false, taskAlertDigestRecipients: '', updatedAt: null } });
    }
    if (op === 'updateTaskAlertSettings') {
      st.saves.push(body.variables?.data);
      return ok({ updateAdminConfig: { id: '1', ...body.variables?.data, updatedAt: '2026-12-01T10:00:00Z' } });
    }
    return ok({});
  });
  return st;
}

test.describe('task alerts @mocked', () => {
  test('landing page shows the four cards in server order with the approved wording', async ({ page }) => {
    const st = await installMocks(page, [PREP, FEWER, INCOMPLETE, READY]);
    await page.goto('/');
    const prep = page.getByTestId('task-alert-PREP_DUE');
    await expect(prep).toContainText('To prep by Fri 11 Dec', { timeout: 15_000 });
    await expect(prep).toContainText('12 requests');
    await expect(prep).toContainText('Collection/delivery arranged, not prepped');
    await expect(prep).toContainText('Show them');
    await expect(prep.locator('.card')).toHaveClass(/border-left-warning/);
    await expect(prep.locator('i.fas')).toHaveCount(0);

    const fewer = page.getByTestId('task-alert-PREPPED_FEWER_DEVICES');
    await expect(fewer).toContainText('Fewer devices than expected');
    await expect(fewer).toContainText('2 requests');
    await expect(fewer).toContainText('Prepped, fewer devices assigned than requested');
    await expect(fewer.locator('.card')).toHaveClass(/border-left-primary/);
    await expect(fewer.locator('i.fas')).toHaveCount(0);

    const inc = page.getByTestId('task-alert-INCOMPLETE_COLLECTION_DELIVERY');
    await expect(inc).toContainText('Incomplete collection/deliveries');
    await expect(inc).toContainText('4 requests');
    await expect(inc).toContainText('Date passed 7+ days ago, still arranged');
    await expect(inc.locator('.card')).toHaveClass(/border-left-danger/);
    await expect(inc.locator('i.fas')).toHaveCount(0);

    const ready = page.getByTestId('task-alert-READY_NOT_BOOKED');
    await expect(ready).toContainText('Ready, not booked');
    await expect(ready).toContainText('1 request');
    await expect(ready).not.toContainText('1 requests');
    await expect(ready).toContainText('Equalities done 21+ days ago');
    await expect(ready.locator('.card')).toHaveClass(/border-left-info/);
    await expect(ready.locator('i.fas')).toHaveCount(0);
    const order = await page.locator('[data-testid^="task-alert-"]:not([data-testid="task-alert-cards"])').evaluateAll(
      els => els.map(e => e.getAttribute('data-testid')));
    expect(order).toEqual(['task-alert-PREP_DUE', 'task-alert-PREPPED_FEWER_DEVICES', 'task-alert-INCOMPLETE_COLLECTION_DELIVERY', 'task-alert-READY_NOT_BOOKED']);
    // One well-defined query per visit.
    expect(st.alertQueries).toBe(1);
  });

  test('fewer-devices card lands on D&D listing prepped, arranged requests in the prep window', async ({ page }) => {
    const st = await installMocks(page, [PREP, FEWER]);
    await page.goto('/');
    await page.getByTestId('task-alert-PREPPED_FEWER_DEVICES').click();
    await expect(page).toHaveURL(/\/dashboard\/distributions-and-deliveries\?/);
    const q = new URL(page.url()).searchParams;
    expect(q.get('from')).toBe(WINDOW_START);
    expect(q.get('to')).toBe(WINDOW_END);
    expect(q.get('prepped')).toBe('yes');
    expect(q.get('status')).toBe('PROCESSING_COLLECTION_DELIVERY_ARRANGED');
    expect(q.get('sales')).toBe('all');
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    expect(st.requestFilters.at(-1).isPrepped).toEqual({ _in: [true] });
  });

  test('a key this client does not know is skipped', async ({ page }) => {
    await installMocks(page, [PREP, { ...READY, key: 'SOMETHING_NEW' }]);
    await page.goto('/');
    await expect(page.getByTestId('task-alert-PREP_DUE')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('task-alert-SOMETHING_NEW')).toHaveCount(0);
  });

  test('a zero-count card still shows 0, without a link', async ({ page }) => {
    await installMocks(page, [PREP, { ...INCOMPLETE, count: 0 }, READY]);
    await page.goto('/');
    await expect(page.getByTestId('task-alert-PREP_DUE')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('task-alert-READY_NOT_BOOKED')).toBeVisible();
    const inc = page.getByTestId('task-alert-INCOMPLETE_COLLECTION_DELIVERY');
    await expect(inc).toContainText('Incomplete collection/deliveries');
    await expect(inc).toContainText('0 requests');
    await expect(inc).not.toContainText('Show them');
    await expect(inc).not.toHaveAttribute('href');
    await expect(page.getByTestId('task-alert-PREP_DUE')).toHaveAttribute('href', /distributions-and-deliveries/);
  });

  test('all counts zero: every card still shows, at 0', async ({ page }) => {
    const st = await installMocks(page, [{ ...PREP, count: 0 }, { ...FEWER, count: 0 }, { ...INCOMPLETE, count: 0 }, { ...READY, count: 0 }]);
    await page.goto('/');
    await expect(page.getByTestId('task-alert-cards')).toBeVisible({ timeout: 15_000 });
    expect(st.alertQueries).toBe(1);
    for (const key of ['PREP_DUE', 'PREPPED_FEWER_DEVICES', 'INCOMPLETE_COLLECTION_DELIVERY', 'READY_NOT_BOOKED']) {
      await expect(page.getByTestId(`task-alert-${key}`)).toContainText('0 requests');
    }
  });

  test('a failed taskAlerts query renders no row and no error toast', async ({ page }) => {
    const st = await installMocks(page, 'error');
    await page.goto('/');
    await expect(page.getByText('Devices', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => st.alertQueries).toBe(1);
    await expect(page.getByTestId('task-alert-cards')).toHaveCount(0);
    await expect(page.locator('.toast-error')).toHaveCount(0);
  });

  test('prep card lands on D&D with the range in the URL, the banner, and the date filter in the query', async ({ page }) => {
    const st = await installMocks(page, [PREP, INCOMPLETE, READY]);
    await page.goto('/');
    await page.getByTestId('task-alert-PREP_DUE').click();
    await expect(page).toHaveURL(/\/dashboard\/distributions-and-deliveries\?/);
    const q = new URL(page.url()).searchParams;
    expect(q.get('from')).toBe(WINDOW_START);
    expect(q.get('to')).toBe(WINDOW_END);
    expect(q.get('prepped')).toBe('no');
    expect(q.get('status')).toBe('PROCESSING_COLLECTION_DELIVERY_ARRANGED');
    expect(q.get('sales')).toBe('all');
    expect(q.get('week')).toBeNull();

    const banner = page.getByTestId('prep-due-banner');
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(banner).toHaveClass(/cta-alert-warning/);
    await expect(banner.locator('h3')).toHaveText('12 requests to prep by Fri 11 Dec');
    await expect(banner).toContainText("12 collections or deliveries by Fri 11 Dec 17:00 and don't have the prepped box ticked.");
    // The not-prepped-and-short count (unassignedCount: 3) is not listed: the banner counts what the
    // landing-page cards count (ops manager, 4 Dec 2026). No PREPPED_FEWER_DEVICES alert, no second banner.
    await expect(banner).not.toContainText('fewer devices');
    await expect(page.getByTestId('fewer-devices-banner')).toHaveCount(0);

    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    const f = st.requestFilters.at(-1);
    expect(f.AND).toEqual([{ collectionDate: { _gte: WINDOW_START } }, { collectionDate: { _lte: WINDOW_END } }]);
    expect(f.isPrepped).toEqual({ _in: [false] });
    expect(f.isSales).toBeUndefined();
    expect(f.status).toEqual({ _in: ['PROCESSING_COLLECTION_DELIVERY_ARRANGED'] });

    // The custom-range chip stands in for the week buttons and clears the range (and its URL params).
    await expect(page.getByTestId('dnd-range-chip')).toContainText('Custom: 1–11 Dec');
    await page.getByTestId('dnd-range-clear').click();
    await expect(page.getByTestId('dnd-range-chip')).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBeNull();
    await expect.poll(() => st.requestFilters.at(-1).AND).toEqual([]);
  });

  test('D&D prep banner says "1 collection or delivery" for a single request', async ({ page }) => {
    await installMocks(page, [{ ...PREP, count: 1 }]);
    await page.goto('/dashboard/distributions-and-deliveries');
    const banner = page.getByTestId('prep-due-banner');
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(banner).toContainText('1 collection or delivery by Fri 11 Dec 17:00');
  });

  test('D&D fewer-devices banner: prepped and short only, links to the prepped list', async ({ page }) => {
    // Steve's case 2: prepped, devices not assigned -> no prep banner, a fewer-devices banner.
    const st = await installMocks(page, [{ ...PREP, count: 0 }, FEWER]);
    await page.goto('/dashboard/distributions-and-deliveries');
    const banner = page.getByTestId('fewer-devices-banner');
    await expect(banner).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('prep-due-banner')).toHaveCount(0);
    await expect(banner).toHaveClass(/cta-alert-primary/);
    await expect(banner.locator('h3')).toHaveText('2 requests with fewer devices than expected');
    await expect(banner).toContainText(
      '2 collections or deliveries by Fri 11 Dec 17:00, are prepped, and have fewer devices assigned than requested.');
    expect(st.alertQueries).toBe(1);

    await page.getByTestId('fewer-devices-banner-link').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('prepped')).toBe('yes');
    const q = new URL(page.url()).searchParams;
    expect(q.get('from')).toBe(WINDOW_START);
    expect(q.get('to')).toBe(WINDOW_END);
    expect(q.get('status')).toBe('PROCESSING_COLLECTION_DELIVERY_ARRANGED');
    expect(q.get('sales')).toBe('all');
    await expect.poll(() => st.requestFilters.at(-1)?.isPrepped).toEqual({ _in: [true] });
  });

  test('D&D banners: both alerts show both banners; a lone fewer-devices count of 1 reads singular', async ({ page }) => {
    await installMocks(page, [PREP, { ...FEWER, count: 1 }]);
    await page.goto('/dashboard/distributions-and-deliveries');
    await expect(page.getByTestId('prep-due-banner')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('fewer-devices-banner').locator('h3')).toHaveText('1 request with fewer devices than expected');
    await expect(page.getByTestId('prep-due-banner')).not.toContainText('fewer devices');
  });

  test('D&D banner: from/to accept plain dates', async ({ page }) => {
    const st = await installMocks(page, [{ ...PREP, unassignedCount: 0 }]);
    await page.goto('/dashboard/distributions-and-deliveries?from=2026-12-01&to=2026-12-11&bogus=1');
    await expect(page.getByTestId('prep-due-banner')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    const [gte, lte] = st.requestFilters.at(-1).AND;
    expect(new Date(gte.collectionDate._gte).getTime()).toBe(new Date(2026, 11, 1, 0, 0, 0, 0).getTime());
    expect(new Date(lte.collectionDate._lte).getTime()).toBe(new Date(2026, 11, 11, 23, 59, 59, 999).getTime());
    // Serialised back as ISO instants; unknown params are left alone.
    await expect.poll(() => new URL(page.url()).searchParams.get('from')).toBe(new Date(2026, 11, 1).toISOString());
    expect(new URL(page.url()).searchParams.get('bogus')).toBe('1');
  });

  test('D&D banners are absent at zero and an invalid range is ignored', async ({ page }) => {
    const st = await installMocks(page, [{ ...PREP, count: 0 }, { ...FEWER, count: 0 }]);
    await page.goto('/dashboard/distributions-and-deliveries?from=nonsense&to=2026-02-31');
    await expect.poll(() => st.alertQueries).toBe(1);
    await expect(page.getByTestId('prep-due-banner')).toHaveCount(0);
    await expect(page.getByTestId('fewer-devices-banner')).toHaveCount(0);
    await expect(page.getByTestId('dnd-range-chip')).toHaveCount(0);
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    expect(st.requestFilters.at(-1).AND).toEqual([]);
  });

  test('incomplete card lands on Device Requests with the collection-date filter applied, clearable', async ({ page }) => {
    const st = await installMocks(page, [PREP, INCOMPLETE, READY]);
    await page.goto('/');
    await page.getByTestId('task-alert-INCOMPLETE_COLLECTION_DELIVERY').click();
    await expect(page).toHaveURL(/\/dashboard\/device-requests\?/);
    const q = new URL(page.url()).searchParams;
    expect(q.get('status')).toBe('PROCESSING_COLLECTION_DELIVERY_ARRANGED');
    expect(q.get('collectionBefore')).toBe(INCOMPLETE_CUTOFF);

    await expect(page.getByTestId('dr-chip-collection')).toContainText('Collection/delivery date before Tue 24 Nov', { timeout: 15_000 });
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    const f = st.requestFilters.at(-1);
    expect(f.collectionDate).toEqual({ _lt: INCOMPLETE_CUTOFF });
    expect(f.status).toEqual({ _in: ['PROCESSING_COLLECTION_DELIVERY_ARRANGED'] });
    // Not narrowed to non-commercial: the list matches the alert's count.
    expect(f.isSales).toBeUndefined();

    await page.getByTestId('dr-chip-collection-clear').click();
    await expect(page.getByTestId('dr-chip-collection')).toHaveCount(0);
    await expect.poll(() => st.requestFilters.at(-1).collectionDate).toBeUndefined();
    await expect.poll(() => new URL(page.url()).searchParams.get('collectionBefore')).toBeNull();
    expect(new URL(page.url()).searchParams.get('status')).toBe('PROCESSING_COLLECTION_DELIVERY_ARRANGED');
  });

  test('ready-not-booked card applies the status-since filter', async ({ page }) => {
    const st = await installMocks(page, [PREP, INCOMPLETE, READY]);
    await page.goto('/');
    await page.getByTestId('task-alert-READY_NOT_BOOKED').click();
    await expect(page.getByTestId('dr-chip-status')).toContainText('Status unchanged since Tue 10 Nov', { timeout: 15_000 });
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    const f = st.requestFilters.at(-1);
    expect(f.statusUpdatedAt).toEqual({ _lt: READY_CUTOFF });
    expect(f.status).toEqual({ _in: ['PROCESSING_EQUALITIES_DATA_COMPLETE'] });
  });

  test('device requests ignores invalid params and keeps the default filter', async ({ page }) => {
    const st = await installMocks(page, []);
    await page.goto('/dashboard/device-requests?status=NOPE&collectionBefore=garbage');
    await expect.poll(() => st.requestFilters.length).toBeGreaterThan(0);
    const f = st.requestFilters.at(-1);
    expect(f.collectionDate).toBeUndefined();
    expect(f.status).toBeUndefined();
    await expect(page.getByTestId('dr-date-chips')).toHaveCount(0);
  });

  test('Status since column shows statusUpdatedAt and its header sorts by it', async ({ page }) => {
    const st = await installMocks(page, []);
    await page.goto('/dashboard/device-requests');
    const header = page.locator('th', { hasText: 'Status since' });
    await expect(header).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('dr-status-since').first()).toContainText('5 Mar 2026', { timeout: 15_000 });
    await expect.poll(() => st.requestSorts.length).toBeGreaterThan(0);
    expect(st.requestSorts.at(-1)).toEqual([{ key: 'id', value: 'desc' }]);
    await header.click();
    await expect.poll(() => st.requestSorts.at(-1)).toEqual([{ key: 'statusUpdatedAt', value: 'asc' }]);
    await header.click();
    await expect.poll(() => st.requestSorts.at(-1)).toEqual([{ key: 'statusUpdatedAt', value: 'desc' }]);
  });

  test('table state saved before the Status since column existed still loads with the right sort', async ({ page }) => {
    const st = await installMocks(page, []);
    // Exactly what the shell stored when Status was column 8 of 10 (before the new column).
    await page.addInitScript(() => {
      try {
        if (!sessionStorage.getItem('cta-test-seeded')) {
          sessionStorage.setItem('cta-test-seeded', '1');
          localStorage.setItem('cta-table_device-request-index_/dashboard/device-requests',
            JSON.stringify({ time: Date.now(), page: 0, size: 10, term: '', order: { column: 8, dir: 'asc' } }));
        }
      } catch { /* ignore */ }
    });
    await page.goto('/dashboard/device-requests');
    await expect(page.getByTestId('dr-status-since').first()).toBeVisible({ timeout: 15_000 });
    expect(st.requestSorts[0]).toEqual([{ key: 'status', value: 'asc' }]);
    await expect(page.locator('th', { hasText: /^\s*Status\s*$/ })).toHaveClass(/dt-ordering-asc/);
    await expect(page.locator('th', { hasText: 'Status since' })).not.toHaveClass(/dt-ordering/);
  });

  test('device requests filter follows back/forward within the page', async ({ page }) => {
    const st = await installMocks(page, []);
    const A = `/dashboard/device-requests?status=PROCESSING_COLLECTION_DELIVERY_ARRANGED&collectionBefore=${encodeURIComponent(INCOMPLETE_CUTOFF)}`;
    const B = `/dashboard/device-requests?status=PROCESSING_EQUALITIES_DATA_COMPLETE&statusBefore=${encodeURIComponent(READY_CUTOFF)}`;
    await page.goto(A);
    await expect(page.getByTestId('dr-chip-collection')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => st.requestFilters.at(-1)?.collectionDate).toEqual({ _lt: INCOMPLETE_CUTOFF });

    // An in-app navigation to a different filter URL (what following another alert link does):
    // push the entry and tell the router, so the SAME component instance has to react.
    await page.evaluate(url => {
      history.pushState({}, '', url);
      dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    }, B);
    await expect(page.getByTestId('dr-chip-status')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('dr-chip-collection')).toHaveCount(0);
    await expect.poll(() => st.requestFilters.at(-1)?.statusUpdatedAt).toEqual({ _lt: READY_CUTOFF });
    expect(st.requestFilters.at(-1).status).toEqual({ _in: ['PROCESSING_EQUALITIES_DATA_COMPLETE'] });
    expect(st.requestFilters.at(-1).collectionDate).toBeUndefined();

    await page.goBack();
    await expect(page.getByTestId('dr-chip-collection')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('dr-chip-status')).toHaveCount(0);
    await expect.poll(() => st.requestFilters.at(-1)?.collectionDate).toEqual({ _lt: INCOMPLETE_CUTOFF });
    expect(st.requestFilters.at(-1).status).toEqual({ _in: ['PROCESSING_COLLECTION_DELIVERY_ARRANGED'] });
    expect(st.requestFilters.at(-1).statusUpdatedAt).toBeUndefined();
    expect(new URL(page.url()).searchParams.get('collectionBefore')).toBe(INCOMPLETE_CUTOFF);

    // Forward again, and no feedback loop: the request count settles.
    await page.goForward();
    await expect(page.getByTestId('dr-chip-status')).toBeVisible({ timeout: 15_000 });
    const n = st.requestFilters.length;
    await page.waitForTimeout(1000);
    expect(st.requestFilters.length).toBe(n);
  });
});

test.describe('task alert settings @mocked', () => {
  test('the weekly-email toggle and recipients save through updateAdminConfig', async ({ page }) => {
    await loginWith(page, ['app:admin']);
    const st = await installMocks(page, []);
    await page.goto('/dashboard/admin-panel');
    await page.getByRole('link', { name: 'Task alerts' }).click();
    await expect(page.getByText('Sent Thursdays 10:00 UK time. A Google group address works.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('task-alert-settings-save')).toBeDisabled();
    await page.getByTestId('task-alert-digest-enabled').check();
    await page.getByTestId('task-alert-digest-recipients').fill(' ops@example.org, team@example.org ');
    await page.getByTestId('task-alert-settings-save').click();
    await expect.poll(() => st.saves.length).toBe(1);
    expect(st.saves[0]).toEqual({ taskAlertDigestEnabled: true, taskAlertDigestRecipients: 'ops@example.org, team@example.org' });
    await expect(page.getByTestId('task-alert-settings-save')).toBeDisabled();
  });
});
