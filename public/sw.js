const PAYWAKA_SHELL_CACHE = "paywaka-shell-v1";
const PAYWAKA_ASSET_CACHE = "paywaka-assets-v1";

const SHELL_PRECACHE_URLS = [
  "/",
  "/index.html",
  "/offline.html",
  "/404.html",
  "/manifest.webmanifest",
  "/logo.png",
  "/plogo.svg",
  "/favicon.ico",
];

const DEV_BYPASS_PREFIXES = [
  "/@vite",
  "/@react-refresh",
  "/@fs",
  "/@id",
  "/client/",
  "/node_modules/",
  "/__vite_ping",
];

const STATIC_EXT_REGEX =
  /\.(?:js|mjs|css|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf|eot|webmanifest)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAYWAKA_SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          SHELL_PRECACHE_URLS.map((url) =>
            fetch(url, { cache: "no-store" })
              .then((response) => {
                if (response && response.ok) {
                  return cache.put(url, response.clone());
                }
                return null;
              })
              .catch(() => null),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("paywaka-") &&
                key !== PAYWAKA_SHELL_CACHE &&
                key !== PAYWAKA_ASSET_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event?.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function fetchWithTimeout(request, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!request || request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API, Firebase reserved paths, or Vite dev HMR/source files
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/__/") ||
    DEV_BYPASS_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
  ) {
    return;
  }

  // Never intercept service workers themselves
  if (
    url.pathname === "/sw.js" ||
    url.pathname === "/firebase-messaging-sw.js"
  ) {
    return;
  }

  // Navigation requests: Network-first with timeout -> cached SPA shell -> standalone offline.html
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetchWithTimeout(request, 4500);
          if (networkResponse && networkResponse.ok) {
            const shellCache = await caches.open(PAYWAKA_SHELL_CACHE);
            shellCache.put("/index.html", networkResponse.clone()).catch(() => {});
          }
          return networkResponse;
        } catch {
          const shellCache = await caches.open(PAYWAKA_SHELL_CACHE);
          const cachedShell =
            (await shellCache.match("/index.html")) ||
            (await shellCache.match("/"));
          if (cachedShell) {
            return cachedShell;
          }
          const offlineFallback = await shellCache.match("/offline.html");
          if (offlineFallback) {
            return offlineFallback;
          }
          return new Response(
            "<html><body style='background:#040806;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh'><h2>PayWaka is offline. Please check your connection and retry.</h2></body></html>",
            {
              status: 503,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            },
          );
        }
      })(),
    );
    return;
  }

  // Static build assets & images: Stale-While-Revalidate
  if (
    url.pathname.startsWith("/assets/") ||
    STATIC_EXT_REGEX.test(url.pathname)
  ) {
    event.respondWith(
      (async () => {
        const assetCache = await caches.open(PAYWAKA_ASSET_CACHE);
        const cached = await assetCache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              assetCache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const live = await networkPromise;
        if (live) return live;

        const shellMatch = await caches.match(request);
        if (shellMatch) return shellMatch;

        return new Response("", { status: 504, statusText: "Offline" });
      })(),
    );
  }
});

// Unified Firebase Cloud Messaging (FCM) background handler on root '/' scope
try {
  importScripts(
    "https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js",
  );
  importScripts(
    "https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js",
  );

  if (typeof firebase !== "undefined") {
    if (!firebase.apps.length) {
      firebase.initializeApp({
        apiKey: "AIzaSyDuDMsYYMHUA53FyEJEy8I2g5W8NOxIklg",
        authDomain: "vtu-site-43118.firebaseapp.com",
        projectId: "vtu-site-43118",
        storageBucket: "vtu-site-43118.firebasestorage.app",
        messagingSenderId: "738645297173",
        appId: "1:738645297173:web:e1550797512645e9da261c",
      });
    }

    const messaging = firebase.messaging();
    messaging.onBackgroundMessage((payload) => {
      const notification = payload?.notification || {};
      const data = payload?.data || {};
      const title = notification.title || data.title || "PayWaka Notification";
      const body = notification.body || data.body || data.message || "";
      const targetLink = data.link || payload?.fcmOptions?.link || "/Notifications";

      self.registration.showNotification(title, {
        body,
        icon: "/logo.png",
        badge: "/plogo.svg",
        tag: `paywaka-${data.category || data.type || "general"}`,
        data: {
          ...data,
          link: targetLink,
        },
      });
    });
  }
} catch (fcmSwErr) {
  // Offline install or blocked CDN must never break PWA Service Worker caching
  console.warn("[PayWaka SW] FCM compat init skipped:", fcmSwErr);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetLink =
    event.notification?.data?.link ||
    event.notification?.data?.url ||
    "/Notifications";
  const targetUrl = new URL(targetLink, self.location.origin).href;

  event.waitUntil(
    self.clients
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
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return null;
      }),
  );
});
