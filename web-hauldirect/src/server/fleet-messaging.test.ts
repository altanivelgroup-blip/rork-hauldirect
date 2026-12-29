import { describe,it,expect,vi,beforeEach } from "vitest";
import { readConversation,sendFleetMessage } from "./fleet-messaging";
import { fsGet,fsListLatestThreadMessages,withTx } from "./store";
import type { FsDoc,Tx } from "./store";
import type { FleetUser } from "./fleet";
import type { DriverProfile } from "@/lib/haul";
import type { serviceAccount } from "./firebase";
vi.mock("./store",async original=>({...await original<typeof import("./store")>(),fsGet:vi.fn(),fsListLatestThreadMessages:vi.fn(),withTx:vi.fn()}));
const account={} as NonNullable<ReturnType<typeof serviceAccount>>;
const owner:FleetUser={role:"owner",email:"owner@example.invalid"};
const driver=(id:string,active=true):FleetUser=>({role:"driver",email:id+"@example.invalid",driver:{id,name:"Test driver",active} as DriverProfile});
const load=(id="driver-a"):FsDoc=>({id:"load-a",fields:{driverId:id},updateTime:"fixture"});
const payload={loadId:"load-a",driverId:"driver-a",messageId:"12345678-1234-1234-1234-123456789012",text:"Test message",sender:"spoofed"};
const get=vi.fn(),create=vi.fn();
beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(fsGet).mockResolvedValue(load());
  vi.mocked(fsListLatestThreadMessages).mockResolvedValue([]);
  get.mockImplementation(async(collection:string)=>collection==="fleetLoads"?load():null);
  vi.mocked(withTx).mockImplementation(async(_account,run)=>run({get,create,patch:vi.fn(),queryEqual:vi.fn()} as Tx));
});
describe("HaulDirect assignment-scoped messaging",()=>{
  it("allows owner and assigned driver only, with server-derived immutable sender",async()=>{
    await expect(readConversation(account,driver("driver-a"),"load-a")).resolves.toMatchObject({channel:"dispatch",driverId:"driver-a"});
    await sendFleetMessage(account,owner,payload);
    expect(create).toHaveBeenCalledWith(expect.stringMatching(/^fleetMessageThreads\/[a-f0-9]{64}\/messages$/),payload.messageId,expect.objectContaining({text:payload.text,sender:"owner",senderName:"Dispatch"}));
  });
  it("does not query messages for an unassigned or disabled driver",async()=>{
    await expect(readConversation(account,driver("driver-b"),"load-a")).rejects.toThrow("not assigned");
    await expect(readConversation(account,driver("driver-a",false),"load-a")).rejects.toThrow("not assigned");
    expect(fsListLatestThreadMessages).not.toHaveBeenCalled();
  });
  it("denies old driver and stale assignments from sending",async()=>{
    await expect(sendFleetMessage(account,driver("driver-b"),payload)).rejects.toThrow("not assigned");
    get.mockResolvedValueOnce(load("driver-b"));
    await expect(sendFleetMessage(account,owner,payload)).rejects.toThrow("Assignment changed");
    expect(create).not.toHaveBeenCalled();
  });
  it("reassignment uses different thread identity and rejects reassignment race",async()=>{
    await readConversation(account,owner,"load-a");
    const first=vi.mocked(fsListLatestThreadMessages).mock.calls[0][1];
    vi.mocked(fsGet).mockResolvedValue(load("driver-b"));
    await readConversation(account,owner,"load-a");
    expect(vi.mocked(fsListLatestThreadMessages).mock.calls[1][1]).not.toBe(first);
    vi.mocked(fsGet).mockResolvedValueOnce(load()).mockResolvedValueOnce(load("driver-b"));
    await expect(readConversation(account,owner,"load-a")).rejects.toThrow("Assignment changed");
  });
  it("owner-only private notes cannot be read by a driver; validates messages and ignores spoofing",async()=>{
    vi.mocked(fsGet).mockResolvedValue(load("owner"));
    await expect(readConversation(account,driver("driver-a"),"load-a")).rejects.toThrow();
    await expect(readConversation(account,owner,"load-a")).resolves.toMatchObject({channel:"notes"});
    await expect(sendFleetMessage(account,owner,{...payload,text:" "})).rejects.toThrow();
    await expect(sendFleetMessage(account,owner,{...payload,text:"a".repeat(1001)})).rejects.toThrow();
    await expect(sendFleetMessage(account,owner,{...payload,loadId:"bad/path"})).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
  it("retries one message idempotently without a duplicate write",async()=>{
    get.mockImplementation(async(collection:string)=>collection==="fleetLoads"?load():{id:payload.messageId,updateTime:"",fields:{text:payload.text,senderKey:owner.email}});
    await sendFleetMessage(account,owner,payload);
    expect(create).not.toHaveBeenCalled();
  });
});
