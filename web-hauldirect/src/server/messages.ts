import { createHash } from "node:crypto";
import type { FleetUser } from "@/server/fleet";
import { canAccessConversation, sameMessageAssignment, validMessageSend } from "@/lib/tracking/message-policy";
import { DispatchError, listDrivers } from "@/server/dispatch";
import type { serviceAccount } from "@/server/firebase";
import { fsGet, fsList, fsQueryEqual, str, withTx } from "@/server/store";
import type { FsDoc } from "@/server/store";
import type { Source } from "@/lib/tracking/model";
import type { Conversation, Message, MessageSnapshot, MessageThread } from "@/lib/tracking/messages";
import { target, assignmentKey } from "@/server/tracking";

type Account=NonNullable<ReturnType<typeof serviceAccount>>;
const conversations="conversations",messages="messages";
const collection=(source:Source)=>source==="fleet"?"fleetLoads":"transportRequests";
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const forbidden=()=>new DispatchError("You don't have access to this conversation.","forbidden",403);
const threadId=(source:Source,id:string,driverId:string)=>"driver_shipper-"+hash(JSON.stringify([source,id,driverId]));
function accessible(source:Source,doc:FsDoc,user:FleetUser) {
  const assignee=assignmentKey(source,doc);
  const status=source==="fleet"?str(doc,"status"):str(doc,"jobStatus")||"confirmed";
  return canAccessConversation(source,status,str(doc,"status"),assignee,user.role,user.role==="driver"?user.driver.id:"owner");
}
function toConversation(source:Source,doc:FsDoc,user:FleetUser,thread:FsDoc|null,driverName?:string):Conversation{
  const id=doc.id, status=source==="fleet"?str(doc,"status"):str(doc,"jobStatus")||"confirmed";
  const driver=assignmentKey(source,doc),lastAt=str(thread,"lastAt"),lastSender=str(thread,"lastSender");
  const myRead=str(thread,user.role==="owner"?"ownerReadAt":"driverReadAt");
  return {source,id,driverId:driver,key:source+":"+id,reference:str(doc,"reference")||id,vehicle:source==="fleet"?[doc.fields.year,doc.fields.make,doc.fields.model].filter(Boolean).join(" ")||str(doc,"commodity"):[doc.fields.vehicleYear,doc.fields.vehicleMake,doc.fields.vehicleModel].filter(Boolean).join(" "),
    driver:user.role==="driver"?user.driver.name:driverName||(source==="request"?str(doc,"assignedDriverName"):"")||"Assigned driver",
    status,closed:status==="delivered",lastMessage:str(thread,"lastMessage"),lastAt,unread:!!lastAt&&lastSender!==user.role&&lastAt>myRead};
}
export async function messageSnapshot(account:Account,user:FleetUser):Promise<MessageSnapshot>{
  const [fleet,req,threads,drivers]=await Promise.all([
    user.role==="owner"?fsList(account,"fleetLoads",1000):fsQueryEqual(account,"fleetLoads","driverId",user.driver.id,200),
    user.role==="owner"?fsQueryEqual(account,"transportRequests","status","confirmed",1000):fsQueryEqual(account,"transportRequests","assignedDriverId",user.driver.id,200),
    user.role==="owner"?fsList(account,conversations,1000):fsQueryEqual(account,conversations,"driverId",user.driver.id,200),
    user.role==="owner"?listDrivers(account):Promise.resolve([])
  ]);
  const byId=new Map(threads.map(d=>[d.id,d]));
  const names=new Map(drivers.map(d=>[d.id,d.name]));
  const rows=([["fleet",fleet],["request",req]]as const).flatMap(([source,docs])=>docs.filter(d=>accessible(source,d,user)).map(d=>toConversation(source,d,user,byId.get(threadId(source,d.id,assignmentKey(source,d)))??null,names.get(assignmentKey(source,d)))));
  rows.sort((a,b)=>Number(b.unread)-Number(a.unread)||Number(a.closed)-Number(b.closed)||b.lastAt.localeCompare(a.lastAt)||a.reference.localeCompare(b.reference));
  return {version:1,role:user.role,driverId:user.role==="driver"?user.driver.id:"owner",conversations:rows};
}
export async function messageThread(account:Account,user:FleetUser,body:Record<string,unknown>):Promise<MessageThread>{
  const {source,id}=target(body);
  const doc=await fsGet(account,collection(source),id);
  if(!doc||!accessible(source,doc,user))throw forbidden();
  const assignee=assignmentKey(source,doc);
  if(!sameMessageAssignment(body.expectedDriverId,assignee))throw new DispatchError("Assignment changed. Refresh conversations.","stale",409);
  const tid=threadId(source,id,assignee);
  const [thread,records,drivers]=await Promise.all([fsGet(account,conversations,tid),fsQueryEqual(account,messages,"conversationId",tid,1000),user.role==="owner"?listDrivers(account):Promise.resolve([])]);
  const otherRead=str(thread,user.role==="owner"?"driverReadAt":"ownerReadAt");
  const entries=records.map(d=>({id:d.id,body:str(d,"body"),sender:str(d,"sender")==="driver"?"driver":"owner",author:str(d,"author"),at:str(d,"at"),read:!!otherRead&&str(d,"at")<=otherRead} as Message)).sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
  return {version:1,role:user.role,driverId:user.role==="driver"?user.driver.id:"owner",messages:entries,conversation:toConversation(source,doc,user,thread,drivers.find(d=>d.id===assignee)?.name),limited:records.length>=1000};
}
export async function messageAction(account:Account,user:FleetUser,body:Record<string,unknown>){
  const {source,id}=target(body);
  const action=body.action;
  if(action!=="send"&&action!=="read")throw new DispatchError("Unknown message action.","invalid",422);
  const text=typeof body.body==="string"?body.body.trim():"", nonce=body.nonce;
  if(action==="send"&&!validMessageSend(text,nonce))throw new DispatchError("Enter a message of 1–2000 characters.","invalid",422);
  return await withTx(account,async tx=>{
    const doc=await tx.get(collection(source),id);
    if(!doc||!accessible(source,doc,user))throw forbidden();
    const driver=assignmentKey(source,doc),tid=threadId(source,id,driver);
    if(!sameMessageAssignment(body.expectedDriverId,driver))throw new DispatchError("Assignment changed. Refresh conversations.","stale",409);
    const thread=await tx.get(conversations,tid);
    const readField=user.role==="owner"?"ownerReadAt":"driverReadAt";
    if(action==="read"){
      // Only mark content the caller actually received, never future arrivals.
      const seen=typeof body.seenAt==="string"?body.seenAt:"";
      const last=str(thread,"lastAt");
      if(thread&&seen&&seen<=last&&seen>str(thread,readField)&&Number.isFinite(Date.parse(seen)))tx.patch(conversations,tid,{[readField]:seen},thread.updateTime);
      return {ok:true as const};
    }
    if(toConversation(source,doc,user,thread).closed)throw new DispatchError("This delivered transport's conversation is read-only.","closed",409);
    const mid=hash(JSON.stringify([tid,user.email,nonce])),old=await tx.get(messages,mid);
    if(old){
      if(str(old,"body")!==text||str(old,"sender")!==user.role)throw new DispatchError("Message retry does not match the original.","stale",409);
      return {ok:true as const,messageId:mid};
    }
    const at=new Date().toISOString(),author=user.role==="driver"?user.driver.name:"Dispatch";
    tx.create(messages,mid,{conversationId:tid,source,shipmentId:id,driverId:driver,body:text,sender:user.role,author,at});
    const fields={source,shipmentId:id,driverId:driver,lastMessage:text,lastAt:at,lastSender:user.role,[readField]:at};
    if(thread)tx.patch(conversations,tid,fields,thread.updateTime);else tx.create(conversations,tid,fields);
    return {ok:true as const,messageId:mid};
  });
}
