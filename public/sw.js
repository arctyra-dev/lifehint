/* Static-only PWA support. Personal responses never enter Cache Storage. */
const STATIC_CACHE = "lifehint-static-v2";
const STATIC_FILES = ["/icons/lifehint.svg", "/icons/lifehint-192.png", "/icons/lifehint-512.png"];
self.addEventListener("install", (event) => { event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_FILES))); });
// Initial installation activates normally. Updates wait for a deliberate action.
self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE" && event.source?.url && new URL(event.source.url).origin === self.location.origin) event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", (event) => { event.waitUntil(Promise.all([caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("lifehint-static-") && key !== STATIC_CACHE).map((key) => caches.delete(key)))), self.clients.claim()])); });
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Never intercept APIs, RSC requests, audio or any dynamic data.
  if (url.pathname.startsWith("/api/") || event.request.headers.has("RSC") || url.searchParams.has("_rsc")) return;
  if (STATIC_FILES.includes(url.pathname) && !url.search) {
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
    return;
  }
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => new Response('<!doctype html><html lang="nb"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LifeHint · Frakoblet</title><body style="font:16px system-ui;background:#F7F8FC;color:#172238;padding:48px 24px;max-width:460px;margin:auto"><h1>Du er frakoblet</h1><p>LifeHint trenger nett for å hente og lagre private opplysninger. Ingen helsedata er lagret for frakoblet bruk.</p><a href="/today" style="color:#4E57A8">Prøv igjen</a></body></html>', { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })));
  }
});
