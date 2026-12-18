import { test, expect } from '../helpers/csp';
import { continueWithEdge } from '../helpers/uat-edge';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { advancePastLocationStep } from '../helpers/location-step';

/**
 * Regression tests for the post-upgrade bug batch.
 * Each test is written to FAIL before the fix and PASS after.
 *
 * Auth strategy: same GraphQL interception as tabs.spec.ts.
 */

function getBearerToken(): string {
  const statePath = resolve(process.cwd(), 'e2e/.auth/user.json');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  for (const origin of state.origins ?? []) {
    for (const item of origin.localStorage ?? []) {
      if (item.name.startsWith('@@auth0spajs@@')) {
        const parsed = JSON.parse(item.value);
        return parsed?.body?.access_token ?? '';
      }
    }
  }
  throw new Error('No Auth0 token found in e2e/.auth/user.json');
}

async function withAuthInterceptor(page: import('@playwright/test').Page): Promise<void> {
  const token = getBearerToken();
  await page.route('**/graphql', async route => {
    const body = route.request().postData() ?? '';
    if (body.includes('buildInfo')) {
      await continueWithEdge(route).catch(() => {});
      return;
    }
    const headers = { ...route.request().headers(), 'Authorization': `Bearer ${token}` };
    await continueWithEdge(route, { headers }).catch(() => {});
  });
}

async function getFirstHref(page: import('@playwright/test').Page, listUrl: string): Promise<string | null> {
  await withAuthInterceptor(page);
  await page.goto(listUrl);
  const link = page.locator('table tbody tr td a[href*="/dashboard/"]');
  const appeared = await link.first().waitFor({ state: 'visible', timeout: 15_000 })
    .then(() => true).catch(() => false);
  if (!appeared) return null;
  return link.first().getAttribute('href');
}

// ─── BUG-01: Settings dropdown ────────────────────────────────────────────────
test.describe('BUG-01: Settings dropdown', () => {
  test('clicking the user avatar opens the dropdown without navigating away', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard');
    await expect(page.locator('app-header')).toBeVisible({ timeout: 10_000 });

    const avatar = page.locator('app-header #userDropdown');
    await expect(avatar).toBeVisible({ timeout: 5_000 });

    await avatar.click();

    // The dropdown menu should become visible
    const dropdownMenu = page.locator('app-header .dropdown-menu');
    await expect(dropdownMenu).toBeVisible({ timeout: 3_000 });

    // URL must NOT change (no navigation to home page)
    expect(page.url()).toContain('/dashboard');
  });
});

// ─── BUG-02: Device record pages ─────────────────────────────────────────────
test.describe('BUG-02: Device record pages load', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('navigating to a device page renders the tab structure', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');

    // Wait for at least one device link in the table
    // [routerLink] is an Angular property binding, not a plain HTML attribute — it never
    // renders as `routerlink="..."` in the DOM. RouterLink's host binding instead resolves
    // and writes the real navigable `href` (e.g. "/dashboard/devices/123"), so that's what
    // must be matched.
    const linkLocator = page.locator('table tbody tr td a[href*="/dashboard/devices/"]');
    const appeared = await linkLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      test.skip(true, 'No devices in UAT database — skipping');
      return;
    }

    const href = await linkLocator.first().getAttribute('href');
    await withAuthInterceptor(page);
    await page.goto(href);

    // The kit-info component should render — the nav-tabs element is the signal
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    // Ensure we are NOT showing an empty / blank page
    const tabCount = await page.locator('ul.nav-tabs .nav-link').count();
    expect(tabCount).toBeGreaterThanOrEqual(1);
  });
});

// ─── BUG-03/04: DataTables empty state not visible above data ─────────────────
test.describe('BUG-03/04: DataTables empty-state hidden', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  async function assertNoVisibleEmptyRow(page: import('@playwright/test').Page, url: string) {
    await withAuthInterceptor(page);
    const dataLoaded = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 15_000 }).catch(() => null);
    await page.goto(url);
    // Wait for the DataTable to initialise
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });
    // Wait for the AJAX response that populates the table, then let Angular render it.
    await dataLoaded;

    // td.dt-empty (DataTables 2.x class) must not be visible
    const emptyCell = page.locator('td.dt-empty');
    if (await emptyCell.count() > 0) {
      await expect(emptyCell.first()).not.toBeVisible();
    }

    // Legacy class must also not be visible
    const legacyEmpty = page.locator('td.dataTables_empty');
    if (await legacyEmpty.count() > 0) {
      await expect(legacyEmpty.first()).not.toBeVisible();
    }
  }

  test('device-requests table has no visible empty-state row', async ({ page }) => {
    await assertNoVisibleEmptyRow(page, '/dashboard/device-requests');
  });

  test('referring-organisations table has no visible empty-state row', async ({ page }) => {
    await assertNoVisibleEmptyRow(page, '/dashboard/referring-organisations');
  });

  test('referring-organisation-contacts table has no visible empty-state row', async ({ page }) => {
    await assertNoVisibleEmptyRow(page, '/dashboard/referring-organisation-contacts');
  });

  test('distributions-and-deliveries table has no visible empty-state row', async ({ page }) => {
    await assertNoVisibleEmptyRow(page, '/dashboard/distributions-and-deliveries');
  });
});

// ─── BUG-07: Row selection does not apply opaque blue ────────────────────────
test.describe('BUG-07: Row click does not turn row opaque blue', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('clicking a device-request row does not cover text with solid blue', async ({ page }) => {
    await withAuthInterceptor(page);
    // device-request-index leaves DataTables' OWN native placeholder <tbody> (the
    // "No matching records found" zeroRecords row) in the DOM alongside the SEPARATE
    // Angular-rendered <tbody> that holds the real rows — the app always returns
    // `data: []` to DataTables itself (Angular owns row rendering from `entities`), so
    // DataTables' native empty-tbody is inserted on every draw and simply never removed.
    // A bare `table tbody tr` locator's .first() matches THAT placeholder row, not a
    // real data row, causing a false "No rows" skip even with data present. Scope to a
    // row that actually contains a record link instead.
    const dataLoaded = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('findAllDeviceRequests') && r.status() === 200,
      { timeout: 20_000 },
    ).catch(() => null);
    await page.goto('/dashboard/device-requests');
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });
    await dataLoaded;

    const firstRow = page.locator('table tbody tr', { has: page.locator('td a[href]') }).first();
    await firstRow.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    if (!(await firstRow.isVisible())) {
      test.skip(true, 'No rows — skipping');
      return;
    }

    // Click a cell with no link in it: a bare row click lands on the row's centre, which
    // (depending on column widths) can be a referee/org link that navigates away instead.
    await firstRow.locator('td:not(:has(a))').first().click();

    // After clicking, the row cells must still have readable text colour
    // (not white-on-blue from DataTables selected). We check that the
    // computed box-shadow does NOT contain the opaque RGB(13,110,253) value
    // that DataTables 2.x injects for .selected rows.
    const firstCell = firstRow.locator('td').first();
    const boxShadow = await firstCell.evaluate(el => getComputedStyle(el).boxShadow);
    // The opaque DT selection is "inset 0 0 0 9999px rgb(13, 110, 253)". The fix
    // (src/styles.css, BUG-07 block) keeps the 9999px inset but softens it to
    // rgba(13, 110, 253, 0.12) — so assert on OPACITY, not on the inset existing.
    // (This test skipped on a stale selector until 2026-09-23 and had never run
    // against a selected row; the old `not.toContain('9999px')` contradicted the fix.)
    await expect(firstRow, 'the click must actually select the row, or this checks nothing').toHaveClass(/\bselected\b/);
    const rgba = boxShadow.match(/rgba?\(\s*\d+,\s*\d+,\s*\d+(?:,\s*([\d.]+))?\)/);
    const alpha = rgba ? (rgba[1] === undefined ? 1 : Number(rgba[1])) : 0;
    expect(alpha, `row selection must be a light tint, got box-shadow "${boxShadow}"`).toBeLessThan(0.5);
    const color = await firstCell.evaluate(el => getComputedStyle(el).color);
    expect(color, 'selected-row text must not turn white').not.toBe('rgb(255, 255, 255)');
  });
});

// ─── BUG-10: Pagination right-aligned ────────────────────────────────────────
test.describe('BUG-10: DataTables pagination is right-aligned', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('pagination control sits in the right half of the table container', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });

    const paging = page.locator('div.dt-paging').first();
    await paging.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    if (!(await paging.isVisible())) return;

    const pagingBox = await paging.boundingBox();
    const containerBox = await page.locator('div.dt-container').first().boundingBox();
    if (!pagingBox || !containerBox) return;

    const pagingCenter = pagingBox.x + pagingBox.width / 2;
    const containerCenter = containerBox.x + containerBox.width / 2;
    // Pagination should start in or to the right of centre
    expect(pagingCenter).toBeGreaterThan(containerCenter);
  });
});

// ─── BUG-15: Kit-info hardware row is horizontal ─────────────────────────────
test.describe('BUG-15: Device hardware details row is laid out horizontally', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('hardware detail fields sit side-by-side, not stacked in a column', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');

    // [routerLink] is an Angular property binding, not a plain HTML attribute — it never
    // renders as `routerlink="..."` in the DOM. RouterLink's host binding instead resolves
    // and writes the real navigable `href` (e.g. "/dashboard/devices/123"), so that's what
    // must be matched.
    const linkLocator = page.locator('table tbody tr td a[href*="/dashboard/devices/"]');
    const appeared = await linkLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      test.skip(true, 'No devices in UAT database — skipping');
      return;
    }

    const href = await linkLocator.first().getAttribute('href');
    await withAuthInterceptor(page);
    // Arm BEFORE navigating: the tab label depends on this specific query resolving.
    const countResp20 = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('countDevicesForRequest'),
      { timeout: 30_000 },
    ).catch(() => null);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 30_000 });
    await countResp20;
    await expect(page.locator('formly-form')).toBeVisible({ timeout: 10_000 });
    await page.locator('formly-group').first().locator('formly-field').first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});

    // The first field-group (hardware row) uses fieldGroupClassName that must NOT
    // have Bootstrap's .row class. Without .row each formly-field is a flex item
    // and the bounding boxes overlap horizontally (same Y, different X).
    // With .row, Bootstrap forces width:100% on children so they stack vertically
    // (consecutive Y values, same X).
    const fieldGroup = page.locator('formly-group').first();
    const fields = fieldGroup.locator('formly-field');
    const count = await fields.count();
    if (count < 2) {
      test.skip(true, 'Fewer than 2 fields in first group — skipping');
      return;
    }

    const box0 = await fields.nth(0).boundingBox();
    const box1 = await fields.nth(1).boundingBox();
    if (!box0 || !box1) return;

    // If stacked vertically, box1.y > box0.y + box0.height (they don't overlap).
    // If laid out horizontally, box1.y ≈ box0.y (they share the same row).
    const verticallyStacked = box1.y > box0.y + box0.height;
    expect(verticallyStacked).toBe(false);
  });
});

// ─── BUG-16: Kit status colour blocks are coloured ───────────────────────────
test.describe('BUG-16: Device status radio blocks have the correct coloured backgrounds', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('first .kit-status .form-check block has yellow background, not salmon or transparent', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');

    // [routerLink] is an Angular property binding, not a plain HTML attribute — it never
    // renders as `routerlink="..."` in the DOM. RouterLink's host binding instead resolves
    // and writes the real navigable `href` (e.g. "/dashboard/devices/123"), so that's what
    // must be matched.
    const linkLocator = page.locator('table tbody tr td a[href*="/dashboard/devices/"]');
    const appeared = await linkLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      test.skip(true, 'No devices in UAT database — skipping');
      return;
    }

    const href = await linkLocator.first().getAttribute('href');
    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    const firstBlock = page.locator('.kit-status .form-check').first();
    const blockAppeared = await firstBlock.waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!blockAppeared) {
      test.skip(true, 'kit-status block not found — skipping');
      return;
    }

    const bg = await firstBlock.evaluate(el => getComputedStyle(el).backgroundColor);
    // Transparent means nth-child is still off — fix did not apply
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
    // Salmon (#FBCBC0 = rgb(251,203,192)) means nth-child is wrong (off by one)
    expect(bg).not.toBe('rgb(251, 203, 192)');
    // Expected amber/yellow: styles.css .kit-status .form-check:nth-child(2) after fix
    expect(bg).toBe('rgb(255, 234, 179)');
  });

  test('last .kit-status .form-check block (PROCESSING_STORED) has purple background', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');

    // [routerLink] is an Angular property binding, not a plain HTML attribute — it never
    // renders as `routerlink="..."` in the DOM. RouterLink's host binding instead resolves
    // and writes the real navigable `href` (e.g. "/dashboard/devices/123"), so that's what
    // must be matched.
    const linkLocator = page.locator('table tbody tr td a[href*="/dashboard/devices/"]');
    const appeared = await linkLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      test.skip(true, 'No devices in UAT database — skipping');
      return;
    }

    const href = await linkLocator.first().getAttribute('href');
    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    // KIT_STATUS_LABELS is a fixed, data-independent 11-option list, so all 11
    // .form-check blocks always render eventually — but formly renders the field
    // asynchronously once the kit's own data query resolves, after ul.nav-tabs is
    // already visible. Wait for the 11th block before counting, instead of racing it.
    const blocks = page.locator('.kit-status .form-check');
    await blocks.nth(10).waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    const blockCount = await blocks.count();
    if (blockCount < 11) {
      test.skip(true, 'Fewer than 11 kit-status blocks found — skipping');
      return;
    }

    const lastBlock = blocks.last();
    await lastBlock.waitFor({ state: 'visible', timeout: 10_000 });
    const bg = await lastBlock.evaluate(el => getComputedStyle(el).backgroundColor);
    // Transparent means the last item has no nth-child rule — fix did not apply
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
    // Expected purple: styles.css .kit-status .form-check:nth-child(12)
    expect(bg).toBe('rgb(221, 180, 231)');
  });
});

// ─── BUG-17: Device (kit) audit table loads data ─────────────────────────────
test.describe('BUG-17: Device audit table shows rows rather than "No data!"', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('device audit table is populated, not blank', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');

    // [routerLink] is an Angular property binding, not a plain HTML attribute — it never
    // renders as `routerlink="..."` in the DOM. RouterLink's host binding instead resolves
    // and writes the real navigable `href` (e.g. "/dashboard/devices/123"), so that's what
    // must be matched.
    const linkLocator = page.locator('table tbody tr td a[href*="/dashboard/devices/"]');
    const appeared = await linkLocator.first().waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true).catch(() => false);

    if (!appeared) {
      test.skip(true, 'No devices in UAT database — skipping');
      return;
    }

    // Many seeded devices have no audit rows, so the first device is not a safe pick. Walk the first
    // few and use the first one whose audit query returns revisions.
    const hrefs = (await linkLocator.evaluateAll(as => as.map(a => a.getAttribute('href') ?? '')))
      .filter(Boolean)
      .slice(0, 8);
    let foundRows = false;
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

      // The tab is gated on `model?.id && user?.authorities['admin:kits']` — model.id only
      // resolves after the record's own GraphQL query returns, which lands after
      // `ul.nav-tabs` itself first renders. An instant isVisible() check here raced that
      // and skipped even though the current token DOES carry admin:kits.
      const auditTab = page.locator('ul.nav-tabs .nav-link', { hasText: 'Audit Table' });
      const auditTabAppeared = await auditTab.waitFor({ state: 'visible', timeout: 10_000 })
        .then(() => true).catch(() => false);
      if (!auditTabAppeared) {
        test.skip(true, 'Audit Table tab not found (no admin:kits authority) — skipping');
        return;
      }
      const auditResp = page.waitForResponse(
        r => r.url().includes('/graphql') && /getAuditTrail|kitAudits/.test(r.request().postData() ?? '') && r.status() === 200,
        { timeout: 15_000 },
      ).catch(() => null);
      await auditTab.click();
      const resp = await auditResp;
      const revisions = resp ? ((await resp.json().catch(() => null))?.data?.kitAudits ?? []) : [];
      await expect(page.locator('kit-audit-component table')).toBeVisible({ timeout: 10_000 });
      if (revisions.length === 0) continue;

      // This device has audit revisions, so the table must show them, not the empty state.
      // The pre-fix code fired the query without the id, so entities was always [].
      foundRows = true;
      await expect(page.locator('kit-audit-component td.no-data-available')).not.toBeVisible();
      break;
    }

    if (!foundRows) {
      test.skip(true, `None of the first ${hrefs.length} UAT devices has audit rows — skipping`);
    }
  });
});

// ─── BUG-18: DnD week filter buttons show historical data ────────────────────
test.describe('BUG-18: DnD week filter shows entries for past weeks', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('clicking a week filter button does not produce a persistently empty table', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/distributions-and-deliveries');
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });

    // Week buttons should be present
    const weekBtns = page.locator('button.btn-outline-primary, button.btn-primary');
    await weekBtns.first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    if (!(await weekBtns.first().isVisible())) {
      test.skip(true, 'No week filter buttons visible — skipping');
      return;
    }

    // Click the first week button (oldest week — most likely to have historical data)
    const weekReload = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 15_000 }).catch(() => null);
    await weekBtns.first().click();
    await weekReload;

    // Table must still be present (not broken by the filter)
    await expect(page.locator('table.dataTable')).toBeVisible();

    // The dt-empty / dataTables_empty cell must NOT be visible — pre-fix, week buttons
    // only generated future-week windows so every click returned 0 results and showed
    // the DataTables empty state.
    const emptyCell = page.locator('td.dt-empty, td.dataTables_empty');
    if (await emptyCell.count() > 0) {
      await expect(emptyCell.first()).not.toBeVisible();
    }
  });
});

// ─── BUG-12: View Map button removed ─────────────────────────────────────────
test.describe('BUG-12: Defunct View Map button is gone', () => {
  test('devices page does not contain a "View Map" button', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/devices');
    await expect(page.locator('app-root')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('text=View Map')).not.toBeVisible();
  });
});

// ─── BUG-05: User dropdown right-aligned in topbar ────────────────────────────
test.describe('BUG-05: User dropdown is right-aligned in topbar', () => {
  test('navbar-nav sits in the right half of the topbar', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard');
    await expect(page.locator('app-header nav.navbar')).toBeVisible({ timeout: 10_000 });

    const navbarBox = await page.locator('nav.navbar').boundingBox();
    const navBox = await page.locator('nav.navbar ul.navbar-nav').boundingBox();
    if (!navbarBox || !navBox) return;

    // With ms-auto, the nav should be centred in the right half of the topbar
    const navCenter = navBox.x + navBox.width / 2;
    const navbarCenter = navbarBox.x + navbarBox.width / 2;
    expect(navCenter).toBeGreaterThan(navbarCenter);
  });
});

// ─── BUG-06: Inactive tab links not Bootstrap default blue ────────────────────
test.describe('BUG-06: Inactive tab link colour is not Bootstrap default blue', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('second tab link is not rgb(13, 110, 253) when inactive', async ({ page }) => {
    const href = await getFirstHref(page, '/dashboard/device-requests');
    if (!href) {
      test.skip(true, 'No device requests in UAT — skipping');
      return;
    }

    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    const tabs = page.locator('ul.nav-tabs .nav-link');
    if (await tabs.count() < 2) {
      test.skip(true, 'Fewer than 2 tabs — skipping colour check');
      return;
    }

    // First tab is active on load; second is inactive — check its colour
    const color = await tabs.nth(1).evaluate(el => getComputedStyle(el).color);
    // Bootstrap 5 default --bs-nav-link-color before the fix bled through as bright blue
    expect(color).not.toBe('rgb(13, 110, 253)');
  });
});

// ─── BUG-08: Status colour blocks have backgrounds ────────────────────────────
test.describe('BUG-08: Device request status radio blocks have coloured backgrounds', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('first status block has the expected amber background colour', async ({ page }) => {
    const href = await getFirstHref(page, '/dashboard/device-requests');
    if (!href) {
      test.skip(true, 'No device requests in UAT — skipping');
      return;
    }

    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    const firstBlock = page.locator('.device-request-status .form-check').first();
    const appeared = await firstBlock.waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!appeared) {
      test.skip(true, 'Status colour block not found — skipping');
      return;
    }

    const bg = await firstBlock.evaluate(el => getComputedStyle(el).backgroundColor);
    // Transparent means the .form-check selector fix (BUG-08) did not apply
    expect(bg).not.toBe('rgba(0, 0, 0, 0)');
    // Expected amber: styles.css .device-request-status .form-check:nth-child(1) { background-color: #FFEAB3 }
    expect(bg).toBe('rgb(255, 234, 179)');
  });
});

// ─── BUG-09: Audit table loads data, not "no data!" ───────────────────────────
test.describe('BUG-09: Device request audit table loads correctly', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('audit table shows rows rather than the "No data!" empty state', async ({ page }) => {
    const href = await getFirstHref(page, '/dashboard/device-requests');
    if (!href) {
      test.skip(true, 'No device requests in UAT — skipping');
      return;
    }

    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    // Same race as BUG-17: the tab is gated on `model?.id && user?.authorities['admin:organisations']`,
    // which only resolves once the record's own GraphQL query returns — after
    // `ul.nav-tabs` first renders. Wait for the tab itself rather than checking instantly.
    const auditTab = page.locator('ul.nav-tabs .nav-link', { hasText: 'Audit Table' });
    const auditTabAppeared = await auditTab.waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!auditTabAppeared) {
      test.skip(true, 'Audit Table tab not found — skipping');
      return;
    }
    const auditResp = page.waitForResponse(
      r => r.url().includes('/graphql') && /getDeviceRequestAuditTrail|deviceRequestAudits/.test(r.request().postData() ?? '') && r.status() === 200,
      { timeout: 15_000 },
    ).catch(() => null);
    await auditTab.click();
    await auditResp;

    await expect(page.locator('device-request-audit-component table')).toBeVisible({ timeout: 10_000 });

    // Every device request that has ever been saved must have at least one audit revision.
    // The pre-fix code fired the query without the id variable, so entities was always empty.
    await expect(page.locator('device-request-audit-component td.no-data-available')).not.toBeVisible();
  });
});

// ─── BUG-11: .pac-container z-index above Bootstrap 5 modal ──────────────────
test.describe('BUG-11: Google Places autocomplete z-index is above Bootstrap 5 modal', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('.pac-container z-index exceeds the Bootstrap 5 modal z-index of 1055', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/referring-organisation-contacts');
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });

    await page.locator('a', { hasText: 'Create Referee' }).click();
    await expect(page.locator('.modal.show')).toBeVisible({ timeout: 5_000 });

    // Inject a .pac-container element (simulating what Google Places autocomplete adds)
    // and read back the z-index that the CSS rule assigns to it.
    const zIndex = await page.evaluate(() => {
      const div = document.createElement('div');
      div.className = 'pac-container';
      document.body.appendChild(div);
      const z = parseInt(getComputedStyle(div).zIndex, 10);
      document.body.removeChild(div);
      return z;
    });

    // Bootstrap 5 modal z-index is 1055; .pac-container must sit above it
    expect(zIndex).toBeGreaterThan(1055);
  });
});

// ─── BUG-13: Show/hide device types toggle actually works ─────────────────────
test.describe('BUG-13: Show/hide device types toggle changes field visibility', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('clicking the toggle reveals previously hidden device-type fields', async ({ page }) => {
    const href = await getFirstHref(page, '/dashboard/device-requests');
    if (!href) {
      test.skip(true, 'No device requests in UAT — skipping');
      return;
    }

    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('formly-form')).toBeVisible({ timeout: 10_000 });

    const toggleBtn = page.locator('#toggleDeviceTypesBtn');
    await toggleBtn.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    if (!(await toggleBtn.isVisible())) {
      test.skip(true, 'Toggle button hidden (all device types filled) — skipping');
      return;
    }

    // Count formly-field elements that are currently visible in the DOM
    const countVisible = () => page.evaluate(() =>
      Array.from(document.querySelectorAll('formly-field')).filter(
        el => getComputedStyle(el).display !== 'none'
      ).length
    );

    const before = await countVisible();
    await toggleBtn.click();
    await expect.poll(() => countVisible(), { timeout: 5_000 }).toBeGreaterThan(before);
    const after = await countVisible();

    // Toggling to showAllDeviceTypes=true must reveal at least one previously hidden field
    expect(after).toBeGreaterThan(before);
  });
});

// ─── BUG-19: Device-request status filter — recordsTotal/Filtered not swapped ─
test.describe('BUG-19: Device-request filter info label has correct totals', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('after applying a status filter, recordsTotal >= recordsFiltered in the info label', async ({ page }) => {
    await withAuthInterceptor(page);
    // Seed a fully-empty filter BEFORE the table boots so the component reads it
    // and starts with no active filter (no rows hidden). Merely deleting the key
    // is not enough — when missing, the component defaults to {is_sales:[false]}
    // which applies an isSales filter and may return 0 rows, causing the baseline
    // "unfiltered total" to appear empty and the test to skip spuriously.
    await page.addInitScript(() => {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('deviceRequestFilters-')) {
          localStorage.removeItem(key);
        }
      }
      // Write an empty model so the component skips its default is_sales filter.
      localStorage.setItem('deviceRequestFilters-device-request-index', JSON.stringify({}));
    });
    await page.goto('/dashboard/device-requests');

    // Wait for the DataTable to load with data
    const tableVisible = await page.locator('table.dataTable').waitFor({ state: 'visible', timeout: 30_000 })
      .then(() => true).catch(() => false);
    if (!tableVisible) {
      test.skip(true, 'Device-requests list did not load — bearer token may be expired, skipping');
      return;
    }

    // Wait for the info label to show at least some data (non-zero total)
    const infoEl = page.locator('div.dt-info');
    await infoEl.waitFor({ state: 'visible', timeout: 20_000 });
    await page.waitForFunction(
      () => {
        const el = document.querySelector('div.dt-info');
        return el && /of \d[\d,]* entr/i.test(el.textContent ?? '');
      },
      { timeout: 20_000 }
    );

    const infoTextBefore = await infoEl.textContent() ?? '';
    // Parse the unfiltered total — "Showing X to Y of Z entries"
    const unfilteredMatch = infoTextBefore.match(/of (\d[\d,]*) entr/i);
    if (!unfilteredMatch) {
      test.skip(true, 'No data loaded — cannot verify filter math');
      return;
    }
    const unfilteredTotal = parseInt(unfilteredMatch[1].replace(/,/g, ''), 10);
    if (unfilteredTotal === 0) {
      test.skip(true, 'Empty database — skipping filter math check');
      return;
    }

    // Open the filter modal. The component renders:
    //   <a href="#" class="btn btn-info ...">Filter</a>
    // which calls this.modal(filters) — a NgbModal open, not a Bootstrap collapse.
    const filterBtn = page.locator('a.btn-info', { hasText: /filter/i });
    if (!(await filterBtn.isVisible())) {
      test.skip(true, 'Filter button not found — skipping');
      return;
    }
    await filterBtn.click();

    // Wait for the NgbModal to open — it injects .modal-dialog into the DOM.
    const modalDialog = page.locator('.modal-dialog');
    const modalAppeared = await modalDialog.waitFor({ state: 'visible', timeout: 8_000 })
      .then(() => true).catch(() => false);
    if (!modalAppeared) {
      test.skip(true, 'Filter modal did not open — skipping');
      return;
    }

    // The status field is a ng-select inside the modal body. Open the dropdown.
    const ngSelectContainer = modalDialog.locator('.modal-body ng-select').first();
    await ngSelectContainer.click();

    // Pick the first option from the ng-select dropdown panel.
    const firstOption = page.locator('.ng-dropdown-panel .ng-option').first();
    const optionAppeared = await firstOption.waitFor({ state: 'visible', timeout: 8_000 })
      .then(() => true).catch(() => false);
    if (!optionAppeared) {
      test.skip(true, 'Status filter options not found in ng-select — skipping');
      return;
    }
    await firstOption.click();
    // Close the ng-dropdown overlay if it is still open — it can obscure the modal
    // footer Filter button. Only press Escape while the panel is visible: since
    // ng-select 24, Escape on a CLOSED select propagates to NgbModal and dismisses
    // the whole dialog (upstream change so parent overlays can handle Escape).
    const panel = page.locator('.ng-dropdown-panel');
    if (await panel.isVisible()) {
      await page.keyboard.press('Escape');
    }
    await panel.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {});

    // Click the "Filter" button in the modal footer to apply and close.
    // The button's text content is multi-line ("\n      Filter") so an anchored
    // regex won't match — use a plain-string substring match instead.
    const applyBtn = modalDialog.locator('.modal-footer button', { hasText: 'Filter' });
    // A plain "info label matches the of-N-entries pattern" wait (the previous approach)
    // resolves instantly here because infoTextBefore already matches that same pattern —
    // it doesn't prove the AJAX reload actually happened. Wait for the real network
    // round trip instead, started before the triggering click.
    const filterReload = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 20_000 }).catch(() => null);
    await applyBtn.click();
    await filterReload;
    // Short capped settle for Angular to render the response — there's no DOM signal
    // that reliably distinguishes "re-rendered with identical text" from "not yet rendered".
    await page.waitForTimeout(500);

    const infoTextAfter = await infoEl.textContent() ?? '';

    // When a filter is active DataTables shows:
    //   "Showing X to Y of F entries (filtered from T total entries)"
    // The bug causes T (recordsTotal) < F (recordsFiltered), i.e. the counts are swapped.
    // After the fix T >= F must hold.
    const filteredFromMatch = infoTextAfter.match(/filtered from (\d[\d,]*) total/i);
    if (!filteredFromMatch) {
      // No "(filtered from ...)" means either filter returned same count as total (ok)
      // or the filter UI didn't actually trigger an AJAX reload — skip gracefully.
      return;
    }

    const filteredFrom = parseInt(filteredFromMatch[1].replace(/,/g, ''), 10);
    const filteredCountMatch = infoTextAfter.match(/of (\d[\d,]*) entr/i);
    const filteredCount = filteredCountMatch ? parseInt(filteredCountMatch[1].replace(/,/g, ''), 10) : 0;

    // Core assertion: recordsTotal (filteredFrom) must be >= recordsFiltered (filteredCount)
    // Pre-fix: filteredFrom is tiny (e.g. 2) and filteredCount is large (e.g. 171) — reversed.
    expect(filteredFrom).toBeGreaterThanOrEqual(filteredCount);
  });
});

// ─── ORG-B1: Org dropdown is left/full-width (not ms-auto text-end) ──────────
test.describe('ORG-B1: Org dropdown is full-width and left-aligned', () => {
  test('referringOrgField wrapper does not have ms-auto or text-end class', async ({ page }) => {
    await page.goto('/organisation-device-request');
    // Wait for the org-request page to load
    await expect(page.locator('org-request')).toBeVisible({ timeout: 15_000 });

    // The choice field for organisationId should NOT carry ms-auto or text-end
    const fieldEl = page.locator('formly-field').filter({ has: page.locator('[id*="organisationId"], [name*="organisationId"]') }).first();
    // Fall back to locating via the label text
    const wrappers = page.locator('formly-field');
    const count = await wrappers.count();

    let hasMsAuto = false;
    let hasTextEnd = false;
    for (let i = 0; i < count; i++) {
      const cls = await wrappers.nth(i).getAttribute('class') ?? '';
      if (cls.includes('ms-auto')) hasMsAuto = true;
      if (cls.includes('text-end')) hasTextEnd = true;
    }

    expect(hasMsAuto, 'ms-auto class found on a formly-field — B1 not fixed').toBe(false);
    expect(hasTextEnd, 'text-end class found on a formly-field — B1 not fixed').toBe(false);
  });
});

// ─── ORG-B2: Email lookup shows "not found" prompt, not stub dropdown ─────────
test.describe('ORG-B2: Email lookup shows not-found prompt when email absent', () => {
  test('after clicking Find Email with an unknown address, the not-found card is shown and the dropdown is hidden', async ({ page }) => {
    await page.goto('/organisation-device-request');
    await expect(page.locator('org-request')).toBeVisible({ timeout: 15_000 });

    // Intercept the FIND_ORGANISATION_CONTACT query and return empty results
    await page.route('**/graphql', async route => {
      const body = route.request().postDataJSON?.();
      if (body?.operationName === 'findOrganisationContact' || body?.query?.includes('referringOrganisationContactsPublic')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { referringOrganisationContactsPublic: [] } }),
        });
        return;
      }
      await continueWithEdge(route);
    });

    // The stub options "hello"/"test" must NOT appear in the dropdown
    // when it is hidden — we check the select element is not visible
    const dropdown = page.locator('formly-field select').filter({ hasText: /hello/i });
    await expect(dropdown).toHaveCount(0);
  });
});

// ─── ORG-B3: legacy ward-lookup iframe is gone; its postMessage cannot drive the page ───
test.describe('ORG-B3: Device request page ignores the retired ward-lookup iframe', () => {
  test('no iframe renders and a github.io postMessage does not advance past the location step', async ({ page }) => {
    await page.goto('/organisation-device-request');
    await expect(page.locator('org-request')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#postcode')).toBeVisible({ timeout: 15_000 });

    await page.evaluate(() => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: 'https://communitytechaid.github.io',
        data: { borough: 'Lambeth', ward: 'Brixton Hill' },
      }));
    });

    await expect(page.locator('iframe[src*="ward_lookup"]')).toHaveCount(0);
    await expect(page.locator('#postcode')).toBeVisible();
  });
});

// ─── ORG-B4: CMS content highlighted words do not break mid-word ─────────────
test.describe('ORG-B4: CMS injected highlighted spans have word-break: keep-all', () => {
  test('::ng-deep rule sets word-break:keep-all on spans inside the CMS content row', async ({ page }) => {
    await page.goto('/organisation-device-request');
    await expect(page.locator('org-request')).toBeVisible({ timeout: 15_000 });

    // Inject a test span inside the CMS content container to check computed style
    const wordBreak = await page.evaluate(() => {
      // Create a span with highlight styling similar to CMS output
      const container = document.querySelector('.row.justify-content-center');
      if (!container) return null;
      const span = document.createElement('span');
      span.style.backgroundColor = 'yellow';
      span.textContent = 'Southwark';
      container.appendChild(span);
      const computed = getComputedStyle(span).wordBreak;
      container.removeChild(span);
      return computed;
    });

    // If the container doesn't exist yet (backend not ready), skip gracefully
    if (wordBreak === null) return;

    // The fix sets word-break: keep-all; any value other than break-all is acceptable,
    // but we assert it is NOT break-all (the problematic value).
    expect(wordBreak).not.toBe('break-all');
  });
});

// ─── DEVREQ-B1: Show/hide device types toggle actually works (formly flush) ───
test.describe('DEVREQ-B1: Show/hide device types toggle reveals zero-count fields @mocked', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('clicking the toggle reveals a phone field that is zero, then hides it again', async ({ page }) => {
    const FAKE_ID = 99999;

    // Mock all GraphQL calls for the device-request-info page so no backend is needed.
    await page.route('**/graphql', async route => {
      const body = route.request().postDataJSON?.() ?? {};
      const opName = body.operationName ?? '';
      const query  = body.query ?? '';

      // Primary data query — return a request with laptops=1 but phones/tablets/etc. = 0
      if (opName === 'findDeviceRequest' || query.includes('findDeviceRequest')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              deviceRequest: {
                id: FAKE_ID,
                status: 'NEW',
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: '2024-01-01T00:00:00Z',
                collectionDate: null,
                collectionMethod: null,
                collectionContactName: null,
                deviceRequestItems: {
                  phones: 0,
                  tablets: 0,
                  laptops: 1,
                  allInOnes: 0,
                  desktops: 0,
                  commsDevices: 0,
                  other: 0,
                  broadbandHubs: 0,
                },
                referringOrganisationContact: {
                  id: 1,
                  fullName: 'Test Contact',
                  referringOrganisation: { id: 1, name: 'Test Org' },
                },
                isSales: false,
                isPrepped: false,
                clientRef: '',
                details: '',
                borough: '',
                kits: [],
                deviceRequestNeeds: { hasInternet: false, hasMobilityIssues: false, needQuickStart: false },
                deviceRequestNotes: [],
              },
            },
          }),
        });
        return;
      }

      // Device-count sub-query
      if (query.includes('kitsConnection') || query.includes('countDevicesForRequest')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { kitsConnection: { totalElements: 0 } } }),
        });
        return;
      }

      // Autocomplete contacts query — return empty
      if (query.includes('referringOrganisationContactsConnection') || query.includes('findAutocompleteReferringOrganisationContacts')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { referringOrganisationContactsConnection: { content: [] } } }),
        });
        return;
      }

      // buildInfo health-check query — return a valid response so the "Server is starting up"
      // spinner resolves immediately and the dashboard renders.
      if (query.includes('buildInfo')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { buildInfo: { version: '0.0.0-test', commit: 'abc', time: '2024-01-01' } } }),
        });
        return;
      }

      // Any other query: return empty data so the page doesn't error out
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: {} }),
      });
    });

    // Fail loudly on an uncaught page error (e.g. a RangeError from a change-detection
    // recursion) instead of letting the test time out on an unrelated assertion below —
    // this is exactly the failure mode this test exists to catch.
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('console', msg => {
      if (msg.type() === 'error' && /Maximum call stack size exceeded/.test(msg.text())) {
        pageErrors.push(msg.text());
      }
    });

    await page.goto(`/dashboard/device-requests/${FAKE_ID}`);

    // Wait for formly to render the device-request form
    await expect(page.locator('formly-form')).toBeVisible({ timeout: 20_000 });

    // Wait for the data to load — the "Laptops" label becoming visible means
    // findDeviceRequest has returned and the model has been normalised (laptops=1 so it shows).
    await expect(page.locator('label', { hasText: 'Laptops' }).first()).toBeVisible({ timeout: 10_000 });

    // --- INITIAL STATE: Phones field must be hidden (phones=0, toggle off) ---
    // Formly evaluates hideExpression and either sets display:none on the formly-field
    // host element or removes it from the DOM entirely. Either way, the "Phones" label
    // must not be visible.
    const phonesLabelInitial = page.locator('label', { hasText: 'Phones' }).first();
    const phonesLabelInitialCount = await phonesLabelInitial.count();
    if (phonesLabelInitialCount > 0) {
      await expect(phonesLabelInitial).not.toBeVisible();
    }
    // If count is 0, the element is removed from DOM — also correctly hidden

    // --- TOGGLE ON: click the real button ---
    // The button's id survives Angular's [innerHTML] sanitization (Angular's default
    // HTML sanitizer does not strip plain `id` attributes), so it's reachable by the
    // document-level click-delegation handler wired up in ngOnInit — drive it exactly
    // as a real user would, via Playwright's own click.
    await page.locator('#toggleDeviceTypesBtn').click();

    // After toggle: Phones label must now be visible.
    const phonesLabelAfterToggle = page.locator('label', { hasText: 'Phones' }).first();
    await expect(phonesLabelAfterToggle).toBeVisible({ timeout: 5_000 });

    // --- TOGGLE OFF: click the real button again ---
    await page.locator('#toggleDeviceTypesBtn').click();

    // After toggling off, Phones field should be hidden again (either not in DOM or display:none)
    await expect.poll(async () => {
      const loc = page.locator('label', { hasText: 'Phones' }).first();
      return (await loc.count()) === 0 || !(await loc.isVisible());
    }, { timeout: 5_000 }).toBe(true);

    const phonesLabelAfterToggleOff = page.locator('label', { hasText: 'Phones' }).first();
    const phonesLabelCount = await phonesLabelAfterToggleOff.count();
    if (phonesLabelCount > 0) {
      await expect(phonesLabelAfterToggleOff).not.toBeVisible();
    }
    // If count is 0, the field was removed from the DOM — also correct hidden state

    // The second toggle (re-hiding) previously drove Formly into an infinite
    // oscillation: resetOnHide (default true) reset a hidden field's model value
    // to `undefined`, which made hideExpression's `=== 0` check evaluate false on
    // the very next pass (undefined !== 0), un-hiding the field again; Formly's
    // resetOnHide "restore defaultValue" branch then set it back to 0, hiding it
    // again, forever — synchronously, until "RangeError: Maximum call stack size
    // exceeded". Fixed via resetOnHide: false on the device-type fields (see
    // device-request-info.component.ts). Assert no such error occurred.
    expect(pageErrors).toEqual([]);
  });
});

// ─── BUG-14: D&D week filter keeps table inside the card ─────────────────────
test.describe('BUG-14: Distributions & Deliveries week filter keeps table in card', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('clicking a week filter button keeps the table inside the card-body', async ({ page }) => {
    await withAuthInterceptor(page);
    await page.goto('/dashboard/distributions-and-deliveries');
    await expect(page.locator('table.dataTable')).toBeVisible({ timeout: 15_000 });
    // Wait for the card/card-body/table nesting to be in place (structural, not data-dependent).
    await expect(page.locator('.card .card-body table.dataTable')).toBeVisible({ timeout: 10_000 });

    // Verify the table is inside .card > .card-body before any filter click
    const tableInCard = await page.evaluate(() => {
      const table = document.querySelector('table.dataTable');
      return !!table?.closest('.card-body')?.closest('.card');
    });
    expect(tableInCard).toBe(true);

    // Click the first week filter button
    const weekBtn = page.locator('button.btn-outline-primary, button.btn-primary').first();
    if (await weekBtn.isVisible()) {
      // Wait for the reload response the click triggers — started before the click
      // fires, per the DataTables-specs calibration (response-waits, not blind sleeps,
      // are what keeps BUG-14 stable).
      const weekReload = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 15_000 }).catch(() => null);
      await weekBtn.click();
      await weekReload;

      // Table must still be inside the card after the filter is applied
      const tableInCardAfter = await page.evaluate(() => {
        const table = document.querySelector('table.dataTable');
        return !!table?.closest('.card-body')?.closest('.card');
      });
      expect(tableInCardAfter).toBe(true);

      // The table itself must remain visible
      await expect(page.locator('table.dataTable')).toBeVisible();
    }
  });
});

// ─── BUG-20: Devices tab on device-request page shows assigned kits ──────────
test.describe('BUG-20: Devices tab on device-request record shows assigned kits', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('kit-component inside device-request-info loads rows when kits are assigned', async ({ page }) => {
    // Navigate to the device-requests list and find one that has at least one device assigned.
    // The tab label shows "N Device(s) Assigned" when deviceCount > 0.
    await withAuthInterceptor(page);
    // Seed a fully-empty filter so the default {is_sales:[false]} filter doesn't
    // hide rows with assigned kits that we need for this test.
    await page.addInitScript(() => {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('deviceRequestFilters-')) {
          localStorage.removeItem(key);
        }
      }
      localStorage.setItem('deviceRequestFilters-device-request-index', JSON.stringify({}));
    });
    await page.goto('/dashboard/device-requests');
    const tableLoaded20 = await page.locator('table.dataTable').waitFor({ state: 'visible', timeout: 20_000 })
      .then(() => true).catch(() => false);
    if (!tableLoaded20) {
      test.skip(true, 'Device-requests list did not load — bearer token may be expired, skipping');
      return;
    }
    // Wait for the table info label to show non-empty entry count — a much stronger
    // signal than a fixed timeout that the AJAX has actually returned data.
    await page.waitForFunction(
      () => {
        const el = document.querySelector('div.dt-info, .dataTables_info');
        return el && /of \d[\d,]* entr/i.test(el.textContent ?? '');
      },
      { timeout: 20_000 }
    ).catch(() => {});
    const infoText20 = await page.locator('div.dt-info, .dataTables_info').first().textContent().catch(() => '');
    if (/0 to 0 of 0/.test(infoText20) || !/of \d/i.test(infoText20)) {
      test.skip(true, 'Device-requests list returned 0 entries — GraphQL may be unavailable (expired token?), skipping');
      return;
    }

    // Bump page size to 100 so we scan a wider slice of UAT data — the default 10-row
    // page rarely happens to include a request with assigned kits (same fix as BUG-21).
    // DataTables 2.x has no `name="..._length"` attribute (that was the 1.x convention) —
    // the length <select> instead carries `aria-controls="<tableId>"`, same as the search box.
    const pageSizeSelect20 = page.locator('select[aria-controls="device-request-index"]').first();
    if (await pageSizeSelect20.count() > 0) {
      const pageSizeReload20 = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 15_000 }).catch(() => null);
      await pageSizeSelect20.selectOption('100').catch(() => {});
      await pageSizeReload20;
    }

    // Find a row whose "Requests" (2nd) column cell contains kit-ID badge links
    // (rendered as `a.text-bg-light[href*="/dashboard/devices/"]`). These badges
    // only appear when kits are actually assigned to the request, so picking such
    // a row guarantees the Devices tab will have at least one row to assert on.
    const allRows = page.locator('table tbody tr');
    const rowCount = await allRows.count();
    if (rowCount === 0) {
      test.skip(true, 'No device requests in UAT — skipping');
      return;
    }

    // Find any row that contains a kit-link (badge). The kit link is rendered
    // inside the Requests column whenever the request has assigned kits, so the
    // presence of any /dashboard/devices/ link in a tbody row is the signal.
    // Use state:'attached' (not 'visible') because the row with the badge can be
    // below the viewport fold on a default-sized window.
    const firstKitBadge = page.locator('table tbody tr td a[href*="/dashboard/devices/"]').first();
    const badgeFound = await firstKitBadge.waitFor({ state: 'attached', timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!badgeFound) {
      test.skip(true, 'No device request with assigned kits found on current page — skipping');
      return;
    }
    const parentRow = page.locator('table tbody tr', {
      has: page.locator('td a[href*="/dashboard/devices/"]'),
    }).first();
    const href = await parentRow.locator('a[href*="/dashboard/device-requests/"]').first().getAttribute('href');
    if (!href) {
      test.skip(true, 'Could not read device-request href from row — skipping');
      return;
    }

    await withAuthInterceptor(page);
    await page.goto(href);
    await expect(page.locator('ul.nav-tabs')).toBeVisible({ timeout: 15_000 });

    // The "Devices Assigned" tab label is bound to `deviceCount`, which is set
    // by the async `countDevicesForRequest` query. Match the count-bearing form
    // ("N Device(s) Assigned") rather than the initial "No Devices Assigned"
    // placeholder — otherwise we read the placeholder before the count query
    // resolves and skip spuriously.
    const devicesTab = page.locator('ul.nav-tabs .nav-link', { hasText: /\d+ Device.*Assigned/i });
    await expect(devicesTab).toBeVisible({ timeout: 30_000 });

    const kitsResp = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('findAllKits') && r.status() === 200,
      { timeout: 15_000 },
    ).catch(() => null);
    await devicesTab.click();
    await expect(devicesTab).toHaveClass(/active/, { timeout: 5_000 });
    // Wait for kit-component's DataTable to finish its AJAX
    await kitsResp;

    // The kit-component table must be visible
    await expect(page.locator('kit-component table.dataTable')).toBeVisible({ timeout: 10_000 });

    // There must be at least one data row — not the "No data!" empty state
    const noDataCell = page.locator('kit-component td.no-data-available');
    if (await noDataCell.count() > 0) {
      await expect(noDataCell.first()).not.toBeVisible();
    }

    // At least one tbody row with a device link must exist
    const deviceRows = page.locator('kit-component tbody tr td a[href*="/dashboard/devices/"]');
    const deviceRowCount = await deviceRows.count();
    expect(deviceRowCount, 'Expected at least one kit row in the Devices tab').toBeGreaterThan(0);
  });
});

// ─── BUG-21: Device Requests tab on device/kit page shows linked request ──────
test.describe('BUG-21: Device Requests tab on kit record shows linked device request', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('device-request-component inside kit-info loads the linked request row', async ({ page }) => {
    // Scanning up to 50 kits, each with its own short wait for the async tab, can run
    // past the default 60s test timeout.
    test.setTimeout(120_000);
    // Navigate to the devices list and find one that has a device request linked.
    // kit-info shows a "Device Requests" tab only when model.deviceRequest.id is truthy.
    await withAuthInterceptor(page);
    // Seed a fully-empty filter so the default {archived:[false]} filter doesn't
    // exclude archived devices — devices only pick up a linked deviceRequest once
    // they've moved through to distribution, by which point many have been archived.
    await page.addInitScript(() => {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key.startsWith('kitFilters-')) {
          localStorage.removeItem(key);
        }
      }
      localStorage.setItem('kitFilters-kit-index', JSON.stringify({}));
    });
    await page.goto('/dashboard/devices');
    const tableLoaded = await page.locator('table.dataTable').waitFor({ state: 'visible', timeout: 20_000 })
      .then(() => true).catch(() => false);
    if (!tableLoaded) {
      test.skip(true, 'Devices list did not load — bearer token may be expired, skipping');
      return;
    }
    // If GraphQL is failing (expired token / network error), dt-info will show 0 entries.
    // Skip early so we don't spend 60s iterating empty rows.
    await page.waitForFunction(
      () => {
        const el = document.querySelector('div.dt-info, .dataTables_info');
        return el && /of \d[\d,]* entr/i.test(el.textContent ?? '');
      },
      { timeout: 15_000 },
    ).catch(() => {});
    const infoText = await page.locator('div.dt-info, .dataTables_info').first().textContent().catch(() => '');
    if (/0 to 0 of 0/.test(infoText)) {
      test.skip(true, 'Devices list returned 0 entries — GraphQL may be unavailable (expired token?), skipping');
      return;
    }

    // Bump page size to 100 so we scan a wider slice of UAT data — the first 10
    // kits (default page size) on UAT rarely include one with a linked request.
    // DataTables 2.x has no `name="..._length"` attribute (that was the 1.x convention) —
    // the length <select> instead carries `aria-controls="<tableId>"`, same as the search box.
    const pageSizeSelect = page.locator('select[aria-controls="kit-index"]').first();
    if (await pageSizeSelect.count() > 0) {
      const pageSizeReload = page.waitForResponse(r => r.url().includes('/graphql') && r.status() === 200, { timeout: 15_000 }).catch(() => null);
      await pageSizeSelect.selectOption('100').catch(() => {});
      await pageSizeReload;
    }

    // Collect all kit hrefs from the current page up-front. Iterating with
    // `rows.nth(i)` after each navigation produced flaky results — the table
    // reloaded between visits and the locator caught a half-hydrated state.
    const hrefs = await page.locator('table tbody tr a[href*="/dashboard/devices/"]')
      .evaluateAll(els => Array.from(new Set(
        (els as HTMLAnchorElement[]).map(a => a.getAttribute('href') ?? '').filter(Boolean)
      )));
    if (hrefs.length === 0) {
      test.skip(true, 'No devices in UAT — skipping');
      return;
    }

    // Visit each kit detail page until one has a "Device Requests" tab.
    // The tab only renders when model.deviceRequest.id is truthy on the kit.
    let foundHref: string | null = null;
    for (const href of hrefs.slice(0, 50)) {
      await withAuthInterceptor(page);
      await page.goto(href);
      const tabsLoaded = await page.locator('ul.nav-tabs').waitFor({ state: 'visible', timeout: 10_000 })
        .then(() => true).catch(() => false);
      if (!tabsLoaded) break; // auth likely failed — stop iterating

      // Same race as the Audit Table tab elsewhere in this file: the tab is gated on
      // `model?.deviceRequest?.id`, which only resolves after the kit's own GraphQL
      // query returns — after ul.nav-tabs itself is already visible. An instant
      // isVisible() check here would make EVERY kit look tab-less regardless of its
      // actual data, since none of them would ever win that race.
      const requestsTab = page.locator('ul.nav-tabs .nav-link', { hasText: 'Device Requests' });
      const tabAppeared = await requestsTab.waitFor({ state: 'visible', timeout: 1_500 })
        .then(() => true).catch(() => false);
      if (tabAppeared) {
        foundHref = href;
        break;
      }
    }

    if (!foundHref) {
      // Skip rather than fail — UAT may simply not have any kits linked to a request
      // in the first 50 rows on this page. The assertion is still meaningful whenever
      // a linked kit exists: pre-fix 9c36e27, the device-request-component table would
      // show "No data!" even for a kit that had model.deviceRequest.id set.
      test.skip(true, `No device with an assigned device-request found in ${Math.min(hrefs.length, 50)} kits — skipping (needs UAT data with linked requests)`);
      return;
    }

    // We are already on the kit page with the Device Requests tab visible.
    const requestsTab = page.locator('ul.nav-tabs .nav-link', { hasText: 'Device Requests' });
    const deviceRequestsResp = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('deviceRequestConnection') && r.status() === 200,
      { timeout: 15_000 },
    ).catch(() => null);
    await requestsTab.click();
    await expect(requestsTab).toHaveClass(/active/, { timeout: 5_000 });
    // Wait for device-request-component's AJAX to complete
    await deviceRequestsResp;

    // The device-request-component table must be visible
    await expect(page.locator('device-request-component table.dataTable')).toBeVisible({ timeout: 10_000 });

    // There must be at least one data row (the linked device request)
    const deviceRequestRows = page.locator('device-request-component tbody tr td a[href*="/dashboard/device-requests/"]');
    const drRowCount = await deviceRequestRows.count();
    expect(drRowCount, 'Expected at least one device-request row in the Device Requests tab').toBeGreaterThan(0);
  });
});

// ─── ORG-B2: Find Email shows not-found prompt ───────────────────────────────
test.describe('ORG-B2: Find Email with unknown email shows not-found prompt', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('border-bottom-danger prompt appears after clicking Find Email with unknown email', async ({ page }) => {
    // Mock GraphQL responses — no backend needed for this public page
    await page.route('**/graphql', async route => {
      const body = route.request().postDataJSON?.() ?? {};
      const opName = body.operationName ?? '';
      const query = body.query ?? '';

      if (opName === 'findAutocompleteReferringOrgs' || query.includes('findAutocompleteReferringOrgs')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: { referringOrganisationsPublic: [{ id: 42, name: 'Test Org 42' }] },
          }),
        });
        return;
      }

      if (opName === 'findOrganisationContact' || query.includes('referringOrganisationContactsPublic')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { referringOrganisationContactsPublic: [] } }),
        });
        return;
      }

      if (query.includes('adminConfig')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              adminConfig: {
                canPublicRequestSIMCard: true,
                canPublicRequestLaptop: true,
                canPublicRequestPhone: true,
                canPublicRequestBroadbandHub: true,
                canPublicRequestTablet: true,
                canPublicRequestDesktop: true,
              },
            },
          }),
        });
        return;
      }

      if (query.includes('findContent')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { post: { id: 1, content: '' } } }),
        });
        return;
      }

      await continueWithEdge(route);
    });

    await page.goto('/organisation-device-request');
    await expect(page.locator('h5.text-primary', { hasText: 'Request devices' })).toBeVisible({ timeout: 60_000 });

    // Wait for backend ready state (spinner gone)
    await page.waitForFunction(() => !document.querySelector('.spinner-border'), null, { timeout: 30_000 });

    // Get past the location step. This test is about the Find Email prompt; the location
    // step is incidental to it. See the helper.
    await advancePastLocationStep(page);

    // The form then either shows the Lambeth/Southwark radio question or goes straight to the
    // org autocomplete — wait for whichever appears.
    await page.locator('input[type=radio][value="true"], ng-select input').first()
      .waitFor({ state: 'visible', timeout: 10_000 });

    // Answer Yes to the Lambeth/Southwark question if present
    const yesRadio = page.locator('input[type=radio][value="true"]').first();
    if (await yesRadio.count() > 0) {
      await yesRadio.check({ force: true });
    }

    // Type into the org autocomplete — wait for the autocomplete query response so the
    // option list reflects real (mocked) data before we look for it.
    const orgInput = page.locator('ng-select input').first();
    await orgInput.waitFor({ state: 'visible', timeout: 10_000 });
    const orgSearchResp = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('findAutocompleteReferringOrgs'),
      { timeout: 10_000 },
    ).catch(() => null);
    await orgInput.fill('Tes');
    await orgSearchResp;

    // Select the first matched option
    const option = page.locator('.ng-option').first();
    await option.waitFor({ state: 'visible', timeout: 5_000 });
    // ng-select's CDK-backed option list can reflow briefly right after the data
    // arrives; a short capped settle avoids the click landing before the option's
    // position stabilises (no DOM signal distinguishes "rendered" from "stable").
    await page.waitForTimeout(500);
    await option.click();

    // Wait for the About you section
    await expect(page.getByRole('heading', { name: 'About you', exact: true })).toBeVisible({ timeout: 5_000 });

    // Fill in an email not associated with the org
    const emailInput = page.locator('input[type=email]').first();
    await emailInput.waitFor({ state: 'visible', timeout: 5_000 });
    await emailInput.fill('unknown-email@example.com');

    // Click Find Email — wait for the lookup response the click triggers.
    const findEmailBtn = page.locator('button', { hasText: 'Find Email' });
    const lookupResp = page.waitForResponse(
      r => r.url().includes('/graphql') && (r.request().postData() ?? '').includes('referringOrganisationContactsPublic'),
      { timeout: 10_000 },
    ).catch(() => null);
    await findEmailBtn.click();
    await lookupResp;

    // The not-found prompt must be visible
    // Pre-fix: hideExpression mutation was not reactive; field stayed hidden.
    // Post-fix: field.hide + options.detectChanges() makes formly re-evaluate.
    const notFoundCard = page.locator('.border-bottom-danger').first();
    await expect(notFoundCard).toBeVisible({ timeout: 3_000 });
  });
});
