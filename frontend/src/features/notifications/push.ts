import { useCallback, useEffect, useState } from "react";
import { API } from "../../lib/api";

/* ── Web Push on this device ──
 * The backend keeps the subscription and pushes new direct activity (see backend routers/push.py);
 * public/push-sw.js shows it and opens the issue on click.
 */

export type PushStatus =
  | "unsupported" // no service worker / Push API (or not HTTPS)
  | "ios-needs-install" // iPhone/iPad Safari tab: only an installed (Home Screen) app can get push
  | "denied" // the browser's notification permission is blocked
  | "off"
  | "on";

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

function urlBase64ToBuffer(base64: string): ArrayBuffer {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)).buffer;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${device} · ${browser}`;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

async function currentStatus(): Promise<PushStatus> {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return "unsupported";
  if (!("PushManager" in window) || typeof Notification === "undefined") {
    return isIOS() && !isStandalone() ? "ios-needs-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

export function usePush() {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    currentStatus().then(setStatus, () => setStatus("unsupported"));
  }, []);
  useEffect(refresh, [refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  // Must run from a click: browsers only show the permission prompt for a user gesture.
  const enable = () => run(async () => {
    if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications were not allowed.");
    const reg = (await registration()) ?? (await navigator.serviceWorker.ready);
    const { publicKey } = await (await fetch(`${API}/api/push/key`)).json();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBuffer(publicKey) });
    const res = await fetch(`${API}/api/push/subscriptions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...sub.toJSON(), label: deviceLabel() }),
    });
    if (!res.ok) {
      await sub.unsubscribe();
      throw new Error(`The server refused this device (${res.status}).`);
    }
  });

  const disable = () => run(async () => {
    const sub = await (await registration())?.pushManager.getSubscription();
    if (!sub) return;
    await fetch(`${API}/api/push/subscriptions`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
  });

  const sendTest = () => run(async () => {
    const res = await fetch(`${API}/api/push/test`, { method: "POST" });
    if (!res.ok) throw new Error(`Test failed (${res.status}).`);
  });

  return { status, busy, error, enable, disable, sendTest };
}
