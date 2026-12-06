/* eslint-disable no-undef */
// Firebase Cloud Messaging Background Service Worker for Niaz Cloth House
// Runs on its own push scope (/firebase-cloud-messaging-push-scope) so it never collides with VitePWA's root offline SW.

try {
  importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/11.6.0/firebase-messaging-compat.js');
} catch (err) {
  // Network/CSP fallback if offline when SW updates
  console.warn('[NCH FCM SW] Firebase compat scripts failed to load:', err);
}

const NCH_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCuY1s3z0My-BXh3d7Al7DeGnexBbUpzpU',
  authDomain: 'master-starlight-tv4kj.firebaseapp.com',
  projectId: 'master-starlight-tv4kj',
  storageBucket: 'master-starlight-tv4kj.firebasestorage.app',
  messagingSenderId: '956559691140',
  appId: '1:956559691140:web:31b71eaeabb5aa753561d1',
};

if (typeof firebase !== 'undefined' && firebase.apps) {
  if (!firebase.apps.length) {
    firebase.initializeApp(NCH_FIREBASE_CONFIG);
  }
  const messaging = firebase.messaging();

  messaging.onBackgroundMessage((payload) => {
    const notificationTitle =
      payload?.notification?.title ||
      payload?.data?.title ||
      'Niaz Cloth House · New Fabric Alert';
    const notificationBody =
      payload?.notification?.body ||
      payload?.data?.body ||
      'Explore newly arrived authentic Pakistani fabrics & seasonal edits.';
    const targetUrl = payload?.data?.url || payload?.fcmOptions?.link || '/shop?newArrivalsOnly=true';
    const imageUrl = payload?.notification?.image || payload?.data?.imageUrl || undefined;

    const notificationOptions = {
      body: notificationBody,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      image: imageUrl,
      tag: payload?.data?.campaignId || 'nch-fcm-alert',
      renotify: true,
      requireInteraction: false,
      data: {
        url: targetUrl,
        campaignId: payload?.data?.campaignId || '',
        productId: payload?.data?.productId || '',
        type: payload?.data?.type || 'new_arrival',
      },
      actions: [
        {
          action: 'explore',
          title: 'Explore Collection',
        },
      ],
    };

    return self.registration.showNotification(notificationTitle, notificationOptions);
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetPath = event.notification?.data?.url || '/shop?newArrivalsOnly=true';
  const targetAbsoluteUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          if ('navigate' in client) {
            client.navigate(targetAbsoluteUrl);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetAbsoluteUrl);
      }
      return undefined;
    })
  );
});
