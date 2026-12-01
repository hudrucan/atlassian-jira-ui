import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { createWrapper, fetchCalls, fetchMock } from "../../test/utils";

/* ── Web Push settings (this device) ── */

function openSettings() {
  localStorage.setItem("jira-ui-view", JSON.stringify("settings"));
  render(<App />, { wrapper: createWrapper() });
}

const restore: (() => void)[] = [];
function stub(target: object, key: string, value: unknown) {
  const had = Object.prototype.hasOwnProperty.call(target, key);
  const before = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  restore.push(() => (had && before ? Object.defineProperty(target, key, before) : delete (target as Record<string, unknown>)[key]));
}
afterEach(() => { while (restore.length) restore.pop()!(); });

/** A browser that supports push, with the push service and our backend faked. */
function supportedBrowser() {
  let current: { endpoint: string; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null = null;
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/dev-1",
    toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/dev-1", keys: { p256dh: "k".repeat(87), auth: "a".repeat(22) } }),
    unsubscribe: async () => { current = null; return true; },
  };
  const registration = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: vi.fn(async () => (current = subscription)),
    },
  };
  stub(window, "isSecureContext", true);
  stub(window, "PushManager", class {});
  stub(window, "Notification", { permission: "default", requestPermission: vi.fn(async () => "granted") });
  stub(navigator, "serviceWorker", {
    getRegistration: async () => registration,
    ready: Promise.resolve(registration),
    addEventListener: () => {},
    removeEventListener: () => {},
  });

  const base = fetchMock().getMockImplementation()!;
  globalThis.fetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    if (u.endsWith("/api/push/key")) return ok({ publicKey: "BEl6" });
    if (u.endsWith("/api/push/subscriptions")) return ok({ status: "ok" });
    if (u.endsWith("/api/push/test")) return ok({ sent: 1 });
    return base(url, init);
  });
  return registration;
}

describe("Feature: Push notifications on this device", () => {
  it("Given a browser without push support, then Settings says so and offers no switch", async () => {
    openSettings();
    expect(await screen.findByTestId("push-status")).toHaveTextContent(/can't receive push/);
    expect(screen.queryByRole("button", { name: /Turn on/ })).not.toBeInTheDocument();
  });

  it("Given push is supported, when turned on, then the device subscribes and the server stores it", async () => {
    const registration = supportedBrowser();
    const user = userEvent.setup();
    openSettings();

    await user.click(await screen.findByRole("button", { name: "Turn on for this device" }));

    expect(await screen.findByText("On for this device.")).toBeInTheDocument();
    expect(registration.pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    const post = fetchCalls().find(([u, i]) => String(u).endsWith("/api/push/subscriptions") && i?.method === "POST")!;
    const body = JSON.parse(String(post[1]!.body));
    expect(body.endpoint).toBe("https://fcm.googleapis.com/fcm/send/dev-1");
    expect(body.keys.auth).toBe("a".repeat(22));
    expect(body.label).toMatch(/·/);
  });

  it("Given push is on, when turned off, then the server forgets the device", async () => {
    supportedBrowser();
    const user = userEvent.setup();
    openSettings();
    await user.click(await screen.findByRole("button", { name: "Turn on for this device" }));
    await user.click(await screen.findByRole("button", { name: "Turn off" }));

    expect(await screen.findByText("Off on this device.")).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchCalls().some(([u, i]) => String(u).endsWith("/api/push/subscriptions") && i?.method === "DELETE")).toBe(true),
    );
  });

  it("Given an iPhone Safari tab (not installed), then it explains to add Taskara to the Home Screen first", async () => {
    stub(window, "isSecureContext", true);
    stub(navigator, "serviceWorker", { getRegistration: async () => null, addEventListener: () => {}, removeEventListener: () => {} });
    stub(navigator, "userAgent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1");
    openSettings();
    expect(await screen.findByTestId("push-status")).toHaveTextContent(/Home Screen/);
  });
});
