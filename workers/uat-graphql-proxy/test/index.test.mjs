// Run from this Worker's directory: node --test test/*.test.mjs
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const env = {
  UPSTREAM_URL: 'https://api.test/graphql', ORIGIN_AUTH: 'origin-secret',
  CF_ACCESS_CLIENT_ID: 'worker-id', CF_ACCESS_CLIENT_SECRET: 'worker-secret',
};
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function upstream(response) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: await new Response(init.body).text(), redirect: init.redirect });
    if (response instanceof Error) throw response;
    return response;
  };
  return calls;
}

const post = (headers = {}, path = '/graphql') => new Request('https://app.test' + path, {
  method: 'POST', body: '{"query":"{ x }"}', headers: { 'Content-Type': 'application/json', ...headers },
});

test('forwards the body and only the listed headers, with its own credentials', async () => {
  const calls = upstream(new Response('{"data":{}}', {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'a=b', 'X-Internal': '1' },
  }));
  const res = await worker.fetch(post({
    Authorization: 'Bearer t', 'X-CTA-Ref': 'abc', Cookie: 'CF_Authorization=secret',
    'X-CTA-Origin-Auth': 'forged', 'X-CTA-Client-IP': '1.2.3.4', 'X-CTA-Gateway-Auth': 'forged',
    'CF-Access-Client-Secret': 'token-secret',
  }), env);

  assert.equal(calls[0].url, env.UPSTREAM_URL);
  assert.equal(calls[0].body, '{"query":"{ x }"}');
  assert.deepEqual(Object.fromEntries(calls[0].headers), {
    authorization: 'Bearer t', 'content-type': 'application/json', 'x-cta-ref': 'abc',
    'x-cta-origin-auth': 'origin-secret', 'cf-access-client-id': 'worker-id', 'cf-access-client-secret': 'worker-secret',
  });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '{"data":{}}');
  assert.deepEqual(Object.fromEntries(res.headers), { 'cache-control': 'no-store', 'content-type': 'application/json' });
});

test('keeps the API status, so the dashboard still sees a 401', async () => {
  upstream(new Response('', { status: 401 }));
  assert.equal((await worker.fetch(post(), env)).status, 401);
});

test('refuses other paths and methods without calling the API', async () => {
  const calls = upstream(new Response(''));
  assert.equal((await worker.fetch(post({}, '/graphql/x'), env)).status, 404);
  assert.equal((await worker.fetch(post({}, '/graphqlx'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://app.test/graphql'), env)).status, 405);
  assert.equal(calls.length, 0);
});

test('answers 502 for a redirect or a network failure', async () => {
  const calls = upstream(new Response(null, { status: 302, headers: { Location: 'https://login.test/' } }));
  assert.equal((await worker.fetch(post(), env)).status, 502);
  assert.equal(calls[0].redirect, 'manual');
  upstream(new Error('down'));
  assert.equal((await worker.fetch(post(), env)).status, 502);
});
