/**
 * The `dev:tech` permission opens the admin screens in non-production builds.
 *
 * Server side (techaid-server SecurityConfig.kt, DevTechWildcard): with AUTH_DEV_TECH_WILDCARD on
 * (local and UAT only; production refuses to start with it), a token carrying `dev:tech` is granted
 * near-full authority. The dashboard used to read only the literal `permissions` claim, so a
 * developer in UAT could call the API as an admin but still could not see the History tabs, Bulk
 * Update or the Update Scanner. The only workaround was real Auth0 permissions, which the shared
 * tenant also applies in production.
 *
 * Now builds with `dev_tech_wildcard: true` (dev, uat, uat-local) expand `dev:tech` the same way;
 * the production build never does. This only shows screens: the server still decides.
 *
 * @mocked — all GraphQL stubbed; the session is synthetic (loginWith).
 */
import { Page, Route } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { test, expect } from '../helpers/csp';
import { loginWith } from '../helpers/auth0-cache';
import {
  DEV_TECH_PERMISSION,
  DEV_TECH_UI_PERMISSIONS,
  DEV_TECH_EXCLUDED,
} from '../../src/app/shared/services/dev-tech-wildcard';

const ROOT = join(__dirname, '..', '..');

const ORG = {
  id: 5, name: 'WILDCARD-ORG', website: 'https://example.org', phoneNumber: '07700900000',
  requestCount: 0, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-11-02T10:00:00Z', archived: false,
  membershipTier: null, membershipStartDate: null, membershipEndDate: null, membership: null, membershipContacts: [],
};

async function fulfill(route: Route, data: unknown): Promise<void> {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
}

async function installMocks(page: Page): Promise<void> {
  await page.route('**/graphql', async route => {
    const raw = route.request().postData() ?? '';
    if (raw.includes('buildInfo')) {
      return fulfill(route, { buildInfo: { version: 'e2e', commit: 'e2e', time: '2026-01-01T00:00:00Z' } });
    }
    if (raw.includes('featureFlagsPublic')) return fulfill(route, { featureFlagsPublic: [] });
    if (raw.includes('getReferringOrganisationAuditTrail')) return fulfill(route, { referringOrganisationAudits: [] });
    if (raw.includes('findReferringOrganisation(')) return fulfill(route, { referringOrganisation: ORG });
    if (raw.includes('findAllReferringOrgContacts')) {
      return fulfill(route, { referringOrganisationContactsConnection: { totalElements: 0, content: [] } });
    }
    if (raw.includes('findAllDeviceRequests') || raw.includes('findAllOrgs')) {
      return fulfill(route, { deviceRequestConnection: { totalElements: 0, content: [] } });
    }
    return fulfill(route, {
      kits: { totalElements: 0 }, donors: { totalElements: 0 }, typeCount: [], statusCount: [],
      requestCount: { LAPTOP: 0, TABLET: 0, OTHER: 0, SMARTPHONE: 0, ALLINONE: 0, DESKTOP: 0, COMMSDEVICE: 0, BROADBANDHUB: 0 },
    });
  });
}

test.describe('dev:tech wildcard in non-production builds @mocked', () => {
  test('a dev:tech token sees the organisation History tab without admin:organisations', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['dev:tech', 'read:organisations']);
    await installMocks(page);
    await page.goto('/dashboard/referring-organisations/5');
    await expect(page.getByTestId('org-history-tab')).toBeVisible({ timeout: 30_000 });
  });

  test('control: the same token without dev:tech gets no History tab', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['read:organisations']);
    await installMocks(page);
    await page.goto('/dashboard/referring-organisations/5');
    await expect(page.getByRole('tab', { name: 'Referees' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('org-history-tab')).toHaveCount(0);
  });

  test('route guards honour it too: dev:tech reaches the Update Scanner and Posts', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['dev:tech']);
    await installMocks(page);
    await page.goto('/dashboard/devices/update-scanner');
    await expect(page.getByRole('heading', { name: 'Update Scanner' })).toBeVisible({ timeout: 30_000 });
    await page.goto('/dashboard/posts');
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname).toBe('/dashboard/posts');
  });

  test('control: without dev:tech both guards send the user to /dashboard', async ({ page }) => {
    test.setTimeout(60_000);
    await loginWith(page, ['read:kits']);
    await installMocks(page);
    await page.goto('/dashboard/devices/update-scanner');
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await page.goto('/dashboard/posts');
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  });

  test('only the production build has the wildcard off', () => {
    const flag = (file: string) =>
      /dev_tech_wildcard:\s*(true|false)/.exec(readFileSync(join(ROOT, 'src', 'environments', file), 'utf8'))?.[1];
    expect(flag('environment.prod.ts')).toBe('false');
    expect(flag('environment.ts')).toBe('true');
    expect(flag('environment.uat.ts')).toBe('true');
    expect(flag('environment.uat-local.ts')).toBe('true');
  });

  test('every permission the app checks is either granted by the wildcard or deliberately excluded', () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|html)$/.test(name) && !name.endsWith('.spec.ts')) files.push(p);
      }
    };
    walk(join(ROOT, 'src', 'app'));

    const used = new Set<string>();
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/['"`]((?:app|read|write|delete|admin|metrics):[a-zA-Z]+)['"`]/g)) used.add(m[1]);
    }
    const covered = new Set([...DEV_TECH_UI_PERMISSIONS, ...DEV_TECH_EXCLUDED, DEV_TECH_PERMISSION]);
    expect([...used].filter(p => !covered.has(p)).sort()).toEqual([]);
    // User management stays out: in the shared tenant it can assign production roles.
    expect(DEV_TECH_UI_PERMISSIONS).not.toContain('write:users');
    expect(DEV_TECH_UI_PERMISSIONS).not.toContain('read:users');
  });
});
