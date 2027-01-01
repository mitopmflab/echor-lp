// Run from the repository root: node --test campaign/_build/lp-measure.test.mjs
// This folder is redirected to / by _redirects, so the file is not served. Ported from minamor-app web/lib/lp/__tests__/measure.test.ts @ f9d97317.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { onRequestGet, onRequestPost, toDataPoint } from '../../functions/api/collect.js';
import { onRequestGet as getSender } from '../../functions/api/measure.js';

const ROOT = new URL('../../', import.meta.url).pathname;
const BASE = 'c159bed'; // production before the measurement branch
const PAGES = ['index.html', 'use-cases/ideas/index.html', 'use-cases/quotes/index.html', 'use-cases/reading-notes/index.html'];
const read = (f) => readFileSync(ROOT + f, 'utf8');
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', maxBuffer: 1 << 26 });

const HOST = 'echor.dannpen.com';
const RUN = 'unit-test-run-0000';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const click = { event: 'app_store_cta_click', path: '/', referrer: 't.co', utm_source: 'x', utm_medium: 'social', cta_position: 'hero', app_store_state: 'released' };

async function post(body, { host = HOST, headers = {}, country = 'JP', env = {} } = {}) {
  const written = [];
  const request = new Request(`https://${host}/api/collect`, { method: 'POST', headers: { Origin: `https://${host}`, 'User-Agent': UA, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  Object.defineProperty(request, 'cf', { value: country === null ? undefined : { country } });
  const res = await onRequestPost({ request, env: { LP_EVENTS: { writeDataPoint: (p) => written.push(p) }, ...env } });
  return { status: res.status, written };
}

test('receiver writes the fixed column order, without the country', async () => {
  const { status, written } = await post(click);
  assert.equal(status, 204);
  const again = await post(click);
  assert.match(written[0].indexes[0], /^echor-lp:[0-9a-f-]{36}$/);
  assert.notEqual(written[0].indexes[0], again.written[0].indexes[0]);
  assert.deepEqual(written, [{ indexes: written[0].indexes, doubles: [1], blobs: ['app_store_cta_click', '/', 'x', 'social', '', 't.co', 'hero', 'released', '0', '', '', 'echor'] }]);
});

test('receiver keeps only allowed values', () => {
  const p = toDataPoint({ event: 'lp_page_view', path: '/?q=1', referrer: '192.168.0.1', utm_source: 'me@example.com', utm_campaign: 'taro.yamada', utm_content: '09012345678', utm_term: 'abc', cta_position: 'hero', note: 'secret' });
  assert.deepEqual(p.blobs, ['lp_page_view', '', 'other', '', 'other', '', '', '', '0', 'other', 'other', 'echor']);
  assert.equal(toDataPoint({ event: 'lp_page_view', utm_campaign: 'echor_winter_202612' }).blobs[4], 'echor_winter_202612');
  for (const bad of [null, {}, { event: 'heartbeat' }, { event: 'android_waitlist_cta_click', cta_position: 'closing' }, { ...click, cta_position: 'closing' }, { ...click, app_store_state: 'soon' }]) assert.equal(toDataPoint(bad), null);
});

test('receiver stores Japan only', async () => {
  for (const country of ['US', 'TW', 'CN', 'FR', 'GB', 'XX', 'T1', 'jp', '', null]) assert.equal((await post(click, { country })).written.length, 0, String(country));
});

test('receiver drops other origins, bots, prefetch, broken or large bodies, and obeys the stop switch', async () => {
  const r = [
    await post(click, { headers: { Origin: 'https://example.com' } }), await post(click, { headers: { 'User-Agent': 'Googlebot/2.1' } }),
    await post(click, { headers: { 'Sec-Purpose': 'prefetch' } }), await post('x'.repeat(2000)), await post('{'), await post(click, { env: { LP_COLLECT_OFF: '1' } }),
  ];
  assert.deepEqual(r.map((x) => x.status), [403, 204, 204, 413, 400, 204]);
  assert.equal(r.flatMap((x) => x.written).length, 0);
});

test('previews do not write; only one named preview host can, and a missing binding is harmless', async () => {
  for (const host of ['preview-x.echor-lp.pages.dev', 'echor-lp.pages.dev', 'dannpen.com', 'dannpen.pages.dev']) assert.equal((await post(click, { host })).written.length, 0, host);
  const named = 'feat-lp-measurement.echor-lp.pages.dev', env = { LP_PREVIEW_HOST: named, LP_QA_RUN: RUN }, headers = { 'X-LP-QA': RUN };
  assert.equal((await post(click, { host: named, env, headers })).written.length, 1);
  assert.equal((await post(click, { host: named, env })).written.length, 0, 'a visitor without the run ID');
  assert.equal((await post(click, { host: named, env, headers: { 'X-LP-QA': RUN + 'x' } })).written.length, 0);
  assert.equal((await post(click, { host: named, env: { LP_PREVIEW_HOST: named }, headers })).written.length, 0, 'no run ID set');
  assert.equal((await post(click, { host: named, env: { ...env, LP_QA_RUN: 'short' }, headers: { 'X-LP-QA': 'short' } })).written.length, 0);
  assert.equal((await post(click, { host: 'other.echor-lp.pages.dev', env, headers })).written.length, 0);
  assert.equal((await post(click, { host: 'echor-lp.pages.dev', env: { ...env, LP_PREVIEW_HOST: 'echor-lp.pages.dev' }, headers })).written.length, 0);
  assert.equal((await post(click, { env: { LP_EVENTS: undefined } })).status, 204);
  assert.equal((await post(click, { env: { LP_EVENTS: { writeDataPoint() { throw new Error('down'); } } } })).status, 204);
});

test('the country can be replaced only by a QA request; the header is ignored in production', async () => {
  const named = 'feat-lp-measurement.echor-lp.pages.dev', env = { LP_PREVIEW_HOST: named, LP_QA_RUN: RUN };
  const as = (c, country = 'JP') => ({ host: named, env, country, headers: { 'X-LP-QA': RUN, 'X-LP-QA-Country': c } });
  for (const c of ['US', 'FR', 'XX', 'T1']) { assert.equal((await post(click, as(c))).written.length, 0, c); assert.equal((await sender(as(c))).code, '', c); }
  assert.equal((await post(click, as('JP', 'US'))).written.length, 1);
  const forged = { 'X-LP-QA': RUN, 'X-LP-QA-Country': 'JP' };
  for (const e of [{}, env]) {
    assert.equal((await post(click, { country: 'US', headers: forged, env: e })).written.length, 0);
    assert.equal((await sender({ country: 'US', headers: forged, env: e })).code, '');
  }
});

test('heartbeat is off without the key', async () => {
  const at = (env, key = 'k') => onRequestGet({ request: new Request(`https://${HOST}/api/collect`, { headers: { 'X-Heartbeat-Key': key } }), env });
  const n = []; const LP_EVENTS = { writeDataPoint: (p) => n.push(p) };
  assert.deepEqual([(await at({})).status, (await at({ LP_HEARTBEAT_KEY: 'k', LP_EVENTS }, 'z')).status, (await at({ LP_HEARTBEAT_KEY: 'k', LP_EVENTS })).status, n.length], [404, 404, 204, 1]);
});

async function sender({ country = 'JP', host = HOST, env = {}, headers = {} } = {}) {
  const request = new Request(`https://${host}/api/measure`, { headers });
  Object.defineProperty(request, 'cf', { value: country === null ? undefined : { country } });
  const res = getSender({ request, env });
  return { status: res.status, type: res.headers.get('Content-Type'), cache: res.headers.get('Cache-Control'), code: await res.text() };
}
const CODE = (await sender()).code;

test('sender is served to Japan only; elsewhere, or when unknown, the script is empty and nothing can be sent', async () => {
  assert.match(CODE, /sendBeacon/);
  for (const country of ['US', 'TW', 'CN', 'KR', 'FR', 'DE', 'GB', 'CH', 'XX', 'T1', 'jp', '', null]) {
    const r = await sender({ country });
    assert.deepEqual([r.status, r.code, r.cache], [200, '', 'private, no-store'], String(country));
    assert.match(r.type, /^text\/javascript/);
  }
});

test('sender is not served on previews (except the named one) or when switched off, and has no static copy to fall back to', async () => {
  const named = 'feat-lp-measurement.echor-lp.pages.dev';
  for (const host of [named, 'echor-lp.pages.dev', 'dannpen.com']) assert.equal((await sender({ host })).code, '');
  assert.equal((await sender({ host: named, env: { LP_PREVIEW_HOST: named, LP_QA_RUN: RUN }, headers: { 'X-LP-QA': RUN } })).code, CODE);
  assert.equal((await sender({ host: named, env: { LP_PREVIEW_HOST: named, LP_QA_RUN: RUN } })).code, '', 'a visitor without the run ID');
  assert.equal((await sender({ env: { LP_COLLECT_OFF: '1' } })).code, '');
  for (const f of ['api', 'lp-measure.js', 'api/measure', 'api/measure.js', 'api/measure.html']) assert.equal(existsSync(ROOT + f), false, f);
});

function run({ search = '', hostname = HOST, webdriver = false, beacon } = {}) {
  const sent = [], listeners = {};
  const document = { referrer: 'https://t.co/abc?x=1', prerendering: false, addEventListener: (t, f) => { listeners[t] = f; } };
  const window = { location: { search, hostname, pathname: '/' } };
  const navigator = { webdriver, sendBeacon: beacon || ((u, b) => sent.push([u, JSON.parse(b)])) };
  new Function('window', 'document', 'navigator', CODE)(window, document, navigator);
  const link = { getAttribute: (n) => ({ 'data-cta-position': 'bottom', 'data-app-store-state': 'released' })[n] ?? null };
  let prevented = false;
  const clickLink = () => listeners.click?.({ type: 'click', target: { closest: () => link }, preventDefault() { prevented = true; } });
  return { sent, clickLink, prevented: () => prevented };
}

test('sender: one view and one event per click; known UTM names and referrer host only; never blocks the link', () => {
  const r = run({ search: '?utm_source=x&utm_content=post&q=private' }); r.clickLink();
  const base = { path: '/', referrer: 't.co', utm_source: 'x', utm_content: 'post' };
  assert.deepEqual(r.sent, [['/api/collect', { event: 'lp_page_view', ...base }], ['/api/collect', { event: 'app_store_cta_click', ...base, cta_position: 'bottom', app_store_state: 'released' }]]);
  assert.equal(r.prevented(), false);
  assert.doesNotThrow(() => run({ beacon() { throw new Error('blocked'); } }).clickLink());
});

test('sender: silent under automation; stores nothing; adds no analytics tag', () => {
  assert.equal(run({ webdriver: true }).sent.length, 0);
  const code = CODE.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(code, /localStorage|sessionStorage|cookie|measure=|cloudflareinsights|gtag|google|preventDefault|setTimeout/i);
});

test('Android waitlist click: its own event, without an app store state', async () => {
  const { written } = await post({ event: 'android_waitlist_cta_click', path: '/', cta_position: 'hero' });
  assert.deepEqual(written[0].blobs, ['android_waitlist_cta_click', '/', '', '', '', '', 'hero', '', '0', '', '', 'echor']);
  const sent = [], listeners = {};
  new Function('window', 'document', 'navigator', CODE)({ location: { search: '', hostname: HOST, pathname: '/' } }, { referrer: '', addEventListener: (t, f) => { listeners[t] = f; } }, { sendBeacon: (u, b) => sent.push(JSON.parse(b)) });
  listeners.click({ type: 'click', target: { closest: () => ({ getAttribute: (n) => (n === 'data-waitlist-position' ? 'bottom' : null) }) } });
  assert.deepEqual(sent[1], { event: 'android_waitlist_cta_click', path: '/', referrer: '', cta_position: 'bottom' });
  assert.deepEqual(PAGES.map((f) => (read(f).match(/<a [^>]*docs\.google\.com\/forms[^>]*data-waitlist-position="(hero|bottom)"[^>]*>Android/g) || []).length), [2, 1, 1, 1]);
});

test('pages: the only change is the link attributes and the script tag', () => {
  for (const f of PAGES) {
    const now = read(f);
    const undone = now.replace(/ data-cta-position="(hero|nav|bottom)" data-app-store-state="released"/g, '').replace(/ data-waitlist-position="(hero|bottom)"/g, '').replace('<script src="/api/measure" async referrerpolicy="no-referrer"></script>\n', '');
    assert.equal(undone, git('show', `${BASE}:${f}`), f);
    const links = now.match(/<a [^>]*apps\.apple\.com[^>]*>/g);
    assert.equal(links.length, f === 'index.html' ? 3 : 2);
    for (const a of links) assert.match(a, /data-cta-position="(hero|nav|bottom)" data-app-store-state="released"/);
  }
});

test('nothing else changed: 404, _redirects, _headers, policies, campaigns; Functions cover two paths', () => {
  const changed = new Set([...git('diff', '--name-only', BASE).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean));
  assert.deepEqual([...changed].sort(), [...PAGES, '_routes.json', 'campaign/_build/lp-measure.test.mjs', 'functions/api/collect.js', 'functions/api/measure.js'].sort());
  assert.deepEqual(JSON.parse(read('_routes.json')), { version: 1, include: ['/api/collect', '/api/measure'], exclude: [] });
  assert.match(read('_redirects'), /^\/campaign\/_build\/\* \/ 301$/m);
});
