import { createFileRoute } from "@tanstack/react-router";
import { authorizeFleet } from "@/server/fleet";
import { readConversation, sendFleetMessage } from "@/server/fleet-messaging";
import { readJson } from "@/server/api-input";
import { dispatchResponse } from "@/server/dispatch";
import { noStoreJson } from "@/server/operator-auth";

export const Route=createFileRoute("/api/fleet/messages")({server:{handlers:{
  GET:async({request})=>{try{const auth=await authorizeFleet(request);if(!auth.ok)return auth.response;return noStoreJson(await readConversation(auth.account,auth.user,new URL(request.url).searchParams.get("loadId")));}catch(error){return dispatchResponse(error);}},
  POST:async({request})=>{try{const auth=await authorizeFleet(request);if(!auth.ok)return auth.response;return noStoreJson(await sendFleetMessage(auth.account,auth.user,await readJson(request)));}catch(error){return dispatchResponse(error);}},
}}});
