import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import { persistQueryCache, restoreQueryCache } from "./lib/queryCache";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 2 * 60_000, // 2 min default — lists stay fresh-ish
      gcTime: 10 * 60_000, // 10 min garbage collection — keep cache around
      retry: 2,
      // Refetch on tab focus / reconnect only when stale ("always" refetched every query on every focus).
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
  },
});

// Show the last session's lists at once; only stale ones refetch (pull down / ↻ forces a refresh).
restoreQueryCache(queryClient).finally(() => {
  persistQueryCache(queryClient);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>
  );
});
