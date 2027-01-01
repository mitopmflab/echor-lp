/* dannpen LP measurement (receiver): Cloudflare Pages Function + Workers Analytics Engine binding LP_EVENTS.
 * Shared with minamor-app web/functions/api/collect.js @ f9d97317; echor differences: SITE, Japan only, no waitlist event.
 * Nothing about the visitor is stored: no IP, no User-Agent, no cookie, no raw query string. */
const SITE = { id: 'echor-lp', app: 'echor', host: 'echor.dannpen.com', pages: 'echor-lp.pages.dev' };

const MAX_BODY = 1024;
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|preview|curl|wget|python/i;
const EVENTS = ['lp_page_view', 'app_store_cta_click'];
const POSITIONS = ['hero', 'nav', 'bottom'];
const STATES = ['preorder', 'released'];
// Known sources / mediums are kept; any other value is stored as 'other' (never the raw text).
const SOURCES = ['x', 'twitter', 'threads', 'instagram', 'note', 'tiktok', 'youtube'];
const MEDIUMS = ['social', 'paid_social'];
const CONTENTS = ['post', 'profile', 'story', 'description'];
// <app>_<initiative>_<yyyymm>. Free text (names, numbers, addresses) does not fit and becomes 'other'.
const CAMPAIGN = /^(minamor|echor)_[a-z]{1,20}_20\d{4}$/;
// A host name with an alphabetic top level: IP address literals are dropped.
const REFERRER = /^(?=.{1,80}$)([a-z0-9-]+\.)+[a-z]{2,}$/;
const utm = (value, allowed) => {
  if (typeof value !== 'string' || !value) return '';
  const v = value.toLowerCase();
  return allowed(v) ? v : 'other';
};

// Japan only: an estimated location other than JP, or an unknown one, is not stored. The country itself is never written.
// measure.js uses the same rule to decide who gets the sender; this is the second layer.
export const storable = (country) => country === 'JP';

// LP_PREVIEW_HOST is set in the Preview environment only, where LP_EVENTS points at the preview dataset.
// It must be under echor-lp.pages.dev, so never the custom domain or the production pages.dev alias.
export const writable = (hostname, env) => hostname === SITE.host || (hostname === env.LP_PREVIEW_HOST && hostname.endsWith(`.${SITE.pages}`));

const reply = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
const match = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : '');

/** Validated Analytics Engine data point, or null when the body is not one of the allowed events. */
export function toDataPoint(body) {
  if (!body || typeof body !== 'object') return null;
  const { event } = body;
  if (!EVENTS.includes(event)) return null;
  const store = event === 'app_store_cta_click';
  const click = event !== 'lp_page_view';
  if (click && !POSITIONS.includes(body.cta_position)) return null;
  if (store && !STATES.includes(body.app_store_state)) return null;
  const source = utm(body.utm_source, (v) => SOURCES.includes(v));
  const medium = utm(body.utm_medium, (v) => MEDIUMS.includes(v));
  const campaign = utm(body.utm_campaign, (v) => CAMPAIGN.test(v));
  const content = utm(body.utm_content, (v) => CONTENTS.includes(v));
  const term = utm(body.utm_term, () => false); // no paid search yet: only its presence is kept
  const referrer = match(body.referrer, REFERRER);
  return dataPoint([
    event,
    match(body.path, /^\/[a-z0-9/_-]{0,80}$/),
    source, medium, campaign,
    referrer === SITE.host ? 'internal' : referrer,
    click ? body.cta_position : '',
    store ? body.app_store_state : '',
    '0', // bot flag: bots are dropped before this point
    content, term,
    SITE.app,
  ]);
}

/** Column order is fixed (blob1..blob12); add at the end only. */
function dataPoint(blobs) {
  return { indexes: [SITE.id], blobs, doubles: [1] };
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  // Other preview and pages.dev deployments never write.
  if (!writable(url.hostname, env)) return reply(204);
  // Stop switch: LP_COLLECT_OFF=1 (takes effect on the next deployment) ends all writes; the page is unaffected.
  if (env.LP_COLLECT_OFF === '1') return reply(204);
  if (!storable(request.cf?.country)) return reply(204);
  if (request.headers.get('Origin') !== `https://${url.hostname}`) return reply(403);
  if (BOT.test(request.headers.get('User-Agent') || 'bot')) return reply(204);
  if (/prefetch|prerender/i.test(request.headers.get('Sec-Purpose') || '')) return reply(204);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY) return reply(413);
  let point = null;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return reply(413);
    point = toDataPoint(JSON.parse(text));
  } catch {
    return reply(400);
  }
  if (!point) return reply(400);
  try {
    env.LP_EVENTS?.writeDataPoint(point);
  } catch {
    // Measurement must never surface to the visitor.
  }
  return reply(204);
}

/** Daily liveness call from the reporting job. A heartbeat is neither a page view nor a click.
 * Off (404) until the LP_HEARTBEAT_KEY secret is set; the caller sends it in X-Heartbeat-Key. */
export async function onRequestGet({ request, env }) {
  if (!writable(new URL(request.url).hostname, env)) return reply(404);
  if (!env.LP_HEARTBEAT_KEY || request.headers.get('X-Heartbeat-Key') !== env.LP_HEARTBEAT_KEY) return reply(404);
  if (!env.LP_EVENTS || env.LP_COLLECT_OFF === '1') return reply(503);
  try {
    env.LP_EVENTS.writeDataPoint(dataPoint(['heartbeat', '', '', '', '', '', '', '', '0', '', '', SITE.app]));
  } catch {
    return reply(503);
  }
  return reply(204);
}
