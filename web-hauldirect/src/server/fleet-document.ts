import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { FleetLoad, Phase } from "@/lib/fleet";
import { fleetDocumentReady, MAX_FLEET_PDF_BYTES } from "@/lib/fleet-documents";
import { DispatchError } from "@/server/dispatch";
import { getFile } from "@/server/store";

const unavailable = () => new DispatchError("Signed evidence is unavailable or invalid. Open the evidence record and retry.", "document_unavailable", 409);
type Reader = typeof getFile;
export async function renderFleetDocument(load: FleetLoad, phase: Phase, read: Reader = getFile): Promise<ArrayBuffer> {
  if (!fleetDocumentReady(load, phase)) throw unavailable();
  const signed = load[phase];
  const signature = await read(signed.signatureKey);
  if (!signature || signature.contentType !== "image/png" || signature.bytes.byteLength > 4_500_000) throw unavailable();
  const title = phase === "pickup" ? "Bill of Lading (BOL) - Pickup" : "Proof of Delivery (POD) - Delivery";
  const pdf = await PDFDocument.create();
  pdf.setTitle(title + " - " + load.reference);
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const safe = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7E]/g,"?");
  let page = pdf.addPage([612,792]), y = 744;
  const ink = rgb(0.09,0.11,0.15);
  const line = (value: string, strong = false, size = 11) => {
    const face = strong ? bold : font;
    let remaining = safe(value || "-");
    while (remaining.length) {
      let end = remaining.length;
      while (end > 1 && face.widthOfTextAtSize(remaining.slice(0,end),size)>516) end--;
      if (end < remaining.length && remaining.lastIndexOf(" ",end)>0) end = remaining.lastIndexOf(" ",end);
      if (y < 60) { page=pdf.addPage([612,792]); y=744; }
      page.drawText(remaining.slice(0,end),{x:48,y,size,font:face,color:ink});
      remaining=remaining.slice(end).trimStart(); y-=size+5;
    }
  };
  line("HaulDirect",true,18); line(title,true,16); line("Shipment reference: "+load.reference,true);
  line("Pickup: "+[load.originBusiness,load.originStreet,load.originCity,load.originState,load.originZip].filter(Boolean).join(", "));
  line("Scheduled pickup: "+[load.pickupDate,load.pickupStart,load.pickupEnd].filter(Boolean).join(" "));
  line("Delivery: "+[load.destBusiness,load.destStreet,load.destCity,load.destState,load.destZip].filter(Boolean).join(", "));
  line("Scheduled delivery: "+[load.deliveryDate,load.deliveryStart,load.deliveryEnd].filter(Boolean).join(" "));
  line("Cargo: "+([load.year,load.make,load.model,load.commodity].filter(Boolean).join(" ")||"Not recorded"));
  if(load.vin) line("VIN: "+load.vin);
  if(load.shipmentKind==="freight") {
    line("Freight: "+[load.freightCategory,load.freightWeightLbs?load.freightWeightLbs+" lb":"",load.freightPieces?load.freightPieces+" pieces":"",load.freightPallets?load.freightPallets+" pallets":""].filter(Boolean).join(" | "));
    if(load.freightLengthIn||load.freightWidthIn||load.freightHeightIn) line("Dimensions (in): "+[load.freightLengthIn||"-",load.freightWidthIn||"-",load.freightHeightIn||"-"].join(" x "));
  }
  line("Equipment type: "+load.equipment);
  if(load.transportNotes) line("Shipment notes: "+load.transportNotes);
  y-=8; line("Recorded "+(phase==="pickup"?"shipper":"receiver")+" sign-off",true,13);
  line("Signer: "+signed.signerName); line("Signed at (UTC): "+signed.signedAt);
  line(signed.photoConfirmedAt ? "Photo review recorded at (UTC): "+signed.photoConfirmedAt : "Photo review confirmation not recorded (legacy sign-off).");
  let stamp;
  try { stamp=await pdf.embedPng(signature.bytes); } catch { throw unavailable(); }
  if(stamp.width>8192||stamp.height>8192) throw unavailable();
  const scale=Math.min(330/stamp.width,92/stamp.height,1);
  if(y<130){page=pdf.addPage([612,792]);y=744;}
  page.drawImage(stamp,{x:48,y:y-stamp.height*scale,width:stamp.width*scale,height:stamp.height*scale}); y-=stamp.height*scale+20;
  line("Evidence manifest - "+signed.photos.length+" photo(s)",true,13);
  // The original photos remain independently accessible in the protected evidence record.
  // A manifest PDF stays within Vercel's response limit even when 12 large images are present.
  line("Original photos are retained separately in the signed shipment evidence.");
  for(const photo of signed.photos) {
    const file=await read(photo.key);
    const bytes=file&&new Uint8Array(file.bytes);
    if(!file||file.contentType!=="image/jpeg"||!bytes||bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255) throw unavailable();
    line("Photo "+photo.id+" | Captured (UTC): "+photo.at);
  }
  line("Generated from the current shipment record and stored sign-off.");
  const bytes=await pdf.save();
  if(bytes.byteLength>MAX_FLEET_PDF_BYTES) throw new DispatchError("Document exceeds the secure download limit.", "document_too_large",413);
  const result=new ArrayBuffer(bytes.byteLength); new Uint8Array(result).set(bytes); return result;
}
