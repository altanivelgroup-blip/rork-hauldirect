import { createFileRoute } from "@tanstack/react-router";
import { readJson } from "@/server/api-input";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";
import { messageAction, messageSnapshot, messageThread } from "@/server/messages";
export const Route=createFileRoute("/api/fleet/messages")({
  server:{handlers:{
    GET:async({request})=>{try{const a=await authorizeFleet(request);if(!a.ok)return a.response;const q=new URL(request.url).searchParams;
      return noStoreJson(q.has("id")?await messageThread(a.account,a.user,{source:q.get("source"),id:q.get("id"),expectedDriverId:q.get("expectedDriverId")}):await messageSnapshot(a.account,a.user));}catch(e){return dispatchResponse(e);}},
    POST:async({request})=>{try{const a=await authorizeFleet(request);if(!a.ok)return a.response;return noStoreJson(await messageAction(a.account,a.user,await readJson(request)));}catch(e){return dispatchResponse(e);}}
  }}
});
