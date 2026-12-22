/**
 * Same-origin GraphQL for the UAT dashboard: app-testing/graphql -> api-testing/graphql.
 *
 * The browser then sends the host's Cloudflare Access session with each call and needs no CORS
 * preflight. The API still does all authentication and authorisation from the Auth0 token.
 *
 * Only the headers listed here are forwarded; cookies never are. The API sees this Worker's
 * address, not the visitor's, as the client IP.
 */
const FORWARDED_HEADERS = [
  'Accept',
  'Authorization',
  'Content-Type',
  'User-Agent',
  'X-CTA-Ref',
  // Set by Access after it has checked the request, for the API's own check of the session.
  'Cf-Access-Jwt-Assertion',
];

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/graphql') return new Response(null, { status: 404 });
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

    const headers = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set('X-CTA-Origin-Auth', env.ORIGIN_AUTH);
    // api-testing's own Cloudflare Access check applies to this Worker's requests too.
    headers.set('CF-Access-Client-Id', env.CF_ACCESS_CLIENT_ID);
    headers.set('CF-Access-Client-Secret', env.CF_ACCESS_CLIENT_SECRET);

    let upstream;
    try {
      // manual: a redirect here is never a GraphQL answer, so don't follow it with these headers.
      upstream = await fetch(env.UPSTREAM_URL, {
        method: 'POST',
        headers,
        body: request.body,
        redirect: 'manual',
      });
    } catch (e) {
      console.log(JSON.stringify({ event: 'upstream-error', error: String(e) }));
      return new Response(null, { status: 502 });
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      console.log(JSON.stringify({ event: 'upstream-redirect', status: upstream.status }));
      return new Response(null, { status: 502 });
    }

    const out = new Headers({ 'Cache-Control': 'no-store' });
    const contentType = upstream.headers.get('Content-Type');
    if (contentType) out.set('Content-Type', contentType);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
