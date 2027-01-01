/* Serves the measurement sender, to Japan only: GET /api/measure (script tag in index.html and the three use-case pages).
 * Everywhere else, and when the location is unknown, the answer is an empty script, so no measuring request is ever sent there.
 * There is no static file at this path: if Functions are down or over quota, no sender is served and the page is unaffected.
 * collect.js applies the same country rule again when it receives an event. */
import { countryOf, storable, writable } from './collect.js';

// Shared with minamor-app web/public/lp-measure.js @ f9d97317. echor differences: this Function decides the host and the
// country instead of data-host; no ?measure=off (nothing is stored in the browser).
// It never touches navigation, so links work when it fails or is blocked.
const SENDER = String.raw`(function () {
  var params = new URLSearchParams(window.location.search);

  if (navigator.webdriver) return;

  var referrer = '';
  try { referrer = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { /* unreadable referrer */ }

  function send(event, extra) {
    var data = { event: event, path: window.location.pathname, referrer: referrer };
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (name) {
      var v = params.get(name);
      if (v) data[name] = v;
    });
    for (var key in extra) data[key] = extra[key];
    try { navigator.sendBeacon('/api/collect', JSON.stringify(data)); } catch (e) { /* measurement only */ }
  }

  if (document.prerendering) document.addEventListener('prerenderingchange', function () { send('lp_page_view'); }, { once: true });
  else send('lp_page_view');

  function onClick(event) {
    if (event.type === 'auxclick' && event.button !== 1) return;
    var link = event.target && event.target.closest && event.target.closest('a[data-cta-position], a[data-waitlist-position]');
    if (!link) return;
    var waitlist = link.getAttribute('data-waitlist-position');
    if (waitlist) { send('android_waitlist_cta_click', { cta_position: waitlist }); return; }
    send('app_store_cta_click', {
      cta_position: link.getAttribute('data-cta-position'),
      app_store_state: link.getAttribute('data-app-store-state'),
    });
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
`;

export function onRequestGet({ request, env }) {
  const on = writable(request, env) && env.LP_COLLECT_OFF !== '1' && storable(countryOf(request, env));
  return new Response(on ? SENDER : '', {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
