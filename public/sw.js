/* global self, clients */
self.addEventListener('push', event => {
  let payload = {}
  try { payload = event.data?.json() ?? {} } catch { /* Use the generic reminder when the payload is unreadable. */ }
  event.waitUntil(self.registration.showNotification('ICSphere class reminder', {
    body: typeof payload.body === 'string' ? payload.body.slice(0, 160) : 'You have an upcoming class.',
    tag: typeof payload.tag === 'string' ? payload.tag : 'icsphere-class',
    icon: '/favicon.svg',
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(clients.openWindow('/schedule'))
})
