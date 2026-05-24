// ═══════════════════════════════════════════
//  ЗАМЕТКИ PWA — sw.js
//  Service Worker: кэш + push + snooze
// ═══════════════════════════════════════════

const CACHE_NAME         = 'notes-shell-v3';
const DYNAMIC_CACHE_NAME = 'notes-dynamic-v2';

// App Shell — статические ресурсы
const ASSETS = [
  '/',
  '/index.html',
  '/app.js',
  '/manifest.json',
  '/content/home.html',
  '/content/about.html',
  '/icons/favicon.ico',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

// ── Install: кэшируем App Shell ───────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: удаляем старые кэши ─────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && k !== DYNAMIC_CACHE_NAME)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: Cache First для статики, Network First для контента ──
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Пропускаем сторонние источники (CDN, socket.io и т.д.)
  if (url.origin !== location.origin) return;

  // Динамический контент (/content/*) — Network First
  if (url.pathname.startsWith('/content/')) {
    event.respondWith(
      fetch(event.request)
        .then(networkRes => {
          const clone = networkRes.clone();
          caches.open(DYNAMIC_CACHE_NAME).then(c => c.put(event.request, clone));
          return networkRes;
        })
        .catch(() =>
          caches.match(event.request)
            .then(cached => cached || caches.match('/content/home.html'))
        )
    );
    return;
  }

  // Всё остальное — Cache First
  event.respondWith(
    caches.match(event.request)
      .then(cached => cached || fetch(event.request)
        .then(networkRes => {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then(c => c.put(event.request, clone));
          return networkRes;
        })
      )
  );
});

// ── Push: показываем уведомление ──────────────
self.addEventListener('push', event => {
  let data = { title: 'Заметки PWA', body: 'Новое событие', reminderId: null };
  if (event.data) {
    try { data = event.data.json(); } catch (e) { data.body = event.data.text(); }
  }

  const options = {
    body: data.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { reminderId: data.reminderId },
    vibrate: [100, 50, 100],
    requireInteraction: !!data.reminderId,
  };

  // Кнопка «Отложить» только для напоминаний
  if (data.reminderId) {
    options.actions = [
      { action: 'snooze', title: '⏰ Отложить на 5 минут' },
      { action: 'close',  title: '✕ Закрыть' }
    ];
  }

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// ── Notification click ────────────────────────
self.addEventListener('notificationclick', event => {
  const notification = event.notification;
  const action       = event.action;

  if (action === 'snooze') {
    const reminderId = notification.data.reminderId;
    event.waitUntil(
      fetch(`/snooze?reminderId=${reminderId}`, { method: 'POST' })
        .then(() => notification.close())
        .catch(() => notification.close())
    );
  } else if (action === 'close') {
    notification.close();
  } else {
    // Клик на само уведомление — открываем приложение
    event.waitUntil(
      clients.matchAll({ type: 'window' }).then(list => {
        if (list.length) return list[0].focus();
        return clients.openWindow('/');
      })
    );
    notification.close();
  }
});
