import { Platform } from "react-native";

import { getImageContentType, getImageError, MAX_UPLOAD_BYTES, UPLOAD_TIMEOUT_MS, uploadImage } from "./uploadImage";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

const uploadResponse = {
  mediaId: "media-1",
  upload: {
    url: "http://localhost:9000/lifepoints-media",
    fields: { key: "uploads/media-1", "Content-Type": "image/jpeg", Policy: "abc" }
  },
  maxBytes: 10 * 1024 * 1024,
  expiresAt: "2026-12-10T10:00:00.000Z"
};

describe("getImageError", () => {
  it.each([
    [{ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: 1000 }, null],
    [{ uri: "file:///a.jpg", mimeType: "image/jpeg" }, null],
    [{ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: MAX_UPLOAD_BYTES }, null],
    [{ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: MAX_UPLOAD_BYTES + 1 }, "image_too_large"],
    [{ uri: "file:///a.heic", mimeType: "image/heic", fileSize: 1000 }, "unsupported_image_type"],
    [{ uri: "blob:http://localhost/123" }, "unsupported_image_type"]
  ])("checks %o", (image, expected) => {
    expect(getImageError(image)).toBe(expected);
  });
});

describe("getImageContentType", () => {
  it.each([
    [{ uri: "file:///a.jpg", mimeType: "image/jpeg" }, "image/jpeg"],
    [{ uri: "file:///a", mimeType: "image/jpg" }, "image/jpeg"],
    [{ uri: "file:///a.PNG" }, "image/png"],
    [{ uri: "data:image/webp;base64,AAAA" }, "image/webp"],
    [{ uri: "file:///a.heic", mimeType: "image/heic" }, null],
    [{ uri: "blob:http://localhost/123" }, null]
  ])("detects the content type of %o", (image, expected) => {
    expect(getImageContentType(image)).toBe(expected);
  });
});

// Ersatz für das XMLHttpRequest von React Native: merkt sich die Anfrage und antwortet wie in respond festgelegt
let xhrRequests;
let respond;
// Angehängte Teile je Formular. sentParts hält den Stand beim Absenden fest: später Angehängtes käme nie an
let partsByForm;
class MockXMLHttpRequest {
  constructor() {
    xhrRequests.push(this);
  }
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  send(body) {
    this.body = body;
    this.sentParts = [...(partsByForm.get(body) ?? [])];
    Promise.resolve().then(() => respond(this));
  }
}
const answerWith = (status) => (xhr) => {
  xhr.status = status;
  xhr.onload();
};

describe("uploadImage", () => {
  const originalFetch = global.fetch;
  const originalXMLHttpRequest = global.XMLHttpRequest;
  const originalOS = Platform.OS;

  beforeEach(() => {
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue(uploadResponse);
    // Wie expo/fetch (globales fetch seit Expo SDK 58): React-Native-Dateiteile ({ uri, name, type }) gehen damit nicht
    global.fetch = jest.fn().mockRejectedValue(new Error("Unsupported FormDataPart implementation"));
    xhrRequests = [];
    respond = answerWith(204);
    global.XMLHttpRequest = MockXMLHttpRequest;
    partsByForm = new Map();
    jest.spyOn(global.FormData.prototype, "append").mockImplementation(function (...args) {
      partsByForm.set(this, [...(partsByForm.get(this) ?? []), args]);
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    global.XMLHttpRequest = originalXMLHttpRequest;
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  // Deckt ab: signierter Upload wie vom Backend verlangt (alle Felder, zuletzt die Datei), Ergebnis ist die mediaId.
  // Auf dem Gerät per XMLHttpRequest: das globale fetch (expo/fetch) kann keine Datei per uri senden.
  it("requests a signed upload and posts all fields and then the file to the storage", async () => {
    Platform.OS = "ios";

    const mediaId = await uploadImage({ uri: "file:///photo.jpg", mimeType: "image/jpeg", fileSize: 1000 }, "post");

    expect(mediaId).toBe("media-1");
    expect(mockApiRequest).toHaveBeenCalledWith("/media/uploads", {
      method: "POST",
      body: JSON.stringify({ purpose: "post", contentType: "image/jpeg" })
    });
    expect(xhrRequests).toHaveLength(1);
    // Genau das gesendete Formular, mit unveränderten Werten (sonst passt die Signatur nicht)
    expect(xhrRequests[0].sentParts).toEqual([
      ["key", "uploads/media-1"],
      ["Content-Type", "image/jpeg"],
      ["Policy", "abc"],
      ["file", { uri: "file:///photo.jpg", name: "upload.jpeg", type: "image/jpeg" }]
    ]);
    expect(xhrRequests[0]).toMatchObject({
      method: "POST",
      url: uploadResponse.upload.url,
      // Eigenes Limit, sonst hängt ein Upload bei stockendem Netz ohne Ende
      timeout: UPLOAD_TIMEOUT_MS
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  // Web: Speicher ohne CORS-Header → no-cors, die Antwort ist unlesbar (opaque, status 0); geprüft wird beim POST /posts
  it("sends the file as a blob on the web without reading the cross-origin response", async () => {
    Platform.OS = "web";
    const blob = { size: 1000 };
    let sentParts;
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ blob: () => Promise.resolve(blob) })
      .mockImplementationOnce((_url, { body }) => {
        sentParts = [...(partsByForm.get(body) ?? [])];
        return Promise.resolve({ ok: false, status: 0, type: "opaque" });
      });

    const mediaId = await uploadImage({ uri: "blob:http://localhost:8081/1", mimeType: "image/png" }, "post");

    expect(mediaId).toBe("media-1");
    expect(global.fetch).toHaveBeenNthCalledWith(1, "blob:http://localhost:8081/1");
    expect(global.fetch).toHaveBeenNthCalledWith(2, uploadResponse.upload.url, {
      method: "POST",
      body: expect.any(FormData),
      mode: "no-cors"
    });
    // Genau das gesendete Formular: alle Felder, zuletzt die Datei
    expect(sentParts).toEqual([
      ["key", "uploads/media-1"],
      ["Content-Type", "image/jpeg"],
      ["Policy", "abc"],
      ["file", blob, "upload.png"]
    ]);
  });

  it("rejects unsupported formats before asking the server", async () => {
    await expect(uploadImage({ uri: "file:///a.heic", mimeType: "image/heic" }, "post")).rejects.toMatchObject({
      code: "unsupported_image_type"
    });
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  // Kein Upload-Eintrag im Backend für ein Bild, das ohnehin abgelehnt würde
  it("rejects images above 10 MB before asking the server", async () => {
    await expect(
      uploadImage({ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: MAX_UPLOAD_BYTES + 1 }, "post")
    ).rejects.toMatchObject({ code: "image_too_large" });
    expect(mockApiRequest).not.toHaveBeenCalled();
    expect(xhrRequests).toHaveLength(0);
  });

  it("uploads an image of exactly 10 MB", async () => {
    Platform.OS = "ios";

    await expect(
      uploadImage({ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: 10 * 1024 * 1024 }, "post")
    ).resolves.toBe("media-1");
    expect(mockApiRequest).toHaveBeenCalledTimes(1);
  });

  // Zweite Sicherung: meldet das Backend ein kleineres Limit, gilt dieses
  it("rejects images above a lower limit reported by the server", async () => {
    mockApiRequest.mockResolvedValue({ ...uploadResponse, maxBytes: 5 * 1024 * 1024 });

    await expect(
      uploadImage({ uri: "file:///a.jpg", mimeType: "image/jpeg", fileSize: 6 * 1024 * 1024 }, "post")
    ).rejects.toMatchObject({ code: "image_too_large" });
    expect(xhrRequests).toHaveLength(0);
  });

  it.each([
    ["the storage rejects the upload", answerWith(403)],
    ["the network fails", (xhr) => xhr.onerror()],
    ["the request times out", (xhr) => xhr.ontimeout()],
    ["the request is aborted", (xhr) => xhr.onabort()]
  ])("reports upload_failed when %s", async (_name, result) => {
    Platform.OS = "ios";
    respond = result;

    await expect(uploadImage({ uri: "file:///a.jpg", mimeType: "image/jpeg" }, "post")).rejects.toMatchObject({
      code: "upload_failed"
    });
  });
});
