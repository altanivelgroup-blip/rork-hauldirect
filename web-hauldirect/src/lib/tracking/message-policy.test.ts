import { describe, expect, it } from "vitest";
import { canAccessConversation, sameMessageAssignment, validMessageSend } from "./message-policy";
describe("HaulDirect transport conversation policy",()=>{
  it("isolates the current assigned driver and preserves owner view",()=>{
    expect(canAccessConversation("fleet","en_route","","d1","driver","d1")).toBe(true);
    expect(canAccessConversation("fleet","en_route","","d1","driver","d2")).toBe(false);
    expect(canAccessConversation("fleet","en_route","","d1","owner","owner")).toBe(true);
    expect(canAccessConversation("fleet","en_route","","owner","owner","owner")).toBe(false);
    expect(canAccessConversation("request","confirmed","pending","d1","driver","d1")).toBe(false);
    expect(canAccessConversation("request","confirmed","confirmed","d1","driver","d1")).toBe(true);
    expect(canAccessConversation("fleet","delivered","","d1","driver","d1")).toBe(true);
  });
  it("locks stale assignments and validates input",()=>{
    expect(sameMessageAssignment("d1","d1")).toBe(true);
    expect(sameMessageAssignment("d2","d1")).toBe(false);
    expect(sameMessageAssignment(undefined,"d1")).toBe(false);
    const nonce="12345678-1234-4abc-8abc-123456789abc";
    expect(validMessageSend("At pickup",nonce)).toBe(true);
    expect(validMessageSend(" ",nonce)).toBe(false);
    expect(validMessageSend("x".repeat(2001),nonce)).toBe(false);
    expect(validMessageSend("Hi","invalid")).toBe(false);
  });
});
