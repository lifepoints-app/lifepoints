import useStore from "@/store/useStore";

import { apiRequest } from "./api";
import { authHeaders } from "./authClient";
import { clearLocalSession } from "./session";

jest.mock("./session", () => ({ clearLocalSession: jest.fn() }));

const respond = (status, body) =>
  Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(body ? JSON.stringify(body) : "") });

describe("apiRequest", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    useStore.setState({ isAuthenticated: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  it("clears the local session on 401", async () => {
    global.fetch = jest.fn(() => respond(401, { error: "unauthorized" }));
    await expect(apiRequest("/me")).rejects.toMatchObject({ status: 401, code: "unauthorized" });
    expect(clearLocalSession).toHaveBeenCalledTimes(1);
  });

  it("does not clear again when already logged out", async () => {
    useStore.setState({ isAuthenticated: false });
    global.fetch = jest.fn(() => respond(401, { error: "unauthorized" }));
    await expect(apiRequest("/me")).rejects.toMatchObject({ status: 401 });
    expect(clearLocalSession).not.toHaveBeenCalled();
  });

  // Deckt ab: Nur 401 heißt „Session ungültig“. Ein Verbot (403), ein Limit oder ein Serverfehler meldet nicht ab.
  it.each([
    [400, "validation_failed"],
    [403, "email_not_verified"],
    [404, "not_found"],
    [409, "task_already_active"],
    [422, "task_archived"],
    [429, "daily_limit_reached"],
    [500, "internal_error"],
    [503, undefined]
  ])("keeps the session on %s", async (status, code) => {
    global.fetch = jest.fn(() => respond(status, code && { error: code }));
    await expect(apiRequest("/runs")).rejects.toMatchObject({ status, code });
    expect(clearLocalSession).not.toHaveBeenCalled();
  });

  it("keeps the session when the backend cannot be reached", async () => {
    global.fetch = jest.fn(() => Promise.reject(new TypeError("Network request failed")));
    await expect(apiRequest("/runs")).rejects.toThrow("Network request failed");
    expect(clearLocalSession).not.toHaveBeenCalled();
  });
});

describe("apiRequest Auth-Header", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  it("sends the awaited session cookie, not a promise", async () => {
    authHeaders.mockResolvedValueOnce({ Cookie: "lifepoints.session_token=abc" });
    global.fetch = jest.fn(() => respond(200, { ok: true }));
    await apiRequest("/me");
    expect(global.fetch.mock.calls[0][1].headers.Cookie).toBe("lifepoints.session_token=abc");
  });

  // Fastify antwortet auf eine leere Anfrage mit JSON-Content-Type mit 400
  it("sends the JSON content type only together with a body", async () => {
    global.fetch = jest.fn(() => respond(204));
    await apiRequest("/posts/p1", { method: "DELETE" });
    expect(global.fetch.mock.calls[0][1].headers).not.toHaveProperty("Content-Type");

    await apiRequest("/posts", { method: "POST", body: "{}" });
    expect(global.fetch.mock.calls[1][1].headers["Content-Type"]).toBe("application/json");
  });
});
