import { describe, it, expect, vi } from "vitest";
import { builderAction, builderSnapshot } from "./builder-preview";
import { authorizeFleet } from "@/server/fleet";

const freight={action:"createLoad",shipmentKind:"freight",commodity:"Test cargo",freightCategory:"general",freightWeightLbs:"1250",
  originStreet:"1 Test St",originCity:"Las Vegas",originState:"NV",destStreet:"2 Test St",destCity:"Phoenix",destState:"AZ",
  pickupDate:"2026-12-28",deliveryDate:"2026-12-29",rateCents:80000,loadedMiles:300,deadheadMiles:20,truckId:"preview-truck-1",driverId:"owner",equipment:"hotshot"};
describe("isolated builder preview",()=>{
  it("creates a test load purely in memory and never touches the input snapshot",()=>{
    const initial=builderSnapshot();
    const next=builderAction(initial,freight);
    expect(initial.loads).toHaveLength(0);
    expect(next.loads[0]).toMatchObject({reference:"TEST-0001",shipmentKind:"freight",freightWeightLbs:1250,vin:"",rateCents:80000,status:"booked"});
    expect(next.units[0].onLoad).toBe(true);
    expect(next.sending).toEqual({email:false,sms:false});
    expect(builderSnapshot().loads).toHaveLength(0);
  });
  it("does not create incomplete loads or allow live billing or photo actions",()=>{
    const data=builderSnapshot();
    expect(()=>builderAction(data,{...freight,freightWeightLbs:"0"})).toThrow();
    expect(()=>builderAction(data,{action:"sendInvoice"})).toThrow();
    expect(()=>builderAction(data,{action:"addEvidencePhoto"})).toThrow();
  });
  it("does not advance past required evidence",()=>{
    const created=builderAction(builderSnapshot(),freight);
    const id=created.loads[0].id;
    const enroute=builderAction(created,{action:"advance",id,from:"booked"});
    expect(enroute.loads[0].status).toBe("en_route");
    expect(()=>builderAction(enroute,{action:"advance",id,from:"en_route"})).toThrow();
  });
  it("never grants an unauthenticated request access to the actual fleet API",async()=>{
    vi.stubEnv("VERCEL_ENV","preview");
    try { const result=await authorizeFleet(new Request("https://invalid.example/api/fleet"));
      expect(result.ok).toBe(false);
      if(!result.ok) expect(result.response.status).toBe(401);
    } finally {vi.unstubAllEnvs();}
  });
});
