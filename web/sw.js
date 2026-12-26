const version = "krikbuzz-v2";
const shell = [
  "/",
  "/app.js",
  "/recap.js",
  "/replay.js",
  "/replay.css",
  "/style.css",
  "/inter.woff2",
  "/display.woff2",
  "/icons.svg",
  "/logo.svg",
  "/in.svg",
  "/au.svg",
  "/ground.webp",
  "/manifest.webmanifest",
  "/192.png",
  "/512.png",
];
self.addEventListener("install", (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((c) => c.addAll(shell))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("krikbuzz-") && k !== version)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    u.origin !== location.origin ||
    !shell.includes(u.pathname) ||
    e.request.method !== "GET"
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok) await (await caches.open(version)).put(u.pathname, r.clone());
        return r;
      })
      .catch(() => caches.match(u.pathname)),
  );
});
self.addEventListener("push", (e) => {
  const m = e.data.json();
  e.waitUntil(
    self.registration.showNotification("Wicket!", {
      body: m.body,
      tag: "ball-" + m.seq,
      icon: "/192.png",
    }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow("/"));
});
