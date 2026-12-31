import { beforeEach,afterEach,expect,it,vi } from "vitest";
const mock=vi.hoisted(()=>({token:vi.fn(),check:vi.fn()}));
vi.mock("@/server/firebase",()=>({serviceAccessToken:mock.token,checkTenantSandboxToken:mock.check}));
import { tenantSandboxAccount, withSandboxTx, listSandboxDocs, verifyTenantSandboxIdentity } from "./tenant-sandbox";
const project="hauldirect-tenant-test-a1";
const account={project_id:project,client_email:"sandbox@"+project+".iam.gserviceaccount.com",private_key:"-----BEGIN PRIVATE KEY-----\ndummy"};
const url="https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents";
let fetchMock=vi.fn();
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv("HD_TENANT_FOUNDATION_ENABLED","true");
  vi.stubEnv("VERCEL_ENV","preview");vi.stubEnv("VERCEL_TARGET_ENV","preview");
  vi.stubEnv("HD_TENANT_TEST_PROJECT_ID",project);
  vi.stubEnv("HD_TENANT_TEST_SERVICE_ACCOUNT",JSON.stringify(account));
  mock.token.mockResolvedValue("fake-test-token");mock.check.mockResolvedValue({ok:true});
  fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it("only accepts the explicitly named dedicated test project and account",()=>{
  expect(tenantSandboxAccount()).toEqual(account);
  for(const p of ["hauldirect-16e5a","veloz-os","other","hauldirect-tenant-test-../x"]) {
    vi.stubEnv("HD_TENANT_TEST_PROJECT_ID",p);vi.stubEnv("HD_TENANT_TEST_SERVICE_ACCOUNT",JSON.stringify({...account,project_id:p}));
    expect(tenantSandboxAccount()).toBeNull();
  }
});
it.each(["VERCEL_ENV","VERCEL_TARGET_ENV"])("blocks %s production even with valid sandbox variables",async key=>{
  vi.stubEnv(key,"production");
  expect(tenantSandboxAccount()).toBeNull();
  await expect(withSandboxTx(account,async()=>true)).rejects.toThrow();
  expect(mock.token).not.toHaveBeenCalled();expect(fetchMock).not.toHaveBeenCalled();
});
it("never falls back to existing production credentials",async()=>{
  vi.stubEnv("HD_TENANT_TEST_SERVICE_ACCOUNT","");
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT",JSON.stringify({...account,project_id:"hauldirect-16e5a"}));
  expect(tenantSandboxAccount()).toBeNull();
  await expect(listSandboxDocs(account,"hdTenantsV1",10)).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});
it("rejects mismatched project or service account email",()=>{
  vi.stubEnv("HD_TENANT_TEST_SERVICE_ACCOUNT",JSON.stringify({...account,project_id:"hauldirect-16e5a"}));expect(tenantSandboxAccount()).toBeNull();
  vi.stubEnv("HD_TENANT_TEST_SERVICE_ACCOUNT",JSON.stringify({...account,client_email:"prod@hauldirect-16e5a.iam.gserviceaccount.com"}));expect(tenantSandboxAccount()).toBeNull();
});
it("verifies the token against only the pinned sandbox project",async()=>{
  await verifyTenantSandboxIdentity("signed-test-token",account);
  expect(mock.check).toHaveBeenCalledWith("signed-test-token",project);
  await expect(verifyTenantSandboxIdentity("token",{...account,project_id:"hauldirect-16e5a"})).rejects.toThrow();
  expect(mock.check).toHaveBeenCalledTimes(1);
});
it("blocks legacy collections and invalid document paths before any read/write",async()=>{
  await expect(listSandboxDocs(account,"fleetLoads",25)).rejects.toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(Response.json({transaction:"tx"})).mockResolvedValueOnce(Response.json({}));
  await expect(withSandboxTx(account,tx=>tx.get("hdTenantsV1","../fleetLoads/x"))).rejects.toThrow();
  expect(fetchMock.mock.calls.map(([u])=>u)).toEqual([url+":beginTransaction",url+":rollback"]);
});
it("sends actual scoped query and commit only to sandbox project",async()=>{
  fetchMock.mockResolvedValueOnce(Response.json({transaction:"tx"}))
    .mockResolvedValueOnce(Response.json([{document:{name:url.replace("https://firestore.googleapis.com/v1/","")+"/hdTenantDraftLoadsV1/alpha~a",updateTime:"revision",fields:{tenantId:{stringValue:"alpha"}}}}]))
    .mockResolvedValueOnce(Response.json({}));
  await withSandboxTx(account,async tx=>{
    const rows=await tx.queryEqual("hdTenantDraftLoadsV1","tenantId","alpha",101);
    expect(rows[0].fields.tenantId).toBe("alpha");
    tx.patch("hdTenantDraftLoadsV1","alpha~a",{title:"New"},"revision");
  });
  const calls=fetchMock.mock.calls;
  expect(calls.map(([u])=>u)).toEqual([url+":beginTransaction",url+":runQuery",url+":commit"]);
  expect(JSON.parse(calls[1][1].body)).toMatchObject({transaction:"tx",structuredQuery:{where:{fieldFilter:{field:{fieldPath:"tenantId"},value:{stringValue:"alpha"}}}}});
  expect(JSON.parse(calls[2][1].body)).toMatchObject({transaction:"tx",writes:[{update:{name:"projects/"+project+"/databases/(default)/documents/hdTenantDraftLoadsV1/alpha~a"},currentDocument:{updateTime:"revision"}}]});
});
it("rejects responses with wrong project or unexpected nested document path",async()=>{
  for(const name of ["projects/hauldirect-16e5a/databases/(default)/documents/hdTenantsV1/alpha","projects/"+project+"/databases/(default)/documents/hdTenantsV1/a/b/c"]) {
    fetchMock.mockResolvedValueOnce(Response.json([{document:{name,updateTime:"r"}}]));
    await expect(listSandboxDocs(account,"hdTenantsV1",25)).rejects.toThrow();
  }
});
it("retries an aborted commit using a fresh transaction with document preconditions",async()=>{
  fetchMock.mockResolvedValueOnce(Response.json({transaction:"tx1"}))
    .mockResolvedValueOnce(Response.json({error:{status:"ABORTED"}},{status:409}))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({transaction:"tx2"}))
    .mockResolvedValueOnce(Response.json({}));
  const run=vi.fn(async tx=>{tx.create("hdTenantsV1","alpha",{tenantId:"alpha"});return "ok";});
  expect(await withSandboxTx(account,run)).toBe("ok");
  expect(run).toHaveBeenCalledTimes(2);
  const commits=fetchMock.mock.calls.filter(([u])=>u===url+":commit");
  expect(commits.map(([,i])=>JSON.parse(i.body).transaction)).toEqual(["tx1","tx2"]);
  expect(JSON.parse(commits[1][1].body).writes[0].currentDocument).toEqual({exists:false});
});
