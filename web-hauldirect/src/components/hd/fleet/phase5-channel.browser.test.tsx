import {render} from "vitest-browser-react";
import {expect,it} from "vitest";
import type {User} from "firebase/auth";
import {OperatorChannel} from "./phase5-channel";
const user={uid:"synthetic-operator"} as User;
const base={ok:true,version:1,mode:"phase5_comms_pilot",projectId:"hauldirect-16e5a",role:"dispatch"};
const a={id:"load-a",driverId:"driver-a",reference:"HD-TEST-A",driverName:"TEST Driver A",status:"en_route"};
const b={id:"load-b",driverId:"driver-b",reference:"HD-TEST-B",driverName:"TEST Driver B",status:"en_route"};
const list=(assignments=[a,b])=>({...base,assignments});
const msg=(text:string,sender="driver",id="m-1")=>({id,sender,text,at:new Date().toISOString()});
function thread(assignment=a,messages=[msg("TEST incoming")],state="off",age=0){
  const now=Date.now();return {...base,observedAt:now,assignment,messages,gps:{state,lease:null,fix:state==="live"?{latitude:36,longitude:-115,accuracy:17,capturedAt:now-age,receivedAt:now-age}:null}};
}
type Fetcher=(user:User,path:string,init?:RequestInit)=>Promise<unknown>;
it("renders real test channel component, sends a reply and switches to Spanish",async()=>{
  const sends:Record<string,unknown>[]=[];
  const request:Fetcher=async(_u,path,init)=>{
    if(init?.method==="POST"){sends.push(JSON.parse(String(init.body)));return thread(a,[msg("TEST incoming"),msg("TEST reply","dispatch","m-2")]);}
    return path.includes("?id=")?thread():list();
  };
  const ui=await render(<OperatorChannel user={user} request={request}/>);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-a");
  await expect.element(ui.getByText("TEST incoming")).toBeVisible();
  await ui.getByRole("textbox",{name:"Message"}).fill("TEST reply");
  await ui.getByRole("button",{name:"Send message"}).click();
  await expect.element(ui.getByText("TEST reply")).toBeVisible();
  expect(sends).toHaveLength(1);expect(sends[0]).toMatchObject({action:"message",id:"load-a",driverId:"driver-a",text:"TEST reply"});
  await ui.getByRole("button",{name:"Español"}).click();
  await expect.element(ui.getByRole("heading",{name:"Comunicaciones de despacho"})).toBeVisible();
});
it("a send cancels a slow refresh and a late refresh cannot overwrite the accepted message",async()=>{
  let hold=false,resolvePoll:((v:unknown)=>void)|undefined,signal:AbortSignal|undefined;
  const request:Fetcher=async(_u,path,init)=>{
    if(init?.method==="POST")return thread(a,[msg("New confirmed reply","dispatch","new")]);
    if(path.includes("?id="))return thread();
    if(hold){signal=init?.signal??undefined;return new Promise(r=>resolvePoll=r);}
    return list();
  };
  const ui=await render(<OperatorChannel user={user} request={request}/>);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-a");
  await expect.element(ui.getByText("TEST incoming")).toBeVisible();
  await ui.getByRole("textbox",{name:"Message"}).fill("New confirmed reply");
  hold=true;await ui.getByRole("button",{name:"Refresh test channel"}).click();
  await expect.element(ui.getByText("Refreshing connection…")).toBeVisible();
  await ui.getByRole("button",{name:"Send message"}).click();
  await expect.element(ui.getByText("New confirmed reply")).toBeVisible();
  expect(signal?.aborted).toBe(true);resolvePoll?.(list());
  await expect.element(ui.getByText("New confirmed reply")).toBeVisible();
  await expect.element(ui.getByText("TEST incoming")).not.toBeInTheDocument();
});
it("changing shipments cancels an older thread read and drops prior messages",async()=>{
  let hold=false,resolvePoll:((v:unknown)=>void)|undefined,signal:AbortSignal|undefined;
  const request:Fetcher=async(_u,path,init)=>{
    if(path.includes("id=load-b"))return thread(b,[msg("TEST B message")]);
    if(path.includes("id=load-a")){if(hold){signal=init?.signal??undefined;return new Promise(r=>resolvePoll=r);}return thread();}
    return list();
  };
  const ui=await render(<OperatorChannel user={user} request={request}/>);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-a");
  await expect.element(ui.getByText("TEST incoming")).toBeVisible();
  hold=true;await ui.getByRole("button",{name:"Refresh test channel"}).click();
  await expect.poll(()=>Boolean(resolvePoll)).toBe(true);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-b");
  await expect.element(ui.getByText("TEST B message")).toBeVisible();expect(signal?.aborted).toBe(true);
  resolvePoll?.(thread(a,[msg("STALE A message")]));
  await expect.element(ui.getByText("STALE A message")).not.toBeInTheDocument();
  await expect.element(ui.getByText("TEST B message")).toBeVisible();
});
it("GPS expires locally even without a new poll",async()=>{
  const request:Fetcher=async(_u,path)=>path.includes("?id=")?thread(a,[],"live",89_100):list();
  const ui=await render(<OperatorChannel user={user} request={request}/>);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-a");
  await expect.element(ui.getByText("Recent GPS fix")).toBeVisible();
  await expect.element(ui.getByText("36.00000, -115.00000")).toBeVisible();
  await expect.element(ui.getByText("Location expired")).toBeVisible();
  await expect.element(ui.getByText("36.00000, -115.00000")).not.toBeInTheDocument();
});
it("malformed role response never renders private messages",async()=>{
  const request:Fetcher=async(_u,path)=>path.includes("?id=")?{...thread(a,[msg("PRIVATE")]),role:"driver"}:list();
  const ui=await render(<OperatorChannel user={user} request={request}/>);
  await ui.getByLabelText("Assigned test shipment").selectOptions("load-a");
  await expect.element(ui.getByRole("alert")).toBeVisible();
  await expect.element(ui.getByText("PRIVATE")).not.toBeInTheDocument();
});
