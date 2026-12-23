import { postsKeys } from "./postsOptions";

// Post-Listen, die gerade ihre nächste Seite laden: [{ queryHash, pageCount }]. Vor einem Abbruch merken, denn ein
// Neuladen danach (invalidateQueries) holt nur die schon geladenen Seiten.
export const findNextPageFetches = (queryClient) =>
  queryClient
    .getQueryCache()
    .findAll({
      queryKey: postsKeys.all,
      predicate: ({ state }) =>
        state.fetchStatus !== "idle" && state.fetchMeta?.fetchMore?.direction === "forward" && Boolean(state.data)
    })
    .map(({ queryHash, state }) => ({ queryHash, pageCount: state.data.pages.length }));

// Abgebrochenes Laden der nächsten Seite wieder aufnehmen, außer die Liste hat es inzwischen selbst nachgeholt
export const resumeNextPageFetches = (queryClient, fetches) => {
  // Je Liste zählt der letzte Eintrag
  new Map(fetches.map(({ queryHash, pageCount }) => [queryHash, pageCount])).forEach((pageCount, queryHash) => {
    const query = queryClient.getQueryCache().get(queryHash);
    if (query?.state.fetchStatus !== "idle" || query.state.data?.pages.length !== pageCount) return;
    // Nur für eine sichtbare Liste (mit Beobachter)
    query.observers.find((observer) => observer.fetchNextPage)?.fetchNextPage();
  });
};
