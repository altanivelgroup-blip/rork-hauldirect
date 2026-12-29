import { describe,it,expect } from "vitest";
import { laneMatches, navigationUrl, quoteRPM, rankQuotes, stopAddress } from "./road-tools";
import type { FleetLoad } from "./fleet";
const load={originStreet:"100 Test St",originCity:"Las Vegas",originState:"NV",originZip:"89101",destStreet:"200 Test Ave",destCity:"Phoenix",destState:"AZ",destZip:"85001"} as FleetLoad;
describe("road tools",()=>{
  it("launches only known maps with encoded selected stop addresses",()=>{
    expect(stopAddress(load,"delivery")).toBe("200 Test Ave, Phoenix, AZ, 85001");
    const address="123 Test & Main #5, NV";
    for(const provider of ["google","apple","waze"] as const){const url=navigationUrl(provider,address)!;expect(new URL(url).protocol).toBe("https:");expect(url).toContain(encodeURIComponent(address));}
    expect(navigationUrl("google","")).toBeNull();
  });
  it("searches both corridor ends independently without treating recorded loads as marketplace listings",()=>{
    expect(laneMatches(load,"Las Vegas, NV","phoenix")).toBe(true);
    expect(laneMatches(load,"NV","AZ")).toBe(true);
    expect(laneMatches(load,"AZ","NV")).toBe(false);
  });
  it("compares manual quotes using loaded and empty miles, prioritizes corridor, rejects invalid inputs",()=>{
    const q={id:"match",pickup:"Phoenix, AZ",delivery:"Las Vegas, NV",pay:900,loaded:300,empty:60};
    expect(quoteRPM(q)).toBe(2.5);
    expect(quoteRPM({...q,loaded:0})).toBeNull();
    expect(quoteRPM({...q,empty:-1})).toBeNull();
    expect(rankQuotes([{...q,id:"other",pickup:"Tucson",pay:2000},q],"Phoenix","Las Vegas")[0].id).toBe("match");
  });
});
