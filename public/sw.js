// kdong: 폰 푸시 알림 받기. 누르면 그 봇 채팅을 연다
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'KDONG Town', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'KDONG Town', { body: d.body || '', tag: d.tag, icon: '/icon-192.png', badge: '/favicon-32.png', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = all[0];
    if (w) { await w.focus(); w.postMessage({ kind: 'open', url }); return; }
    await self.clients.openWindow(url);
  })());
});
