const CACHE_NAME = 'twinlight-shell-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = { title: 'Twinlight', body: 'Your partner is thinking of you.', roomId: '' };
  try {
    if (event.data) payload = Object.assign(payload, event.data.json());
  } catch {
    if (event.data) payload.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/logo.svg',
      badge: '/logo.svg',
      data: { roomId: payload.roomId || '', tab: payload.tab || 'chat' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.roomId ? `/?tab=chat&room=${encodeURIComponent(data.roomId)}` : `/?tab=${encodeURIComponent(data.tab || 'play')}`;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'twinlight:navigate', ...data });
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
