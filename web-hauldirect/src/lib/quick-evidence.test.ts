import {describe,it,expect} from "vitest";
import {canAccessQuickEvidence,completeEvidencePhase,evidenceStatus,evidenceWriteError,QUICK_EVIDENCE_KIND,quickEvidenceDescription,evidenceConfirmationError,confirmedEvidenceWriteError} from "./quick-evidence";
import type {Signoff} from "./fleet";
const empty=():Signoff=>({photos:[],signerName:"",signedAt:"",signatureKey:""});
const photo=()=>({...empty(),photos:[{id:"p",key:"private/p",by:"driver",at:"now"}]});
const signed=()=>({...photo(),signerName:"Customer",signedAt:"now",signatureKey:"private/sign"});
describe("quick evidence protection",()=>{
  it("supports immediate photo capture without customer details",()=>{
    expect(quickEvidenceDescription("auto","")).toBe("Auto evidence");
    expect(quickEvidenceDescription("freight"," ")).toBe("Freight evidence");
    expect(quickEvidenceDescription("freight"," Test pallets ")).toBe("Test pallets");
  });
  it("never treats regular vehicle evidence as standalone evidence",()=>{
    expect(canAccessQuickEvidence("other","d",{role:"owner"})).toBe(false);
    expect(canAccessQuickEvidence(QUICK_EVIDENCE_KIND,"d",{role:"driver",driver:{id:"x"}})).toBe(false);
    expect(canAccessQuickEvidence(QUICK_EVIDENCE_KIND,"d",{role:"driver",driver:{id:"d"}})).toBe(true);
    expect(canAccessQuickEvidence(QUICK_EVIDENCE_KIND,"d",{role:"owner"})).toBe(true);
  });
  it("requires photo and signature for both phases",()=>{
    expect(completeEvidencePhase(photo())).toBe(false);
    expect(evidenceWriteError({pickup:empty(),delivery:empty()},"pickup","signature")).toBeTruthy();
    expect(evidenceWriteError({pickup:photo(),delivery:empty()},"delivery","photo")).toBeTruthy();
    expect(evidenceStatus({pickup:signed(),delivery:empty()})).toBe("in_transit");
    expect(evidenceStatus({pickup:signed(),delivery:signed()})).toBe("delivered");
  });
  it("requires explicit photo review before unlocking customer signature",()=>{
    const all={pickup:photo(),delivery:empty()};
    expect(evidenceConfirmationError({pickup:empty(),delivery:empty()},"pickup")).toBeTruthy();
    expect(evidenceConfirmationError(all,"pickup")).toBeNull();
    expect(evidenceConfirmationError(all,"delivery")).toBeTruthy();
    expect(confirmedEvidenceWriteError(all,"pickup","signature","")).toBeTruthy();
    expect(confirmedEvidenceWriteError(all,"pickup","signature","now")).toBeNull();
    expect(confirmedEvidenceWriteError(all,"pickup","photo","now")).toBeTruthy();
    expect(confirmedEvidenceWriteError(all,"pickup","photo","")).toBeNull();
  });
  it("cannot modify sealed evidence",()=>{
    for(const kind of ["photo","signature"] as const)expect(evidenceWriteError({pickup:signed(),delivery:empty()},"pickup",kind)).toBeTruthy();
    expect(evidenceWriteError({pickup:signed(),delivery:photo()},"delivery","signature")).toBeNull();
  });
});
