import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api,
  apiOrigin,
  clearRecords,
  forget,
  getRecords,
  mappingLabel,
  rememberDraft,
  rememberIncident,
  validateDescription,
} from "../data";

const fetchMock = vi.fn<typeof fetch>();
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
  vi.stubGlobal("fetch", fetchMock);
  clearRecords();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("session access", () => {
  it("associates one draft and token with each incident, newest activity first", () => {
    rememberIncident("alpha", "secret-a");
    rememberIncident("beta", "secret-b");
    rememberDraft("alpha", "draft-a");
    expect(getRecords().map((r) => r.id)).toEqual(["alpha", "beta"]);
    expect(Object.keys(getRecords()[0]).sort()).toEqual([
      "activity",
      "draftId",
      "id",
      "token",
    ]);
    forget("alpha");
    expect(Array.from(store.values()).join()).not.toContain("secret-a");
    clearRecords();
    expect(store.size).toBe(0);
  });
  it("restores access after module reload in the same tab", async () => {
    rememberIncident("alpha", "secret");
    rememberDraft("alpha", "draft");
    vi.resetModules();
    const restored = await import("../data");
    expect(restored.getRecords()[0]).toMatchObject({
      id: "alpha",
      token: "secret",
      draftId: "draft",
    });
  });
});

describe("legal and intake distinctions", () => {
  it("distinguishes unavailable sources, no equivalent, and mappings", () => {
    expect(mappingLabel("source_unavailable")).toBe(
      "Mapping source unavailable",
    );
    expect(mappingLabel("no_direct_equivalent")).toBe(
      "No direct IPC equivalent",
    );
    expect(mappingLabel("mapped")).toBe("IPC mapping available");
  });
  it.each(["My account", "मैंने घटनास्थल देखा", "Maine घटना dekhi"])(
    "accepts multilingual narratives",
    (text) => {
      expect(validateDescription(text)).toBeNull();
    },
  );
  it.each(["      word ", "!!!!!!!?", "A".repeat(6001)])(
    "rejects invalid intake",
    (text) => {
      expect(validateDescription(text)).not.toBeNull();
    },
  );
});

describe("HTTP contract", () => {
  it("diagnoses a health-only server before submitting sensitive text", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ paths: { "/health": { get: {} } } }),
    );
    await expect(api.analyze("Account retained.")).rejects.toThrow(
      /missing Phase 02 routes.*complaints\/generate/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(apiOrigin + "/openapi.json");
  });
  it("sends the revision and token on save and preserves conflict status", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ detail: "stale" }, { status: 409 }),
    );
    await expect(
      api.save("draft", "Edited body", 4, "private-token"),
    ).rejects.toMatchObject({ status: 409 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain("private-token");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer private-token",
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      revision: 4,
      body: "Edited body",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("accepts a PDF with an authenticated response", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("%PDF-test", {
        headers: { "Content-Type": "application/pdf" },
      }),
    );
    expect(await api.pdf("draft", "secret")).toMatchObject({
      type: "application/pdf",
      size: 9,
    });
    expect(
      new Headers(fetchMock.mock.calls[0][1]?.headers).get("Authorization"),
    ).toBe("Bearer secret");
  });
  it("rejects a successful response with JSON in place of the PDF", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ detail: "Unexpected response" }),
    );
    await expect(api.pdf("draft", "secret")).rejects.toThrow(/file type/);
  });
  it("surfaces renderer failure separately from PDF data", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ detail: "PDF renderer unavailable" }, { status: 503 }),
    );
    await expect(api.pdf("draft", "secret")).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("PDF rendering"),
    });
  });
  it("returns validation messages without echoing the input or authorization", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          detail: [
            { msg: "Too short", input: "private text", loc: ["body", "body"] },
          ],
        },
        { status: 422 },
      ),
    );
    await expect(
      api.save("draft", "private text", 1, "secret"),
    ).rejects.toMatchObject({ status: 422, message: "Too short" });
  });
});
