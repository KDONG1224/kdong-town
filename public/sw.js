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
    // 열린 창에 '이 봇 열어' — postMessage 와 BroadcastChannel 두 길로 보낸다(아이폰에서 한쪽이 안 닿는 경우 대비)
    try { new BroadcastChannel('town').postMessage({ kind: 'open', url }); } catch {}
    fetch(`/api/push/click?n=${all.length}&u=${encodeURIComponent(url)}`).catch(() => {}); // 진단용 기록
    for (const w of all) { try { w.postMessage({ kind: 'open', url }); await w.focus(); return; } catch {} }
    if (all.length) return;
    await self.clients.openWindow(url);
  })());
});
