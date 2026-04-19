const CACHE_NAME = "app-shell-v4";
const DYNAMIC_CACHE_NAME = "dynamic-content-v1";

const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./app.js",
  "./manifest.json",
  "./icons/icon-32x32.png",
  "./icons/icon-152x152.png",
  "./icons/icon-192x192.png",
  "./icons/icon-512x512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        const keep = new Set([CACHE_NAME, DYNAMIC_CACHE_NAME]);
        return Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key)));
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener("notificationclick", (event) => {
  const notification = event.notification;
  const action = event.action;

  if (action === "snooze") {
    const reminderId = notification.data?.reminderId;
    if (reminderId == null) {
      notification.close();
      return;
    }
    const url = new URL("/snooze", self.location.origin);
    url.searchParams.set("reminderId", String(reminderId));
    event.waitUntil(
      fetch(url.toString(), { method: "POST" })
        .then(() => notification.close())
        .catch((err) => {
          console.error("Snooze failed:", err);
          notification.close();
        })
    );
  } else {
    notification.close();
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "Новое уведомление", body: "", reminderId: null };
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      data = { title: "Новое уведомление", body: event.data.text() || "", reminderId: null };
    }
  }
  const iconUrl = new URL("icons/icon-192x192.png", self.registration.scope).href;
  const badgeUrl = new URL("icons/icon-32x32.png", self.registration.scope).href;
  const options = {
    body: data.body,
    icon: iconUrl,
    badge: badgeUrl,
    data: { reminderId: data.reminderId != null ? data.reminderId : undefined }
  };
  if (data.reminderId != null) {
    options.actions = [{ action: "snooze", title: "Отложить на 5 минут" }];
  }
  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.includes("/socket.io/")) {
    return;
  }

  const path = url.pathname;
  const isContentRequest =
    path.endsWith("/content/home.html") ||
    path.endsWith("/content/about.html") ||
    path.includes("/content/");

  if (isContentRequest) {
    const homeFallback = new URL("content/home.html", self.registration.scope).href;

    event.respondWith(
      fetch(event.request)
        .then((networkRes) => {
          if (networkRes.ok) {
            const clone = networkRes.clone();
            caches.open(DYNAMIC_CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() =>
          caches.match(event.request).then((cached) => cached || caches.match(homeFallback))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }
      return fetch(event.request);
    })
  );
});
