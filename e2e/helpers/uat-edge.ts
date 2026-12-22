/**
 * Edge credentials for the UAT hosts, sent to those hosts only.
 *
 * WHY: Cloudflare lets only allow-listed IPs reach app-testing / api-testing (WAF custom rule 3).
 * CI runs from GitHub's runners, so it proves itself with a header instead: today `x-cta-ci-key`
 * (UAT_EDGE_KEY, which WAF rule 2 accepts for those two hosts), and a Cloudflare Access
 * service token (CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET). Both values live in the `uat`
 * GitHub environment (see deploy-dev.yml). app-testing is behind Cloudflare Access, so a local run of
 * playwright.config.uat.ts from outside the office needs the CF_ACCESS_* pair set too. With none set,
 * every helper here is a no-op.
 *
 * These used to go in `use.extraHTTPHeaders`, which sends them on every request the browser makes,
 * third parties included (Auth0 and Cloudflare Turnstile in practice). Instead:
 *
 * - `test` (import it from here, or from ./csp, which builds on it) adds a browser-context route that
 *   attaches the headers to requests for the UAT hosts and nothing else. Page routes run first and
 *   reach this one when they call `route.fallback()`.
 * - A page route that sends the request itself (`route.continue()` / `route.fetch()`) never reaches the
 *   context route, so it must add the headers: use `continueWithEdge` / `withEdge`, or spread
 *   `uatEdgeHeaders()` into the headers of a forward that always targets the UAT API.
 * - API request contexts (`request`, `page.request`, `request.newContext`) don't go through routes
 *   either: pass `headers: uatEdgeHeaders()` on calls to the UAT API.
 * - A redirect the browser follows never goes through any route either, so a stub must not answer
 *   with a 3xx pointing at a UAT host: serve a page that navigates there instead (see
 *   login-callback-guarded-root.spec.ts). Locally nothing shows the gap, because allow-listed IPs
 *   pass without the header; only CI, which has none, gets Cloudflare's block page.
 */
import { test as base, expect, type BrowserContext, type Route } from '@playwright/test';

export { expect };

/** The only hosts the edge credentials are for. */
const UAT_HOST = /^https:\/\/(app|api)-testing\.communitytechaid\.org\.uk(\/|$)/;

/** The edge headers CI has, regardless of destination. Use only for calls that always go to UAT. */
export function uatEdgeHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (process.env.UAT_EDGE_KEY) {
    headers['x-cta-ci-key'] = process.env.UAT_EDGE_KEY;
  }
  if (process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET) {
    headers['cf-access-client-id'] = process.env.CF_ACCESS_CLIENT_ID;
    headers['cf-access-client-secret'] = process.env.CF_ACCESS_CLIENT_SECRET;
  }
  return headers;
}

/** The edge headers for this URL: all of them for a UAT host, none for anything else. */
export function edgeHeadersFor(url: string): Record<string, string> {
  return UAT_HOST.test(url) ? uatEdgeHeaders() : {};
}

type ContinueOptions = NonNullable<Parameters<Route['continue']>[0]>;
type FetchOptions = NonNullable<Parameters<Route['fetch']>[0]>;

/**
 * Options for `route.fetch()` that carry the edge headers when the target is a UAT host.
 * Returns the options unchanged (possibly undefined) when there is nothing to add, so a local run
 * behaves exactly as before.
 */
export function withEdge(route: Route, options?: FetchOptions): FetchOptions | undefined {
  const extra = edgeHeadersFor(options?.url ?? route.request().url());
  if (Object.keys(extra).length === 0) {
    return options;
  }
  return { ...options, headers: { ...(options?.headers ?? route.request().headers()), ...extra } };
}

/** `route.continue()` that carries the edge headers when the request is for a UAT host. */
export function continueWithEdge(route: Route, options?: ContinueOptions): Promise<void> {
  const extra = edgeHeadersFor(options?.url ?? route.request().url());
  if (Object.keys(extra).length === 0) {
    return route.continue(options);
  }
  return route.continue({ ...options, headers: { ...(options?.headers ?? route.request().headers()), ...extra } });
}

/** Attaches the edge headers to every request for a UAT host that reaches the context's routes. */
export async function installUatEdgeHeaders(context: BrowserContext): Promise<void> {
  if (Object.keys(uatEdgeHeaders()).length === 0) {
    return;
  }
  await context.route(UAT_HOST, route =>
    route.fallback({ headers: { ...route.request().headers(), ...uatEdgeHeaders() } }),
  );
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await installUatEdgeHeaders(context);
    await use(context);
  },
});
