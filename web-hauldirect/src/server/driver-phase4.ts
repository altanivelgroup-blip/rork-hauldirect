// Native pilot only: production and normal owner/driver endpoints are unchanged.
import { phase3Settings,phase3DriverProfile,phase3Assignment,type Phase3Assignment,type Phase3Driver } from "./driver-phase3";
import { LOAD_STATUSES,emptySignoff,type Phase,type Signoff,type LoadStatus } from "@/lib/fleet";
import { evidenceImageMatches,MAX_PHASE_PHOTOS,phaseComplete } from "@/lib/evidence";
import { FIREBASE_PROJECT_ID } from "@/lib/transport-request";
import { checkFirebaseIdToken,operatorEmails,serviceAccount } from "@/server/firebase";
import { noStoreJson } from "@/server/operator-auth";
import { fsGet,fsQueryEqual,getFile,putFileIfAbsent,withTx,type FsDoc,type Tx } from "@/server/store";
import { PDFDocument } from "pdf-lib";
import { renderPhase4Pdf } from "./driver-phase4-pdf";

type Account=NonNullable<ReturnType<typeof serviceAccount>>;
type Settings=NonNullable<ReturnType<typeof phase3Settings>>;
type EvidenceKind="photo"|"signature";
type Receipt={id:string;uid:string;action:string;at:string};
type PilotSignoff=Signoff & {signedByUid?:string; photos:Array<Signoff["photos"][number]&{byUid?:string}>};
type Signoffs=Record<Phase,PilotSignoff>;
export const PHASE4_MAX_FILE_BYTES=1_700_000;
const MAX_BODY_BYTES=PHASE4_MAX_FILE_BYTES+50_000;
const validId=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const text=(v:unknown,max:number):string=>typeof v==="string"?v.trim().slice(0,max):"";
const normalized=(v:unknown)=>text(v,320).toLowerCase();
const timestamp=(v:unknown):v is string=>typeof v==="string"&&Number.isFinite(Date.parse(v));
const phaseOf=(v:unknown):v is Phase=>v==="pickup"||v==="delivery";
const kindOf=(v:unknown):v is EvidenceKind=>v==="photo"||v==="signature";
const field=(d:FsDoc,k:string)=>typeof d.fields[k]==="string"?d.fields[k] as string:"";
const keyMatches=(key:unknown,id:string,phase:Phase,kind:EvidenceKind):key is string=>{
  if(typeof key!=="string")return false;const prefix=`fleet/${id}/${phase}/`,ext=kind==="photo"?".jpg":".png";
  return key.startsWith(prefix)&&key.endsWith(ext)&&validId(key.slice(prefix.length,-ext.length));
};
class PilotError extends Error{constructor(readonly status:number,readonly code:string){super(code);}}
const reject=(status:number,code:string):never=>{throw new PilotError(status,code);};
const jsonError=(status:number,code:string)=>noStoreJson({ok:false,code},status);
export function phase4Settings(env:NodeJS.ProcessEnv):Settings|null{
  return env.HD_DRIVER_PHASE4_ENABLED==="1"?phase3Settings(env):null;
}
type Actor={account:Account;settings:Settings;operators:Set<string>;driver:Phase3Driver};
async function actor(request:Request,settings:Settings):Promise<Actor>{
  const token=/^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization")??"")?.[1];
  if(!token)throw new PilotError(401,"signed_out");
  const checked=await checkFirebaseIdToken(token);
  if(!checked.ok)throw new PilotError(401,"session_expired");
  const {uid,email}=checked.operator,operators=operatorEmails();
  if(!settings.uids.has(uid)||!operators.size||operators.has(normalized(email)))throw new PilotError(403,"not_pilot_driver");
  const account=serviceAccount();
  if(!account||account.project_id!==FIREBASE_PROJECT_ID)throw new PilotError(503,"pilot_not_connected");
  const driver=phase3DriverProfile(await fsQueryEqual(account,"drivers","firebaseUid",uid,2),uid,email);
  if(!driver)throw new PilotError(403,"not_pilot_driver");
  return {account,settings,operators,driver};
}
async function currentDriver(a:Actor,tx?:Tx){
  const rows=tx?await tx.queryEqual("drivers","firebaseUid",a.driver.uid,2):await fsQueryEqual(a.account,"drivers","firebaseUid",a.driver.uid,2);
  const d=phase3DriverProfile(rows,a.driver.uid,a.driver.email);
  if(!d||d.id!==a.driver.id)throw new PilotError(403,"not_pilot_driver");return d;
}
function owned(doc:FsDoc|null,a:Actor,id:string,d=a.driver):FsDoc{
  if(!doc||doc.id!==id||!phase3Assignment(doc,d,a.operators,a.settings.loadIds)||!doc.updateTime)throw new PilotError(404,"not_assigned");
  return doc;
}

/** Reject corrupted/foreign metadata instead of normalizing it to complete.
 * Compatible with existing legitimate Phase 2 signoffs, empty signoffs, and
 * existing signed/no-photo legacy records (held, not silently reopened). */
export function strictSignoffs(doc:FsDoc):Signoffs|null{
  try{
    const source:unknown=JSON.parse(field(doc,"signoffsJson")||"{}");if(!obj(source)||Object.keys(source).some(k=>k!=="pickup"&&k!=="delivery"))return null;
    const result={} as Signoffs;
    for(const phase of ["pickup","delivery"] as const){
      const raw=source[phase];if(raw===undefined){result[phase]=emptySignoff();continue;}
      if(!obj(raw)||!Array.isArray(raw.photos)||raw.photos.length>MAX_PHASE_PHOTOS||
        Object.keys(raw).some(k=>!["photos","signerName","signedAt","signatureKey","signedBy","signedByUid"].includes(k)))return null;
      const photos:PilotSignoff["photos"]=[],keys=new Set<string>();
      for(const p of raw.photos){
        if(!obj(p)||!validId(p.id)||!keyMatches(p.key,doc.id,phase,"photo")||keys.has(p.key)||!timestamp(p.at)||typeof p.by!=="string"||!p.by.trim()||p.by.length>320||
          Object.keys(p).some(k=>!["id","key","at","by","byUid"].includes(k))||(p.byUid!==undefined&&!validId(p.byUid)))return null;
        if(p.key!==`fleet/${doc.id}/${phase}/${p.id}.jpg`)return null;
        keys.add(p.key);photos.push(p as PilotSignoff["photos"][number]);
      }
      const hasSignature=Boolean(raw.signatureKey||raw.signedAt||raw.signerName||raw.signedBy||raw.signedByUid);
      if(typeof raw.signerName!=="string"||typeof raw.signedAt!=="string"||typeof raw.signatureKey!=="string"||
        (raw.signedBy!==undefined&&(typeof raw.signedBy!=="string"||raw.signedBy.length>320))||
        (raw.signedByUid!==undefined&&!validId(raw.signedByUid)))return null;
      if(hasSignature&&(!keyMatches(raw.signatureKey,doc.id,phase,"signature")||!timestamp(raw.signedAt)||raw.signerName.trim().length<2||raw.signerName.length>80))return null;
      result[phase]={...raw,photos} as PilotSignoff;
    }return result;
  }catch{return null;}
}

export type Phase4Controls={advanceTo:LoadStatus|null;phase:Phase|null;canPhoto:boolean;canSign:boolean;bolReady:boolean;podReady:boolean;held:boolean};
export interface Phase4Assignment extends Phase3Assignment{revision:string;controls:Phase4Controls}
function controls(doc:FsDoc):Phase4Controls{
  const evidence=strictSignoffs(doc),status=field(doc,"status");
  const phase=status==="en_route"?"pickup":status==="in_transit"?"delivery":null;
  const blank:Phase4Controls={advanceTo:null,phase,canPhoto:false,canSign:false,bolReady:false,podReady:false,held:!evidence};
  if(!evidence)return blank;
  const pickupComplete=phaseComplete(evidence.pickup),deliveryComplete=phaseComplete(evidence.delivery);
  const priorValid=status==="in_transit"||status==="delivered"?pickupComplete:true;
  if(!priorValid || (status==="delivered"&&!deliveryComplete))return {...blank,held:true};
  const sign=phase?evidence[phase]:null;
  return {...blank,
    advanceTo:status==="booked"?"en_route":status==="en_route"&&pickupComplete?"in_transit":status==="in_transit"&&pickupComplete&&deliveryComplete?"delivered":null,
    canPhoto:!!sign&&!sign.signedAt&&sign.photos.length<MAX_PHASE_PHOTOS,
    canSign:!!sign&&!sign.signedAt&&sign.photos.length>0,
    bolReady:pickupComplete&&(status==="in_transit"||status==="delivered"),podReady:deliveryComplete&&status==="delivered",
  };
}
function project(doc:FsDoc,a:Actor,d=a.driver):Phase4Assignment|null{
  const base=phase3Assignment(doc,d,a.operators,a.settings.loadIds);return base&&doc.updateTime?{...base,revision:doc.updateTime,controls:controls(doc)}:null;
}
async function snapshot(a:Actor){
  const initial=await Promise.all(a.settings.loadIds.map(id=>fsGet(a.account,"fleetLoads",id)));
  const d=await currentDriver(a);
  const ids=initial.filter((doc):doc is FsDoc=>!!doc&&!!project(doc,a,d)).map(doc=>doc.id);
  const docs=await Promise.all(ids.map(id=>fsGet(a.account,"fleetLoads",id)));
  const latest=await currentDriver(a);
  const assignments=docs.flatMap(doc=>{const v=doc?project(doc,a,latest):null;return v?[v]:[];})
    .sort((x,y)=>x.pickupDate.localeCompare(y.pickupDate)||x.id.localeCompare(y.id));
  return {ok:true,version:1,mode:"phase4_evidence_pilot",projectId:FIREBASE_PROJECT_ID,driver:latest,assignments};
}

/** Header/format and bounded dimensions, not a full proof of image authenticity. */
export function phase4ImageValid(bytes:ArrayBuffer,kind:EvidenceKind):boolean{
  if(!bytes.byteLength||bytes.byteLength>PHASE4_MAX_FILE_BYTES||!evidenceImageMatches(bytes,kind))return false;
  const b=new Uint8Array(bytes);let width=0,height=0;
  if(kind==="signature"){
    if(b.length<33)return false;const v=new DataView(bytes);width=v.getUint32(16);height=v.getUint32(20);
  }else{
    for(let p=2;p+3<b.length;){
      if(b[p++]!==255)return false;while(b[p]===255)p++;
      const marker=b[p++];if(marker===0xda||marker===0xd9)break;
      if(marker===0x01||marker>=0xd0&&marker<=0xd7)continue;
      if(p+1>=b.length)return false;const size=b[p]*256+b[p+1];if(size<2||p+size>b.length)return false;
      if([0xc0,0xc1,0xc2].includes(marker)){if(size<8)return false;height=b[p+3]*256+b[p+4];width=b[p+5]*256+b[p+6];break;}
      p+=size;
    }
  }
  return width>0&&height>0&&width<=3000&&height<=3000&&width*height<=6_000_000;
}
/** Also verify the image can be consumed by the PDF library before sealing it. */
async function decodableImage(bytes:ArrayBuffer,kind:EvidenceKind):Promise<boolean>{
  if(!phase4ImageValid(bytes,kind))return false;
  try{const pdf=await PDFDocument.create();if(kind==="photo")await pdf.embedJpg(bytes);else await pdf.embedPng(bytes);return true;}catch{return false;}
}
type Advance={action:"advance";id:string;revision:string;from:LoadStatus};
type Upload={action:"evidence";id:string;revision:string;phase:Phase;kind:EvidenceKind;signerName:string;file:File};
type Mutation=Advance|Upload;
function common(id:unknown,revision:unknown){
  if(!validId(id)||typeof revision!=="string"||!revision.trim()||revision.length>128)throw new PilotError(422,"invalid_request");
  return {id,revision};
}
async function boundedBody(request:Request){
  const declared=Number(request.headers.get("content-length")||0);
  if(!Number.isFinite(declared)||declared<0||declared>MAX_BODY_BYTES)throw new PilotError(413,"image_too_large");
  const reader=request.body?.getReader();if(!reader)throw new PilotError(422,"invalid_request");
  let size=0;const chunks:Uint8Array[]=[];
  try{while(true){const x=await reader.read();if(x.done)break;size+=x.value.length;if(size>MAX_BODY_BYTES){await reader.cancel();throw new PilotError(413,"image_too_large");}chunks.push(x.value);}}
  finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}
  return new Request(request.url,{method:"POST",headers:{"content-type":request.headers.get("content-type")||""},body:bytes});
}
async function parseMutation(request:Request):Promise<Mutation>{
  const bounded=await boundedBody(request),content=bounded.headers.get("content-type")||"";
  if(content.startsWith("application/json")){
    if(Number(request.headers.get("content-length")||0)>4096)throw new PilotError(422,"invalid_request");
    const raw:unknown=await bounded.json().catch(()=>null);
    if(!obj(raw)||Object.keys(raw).some(k=>!["action","id","revision","from"].includes(k))||raw.action!=="advance")throw new PilotError(422,"invalid_request");
    const from=LOAD_STATUSES.find(s=>s===raw.from);if(!from)throw new PilotError(422,"invalid_request");
    return {...common(raw.id,raw.revision),action:"advance",from};
  }
  if(!content.startsWith("multipart/form-data;"))throw new PilotError(422,"invalid_request");
  const form=await bounded.formData().catch(()=>null);if(!form)throw new PilotError(422,"invalid_request");
  const allowed=["action","id","revision","phase","kind","signerName","file"];
  if([...form.keys()].some(k=>!allowed.includes(k)||form.getAll(k).length!==1)||form.get("action")!=="evidence")throw new PilotError(422,"invalid_request");
  const phase=form.get("phase"),kind=form.get("kind"),file=form.get("file");
  if(!phaseOf(phase)||!kindOf(kind)||!(file instanceof File))throw new PilotError(422,"invalid_request");
  if(file.size>PHASE4_MAX_FILE_BYTES)throw new PilotError(413,"image_too_large");
  if(file.type!==(kind==="photo"?"image/jpeg":"image/png")||!file.size)throw new PilotError(422,"invalid_image");
  const rawName=form.get("signerName"),signerName=text(rawName,80);
  if(kind==="signature"&&(typeof rawName!=="string"||rawName.trim().length>80||signerName.length<2))throw new PilotError(422,"signer_required");
  if(kind==="photo"&&signerName)throw new PilotError(422,"invalid_request");
  return {...common(form.get("id"),form.get("revision")),action:"evidence",phase,kind,signerName,file};
}

export interface Phase4VerifiedImage{bytes:ArrayBuffer;at:string}
export interface Phase4DocumentData{phase:Phase;reference:string;cargo:string;vin:string;origin:string;destination:string;signerName:string;signedAt:string}
async function verifiedFile(key:string,kind:EvidenceKind,at:string):Promise<Phase4VerifiedImage>{
  const file=await getFile(key);
  if(!file||file.contentType!==(kind==="photo"?"image/jpeg":"image/png")||!await decodableImage(file.bytes,kind))throw new PilotError(409,"evidence_unavailable");
  return {bytes:file.bytes,at};
}
async function verifiedPhotos(e:PilotSignoff){
  if(!e.photos.length)throw new PilotError(409,"photo_required");
  const photos:Phase4VerifiedImage[]=[];for(const p of e.photos)photos.push(await verifiedFile(p.key,"photo",p.at));return photos;
}
async function verifiedPhase(e:PilotSignoff){
  if(!phaseComplete(e))throw new PilotError(409,"evidence_required");
  const photos=await verifiedPhotos(e);const signature=await verifiedFile(e.signatureKey,"signature",e.signedAt);return {photos,signature};
}
function guard(doc:FsDoc,m:Mutation){
  if(doc.updateTime!==m.revision)throw new PilotError(409,"stale");
  const evidence=strictSignoffs(doc),c=controls(doc);
  if(!evidence||c.held)throw new PilotError(409,"evidence_held");
  if(m.action==="advance"){
    if(field(doc,"status")!==m.from)throw new PilotError(409,"stale");
    if(!c.advanceTo)throw new PilotError(409,"evidence_required");
  }else{
    if(c.phase!==m.phase)throw new PilotError(409,"phase_locked");
    if(m.kind==="photo"&&!c.canPhoto||m.kind==="signature"&&!c.canSign)throw new PilotError(409,"evidence_locked");
  }
  return {evidence,c};
}
async function mutate(a:Actor,m:Mutation){
  if(!a.settings.loadIds.includes(m.id))throw new PilotError(404,"not_assigned");
  const initial=owned(await fsGet(a.account,"fleetLoads",m.id),a,m.id);
  const pre=guard(initial,m);
  if(m.action==="advance"){
    if(m.from==="en_route")await verifiedPhase(pre.evidence.pickup);
    if(m.from==="in_transit"){await verifiedPhase(pre.evidence.pickup);await verifiedPhase(pre.evidence.delivery);}
  }else if(m.kind==="signature")await verifiedPhotos(pre.evidence[m.phase]);
  const at=new Date().toISOString();
  let fileId="",key="";
  if(m.action==="evidence"){
    const bytes=await m.file.arrayBuffer();
    if(!await decodableImage(bytes,m.kind))throw new PilotError(422,"invalid_image");
    // Recheck before creating the object; transaction below rechecks again.
    await currentDriver(a);guard(owned(await fsGet(a.account,"fleetLoads",m.id),a,m.id),m);
    fileId=crypto.randomUUID();key=`fleet/${m.id}/${m.phase}/${fileId}.${m.kind==="signature"?"png":"jpg"}`;
    await putFileIfAbsent(key,bytes,m.file.type);
    // If a transaction fails, the unique unreferenced private object must NOT
    // be deleted on an ambiguous commit; it is not exposed by any document.
  }
  await withTx(a.account,async tx=>{
    const d=await currentDriver(a,tx),doc=owned(await tx.get("fleetLoads",m.id),a,m.id,d);
    const {evidence,c}=guard(doc,m);
    const receipt:Receipt={id:d.id,uid:d.uid,action:m.action==="advance"?`advance:${m.from}`:`${m.phase}:${m.kind}`,at};
    const audit={phase4LastActionJson:JSON.stringify(receipt)};
    if(m.action==="advance"){
      // No fleetAction/autoSend/invoice/notification call for this pilot.
      tx.patch("fleetLoads",m.id,{...audit,status:c.advanceTo!,...(c.advanceTo==="delivered"?{deliveredAt:at}:{})},doc.updateTime);
    }else{
      const signoff=evidence[m.phase];
      if(m.kind==="photo")signoff.photos.push({id:fileId,key,by:d.email,byUid:d.uid,at});
      else evidence[m.phase]={...signoff,signerName:m.signerName,signedAt:at,signatureKey:key,signedBy:d.email,signedByUid:d.uid};
      tx.patch("fleetLoads",m.id,{...audit,signoffsJson:JSON.stringify(evidence)},doc.updateTime);
    }
  });
  return snapshot(a);
}
async function documentResponse(a:Actor,id:string,phase:Phase){
  if(!validId(id)||!a.settings.loadIds.includes(id))throw new PilotError(404,"not_assigned");
  const doc=owned(await fsGet(a.account,"fleetLoads",id),a,id),c=controls(doc);
  if(!(phase==="pickup"?c.bolReady:c.podReady))throw new PilotError(409,"document_locked");
  const e=strictSignoffs(doc)![phase],files=await verifiedPhase(e);
  const s=project(doc,a)!;
  const data:Phase4DocumentData={phase,reference:s.reference,cargo:s.cargo,vin:field(doc,"vin"),
    origin:[field(doc,"originStreet"),s.originCity,s.originState].filter(Boolean).join(", "),
    destination:[field(doc,"destStreet"),s.destCity,s.destState].filter(Boolean).join(", "),signerName:e.signerName,signedAt:e.signedAt};
  let bytes:ArrayBuffer;
  try{bytes=await renderPhase4Pdf(data,files.signature,files.photos);}catch(err){
    throw new PilotError(err instanceof Error&&err.message==="document_too_large"?413:409,err instanceof Error&&err.message==="document_too_large"?"document_too_large":"document_unavailable");
  }
  const d=await currentDriver(a),latest=owned(await fsGet(a.account,"fleetLoads",id),a,id,d);
  if(latest.updateTime!==doc.updateTime)throw new PilotError(409,"stale");
  return new Response(bytes,{headers:{"content-type":"application/pdf","cache-control":"private, no-store","x-content-type-options":"nosniff","content-disposition":`attachment; filename="HD-TEST-${id}-${phase==="pickup"?"BOL":"POD"}.pdf"`}});
}
export async function handleDriverPhase4(request:Request,env:NodeJS.ProcessEnv=process.env):Promise<Response>{
  if(request.method!=="GET"&&request.method!=="POST")return jsonError(405,"method_not_allowed");
  const settings=phase4Settings(env);if(!settings)return jsonError(404,"pilot_disabled");
  try{
    const a=await actor(request,settings),url=new URL(request.url);
    if(request.method==="POST"){
      if(url.search)throw new PilotError(422,"invalid_request");
      return noStoreJson(await mutate(a,await parseMutation(request)));
    }
    if(!url.search)return noStoreJson(await snapshot(a));
    const id=url.searchParams.get("id"),phase=url.searchParams.get("document");
    if([...url.searchParams.keys()].length!==2||!validId(id)||!phaseOf(phase))throw new PilotError(422,"invalid_request");
    return await documentResponse(a,id,phase);
  }catch(err){return err instanceof PilotError?jsonError(err.status,err.code):jsonError(503,"pilot_unavailable");}
}
