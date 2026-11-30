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

vi.mock("recharts", () => {
  const MockContainer = ({ children }: { children: React.ReactNode }) => <div data-testid="recharts-container">{children}</div>;
  const MockChart = ({ children, data }: { children?: React.ReactNode; data?: unknown[] }) => (
    <div data-testid="recharts-chart" data-count={data?.length || 0}>{children}</div>
  );
  const Noop = () => null;
  return {
    ResponsiveContainer: MockContainer,
    PieChart: MockChart,
    Pie: Noop,
    Cell: Noop,
    BarChart: MockChart,
    Bar: Noop,
    LineChart: MockChart,
    Line: Noop,
    XAxis: Noop,
    YAxis: Noop,
    CartesianGrid: Noop,
    Tooltip: Noop,
    Legend: Noop,
  };
});

// JSDOM doesn't implement scrollIntoView
Element.prototype.scrollIntoView = vi.fn();

Object.defineProperty(window, "localStorage", { value: localStorageMock, writable: true });

beforeEach(() => {
  vi.restoreAllMocks();
  localStorageMock.clear();
  window.history.replaceState(null, "", "/"); // the app mirrors its route in the URL
  setupFetchMock();
});
