import { describe, expect, it, vi } from "vitest";

import { createModerator } from "./moderate.js";

const image = { data: Buffer.from("bilddaten"), mime: "image/webp" };

const respondWith = (status: number, body: unknown) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

describe("createModerator", () => {
  it("schickt das Bild an die API und meldet ein auffälliges mit den zutreffenden Kategorien", async () => {
    const fetchFn = respondWith(200, {
      results: [{ flagged: true, categories: { sexual: true, violence: false } }]
    });
    await expect(createModerator("test-key", fetchFn)({ image })).resolves.toEqual({
      flagged: true,
      categories: ["sexual"]
    });
    expect(fetchFn).toHaveBeenCalledOnce();
    expect(JSON.parse(fetchFn.mock.calls[0]![1]!.body as string).input).toEqual([
      { type: "image_url", image_url: { url: `data:image/webp;base64,${image.data.toString("base64")}` } }
    ]);
  });

  it("lässt ein unauffälliges Bild durch", async () => {
    const fetchFn = respondWith(200, { results: [{ flagged: false, categories: { sexual: false } }] });
    await expect(createModerator("test-key", fetchFn)({ image })).resolves.toEqual({ flagged: false, categories: [] });
  });

  // Ein Ausfall darf nie als „unauffällig“ gelten: Der Fehler lässt den Job wiederholen
  it.each([429, 500])("wirft bei Status %i, statt das Bild durchzulassen", async (status) => {
    const moderate = createModerator("test-key", respondWith(status, { error: { message: "Ausfall" } }));
    await expect(moderate({ image })).rejects.toThrow(`Moderation fehlgeschlagen: ${status}`);
  });

  it("wirft, wenn die API nicht erreichbar ist", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(createModerator("test-key", fetchFn)({ image })).rejects.toThrow("fetch failed");
  });
});
