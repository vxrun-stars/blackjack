// Garde l'app ouvrable tout de suite, même avec un réseau capricieux.
const CACHE = 'banco-2'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
)

const keep = async (req, res) => {
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone())
  return res
}

// Les notifications n'ont qu'un but : ramener à la table celui qui l'a demandé.
self.addEventListener('push', (e) => {
  const { title, body } = e.data?.json() ?? { title: 'Banco', body: 'Ta table t’attend.' }
  e.waitUntil(self.registration.showNotification(title, { body, icon: '/icon-192.png', tag: 'banco', lang: 'fr' }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(([open]) => (open ? open.focus() : self.clients.openWindow('/'))),
  )
})

self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || /^\/(api|ws)\//.test(url.pathname)) return
  if (request.mode === 'navigate') {
    e.respondWith(fetch(request).then((r) => keep('/', r)).catch(() => caches.match('/')))
  } else if (/^\/(assets|cards|sounds|boss)\//.test(url.pathname)) {
    e.respondWith(caches.match(request).then((hit) => hit ?? fetch(request).then((r) => keep(request, r))))
  }
})
