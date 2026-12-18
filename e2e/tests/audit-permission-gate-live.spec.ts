/**
 * Audit history (device and device-request audit trails) is admin-only, in BOTH places it can be
 * reached: the dashboard tab and the API query.
 *
 * WHY: the first machine-to-machine run (2026-12-04) showed a mismatch. The dashboard hid both
 * audit tabs unless the user held `admin:kits` (device) or `admin:organisations` (device request),
 * but the API served `kitAudits` to anyone with `read:kits` and `deviceRequestAudits` to anyone
 * with `read:requests`. Both return the acting staff member (`revision.customUser`), so a
 * read-only token could pull staff identities out of the audit trail. techaid-server now requires
 * the same admin authorities as the dashboard (like the referee/donor/organisation audit queries).
 *
 * The test reads the token's own authorities and asserts the matching outcome either way, so it
 * holds for the M2M token (no admin:*: tab absent, API refuses) and for a human admin token (tab
 * present, API answers).
 *
 * STRICTLY READ-ONLY: two lookups for a record id, the audit query, and page loads.
 *
 * Run: npx playwright test --config playwright.config.uat.ts audit-permission-gate-live
 * CI: @uat-m2m, deploy-dev.yml job `uat-verify-m2m`.
 */
import { test, expect } from '../helpers/uat-edge';
import { allowCorsPreflight } from '../helpers/cors-preflight';
import { getBearerToken, UatGraphQLClient } from '../helpers/graphql';

interface Claims {
  exp?: number;
  permissions?: string[];
  scope?: string;
}

function readToken(): { problem: string | null; authorities: Set<string> } {
  let token: string;
  try {
    token = getBearerToken();
  } catch {
    return { problem: 'No token saved in e2e/.auth/user.json', authorities: new Set() };
  }
  const [, payload, signature] = token.split('.');
  if (signature === 'ci_fake_signature') {
    return { problem: 'CI fake token: this check needs a real UAT token', authorities: new Set() };
  }
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims;
    if ((claims.exp ?? 0) * 1000 < Date.now()) {
      return { problem: 'UAT bearer token expired: run e2e/save-token.mjs with a fresh one', authorities: new Set() };
    }
    // The server builds authorities from the `scope` claim plus Auth0's `permissions` claim.
    const authorities = new Set([...(claims.permissions ?? []), ...(claims.scope ?? '').split(' ').filter(Boolean)]);
    return { problem: null, authorities };
  } catch {
    return { problem: 'Token is not a decodable JWT', authorities: new Set() };
  }
}

const { problem, authorities } = readToken();

interface Gate {
  name: string;
  /** Authorities that admit the caller (the dashboard checks only the admin one; app:admin is the API's superuser). */
  admits: string[];
  firstId: string;
  idPath: (data: any) => string | undefined;
  audit: string;
  detailPath: (id: string) => string;
}

const GATES: Gate[] = [
  {
    name: 'device audit (kitAudits, admin:kits)',
    admits: ['admin:kits', 'app:admin'],
    firstId: 'query { kitsConnection(page: { size: 1 }) { content { id } } }',
    idPath: d => d?.kitsConnection?.content?.[0]?.id,
    audit: 'query ($id: Long!) { kitAudits(where: $id) { revision { id } } }',
    detailPath: id => `/dashboard/devices/${id}`,
  },
  {
    name: 'device request audit (deviceRequestAudits, admin:organisations)',
    admits: ['admin:organisations', 'app:admin'],
    firstId: 'query { deviceRequestConnection(page: { size: 1 }) { content { id } } }',
    idPath: d => d?.deviceRequestConnection?.content?.[0]?.id,
    audit: 'query ($id: Long!) { deviceRequestAudits(where: $id) { revision { id } } }',
    detailPath: id => `/dashboard/device-requests/${id}`,
  },
];

test.describe('audit history is admin-only, in the dashboard and the API @uat-m2m', () => {
  test.skip(problem !== null, problem ?? '');

  test.beforeEach(async ({ page }) => {
    await allowCorsPreflight(page);
  });

  let uat: UatGraphQLClient;
  test.beforeAll(async () => {
    uat = await UatGraphQLClient.create();
  });
  test.afterAll(async () => {
    await uat?.dispose();
  });

  for (const gate of GATES) {
    test(gate.name, async ({ page }) => {
      test.setTimeout(120_000);
      const apiAllowed = gate.admits.some(a => authorities.has(a));
      // The dashboard checks only the admin authority (admits[0]), not app:admin.
      const tabAllowed = authorities.has(gate.admits[0]);
      const id = gate.idPath(await uat.request(gate.firstId));
      test.skip(!id, `no record on UAT to check ${gate.name} against`);

      // API: the audit query answers if and only if the token holds an admitting authority.
      let apiError = '';
      try {
        await uat.request(gate.audit, { id: Number(id) });
      } catch (err) {
        apiError = (err as Error).message;
      }
      if (apiAllowed) {
        expect(apiError, `token holds one of ${gate.admits.join(' / ')}, so the API must answer`).toBe('');
      } else {
        expect(
          apiError,
          `token lacks ${gate.admits.join(' / ')} (has: ${[...authorities].sort().join(' ')}), so the API must refuse`,
        ).toMatch(/Access Denied/i);
      }

      // Dashboard: the Audit Table tab is shown if and only if the token holds the admin authority.
      await page.goto(gate.detailPath(id!));
      await expect(page.getByRole('tab', { name: /^Details$/ })).toBeVisible({ timeout: 30_000 });
      const auditTab = page.getByRole('tab', { name: /^Audit Table$/ });
      if (tabAllowed) {
        await expect(auditTab).toBeVisible({ timeout: 10_000 });
      } else {
        // The tab appears only once the user's authorities have loaded, so let the page settle
        // before asserting it is absent; otherwise the absence would prove nothing.
        await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
        await expect(auditTab).toHaveCount(0);
      }
    });
  }
});
