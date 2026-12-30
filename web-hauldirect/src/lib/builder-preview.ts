// Local-only review data. This module has no Firebase, fetch, storage or auth dependencies.
import { EQUIPMENT, OWNER_DRIVER, LOAD_STATUSES, emptySignoff, ratePerMileCents } from "@/lib/fleet";
import type { FleetLoad, FleetSnapshot } from "@/lib/fleet";
import { missingEvidenceForAdvance } from "@/lib/evidence";
import { dispatchEditPatch } from "@/lib/dispatch-edit";
import { FREIGHT_NUMBERS, kindOf, readiness, loadAssignment, shipmentPayload } from "@/lib/shipment-creation";

export function builderSnapshot(): FleetSnapshot {
  return { me: { role: "owner", driverId: OWNER_DRIVER, name: "Builder preview" },
    units: [{ id:"preview-truck-1", kind:"truck", unitNumber:"HD-01", specs:"Sample truck", status:"available", driverId:OWNER_DRIVER, onLoad:false }],
    loads:[], drivers:[], kpis:{activeLoads:0,availableTrucks:1,gross30Cents:0,avgRatePerMileCents:0},
    invoices:[], leads:[], profile:null, sending:{email:false,sms:false} };
}

export function builderAction(data: FleetSnapshot, body: Record<string, unknown>): FleetSnapshot {
  const s = (key: string) => typeof body[key] === "string" ? (body[key] as string).trim() : "";
  const next = structuredClone(data);
  const unit = next.units.find(u => u.id === s("id"));
  const load = next.loads.find(l => l.id === s("id"));
  switch (body.action) {
    case "createLoad": {
      const kind = kindOf(body.shipmentKind);
      if (!kind) throw new Error("Select a shipment type.");
      const values = Object.fromEntries(Object.entries(body).map(([key,value]) => [key,String(value ?? "")]));
      values.rate = String(Number(body.rateCents)/100);
      const trucks = data.units.filter(u => u.kind === "truck");
      const assignment = loadAssignment(values,trucks,data,false);
      if (readiness(values,kind,"en",assignment).some(c => !c.ok)) throw new Error("Complete the required shipment fields.");
      const cleaned = shipmentPayload(values,kind);
      const text = (key:string) => (cleaned[key] || "").trim();
      const load: FleetLoad = {
        id: "preview-"+crypto.randomUUID(), reference:"TEST-"+String(next.loads.length+1).padStart(4,"0"),
        shipmentKind:kind, originBusiness:text("originBusiness"), originStreet:text("originStreet"), originZip:text("originZip"),
        originContactName:text("originContactName"), originContactPhone:text("originContactPhone"),
        destBusiness:text("destBusiness"), destStreet:text("destStreet"), destZip:text("destZip"),
        destContactName:text("destContactName"), destContactPhone:text("destContactPhone"),
        vehicleTrim:text("vehicleTrim"),vehicleBody:text("vehicleBody"),vehicleDrive:text("vehicleDrive"),vehicleColor:text("vehicleColor"),
        odometer:text("odometer"),vehicleCondition:text("vehicleCondition"),transportNotes:text("transportNotes"),
        originCity:text("originCity"), originState:text("originState").toUpperCase(), destCity:text("destCity"), destState:text("destState").toUpperCase(),
        pickupDate:text("pickupDate"),pickupStart:text("pickupStart"),pickupEnd:text("pickupEnd"),deliveryDate:text("deliveryDate"),deliveryStart:text("deliveryStart"),deliveryEnd:text("deliveryEnd"),
        equipment:EQUIPMENT.find(e=>e===text("equipment"))!, vin:text("vin").toUpperCase(),year:text("year"),make:text("make"),model:text("model"),commodity:text("commodity"),
        ...(kind==="freight" ? {freightCategory:text("freightCategory"),...Object.fromEntries(FREIGHT_NUMBERS.map(([key])=>[key,Number(text(key)||0)]))}:{}),
        rateCents:Number(body.rateCents),loadedMiles:Number(body.loadedMiles),deadheadMiles:Number(body.deadheadMiles),
        truckId:assignment.truckId,driverId:assignment.driverId,status:"booked",
        contact:{name:s("contactName"),email:s("contactEmail"),phone:s("contactPhone"),lang:body.contactLang==="es"?"es":"en",autoSend:false},
        invoiceId:"",pickup:emptySignoff(),delivery:emptySignoff(),
      };
      next.loads.push(load); break;
    }
    case "addUnit":
      if (!s("unitNumber") || (body.kind!=="truck" && body.kind!=="trailer")) throw new Error("Enter an equipment number.");
      next.units.push({id:"preview-"+crypto.randomUUID(),kind:body.kind,unitNumber:s("unitNumber"),specs:s("specs"),status:"available",driverId:OWNER_DRIVER,onLoad:false}); break;
    case "unitStatus":
      if (!unit || (body.status!=="available" && body.status!=="maintenance")) throw new Error("Invalid equipment.");
      unit.status=body.status; break;
    case "assign": {
      const truck=next.units.find(u=>u.id===s("truckId")&&u.kind==="truck"&&u.status!=="maintenance");
      const driverId=s("driverId");
      if (!load || load.status==="delivered" || !truck || (driverId!==OWNER_DRIVER&&!next.drivers.some(d=>d.id===driverId))) throw new Error("Select an available preview truck and active driver.");
      load.truckId=truck.id;load.driverId=driverId;break;
    }
    case "editDispatch":
      if (data.me.role!=="owner" || !load || Object.keys(body).some(k=>!["action","id","before","changes"].includes(k))) throw new Error("Only the operator can edit a shipment.");
      Object.assign(load,dispatchEditPatch(load,body.before,body.changes));break;
    case "advance":
      if (!load || load.status!==s("from") || missingEvidenceForAdvance(load)) throw new Error("The required pickup or delivery evidence has not been recorded.");
      const status=LOAD_STATUSES[LOAD_STATUSES.indexOf(load.status)+1];
      if(!status) throw new Error("This shipment is already delivered.");
      load.status=status;
      break;
    default: throw new Error("This action requires a connected operator account. No live action was taken.");
  }
  next.units.forEach(u=>u.onLoad=next.loads.some(l=>l.truckId===u.id&&l.status!=="delivered"));
  const miles=next.loads.reduce((sum,l)=>sum+l.loadedMiles+l.deadheadMiles,0);
  next.kpis={activeLoads:next.loads.filter(l=>l.status!=="delivered").length,availableTrucks:next.units.filter(u=>u.kind==="truck"&&u.status==="available"&&!u.onLoad).length,gross30Cents:0,
    avgRatePerMileCents:ratePerMileCents({rateCents:next.loads.reduce((sum,l)=>sum+l.rateCents,0),loadedMiles:miles,deadheadMiles:0})};
  return next;
}

