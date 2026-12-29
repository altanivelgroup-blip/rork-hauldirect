import { describe, expect, it, vi } from "vitest";
import {decodeDispatcherList,decodeDispatcherThread,dispatchGps,DispatchOperationGate} from "./phase5-dispatch";
const a={id:"load-a",driverId:"driver-a",driverName:"TEST Driver",reference:"HD-TEST",status:"en_route"} as const;
const env={ok:true,version:1,mode:"phase5_comms_pilot",projectId:"hauldirect-16e5a",role:"dispatch"};
const at=1_800_000_000_000;
const thread=()=>({...env,observedAt:at,assignment:a,messages:[],gps:{state:"live",lease:null,fix:{latitude:36,longitude:-115,accuracy:15,capturedAt:at-1000,receivedAt:at-1000}}});
describe("Phase 6 dispatch response guard",()=>{
  it("checks project mode role and unique assigned test IDs",()=>{
    expect(decodeDispatcherList({...env,assignments:[a]})).toEqual([a]);
    for(const raw of [{...env,projectId:"veloz-os",assignments:[a]},{...env,role:"driver",assignments:[a]},{...env,assignments:[a,a]},{...env,assignments:[{...a,driverName:"Live Driver"}]}])expect(()=>decodeDispatcherList(raw)).toThrow();
  });
  it("rejects stale assignment, untrusted GPS lease, future fix and bad sender",()=>{
    const t=thread();for(const raw of [{...t,assignment:{...a,driverId:"other"}},{...t,gps:{...t.gps,lease:"private"}},{...t,gps:{...t.gps,fix:{...t.gps.fix,receivedAt:at+1}}},{...t,messages:[{id:"x",sender:"customer",text:"x",at:new Date(at).toISOString()}]},{...t,assignment:{...a,status:"delivered"}}])expect(()=>decodeDispatcherThread(raw,a,100,200)).toThrow();
  });
  it("uses server observation and roundtrip duration, not wall clock",()=>{
    const view=decodeDispatcherThread(thread(),a,100,200);
    expect(view.expiresAt).toBe(89100);expect(dispatchGps(view,89099)?.state).toBe("live");expect(dispatchGps(view,89100)).toEqual({state:"stale",fix:null,lease:null});
  });
  it("suppresses a fix that expired during network transit",()=>{
    const t=thread();t.gps.fix.receivedAt=at-89_000;
    const view=decodeDispatcherThread(t,a,1,1002);
    expect(view.thread.gps).toEqual({state:"stale",fix:null,lease:null});expect(view.expiresAt).toBeNull();
  });
  it("reconstructs allowed thread fields without private stray properties",()=>{
    const t=thread();const view=decodeDispatcherThread({...t,secret:"PRIVATE",assignment:{...a,rateCents:9999},messages:[{id:"x",sender:"driver",text:"TEST",at:new Date(at).toISOString(),senderUid:"PRIVATE"}]},a,1,2);
    expect(JSON.stringify(view)).not.toMatch(/PRIVATE|rateCents|senderUid/);
  });
});
describe("dispatcher operation coordination",()=>{
  it("a send preempts a refresh; finishing the older poll does not clear the new send",()=>{
    const gate=new DispatchOperationGate(),poll=gate.begin("poll"),send=gate.begin("send");
    expect(poll.controller.signal.aborted).toBe(true);expect(gate.accepts(poll)).toBe(false);expect(gate.finish(poll)).toBe(false);expect(gate.accepts(send)).toBe(true);
    expect(gate.finish(send)).toBe(true);expect(gate.current).toBeNull();
  });
  it("selection/background cancellation prevents a late result",()=>{
    const gate=new DispatchOperationGate(),old=gate.begin("poll");gate.cancel();expect(old.controller.signal.aborted).toBe(true);expect(gate.accepts(old)).toBe(false);
    const next=gate.begin("poll");expect(gate.finish(old)).toBe(false);expect(gate.accepts(next)).toBe(true);gate.cancel();
  });
  it("timeouts invalidate the operation and cannot permit stale data",()=>{
    vi.useFakeTimers();try{const gate=new DispatchOperationGate(),op=gate.begin("send",1000);vi.advanceTimersByTime(1001);expect(op.controller.signal.aborted).toBe(true);expect(gate.accepts(op)).toBe(false);expect(gate.finish(op)).toBe(true);expect(gate.current).toBeNull();}finally{vi.useRealTimers();}
  });
});
