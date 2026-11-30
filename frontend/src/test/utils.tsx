import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Mock } from "vitest";
import App from "../App";
import { setupFetchMock } from "./fetchMock";

/**
 * Helper: select an option from a SearchableSelect component.
 * Opens the dropdown by clicking the button, then clicks the matching option.
 */
export async function selectSearchableOption(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement | typeof screen,
  ariaLabel: string,
  optionText: string,
) {
  const btn = "getByLabelText" in container
    ? container.getByLabelText(ariaLabel)
    : within(container).getByLabelText(ariaLabel);
  await user.click(btn);
  // Find the option in the listbox
  const listbox = screen.getByRole("listbox");
  const option = within(listbox).getByText(optionText);
  await user.click(option);
}

export function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

export async function openIssuePanel(issueDetail?: object) {
  if (issueDetail) setupFetchMock({ issueDetail });
  const user = userEvent.setup();
  render(<App />, { wrapper: createWrapper() });
  const issueKey = await screen.findByText("PROJ-1");
  await user.click(issueKey.closest("tr")!);
  const panel = await screen.findByRole("dialog", { name: /Issue detail/ });
  return { user, panel };
}

/** The mocked fetch: tests replace globalThis.fetch with vi.fn (see setupFetchMock). */
export function fetchMock() {
  return globalThis.fetch as unknown as Mock<typeof fetch>;
}

/** Recorded fetch calls as (url, init) pairs. */
export function fetchCalls() {
  return fetchMock().mock.calls as [string, RequestInit | undefined][];
}

/** Pick an option from a SearchableSelect given its trigger button (opens the list, clicks the option). */
export async function chooseOption(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement, optionText: string) {
  await user.click(trigger);
  await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: optionText }));
}
