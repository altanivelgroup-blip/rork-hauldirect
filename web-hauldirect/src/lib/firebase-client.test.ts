import { describe,it,expect,vi,beforeEach } from "vitest";
const sdk=vi.hoisted(()=>({
  apps: [] as {name:string}[],
  initializeApp: vi.fn((_config:unknown,name:string)=>({name})),
  initializeAuth: vi.fn(()=>({type:"tab-auth"})),
  getAuth: vi.fn(()=>({type:"existing-auth"})),
  session: {}, memory: {},
}));
vi.mock("firebase/app",()=>({getApps:()=>sdk.apps,initializeApp:sdk.initializeApp}));
vi.mock("firebase/auth",()=>({initializeAuth:sdk.initializeAuth,getAuth:sdk.getAuth,browserSessionPersistence:sdk.session,inMemoryPersistence:sdk.memory}));
const config={apiKey:"test",authDomain:"test.invalid",projectId:"test"};
beforeEach(()=>{vi.resetModules();vi.clearAllMocks();sdk.apps=[];});
describe("HaulDirect browser authentication",()=>{
  it("does not reuse a default Firebase app or its old local-storage user",async()=>{
    sdk.apps=[{name:"[DEFAULT]"}];
    const {getOperatorAuth}=await import("./firebase-client");
    await getOperatorAuth(config);
    expect(sdk.initializeApp).toHaveBeenCalledWith(config,"hauldirect-tab-session");
    expect(sdk.initializeAuth).toHaveBeenCalledWith({name:"hauldirect-tab-session"},{persistence:[sdk.session,sdk.memory]});
    expect(sdk.getAuth).not.toHaveBeenCalled();
  });
  it("shares only the named session instance within one page",async()=>{
    const {getOperatorAuth}=await import("./firebase-client");
    const [a,b]=await Promise.all([getOperatorAuth(config),getOperatorAuth(config)]);
    expect(a).toBe(b);
    expect(sdk.initializeAuth).toHaveBeenCalledTimes(1);
  });
});
