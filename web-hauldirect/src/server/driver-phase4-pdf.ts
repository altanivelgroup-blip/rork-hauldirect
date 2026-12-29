import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { Phase4DocumentData, Phase4VerifiedImage } from "./driver-phase4";

/** Pilot evidence report. Standard fonts; preserve printable Latin characters,
 * replace unsupported characters, and never interpolate raw markup or URLs. */
function line(v: unknown, max = 105) {
  return (typeof v === "string" ? v : "").replace(/[^\x20-\x7e\xa0-\xff]/g, " ").trim().slice(0, max);
}

export const MAX_PHASE4_PDF_BYTES = 3_800_000;

export async function renderPhase4Pdf(data: Phase4DocumentData, signature: Phase4VerifiedImage, photos: Phase4VerifiedImage[]) {
  const all = [signature, ...photos];
  if (all.reduce((sum, img) => sum + img.bytes.byteLength, 0) > 3_500_000) throw new Error("document_too_large");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(data.phase === "pickup" ? "HaulDirect TEST Bill of Lading" : "HaulDirect TEST Proof of Delivery");
  pdf.setProducer("HaulDirect Phase 4 pilot");
  const header = (page: ReturnType<PDFDocument["addPage"]>, subtitle: string) => {
    page.drawRectangle({x:0,y:708,width:612,height:84,color:rgb(.055,.065,.09)});
    page.drawText("HAULDIRECT", {x:40,y:754,size:20,font:bold,color:rgb(.84,.68,.30)});
    page.drawText(subtitle,{x:40,y:730,size:12,font,color:rgb(1,1,1)});
    page.drawText("TEST RECORD — NOT FOR LIVE TRANSPORT", {x:40,y:690,size:10,font:bold,color:rgb(.6,.15,.1)});
  };
  const page = pdf.addPage([612,792]);
  header(page, data.phase === "pickup" ? "Bill of Lading (BOL)" : "Proof of Delivery (POD)");
  let y=661;
  const field=(label:string,value:string)=>{
    page.drawText(label,{x:40,y,size:10,font:bold,color:rgb(.31,.32,.36)});
    page.drawText(line(value)||"Not recorded",{x:40,y:y-16,size:12,font,color:rgb(.06,.07,.10),maxWidth:530});
    y-=42;
  };
  field("Shipment reference",data.reference);
  field("Cargo",data.cargo);
  if(data.vin) field("Vehicle VIN",data.vin);
  field("Pickup",data.origin);
  field("Delivery",data.destination);
  field("Recorded signer",data.signerName);
  field("Signed at (UTC)",data.signedAt);
  field("Photo evidence",String(photos.length)+" stored image(s); appended to this report");
  const sig=await pdf.embedPng(signature.bytes);
  const scale=Math.min(520/sig.width,115/sig.height,1);
  page.drawText("Recorded signature",{x:40,y,size:10,font:bold});
  page.drawRectangle({x:40,y:y-130,width:532,height:118,borderColor:rgb(.7,.7,.7),borderWidth:1});
  page.drawImage(sig,{x:46,y:y-125,width:sig.width*scale,height:sig.height*scale});
  page.drawText("Pilot evidence only. No payment or dispatch authorization.",{x:40,y:30,size:10,font});
  for(let i=0;i<photos.length;i++){
    const image=await pdf.embedJpg(photos[i].bytes);
    const pic=pdf.addPage([612,792]);header(pic,`Photo evidence ${i+1} / ${photos.length}`);
    pic.drawText(line(data.reference)+" · "+line(photos[i].at),{x:40,y:660,size:11,font});
    const scale=Math.min(532/image.width,550/image.height,1);
    pic.drawImage(image,{x:40+(532-image.width*scale)/2,y:80+(550-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
  }
  const bytes=await pdf.save();
  if(bytes.byteLength>MAX_PHASE4_PDF_BYTES) throw new Error("document_too_large");
  const copy=new ArrayBuffer(bytes.byteLength);new Uint8Array(copy).set(bytes);return copy;
}
