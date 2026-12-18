/**
 * The production-CSP fixture (e2e/helpers/csp.ts) must put our header on the app's own pages only.
 * When it also wrapped cross-origin frames, the real Turnstile iframe got our frame-ancestors and
 * refused to render, so a live booking through the fixture never received a token
 * (found by techaid-dashboard-public's live write run, 2026-12-18). The @mocked booking specs stub
 * Turnstile, so nothing else here could notice.
 */
import { test, expect } from '@playwright/test';
import { isAppDocumentUrl } from '../helpers/csp';

const APP = 'http://localhost:4200';

test.describe('production CSP fixture scope @mocked', () => {
  test('wraps the app pages, not a third-party frame', () => {
    expect(isAppDocumentUrl(new URL(`${APP}/delivery-booking`), APP)).toBe(true);
    expect(isAppDocumentUrl(new URL(`${APP}/dashboard/kits`), APP)).toBe(true);
    expect(
      isAppDocumentUrl(
        new URL('https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/f/av0/rch/x/1x00000000000000000000AA/auto/fbE/new/normal'),
        APP,
      ),
    ).toBe(false);
    expect(isAppDocumentUrl(new URL(`${APP}/main.js`), APP)).toBe(false);
    expect(isAppDocumentUrl(new URL(`${APP}/graphql`), APP)).toBe(false);
  });
});
