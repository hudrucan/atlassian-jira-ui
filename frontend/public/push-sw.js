/* Taskara push handling, loaded into the generated service worker with importScripts. */

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { title: "Taskara", body: event.data ? event.data.text() : "" };
  }
  // Shown every time, even while Taskara is open and in front.
  event.waitUntil(self.registration.showNotification(message.title || "Taskara", {
    body: message.body || "",
    tag: message.tag,
    data: message.data || {},
    icon: "/icon-192.png",
    // Android draws the status-bar badge from alpha only: a white glyph on transparent.
    badge: "/badge-96.png",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  event.waitUntil((async () => {
    // Opened = read, on every device.
    if (data.id) {
      fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [data.id] }),
      }).catch(() => {});
    }
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows[0];
    if (client) {
      await client.focus();
      if (data.pageId) client.postMessage({ type: "taskara-open-notification", pageId: data.pageId, commentId: data.commentId || undefined });
      else if (data.key) client.postMessage({ type: "taskara-open-notification", key: data.key, commentId: data.commentId || undefined });
      return;
    }
    // Taskara was closed: the URL carries the comment so the panel scrolls to it once loaded.
    const comment = data.commentId ? `&comment=${encodeURIComponent(data.commentId)}` : "";
    const url = data.pageId
      ? `/confluence?page=${encodeURIComponent(data.pageId)}${comment}`
      : data.key ? `/list?issue=${encodeURIComponent(data.key)}${comment}` : "/";
    await self.clients.openWindow(url);
  })());
});
