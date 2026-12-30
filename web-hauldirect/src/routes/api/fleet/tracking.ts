import { createFileRoute } from "@tanstack/react-router";
import { readJson } from "@/server/api-input";
import { dispatchResponse } from "@/server/dispatch";
import { authorizeFleet } from "@/server/fleet";
import { noStoreJson } from "@/server/operator-auth";
import { trackingSnapshot, writeLocation } from "@/server/tracking";
export const Route = createFileRoute("/api/fleet/tracking")({
  server:{handlers:{
    GET:async({request})=>{try{const auth=await authorizeFleet(request);if(!auth.ok)return auth.response;
      return noStoreJson(await trackingSnapshot(auth.account,auth.user));}catch(e){return dispatchResponse(e);}},
    POST:async({request})=>{try{const auth=await authorizeFleet(request);if(!auth.ok)return auth.response;
      await writeLocation(auth.account,auth.user,await readJson(request));return noStoreJson({ok:true});}catch(e){return dispatchResponse(e);}}
  }}
});
