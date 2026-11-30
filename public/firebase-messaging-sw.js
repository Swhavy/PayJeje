importScripts(
  "https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js"
);
importScripts(
  "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js"
);

firebase.initializeApp({
  apiKey: "AIzaSyDuDMsYYMHUA53FyEJEy8I2g5W8NOxIklg",
  authDomain: "vtu-site-43118.firebaseapp.com",
  projectId: "vtu-site-43118",
  storageBucket: "vtu-site-43118.firebasestorage.app",
  messagingSenderId: "738645297173",
  appId: "1:738645297173:web:e1550797512645e9da261c",
});

const messaging = firebase.messaging();

// Handles background notifications
messaging.onBackgroundMessage((payload) => {
  const notification = payload?.notification || {};
  const data = payload?.data || {};
  const title = notification.title || data.title || "PayWaka Notification";
  const body = notification.body || data.body || data.message || "";

  self.registration.showNotification(title, {
    body,
    icon: "/logo.png",
    badge: "/plogo.svg",
    tag: `paywaka-${data.category || data.type || "general"}`,
    data: {
      ...data,
      link: data.link || payload?.fcmOptions?.link || "/Notifications",
    },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetLink = event.notification?.data?.link || "/Notifications";
  const targetUrl = new URL(targetLink, self.location.origin).href;

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            return client.focus().then((focused) => {
              if (focused && "navigate" in focused) {
                return focused.navigate(targetUrl).catch(() => focused);
              }
              return focused;
            });
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }
        return null;
      }),
  );
});
