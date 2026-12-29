import { onlineManager, QueryClient } from "@tanstack/react-query";
import { retryLiveApi } from "./client.ts";

/** Runs before the queries refetch, so they reach the live API instead of its cool-down. */
onlineManager.subscribe((online) => {
  if (online) retryLiveApi();
});

/** By default TanStack Query pauses work while offline, so the snapshot and local-save fallbacks would never run. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      mutations: { networkMode: "always" },
      queries: {
        networkMode: "always",
        refetchOnReconnect: "always",
        retry: 0,
        refetchOnWindowFocus: false,
      },
    },
  });
}
