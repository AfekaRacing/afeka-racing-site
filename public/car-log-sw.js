// מציג את ההתראות של ספר הרכב. לא שומר עמודים ולא נוגע בשאר האתר.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (e) => {
  let m = {}
  try {
    m = e.data.json()
  } catch {
    /* הודעה ריקה: מציגים כותרת כללית */
  }
  e.waitUntil(
    self.registration.showNotification(m.title || 'ספר הרכב', {
      body: m.body || '',
      // עדכון מחליף את ההתראה הקודמת על אותו דיווח, במקום להצטבר
      tag: m.entry || 'car-log',
      renotify: true,
      data: { entry: m.entry || '' },
      icon: '/car-log-app/icon-192.png',
      badge: '/car-log-app/badge.png',
      lang: 'he',
      dir: 'rtl',
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const entry = e.notification.data?.entry || ''
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((all) => {
      const open = all.find((c) => new URL(c.url).pathname === '/car-log')
      if (!open) return self.clients.openWindow('/car-log' + (entry ? '#e=' + entry : ''))
      open.postMessage({ entry })
      return open.focus()
    }),
  )
})
