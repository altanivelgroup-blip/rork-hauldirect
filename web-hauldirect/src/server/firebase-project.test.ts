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

it("accepts valid Firebase-signature fixtures for their own projects but never across projects", async () => {
  const {checkFirebaseIdToken,checkTenantSandboxToken}=await import("./firebase");
  const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
  const jwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
  const b64=(value:Uint8Array)=>btoa(String.fromCharCode(...value)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
  const enc=(value:unknown)=>b64(new TextEncoder().encode(JSON.stringify(value)));
  const sign=async (aud:string,emailVerified=false)=>{
    const h=enc({alg:"RS256",kid:"fixture-key"});
    const now=Math.floor(Date.now()/1000);
    const p=enc({aud,iss:"https://securetoken.google.com/"+aud,iat:now,exp:now+600,sub:"fixture-uid",email:"fixture@example.invalid",email_verified:emailVerified});
    const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",pair.privateKey,new TextEncoder().encode(h+"."+p));
    return h+"."+p+"."+b64(new Uint8Array(signature));
  };
  const spy=vi.fn(async()=>Response.json({keys:[{...jwk,kid:"fixture-key"}]},{"headers":{"cache-control":"max-age=0"}}));
  vi.stubGlobal("fetch",spy);
  try {
    const live=await sign("hauldirect-16e5a"), project="hauldirect-tenant-test-a1", test=await sign(project);
    expect(await checkFirebaseIdToken(live)).toMatchObject({ok:true,operator:{uid:"fixture-uid"}});
    expect(await checkTenantSandboxToken(test,project)).toMatchObject({ok:true,operator:{uid:"fixture-uid",emailVerified:false}});
    expect(await checkTenantSandboxToken(await sign(project,true),project)).toMatchObject({ok:true,operator:{uid:"fixture-uid",emailVerified:true}});
    expect(await checkFirebaseIdToken(await sign("hauldirect-16e5a",true))).toEqual({ok:true,operator:{uid:"fixture-uid",email:"fixture@example.invalid"}});
    expect(await checkFirebaseIdToken(test)).toMatchObject({ok:false,reason:"wrong_project"});
    expect(await checkTenantSandboxToken(live,project)).toMatchObject({ok:false,reason:"wrong_project"});
    const parts=live.split(".");
    parts[2]= (parts[2][0]==="A"?"B":"A")+parts[2].slice(1);
    expect(await checkFirebaseIdToken(parts.join("."))).toMatchObject({ok:false,reason:"bad_signature"});
  } finally {vi.unstubAllGlobals();}
});
