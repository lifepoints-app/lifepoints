// Vor einem optimistischen Update: laufende Abfragen abbrechen, deren (ältere) Antwort es sonst überschreiben würde.
// Abfragen ohne Daten laufen weiter, sonst blieben sie im Ladezustand hängen.
// Rückgabe: queryHashes der abgebrochenen Abfragen, damit der Aufrufer sie danach neu laden kann.
export const cancelFetches = async (queryClient, queryKey) => {
  const filters = {
    queryKey,
    predicate: (query) => query.state.data !== undefined && query.state.fetchStatus !== "idle"
  };
  const hashes = queryClient
    .getQueryCache()
    .findAll(filters)
    .map((query) => query.queryHash);
  await queryClient.cancelQueries(filters);
  return hashes;
};
