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

it("legacy and tenant-sandbox token verification reject each other's project before key lookup", async () => {
  const {checkFirebaseIdToken,checkTenantSandboxToken}=await import("./firebase");
  const project="hauldirect-tenant-test-a1";
  const jwt=(aud:string)=>[btoa(JSON.stringify({alg:"RS256",kid:"test"})),btoa(JSON.stringify({aud,iss:"https://securetoken.google.com/"+aud,exp:Date.now()/1000+60,iat:Date.now()/1000,sub:"test",email:"test@example.invalid"})),"signature"].join(".");
  const fetchSpy=vi.fn();vi.stubGlobal("fetch",fetchSpy);
  try {
    expect(await checkFirebaseIdToken(jwt(project))).toMatchObject({ok:false,reason:"wrong_project"});
    expect(await checkTenantSandboxToken(jwt("hauldirect-16e5a"),project)).toMatchObject({ok:false,reason:"wrong_project"});
    expect(await checkTenantSandboxToken(jwt("hauldirect-16e5a"),"hauldirect-16e5a")).toMatchObject({ok:false,reason:"wrong_project"});
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {vi.unstubAllGlobals();}
});
