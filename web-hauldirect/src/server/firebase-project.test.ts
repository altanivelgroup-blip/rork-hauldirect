import { afterEach, expect, it, vi } from "vitest";
import { publicConfig, serviceAccount } from "./firebase";
afterEach(() => vi.unstubAllEnvs());
it("no HaulDirect credentials means demo mode", () => {
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "");
  vi.stubEnv("FIREBASE_WEB_API_KEY", "");
  expect(publicConfig()).toEqual({ mode: "demo", firebase: null });
});
it("rejects any service account for another project", () => {
  for (const project_id of ["veloz-os", "other"]) {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({ project_id, client_email: "test@example.invalid", private_key: "dummy" }));
    expect(serviceAccount()).toBeNull();
    expect(publicConfig().mode).toBe("demo");
  }
});
it("recognizes only HaulDirect's project and returns body-safe public configuration", () => {
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({ project_id: "hauldirect-16e5a", client_email: "test@example.invalid", private_key: "dummy" }));
  vi.stubEnv("FIREBASE_WEB_API_KEY", "public-test-key");
  expect(serviceAccount()?.project_id).toBe("hauldirect-16e5a");
  expect(publicConfig()).toEqual({ mode: "live", firebase: { apiKey: "public-test-key", authDomain: "hauldirect-16e5a.firebaseapp.com", projectId: "hauldirect-16e5a" } });
});
