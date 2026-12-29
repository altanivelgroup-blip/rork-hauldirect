import { createFileRoute, Link } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { Wordmark } from "@/components/hd/brand";
import { OperatorBackdrop, useOperatorSession } from "@/components/hd/operator-shell";
import {OperatorChannel} from "@/components/hd/fleet/phase5-channel";

const loadPilot=createServerFn({method:"GET"}).handler(async()=>{
  const {phase5Settings}=await import("@/server/driver-phase5");
  if(!phase5Settings(process.env))return null;
  const {publicConfig}=await import("@/server/firebase");
  return publicConfig().firebase;
});
export const Route=createFileRoute("/operator/phase5")({
  loader:()=>loadPilot(),
  head:()=>({meta:[{title:"Phase 5 test channel · HaulDirect"},{name:"robots",content:"noindex,nofollow"}]}),
  component:Phase5Page,
});
function Phase5Page(){
  const firebase=Route.useLoaderData();
  const {session}=useOperatorSession(firebase);
  return <OperatorBackdrop><div className="min-h-dvh">
    {!firebase?<div className="mx-auto max-w-md p-8"><Wordmark size="md"/><h1 className="mt-5 text-2xl font-bold">Phase 5 test channel unavailable</h1><p className="mt-2 text-sm">This preview is not configured for the designated test channel.</p><Link to="/dashboard" className="mt-4 block text-hd-gold-hi">Back to dashboard</Link></div>:
    session.status==="operator"?<><OperatorChannel key={session.user.uid} user={session.user}/><div className="mx-auto max-w-4xl px-5 pb-8 sm:px-8"><Link to="/dashboard" className="text-sm text-hd-gold-hi">Back to dispatch dashboard</Link></div></>:<div className="mx-auto max-w-md p-8"><h1 className="text-2xl font-bold">Authorized test operator only</h1><Link to="/operator/sign-in" className="mt-4 block text-hd-gold-hi">Operator sign in</Link></div>}
  </div></OperatorBackdrop>;
}
