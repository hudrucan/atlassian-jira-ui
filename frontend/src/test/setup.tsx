import { beforeEach, vi } from "vitest";
import { setupFetchMock } from "./fetchMock";
import { localStorageMock } from "./localStorage";
import "@testing-library/jest-dom/vitest";

// jsdom has no layout: ProseMirror calls getClientRects when it scrolls the selection into view.
if (!Range.prototype.getClientRects) {
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
}
if (!Range.prototype.getBoundingClientRect) {
  Range.prototype.getBoundingClientRect = () => new DOMRect();
}
if (!Element.prototype.getClientRects) {
  Element.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
}

// JSDOM doesn't implement scrollIntoView
Element.prototype.scrollIntoView = vi.fn();

Object.defineProperty(window, "localStorage", { value: localStorageMock, writable: true });

beforeEach(() => {
  vi.restoreAllMocks();
  localStorageMock.clear();
  window.history.replaceState(null, "", "/"); // the app mirrors its route in the URL
  setupFetchMock();
});
