/* Taskara push handling, loaded into the generated service worker with importScripts. */

const isIOS = /iPhone|iPad|iPod/.test(self.navigator.userAgent);

async function focusedClient() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.find((c) => c.focused && c.visibilityState === "visible");
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { title: "Taskara", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil((async () => {
    // Taskara is open and in front: the bell already shows it. (iOS requires every push to show;
    // a test push always shows, since it is sent from Taskara itself.)
    if (!message.always && !isIOS && (await focusedClient())) return;
    await self.registration.showNotification(message.title || "Taskara", {
      body: message.body || "",
      tag: message.tag,
      data: message.data || {},
      icon: "/icon-192.png",
      // Android draws the status-bar badge from alpha only: a white glyph on transparent.
      badge: "/badge-96.png",
    });
  })());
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
      if (data.pageId) client.postMessage({ type: "taskara-open-notification", pageId: data.pageId });
      else if (data.key) client.postMessage({ type: "taskara-open-notification", key: data.key, commentId: data.commentId || undefined });
      return;
    }
    const url = data.pageId
      ? `/confluence?page=${encodeURIComponent(data.pageId)}`
      : data.key ? `/list?issue=${encodeURIComponent(data.key)}` : "/";
    await self.clients.openWindow(url);
  })());
});
