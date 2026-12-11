// Guarda la app en el móvil para que abra también sin cobertura
const CACHE = 'mi-dinero-v2';
const ARCHIVOS = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.json', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const libreria = (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'))
    || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!libreria && url.origin !== location.origin) return;

  const deLaRed = () => fetch(e.request).then(r => {
    if (r.ok) {
      const copia = r.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copia)));
    }
    return r;
  });

  // Librería de Firebase y letras: primero la copia guardada. Mis archivos: primero la red.
  e.respondWith(libreria
    ? caches.match(e.request).then(r => r || deLaRed())
    : deLaRed().catch(() => caches.match(e.request, { ignoreSearch: true })));
});