import { createHash } from "node:crypto";
import { emptySignoff } from "@/lib/fleet";
import type { Phase, Signoff } from "@/lib/fleet";
import { QUICK_EVIDENCE_COLLECTION as COLLECTION, QUICK_EVIDENCE_KIND, canAccessQuickEvidence, evidenceStatus, evidenceConfirmationError, confirmedEvidenceWriteError, quickEvidenceDescription } from "@/lib/quick-evidence";
import type { QuickEvidenceRecord, QuickEvidenceSnapshot } from "@/lib/quick-evidence";
import { DispatchError } from "@/server/dispatch";
import type { FleetUser } from "@/server/fleet";
import type { serviceAccount } from "@/server/firebase";
import { fsGet, fsQueryEqual, str, withTx, putFile } from "@/server/store";
import type { FsDoc } from "@/server/store";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;
const missing = () => new DispatchError("Evidence record not found.", "not_found", 404);
const invalid = (message: string) => new DispatchError(message, "invalid", 422);
const field = (body: Record<string, unknown>, key: string, max: number) => typeof body[key] === "string" ? body[key].trim().slice(0, max) : "";
const validId = (id: string) => /^qe_[a-f0-9]{32}$/.test(id);
function access(doc: FsDoc | null, user: FleetUser): FsDoc {
  if (!doc || !canAccessQuickEvidence(str(doc,"recordKind"),str(doc,"driverId"),user)) throw missing();
  return doc;
}
// Fail closed on malformed evidence: never silently replace an existing signed record.
function allSignoffs(doc: FsDoc): Record<Phase, Signoff> {
  try {
    const all = JSON.parse(str(doc,"signoffsJson"));
    for (const phase of ["pickup","delivery"] as const) {
      const s = all[phase];
      if (!s || !Array.isArray(s.photos) || s.photos.length>12 || s.photos.some((p: unknown) => !p || typeof p !== "object" || !["id","key","by","at"].every(k=>typeof (p as Record<string,unknown>)[k]==="string")) ||
          typeof s.signerName !== "string" || typeof s.signedAt !== "string" || typeof s.signatureKey !== "string" ||
          ([s.signerName,s.signedAt,s.signatureKey].some(Boolean) && ![s.signerName,s.signedAt,s.signatureKey].every(Boolean))) throw Error();
    }
    return all;
  } catch { throw new DispatchError("Evidence record needs review. No changes were saved.","evidence_held",409); }
}
function record(doc: FsDoc): QuickEvidenceRecord {
  const all = allSignoffs(doc);
  return {id:doc.id,reference:str(doc,"reference"),cargoKind:str(doc,"cargoKind")==="freight"?"freight":"auto",
    description:str(doc,"description"),customer:str(doc,"customer"),vin:str(doc,"vin"),pickupLocation:str(doc,"pickupLocation"),
    deliveryLocation:str(doc,"deliveryLocation"),driverId:str(doc,"driverId"),createdAt:str(doc,"createdAt"),
    status:evidenceStatus(all),pickup:all.pickup,delivery:all.delivery,pickupConfirmedAt:str(doc,"pickupConfirmedAt"),deliveryConfirmedAt:str(doc,"deliveryConfirmedAt")};
}
export async function quickEvidenceSnapshot(account: Account,user: FleetUser): Promise<QuickEvidenceSnapshot> {
  const docs = user.role==="owner" ? await fsQueryEqual(account,COLLECTION,"recordKind",QUICK_EVIDENCE_KIND,200)
    : await fsQueryEqual(account,COLLECTION,"driverId",user.driver.id,200);
  return {records:docs.filter(d=>canAccessQuickEvidence(str(d,"recordKind"),str(d,"driverId"),user)).map(record)
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt))};
}
export async function createQuickEvidence(account: Account,user: FleetUser,body: Record<string,unknown>): Promise<QuickEvidenceRecord> {
  const cargoKind = body.cargoKind;
  if(cargoKind!=="auto" && cargoKind!=="freight") throw invalid("Choose Auto or Freight.");
  const description=quickEvidenceDescription(cargoKind,field(body,"description",200));
  const vin=cargoKind==="auto"?field(body,"vin",17).toUpperCase():"";
  if(vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) throw invalid("Enter a valid VIN or leave it blank.");
  const nonce=field(body,"clientRequestId",80);
  if(!/^[a-zA-Z0-9_-]{16,80}$/.test(nonce)) throw invalid("Missing evidence request identifier.");
  const driverId=user.role==="driver"?user.driver.id:"owner";
  const id="qe_"+createHash("sha256").update(JSON.stringify([user.email,driverId,nonce])).digest("hex").slice(0,32);
  const fields={recordKind:QUICK_EVIDENCE_KIND,reference:"QE-"+id.slice(-10).toUpperCase(),cargoKind,description,
    customer:field(body,"customer",120),vin,pickupLocation:field(body,"pickupLocation",200),deliveryLocation:field(body,"deliveryLocation",200),
    driverId,createdBy:user.email,createdAt:new Date().toISOString(),signoffsJson:JSON.stringify({pickup:emptySignoff(),delivery:emptySignoff()})};
  await withTx(account,async tx=>{
    const existing=await tx.get(COLLECTION,id);
    if(existing){access(existing,user);return;}
    tx.create(COLLECTION,id,fields);
  });
  return record(access(await fsGet(account,COLLECTION,id),user));
}
export async function confirmQuickEvidence(account:Account,user:FleetUser,body:Record<string,unknown>):Promise<QuickEvidenceRecord>{
  const id=field(body,"id",100),phase=body.phase;
  if(!validId(id))throw missing();
  if(phase!=="pickup"&&phase!=="delivery")throw invalid("Choose an evidence phase.");
  await withTx(account,async tx=>{
    const doc=access(await tx.get(COLLECTION,id),user),all=allSignoffs(doc);
    if(str(doc,phase+"ConfirmedAt"))return;
    const error=evidenceConfirmationError(all,phase);
    if(error)throw new DispatchError(error,"evidence_locked",409);
    tx.patch(COLLECTION,id,{[phase+"ConfirmedAt"]:new Date().toISOString(),[phase+"ConfirmedBy"]:user.email},doc.updateTime);
  });
  return record(access(await fsGet(account,COLLECTION,id),user));
}
export async function saveQuickEvidenceFile(account:Account,user:FleetUser,input:{id:string;phase:Phase;kind:"photo"|"signature";signerName:string;file:File}):Promise<QuickEvidenceRecord>{
  const {id,phase,kind,file}=input;
  if(!validId(id)) throw missing();
  if(file.size<=0 || file.size>4_500_000) throw invalid("Choose an image smaller than 4.5 MB.");
  if(file.type!==(kind==="photo"?"image/jpeg":"image/png")) throw invalid("Unsupported image type.");
  const name=input.signerName.trim().slice(0,80);
  if(kind==="signature" && name.length<2) throw invalid("Enter the signer's name.");
  const bytes=await file.arrayBuffer(), head=new Uint8Array(bytes,0,Math.min(bytes.byteLength,8));
  if(kind==="photo" ? !(head[0]===255&&head[1]===216&&head[2]===255) : ![137,80,78,71,13,10,26,10].every((b,i)=>head[i]===b)) throw invalid("Invalid image data.");
  const guard=(doc:FsDoc)=>{const all=allSignoffs(doc);const error=confirmedEvidenceWriteError(all,phase,kind,str(doc,phase+"ConfirmedAt"));if(error)throw new DispatchError(error,"evidence_locked",409);return all;};
  guard(access(await fsGet(account,COLLECTION,id),user));
  const fileId=crypto.randomUUID(),key="quickEvidence/"+id+"/"+phase+"/"+fileId+(kind==="photo"?".jpg":".png");
  await putFile(key,bytes,file.type);
  // Do not delete uploaded evidence on ambiguous commit results. Unreferenced
  // objects remain inaccessible through the authorized file endpoint.
  await withTx(account,async tx=>{
    const doc=access(await tx.get(COLLECTION,id),user), all=guard(doc),at=new Date().toISOString();
    all[phase]=kind==="signature"?{...all[phase],signerName:name,signedAt:at,signatureKey:key}
      :{...all[phase],photos:[...all[phase].photos,{id:fileId,key,by:user.email,at}]};
    tx.patch(COLLECTION,id,{signoffsJson:JSON.stringify(all)},doc.updateTime);
  });
  return record(access(await fsGet(account,COLLECTION,id),user));
}
export async function quickEvidenceFileKey(account:Account,user:FleetUser,id:string,key:string):Promise<string|null>{
  if(!validId(id)) return null;
  const doc=await fsGet(account,COLLECTION,id);
  if(!doc||!canAccessQuickEvidence(str(doc,"recordKind"),str(doc,"driverId"),user))return null;
  const all=allSignoffs(doc);
  return key.startsWith("quickEvidence/"+id+"/") && [all.pickup,all.delivery].some(s=>s.signatureKey===key||s.photos.some(p=>p.key===key))?key:null;
}
