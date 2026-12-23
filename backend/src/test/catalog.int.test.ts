import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createDatabase, type Database } from "../db/client.js";
import { tasks } from "../db/schema.js";
import Tasks from "../modules/tasks/index.js";

let database: Database;
beforeAll(() => {
  database = createDatabase(process.env.DATABASE_URL!, 1);
});
afterAll(async () => database?.pool.end());

const SLUGS = ["import-bleibt", "import-kommt-zurueck"] as const;
const entry = (slug: string, title: string) => ({
  slug,
  title,
  description: "Test",
  categories: ["test"],
  points: { easy: 10, middle: 20, hard: 30 }
});
const catalog = (...entries: ReturnType<typeof entry>[]) => Tasks.CatalogSchema.parse(entries);

// Ein Import archiviert alle Tasks, die nicht in der Datei stehen, also auch den Katalog der anderen Tests.
// Deshalb läuft der Test in einer Transaktion, die am Ende verworfen wird.
it("nimmt einen archivierten Task wieder in den Katalog auf, wenn er zurück in der Datei steht", async () => {
  const rollback = new Error("verwerfen");
  const run = database.db.transaction(async (tx) => {
    const rows = async () =>
      Object.fromEntries(
        (await tx.select().from(tasks).where(inArray(tasks.slug, SLUGS))).map((row) => [
          row.slug,
          { id: row.id, title: row.title, archived: row.archivedAt !== null }
        ])
      );
    const [stays, returns] = SLUGS;

    await Tasks.importCatalog(tx, catalog(entry(stays, "Bleibt"), entry(returns, "Alt")));
    const before = await rows();
    await Tasks.importCatalog(tx, catalog(entry(stays, "Bleibt")));
    expect(await rows()).toEqual({ ...before, [returns]: { ...before[returns], archived: true } });

    await Tasks.importCatalog(tx, catalog(entry(stays, "Bleibt"), entry(returns, "Neu")));
    // Gleiche ID: Alte Durchläufe verweisen weiter auf diesen Task
    expect(await rows()).toEqual({
      [stays]: { id: before[stays]!.id, title: "Bleibt", archived: false },
      [returns]: { id: before[returns]!.id, title: "Neu", archived: false }
    });
    throw rollback;
  });
  await run.catch((error: unknown) => {
    if (error !== rollback) throw error;
  });
});
