// Isolated HaulDirect messages; never uses VelozOS, public tracking, or customer credentials.
import { OWNER_DRIVER } from "@/lib/fleet";
import { normalizeMessage } from "@/lib/fleet-messaging";
import type { FleetConversation, FleetMessage } from "@/lib/fleet-messaging";
import { DispatchError } from "@/server/dispatch";
import type { FleetUser } from "@/server/fleet";
import type { serviceAccount } from "@/server/firebase";
import { fsGet, fsListLatestThreadMessages, str, withTx } from "@/server/store";
import type { FsDoc } from "@/server/store";

type Account=NonNullable<ReturnType<typeof serviceAccount>>;
const collection="fleetMessageThreads";
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
function assignedDriver(load:FsDoc|null,user:FleetUser) {
  if(!load)throw new DispatchError("Shipment not found.","not_found",404);
  const driverId=str(load,"driverId");
  if(!validId(driverId))throw new DispatchError("Assign a driver first.","not_assigned",409);
  if(user.role==="driver"&&(!user.driver.active||user.driver.id!==driverId||driverId===OWNER_DRIVER))throw new DispatchError("You are not assigned to this shipment.","forbidden",403);
  return driverId;
}
async function threadId(loadId:string,driverId:string) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([loadId,driverId])));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function toMessage(doc:FsDoc):FleetMessage {
  return {id:doc.id,text:str(doc,"text"),sender:str(doc,"sender")==="driver"?"driver":"owner",senderName:str(doc,"senderName"),createdAt:str(doc,"createdAt")};
}
export async function readConversation(account:Account,user:FleetUser,rawId:unknown):Promise<FleetConversation> {
  if(!validId(rawId))throw new DispatchError("Invalid shipment.","invalid",422);
  const before=await fsGet(account,"fleetLoads",rawId);
  const driverId=assignedDriver(before,user);
  const id=await threadId(rawId,driverId);
  const docs=await fsListLatestThreadMessages(account,id,100);
  // Do not return messages from a different assignment if the owner reassigned while reading.
  const after=await fsGet(account,"fleetLoads",rawId);
  if(assignedDriver(after,user)!==driverId)throw new DispatchError("Assignment changed. Refresh the shipment.","assignment_changed",409);
  return {loadId:rawId,driverId,channel:driverId===OWNER_DRIVER?"notes":"dispatch",messages:docs.map(toMessage).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))};
}
export async function sendFleetMessage(account:Account,user:FleetUser,body:Record<string,unknown>) {
  const loadId=body.loadId, messageId=body.messageId;
  if(!validId(loadId)||typeof messageId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId))throw new DispatchError("Invalid message request.","invalid",422);
  let text:string;
  try{text=normalizeMessage(body.text);}catch{throw new DispatchError("Enter a message of 1–1000 characters.","invalid",422);}
  // Assignment read + message append are one transaction. Caller-supplied sender/direct recipients are ignored.
  await withTx(account,async tx=>{
    const load=await tx.get("fleetLoads",loadId);
    const driverId=assignedDriver(load,user);
    if(body.driverId!==driverId)throw new DispatchError("Assignment changed. Refresh the shipment.","assignment_changed",409);
    const id=await threadId(loadId,driverId);
    const path=collection+"/"+id+"/messages";
    const existing=await tx.get(path,messageId);
    const sender=user.role, senderKey=user.role==="owner"?user.email:user.driver.id;
    if(existing){
      if(str(existing,"text")!==text||str(existing,"senderKey")!==senderKey)throw new DispatchError("Message identifier already used.","duplicate",409);
      return;
    }
    tx.create(path,messageId,{text,sender,senderKey,senderName:user.role==="owner"?(driverId===OWNER_DRIVER?"Owner notes":"Dispatch"):user.driver.name,createdAt:new Date().toISOString()});
  });
  return readConversation(account,user,loadId);
}
