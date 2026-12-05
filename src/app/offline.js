// Registers the offline service worker. The worker only serves files it cached from this site; it never contacts a server.
// With Trusted Types enforced, the script URL must come from a policy, and this policy accepts exactly one URL.
const SW_URL = 'sw.js';

export function registerOffline() {
  if (!('serviceWorker' in navigator)) return; // the app still works online without it
  const policy = globalThis.trustedTypes?.createPolicy('dihari-sw', {
    createScriptURL: (url) => {
      if (url !== SW_URL) throw new TypeError('unexpected worker url');
      return url;
    },
  });
  const url = policy ? policy.createScriptURL(SW_URL) : SW_URL;
  navigator.serviceWorker.register(url, { scope: './' }).catch(() => {
    /* offline mode is a bonus; failing to register must never break the app */
  });
}
