(function () {
  try {
    var meta = document.querySelector('meta[name="credo-target"]');
    var raw = meta ? String(meta.getAttribute('content') || '').trim() : '';
    if (!raw) return;
    var parsed = new URL(raw, location.origin);
    var host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (host === location.hostname.toLowerCase() || host === 'credoapp.tech' || host === 'www.credoapp.tech')
    ) {
      window.location.replace(parsed.toString());
    }
  } catch (e) {}
})();
