import { createHash } from "node:crypto";
import { DispatchError } from "@/server/dispatch";
import type { FleetUser } from "@/server/fleet";
import type { serviceAccount } from "@/server/firebase";
import { fsGet, fsList, fsQueryEqual, str, flag, withTx } from "@/server/store";
import type { FsDoc, FieldValue } from "@/server/store";
import { readPlannedStop } from "@/lib/tracking/stadiaLiveRoad";
import { readDriverGps } from "@/lib/tracking/hqLiveGps";
import { captureFix, tripKey, GPS_LEASE_MS, leaseExpiresAt } from "@/lib/tracking/model";
import type { Source, TrackingRow, TrackingSnapshot } from "@/lib/tracking/model";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;
const tracking = "liveTracking";
const collection = (source:Source) => source==="fleet" ? "fleetLoads" : "transportRequests";
const keyOf = (source:Source,id:string) => createHash("sha256").update(tripKey(source,id)).digest("hex");
const forbidden = () => new DispatchError("That transport is not assigned to you or is no longer active.","forbidden",403);
const validId = (id:unknown): id is string => typeof id==="string" && /^[A-Za-z0-9_-]{1,140}$/.test(id);
export function target(body:Record<string,unknown>): {source:Source;id:string} {
  if ((body.source!=="fleet"&&body.source!=="request") || !validId(body.id)) throw new DispatchError("Choose a valid transport.","invalid",422);
  return {source:body.source,id:body.id};
}
const assignment = (source:Source,doc:FsDoc) => source==="fleet" ? str(doc,"driverId") :
  ["driver","owner"].includes(str(doc,"assignmentKind")) ? str(doc,"assignedDriverId") : "";
const actor = (source:Source,user:FleetUser) => user.role==="driver" ? user.driver.id : source==="fleet" ? "owner" : "owner:"+user.email;
const stateOf = (source:Source,doc:FsDoc) => source==="fleet" ? str(doc,"status") : str(doc,"jobStatus")||"confirmed";
function active(source:Source,doc:FsDoc) {
  return source==="fleet" ? ["booked","en_route","in_transit"].includes(stateOf(source,doc)) :
    str(doc,"status")==="confirmed" && ["confirmed","picked_up","in_transit"].includes(stateOf(source,doc));
}
function eligible(source:Source,doc:FsDoc) {
  return active(source,doc) && (source==="fleet" ? ["en_route","in_transit"].includes(stateOf(source,doc)) : ["confirmed","picked_up","in_transit"].includes(stateOf(source,doc)));
}
function visible(source:Source,doc:FsDoc,user:FleetUser) {
  return active(source,doc) && (user.role==="owner" || assignment(source,doc)===actor(source,user));
}
export function assignmentKey(source:Source,doc:FsDoc):string {
  // A reassignment must not expose the last driver's location to a new assignee.
  return assignment(source,doc);
}
function locationRow(source:Source,doc:FsDoc,user:FleetUser,fixDoc:FsDoc|null):TrackingRow {
  const assignee=assignment(source,doc);
  const same=eligible(source,doc) && !!assignee && !!fixDoc && str(fixDoc,"assignment")===assignee;
  const raw=doc.fields;
  const stops=source==="fleet"? {pickupAddress:str(doc,"originStreet"),pickupCity:str(doc,"originCity"),pickupState:str(doc,"originState"),pickupZip:str(doc,"originZip"),
    deliveryAddress:str(doc,"destStreet"),deliveryCity:str(doc,"destCity"),deliveryState:str(doc,"destState"),deliveryZip:str(doc,"destZip")} :
    {pickupAddress:str(doc,"pickupStreet"),pickupLocation:str(doc,"pickupPlace"),pickupZip:str(doc,"pickupZip"),
      deliveryAddress:str(doc,"deliveryStreet"),deliveryLocation:str(doc,"deliveryPlace"),deliveryZip:str(doc,"deliveryZip")};
  const id=doc.id;
  // Actual GPS fields use the same schema and reader as the existing Shipper Center.
  const fix=same&&flag(fixDoc,"sharing")?readDriverGps({gps:{lat:fixDoc?.fields.lat,lng:fixDoc?.fields.lng},gps_deviceTimestamp:fixDoc?.fields.timestampMs,
      gps_speedMph:fixDoc?.fields.speedMph,gps_heading:fixDoc?.fields.headingDegrees}):undefined;
  return {source,id,key:tripKey(source,id),assignmentId:assignee,leaseExpiresAt:same?leaseExpiresAt(fixDoc?.fields.expiresAt,fixDoc?.fields.updatedAt):0,reference:str(doc,"reference")||id,
    vehicle:source==="fleet"?[raw.year,raw.make,raw.model].filter(Boolean).join(" ")||str(doc,"commodity"): [raw.vehicleYear,raw.vehicleMake,raw.vehicleModel].filter(Boolean).join(" "),
    status:stateOf(source,doc),driver:source==="fleet"?(assignee==="owner"?"Owner":assignee?"Assigned driver":"Unassigned"):str(doc,"assignedDriverName")||"Unassigned",
    pickup:readPlannedStop(stops,"pickup"),delivery:readPlannedStop(stops,"delivery"),
    canShare:eligible(source,doc)&&assignee===actor(source,user),canMessage:!!assignee&&assignee!=="owner"&&!assignee.startsWith("owner:"),
    sharing:same&&flag(fixDoc,"sharing"),fix};
}
export async function trackingSnapshot(account:Account,user:FleetUser):Promise<TrackingSnapshot> {
  const [fleet,requests,fixes]=await Promise.all([
    user.role==="owner"?fsList(account,"fleetLoads",1000):fsQueryEqual(account,"fleetLoads","driverId",user.driver.id,200),
    user.role==="owner"?fsQueryEqual(account,"transportRequests","status","confirmed",1000):fsQueryEqual(account,"transportRequests","assignedDriverId",user.driver.id,200),
    user.role==="owner"?fsList(account,tracking,1000):fsQueryEqual(account,tracking,"assignment",user.driver.id,200)
  ]);
  const byId=new Map(fixes.map(d=>[d.id,d]));
  const rows=([["fleet",fleet],["request",requests]] as const).flatMap(([source,docs])=>docs.filter(doc=>visible(source,doc,user)).map(doc=>locationRow(source,doc,user,byId.get(keyOf(source,doc.id))??null)));
  return {version:1,driverId:user.role==="driver"?user.driver.id:"owner",role:user.role,rows};
}
// All writes are isolated to liveTracking; no dispatch status, assignment, evidence, or customer record is changed.
export async function writeLocation(account:Account,user:FleetUser,body:Record<string,unknown>) {
  const {source,id}=target(body);
  const action=body.action;
  if (action!=="location"&&action!=="stop"&&action!=="start") throw new DispatchError("Unknown tracking action.","invalid",422);
  const session=body.session;
  if(typeof session!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(session))throw new DispatchError("Invalid tracking session.","invalid",422);
  const now=Date.now(), fix=action==="location"?captureFix(body,now):undefined;
  if(action==="location"&&!fix)throw new DispatchError("Use a current, valid GPS fix.","invalid",422);
  return await withTx(account,async tx=>{
    const [doc,prior]=await Promise.all([tx.get(collection(source),id),tx.get(tracking,keyOf(source,id))]);
    if(!doc || assignment(source,doc)!==actor(source,user) || (action!=="stop"&&!eligible(source,doc)))throw forbidden();
    const assigned=assignment(source,doc),matching=!!prior&&str(prior,"assignment")===assigned&&str(prior,"session")===session;
    const expires=leaseExpiresAt(prior?.fields.expiresAt,prior?.fields.updatedAt);
    const receipt=(applied:boolean,expiresAt:number,timestampMs:number|null=null)=>({version:1 as const,ok:true as const,action,session,source,id,assignmentId:assigned,applied,expiresAt,timestampMs});
    if(action==="start"){
      if(matching){
        if(!flag(prior,"sharing")||expires<=now)throw new DispatchError("Start a new GPS session.","session_changed",409);
        return receipt(true,expires,typeof prior?.fields.timestampMs==="number"?prior.fields.timestampMs:null);
      }
      const fields:Record<string,FieldValue>={source,shipmentId:id,assignment:assigned,session,sharing:true,lat:null,lng:null,timestampMs:null,speedMph:null,headingDegrees:null,updatedAt:now,expiresAt:now+GPS_LEASE_MS};
      if(prior)tx.patch(tracking,prior.id,fields,prior.updateTime);else tx.create(tracking,keyOf(source,id),fields);
      return receipt(true,now+GPS_LEASE_MS);
    }
    if(!prior||!matching){if(action==="stop")return receipt(false,0);throw new DispatchError("Start a new GPS session.","session_changed",409);}
    if(action==="stop"){
      tx.patch(tracking,prior.id,{sharing:false,updatedAt:now,expiresAt:0},prior.updateTime);
      return receipt(true,0);
    }
    if(!flag(prior,"sharing")||expires<=now)throw new DispatchError("Location sharing has stopped or expired. Start again.","stopped",409);
    if(!fix)throw new DispatchError("Use a current, valid GPS fix.","invalid",422);
    if(typeof prior.fields.timestampMs==="number"&&prior.fields.timestampMs>=fix.timestampMs)return receipt(false,expires,prior.fields.timestampMs);
    const fields:Record<string,FieldValue>={source,shipmentId:id,assignment:assigned,session,sharing:true,lat:fix.lat,lng:fix.lng,timestampMs:fix.timestampMs,
      speedMph:fix.speedMph??null,headingDegrees:fix.headingDegrees??null,updatedAt:now,expiresAt:now+GPS_LEASE_MS};
    tx.patch(tracking,prior.id,fields,prior.updateTime);
    return receipt(true,now+GPS_LEASE_MS,fix.timestampMs);
  });
}
