"use strict";

// Read-only port of the approved HaulDirect Phase 3 projection at
// 7cd694cef939addb195a55890c084e0275833d6f. The existing web handler is
// untouched. The Firebase identity gate replaces its Vercel-specific gate.
const {PROJECT,settings:identitySettings,handleIdentity}=require("./identity-core");
const TEST_RUN="dispatch-preview";
const statuses=new Set(["booked","en_route","in_transit","delivered"]);
const validId=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const normalize=v=>typeof v==="string"?v.trim().toLowerCase():"";
const limited=(v,max)=>typeof v==="string"?v.trim().slice(0,max):"";
const object=v=>!!v&&typeof v==="object"&&!Array.isArray(v);
const deny=(status,code)=>({status,body:{ok:false,code}});

function assignmentSettings(env){
  const identity=identitySettings(env);
  if(!identity||env.HD_DRIVER_ASSIGNMENTS_ENABLED!=="1")return null;
  const operator=normalize(env.HD_DRIVER_ASSIGNMENT_TEST_OPERATOR_EMAIL);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operator)||operator.length>320)return null;
  const raw=env.HD_DRIVER_ASSIGNMENT_TEST_LOAD_IDS;
  if(typeof raw!=="string")return null;
  const ids=raw.split(",").map(x=>x.trim());
  if(!ids.length||ids.length>20||!ids.every(validId)||new Set(ids).size!==ids.length)return null;
  return {operator,ids};
}
function evidenceSummary(doc,phase){
  const empty={photoCount:0,signatureRecorded:false,complete:false};
  try{
    const raw=JSON.parse(typeof doc.data.signoffsJson==="string"?doc.data.signoffsJson:"{}");
    if(!object(raw)||!object(raw[phase]))return empty;
    const signoff=raw[phase];
    const prefix="fleet/"+doc.id+"/"+phase+"/";
    const validKey=(v,ext)=>typeof v==="string"&&v.startsWith(prefix)&&v.endsWith(ext)&&validId(v.slice(prefix.length,-ext.length));
    const count=Array.isArray(signoff.photos)?new Set(signoff.photos.filter(p=>object(p)&&validKey(p.key,".jpg")).map(p=>p.key)).size:0;
    // The existing native Phase 3 decoder rejects counts over 100.
    if(count>100)return empty;
    const signatureRecorded=!!limited(signoff.signerName,80)&&typeof signoff.signedAt==="string"&&Number.isFinite(Date.parse(signoff.signedAt))&&validKey(signoff.signatureKey,".png");
    return {photoCount:count,signatureRecorded,complete:count>0&&signatureRecorded};
  }catch{return empty}
}
function projectAssignment(doc,driver,config){
  if(!doc||!validId(doc.id)||!config.ids.includes(doc.id)||!object(doc.data))return null;
  const f=doc.data;
  if(f.driverId!==driver.id||driver.id==="owner"||f.testRun!==TEST_RUN||normalize(f.createdBy)!==config.operator)return null;
  const s=(k,n=120)=>limited(f[k],n);
  if(!statuses.has(f.status)||!s("reference")||!s("originCity")||!s("destCity"))return null;
  const shipmentKind=f.shipmentKind==="auto"?"auto":f.shipmentKind==="freight"?"freight":"legacy";
  const vehicle=[s("year",4),s("make",40),s("model",60)].filter(Boolean).join(" ");
  const cargo=shipmentKind==="freight"?s("commodity"):shipmentKind==="auto"?vehicle:vehicle||s("commodity");
  return {id:doc.id,driverId:driver.id,reference:s("reference"),status:f.status,shipmentKind,cargo,
    originCity:s("originCity",60),originState:s("originState",2),destCity:s("destCity",60),destState:s("destState",2),
    pickupDate:s("pickupDate",10),deliveryDate:s("deliveryDate",10),pickup:evidenceSummary(doc,"pickup"),delivery:evidenceSummary(doc,"delivery")};
}

async function handleAssignments(request,deps,env){
  if(request.method!=="GET")return deny(405,"method_not_allowed");
  const config=assignmentSettings(env);
  if(!config)return deny(404,"pilot_disabled");
  if(request.hasQuery)return deny(400,"invalid_request");
  // Reuse the exact live token verification and unique test-driver profile gate.
  const first=await handleIdentity(request,deps,env);
  if(first.status!==200)return first;
  const driver=first.body.driver;
  if(driver.email===config.operator)return deny(403,"not_pilot_driver");
  try{
    // No load collection scans or caller-selected IDs, only explicit fixture IDs.
    const docs=await Promise.all(config.ids.map(id=>deps.findLoad(id)));
    const visible=docs.map(d=>projectAssignment(d,driver,config)).filter(Boolean);
    const refreshed=await Promise.all(visible.map(a=>deps.findLoad(a.id)));
    // Fail closed if the user is revoked/deactivated/replaced during the read.
    const current=await handleIdentity(request,deps,env);
    if(current.status!==200)return current;
    const renewed=current.body.driver;
    if(renewed.id!==driver.id||renewed.email!==driver.email||renewed.email===config.operator)return deny(403,"not_pilot_driver");
    const assignments=refreshed.map(d=>projectAssignment(d,renewed,config)).filter(Boolean)
      .sort((a,b)=>a.pickupDate.localeCompare(b.pickupDate)||a.id.localeCompare(b.id));
    return {status:200,body:{ok:true,version:1,mode:"phase3_read_only",projectId:PROJECT,driver:renewed,assignments}};
  }catch{return deny(503,"pilot_unavailable")}
}
module.exports={assignmentSettings,projectAssignment,handleAssignments};
