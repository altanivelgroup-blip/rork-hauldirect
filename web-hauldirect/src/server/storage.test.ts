import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { getFile, putFile, deletePrefix, putFileIfAbsent } from "./store";

const { getAccount, token } = vi.hoisted(() => ({
  getAccount: vi.fn(),
  token: vi.fn(),
}));
vi.mock("@/server/firebase", () => ({
  serviceAccount: getAccount,
  serviceAccessToken: token,
  IDENTITY_SCOPE: "identity",
}));
const root = "https://storage.googleapis.com/storage/v1/b/hauldirect-16e5a.firebasestorage.app/o";
const key = "fleet/load-1/pickup/file #1.jpg";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetAllMocks();
  getAccount.mockReturnValue({ project_id: "hauldirect-16e5a" });
  token.mockResolvedValue("mock-only-token");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("HaulDirect private Firebase Storage transport", () => {
  it("uploads exact key and type to only the HaulDirect bucket using a server OAuth token", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const bytes = new Uint8Array([12, 34, 56]).buffer;
    await putFile(key, bytes, "image/jpeg");
    expect(token).toHaveBeenCalledWith({ project_id: "hauldirect-16e5a" }, "https://www.googleapis.com/auth/devstorage.read_write");
    const [input, options] = fetchMock.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe("https://storage.googleapis.com/upload/storage/v1/b/hauldirect-16e5a.firebasestorage.app/o");
    expect(url.searchParams.get("name")).toBe(key);
    expect(url.searchParams.get("uploadType")).toBe("media");
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(bytes);
    expect(new Headers(options?.headers).get("authorization")).toBe("Bearer mock-only-token");
    expect(new Headers(options?.headers).get("content-type")).toBe("image/jpeg");
    expect(options?.redirect).toBe("error");
  });
  it("downloads bytes and MIME type via an encoded object key", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([12, 34]), { headers: { "content-type": "image/png" } }));
    const file = await getFile(key);
    expect(fetchMock.mock.calls[0]![0]).toBe(root + "/" + encodeURIComponent(key) + "?alt=media");
    expect(file?.contentType).toBe("image/png");
    expect([...new Uint8Array(file!.bytes)]).toEqual([12, 34]);
  });
  it("distinguishes missing objects from permission errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(getFile(key)).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(new Response("secret details", { status: 403 }));
    await expect(getFile(key)).rejects.toThrow("File storage request failed (403).");
  });
  it("deletes only explicit deduplicated keys, and treats already-missing objects as deleted", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(new Response(null, { status: 404 }));
    await deletePrefix([key, key, "fleet/other.jpg"]);
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [root + "/" + encodeURIComponent(key), "DELETE"],
      [root + "/" + encodeURIComponent("fleet/other.jpg"), "DELETE"],
    ]);
  });
  it("no credentials means no network traffic", async () => {
    getAccount.mockReturnValue(null);
    await expect(putFile(key, new ArrayBuffer(0), "image/png")).rejects.toThrow("File storage isn't connected yet.");
    await expect(getFile(key)).rejects.toThrow("File storage isn't connected yet.");
    await expect(deletePrefix([key])).rejects.toThrow("File storage isn't connected yet.");
    await deletePrefix([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not swallow failed writes or deletions", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 })).mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(putFile(key, new ArrayBuffer(0), "image/png")).rejects.toThrow("(429)");
    await expect(deletePrefix([key])).rejects.toThrow("(403)");
  });
});

describe("Phase 4 immutable storage", () => {
  it("uses a create-only generation precondition in HaulDirect private bucket", async () => {
    fetchMock.mockResolvedValue(new Response("{}", {status:200}));
    await putFileIfAbsent("fleet/test-load/pickup/test-photo.jpg",new ArrayBuffer(2),"image/jpeg");
    const u=new URL(String(fetchMock.mock.calls[0]![0]));
    expect(u.searchParams.get("ifGenerationMatch")).toBe("0");
    expect(u.searchParams.get("name")).toBe("fleet/test-load/pickup/test-photo.jpg");
  });
  it("rejects arbitrary key before any network", async () => {
    await expect(putFileIfAbsent("vendors/secret",new ArrayBuffer(2),"image/jpeg")).rejects.toThrow("Invalid pilot evidence key");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("never overwrites on an object collision", async () => {
    fetchMock.mockResolvedValue(new Response(null, {status:412}));
    await expect(putFileIfAbsent("fleet/test-load/pickup/test-photo.jpg",new ArrayBuffer(2),"image/jpeg")).rejects.toThrow("(412)");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
