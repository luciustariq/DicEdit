// Makes the editor open without internet. Change VERSION together with the one in js/app.js.
const VERSION = '6.0.0', CACHE = 'wt-editor-' + VERSION
const FILES = ['./', 'index.html', 'editor.css', 'manifest.webmanifest', 'js/app.js', 'js/core.js', 'js/github.js', 'js/store.js', 'js/voice.js', 'fonts/inter-latin-wght.woff2', 'fonts/noto-sans-myanmar-wght.woff2', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png']
const OWN = new Set(FILES.map(f => new URL(f, self.registration.scope).href))
self.addEventListener('install', ev => ev.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))))
self.addEventListener('activate', ev => ev.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('wt-editor-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())))
self.addEventListener('message', ev => { if (ev.data === 'go') self.skipWaiting() })
self.addEventListener('fetch', ev => {
  const u = new URL(ev.request.url); u.search = u.hash = ''
  if (ev.request.method !== 'GET' || !OWN.has(u.href)) return          // GitHub and the voices always go straight to the internet
  ev.respondWith(caches.open(CACHE).then(c => c.match(u.href)).then(r => r || fetch(ev.request)))
})
