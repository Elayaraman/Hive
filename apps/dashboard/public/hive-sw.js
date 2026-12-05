self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('Hive safety alert', {
      body: 'Open your contact dashboard to respond.',
      tag: 'hive-alert',
      renotify: true,
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((tabs) => (tabs.length ? tabs[0].focus() : self.clients.openWindow('/'))),
  );
});
