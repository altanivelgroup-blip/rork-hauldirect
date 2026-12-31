import { describe,it,expect } from "vitest";
import { messageRoleMatches, messageIsOutgoing } from "./messages";
import type { MessageSnapshot,MessageThread } from "./messages";
const listing=(role:"owner"|"driver",driverId:string)=>({role,driverId,version:1,conversations:[]} as MessageSnapshot);
const thread=(role:"owner"|"driver",driverId:string)=>({role,driverId,version:1,messages:[]} as unknown as MessageThread);
describe("message identity and bubble direction",()=>{
  it("renders operator messages outgoing only for dispatch",()=>{
    expect(messageIsOutgoing({sender:"owner"},"owner")).toBe(true);
    expect(messageIsOutgoing({sender:"owner"},"driver")).toBe(false);
  });
  it("renders driver messages outgoing only for drivers",()=>{
    expect(messageIsOutgoing({sender:"driver"},"driver")).toBe(true);
    expect(messageIsOutgoing({sender:"driver"},"owner")).toBe(false);
  });
  it("does not allow stale cross-role or different-driver threads",()=>{
    expect(messageRoleMatches(listing("owner","owner"),thread("driver","d"))).toBe(false);
    expect(messageRoleMatches(listing("driver","d"),thread("driver","other"))).toBe(false);
    expect(messageRoleMatches(listing("driver","d"),thread("driver","d"))).toBe(true);
    expect(messageRoleMatches(undefined,thread("driver","d"))).toBe(false);
  });
});
