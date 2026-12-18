import { Page } from '@playwright/test';

/**
 * Keep the browser's CORS preflight (OPTIONS) to the UAT API from leaving the runner (D#475).
 *
 * With a `page.route` installed Playwright answers the preflight locally, so only the real
 * request goes out. Real preflights can't carry the edge headers that
 * e2e/helpers/uat-edge.ts adds, and the edge blocks them. The pass-through below changes
 * nothing else: every real request is continued untouched.
 *
 * Call it in a `beforeEach` of any browser spec that runs against UAT and installs no
 * graphql route of its own.
 */
export async function allowCorsPreflight(page: Page): Promise<void> {
  await page.route('**/graphql', route => route.fallback());
}
