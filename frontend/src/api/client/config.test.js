import { resolveApiUrl } from "./config";

describe("resolveApiUrl", () => {
  const dev = { envUrl: undefined, isDev: true };

  it("nimmt EXPO_PUBLIC_API_URL, wenn gesetzt", () => {
    expect(
      resolveApiUrl({ ...dev, envUrl: "https://api.example.com/api/v1", platform: "ios", hostUri: "192.168.0.10:8081" })
    ).toBe("https://api.example.com/api/v1");
  });

  // Deckt ab: Mit Schrägstrich am Ende der Variable gehen API-Aufrufe nicht an /api/v1//me
  it("entfernt den Schrägstrich am Ende von EXPO_PUBLIC_API_URL", () => {
    expect(resolveApiUrl({ ...dev, envUrl: "https://api.example.com/api/v1/", platform: "web" })).toBe(
      "https://api.example.com/api/v1"
    );
  });

  it("nutzt auf dem Handy den Host des Metro-Servers", () => {
    expect(resolveApiUrl({ ...dev, platform: "android", hostUri: "192.168.0.10:8081" })).toBe(
      "http://192.168.0.10:6767/api/v1"
    );
  });

  it("nutzt im Web den Host der geöffneten Seite", () => {
    expect(resolveApiUrl({ ...dev, platform: "web", webHostname: "localhost" })).toBe("http://localhost:6767/api/v1");
    expect(resolveApiUrl({ ...dev, platform: "web", webHostname: "192.168.0.10" })).toBe(
      "http://192.168.0.10:6767/api/v1"
    );
  });

  it("behält IPv6-Adressen in Klammern", () => {
    expect(resolveApiUrl({ ...dev, platform: "ios", hostUri: "[::1]:8081" })).toBe("http://[::1]:6767/api/v1");
  });

  it("fällt ohne Host auf localhost zurück", () => {
    expect(resolveApiUrl({ ...dev, platform: "ios", hostUri: undefined })).toBe("http://localhost:6767/api/v1");
    expect(resolveApiUrl({ ...dev, platform: "web", webHostname: "" })).toBe("http://localhost:6767/api/v1");
  });

  it("leitet außerhalb der Entwicklung nichts ab", () => {
    expect(resolveApiUrl({ envUrl: undefined, isDev: false, platform: "web", webHostname: "lifepoints.app" })).toBe(
      "http://localhost:6767/api/v1"
    );
  });
});
