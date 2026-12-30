import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { renderFleetDocument } from "./fleet-document";
import type { FleetLoad, Phase, Signoff } from "@/lib/fleet";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY8sAAAAASUVORK5CYII=","base64");
const jpeg=Uint8Array.from([255,216,255,217]);
const bytes=(input:Uint8Array)=>{const out=new ArrayBuffer(input.length);new Uint8Array(out).set(input);return out;};
const signoff=(phase:Phase):Signoff=>({signerName:"Fixture Customer",signedAt:"2026-12-30T10:00:00Z",signatureKey:"fleet/fixture/"+phase+"/signature.png",photos:[{id:"photo",key:"fleet/fixture/"+phase+"/photo.jpg",at:"2026-12-30T09:00:00Z",by:"fixture@example.invalid"}]});
const load={id:"fixture",reference:"FL-FIXTURE",status:"delivered",originCity:"Origin",originState:"NV",originStreet:"Fixture pickup",destCity:"Destination",destState:"CA",destStreet:"Fixture delivery",pickupDate:"2026-12-30",deliveryDate:"2026-12-30",equipment:"hotshot",shipmentKind:"freight",commodity:"Fixture cargo",freightWeightLbs:100,pickup:signoff("pickup"),delivery:signoff("delivery")} as FleetLoad;
const read=async(key:string)=>key.endsWith(".png")?{bytes:bytes(png),contentType:"image/png"}:{bytes:bytes(jpeg),contentType:"image/jpeg"};
describe("real signed fleet PDF renderer",()=>{
  it("renders parseable BOL and POD bytes with actual stored signature and evidence manifest",async()=>{
    for(const phase of ["pickup","delivery"] as const){
      const seen:string[]=[];
      const data=await renderFleetDocument(load,phase,async key=>{seen.push(key);return read(key);});
      const doc=await PDFDocument.load(data);
      expect(doc.getPageCount()).toBeGreaterThan(0);
      expect(doc.getTitle()).toContain(phase==="pickup"?"Bill of Lading":"Proof of Delivery");
      expect(seen).toEqual([load[phase].signatureKey,load[phase].photos[0].key]);
      expect(data.byteLength).toBeGreaterThan(1000);
    }
  });
  it("rejects missing image storage instead of issuing a completed document",async()=>{
    await expect(renderFleetDocument(load,"pickup",async()=>null)).rejects.toMatchObject({code:"document_unavailable"});
    await expect(renderFleetDocument(load,"pickup",async key=>key.endsWith(".png")?read(key):null)).rejects.toMatchObject({code:"document_unavailable"});
  });
});
