/* dannpen LP measurement (sender). Shared with minamor-app web/public/lp-measure.js @ f9d97317.
 * echor differences: no ?measure=off (nothing is stored in the browser) and no waitlist event.
 * No cookies, no IDs, no fingerprinting. It never touches navigation, so links work when it fails or is blocked.
 * Usage: <script src="/lp-measure.js" data-host="<measured host>" defer></script>
 *        and on each store link: data-cta-position="hero|nav|bottom" data-app-store-state="preorder|released" */
(function () {
  var script = document.currentScript;
  var host = script && script.getAttribute('data-host');
  var params = new URLSearchParams(window.location.search);

  if (!host || window.location.hostname !== host || navigator.webdriver) return;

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
    var link = event.target && event.target.closest && event.target.closest('a[data-cta-position]');
    if (!link) return;
    send('app_store_cta_click', {
      cta_position: link.getAttribute('data-cta-position'),
      app_store_state: link.getAttribute('data-app-store-state'),
    });
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
