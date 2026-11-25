import { jobStatusLabel } from "@/lib/haul";
import type { InspectionDraft } from "@/lib/haul";
import { flag, fsGet, getFile, str, num } from "@/server/store";
import type { FsDoc } from "@/server/store";
import type { serviceAccount } from "@/server/firebase";

type Account = NonNullable<ReturnType<typeof serviceAccount>>;

function ascii(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/[()\\]/g, (ch) => `\\${ch}`)
    .slice(0, 180);
}

function pdf(lines: string[]): ArrayBuffer {
  const commands = ["BT", "/F1 11 Tf", "50 760 Td", "14 TL"];
  for (const line of lines) commands.push(`(${ascii(line)}) Tj`, "T*");
  commands.push("ET");
  const stream = commands.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const encoded = new TextEncoder().encode(body);
  const copy = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(copy).set(encoded);
  return copy;
}

export async function signedInspectionPdf(
  account: Account,
  job: FsDoc,
  phase: "pickup" | "delivery",
): Promise<ArrayBuffer | null> {
  const inspection = await fsGet(account, "inspections", `${job.id}__${phase}`);
  if (!inspection || !flag(inspection, "signed")) return null;
  let draft: Partial<InspectionDraft> = {};
  try {
    draft = JSON.parse(str(inspection, "draftJson")) as Partial<InspectionDraft>;
  } catch {
    draft = {};
  }
  const signature = await getFile(`inspections/${job.id}/${phase}/signature.png`);
  const lines = [
    "HaulDirect inspection report",
    `${phase === "pickup" ? "Pickup" : "Delivery"}  ${str(job, "reference")}`,
    `${num(job, "vehicleYear")} ${str(job, "vehicleMake")} ${str(job, "vehicleModel")}`,
    str(job, "vin") ? `VIN ${str(job, "vin")}` : "VIN not recorded",
    `Status ${jobStatusLabel(str(job, "jobStatus") || "confirmed")}`,
    "",
    `Signed by ${str(inspection, "signerName") || draft.signerName || "—"}`,
    `Signed at ${str(inspection, "signedAt") || "—"}`,
    signature ? "Signature image is on file with this inspection." : "Signature image was not stored.",
    `Odometer ${draft.odometer || "—"}    Fuel ${draft.fuel || "—"}    Keys ${draft.keys ? "yes" : "not marked"}`,
    `Place ${draft.locationLabel || "—"}`,
    draft.latitude ? `Coordinates ${draft.latitude}, ${draft.longitude} (${draft.locationSource || "recorded"})` : "Coordinates not captured",
    draft.arrivalNote ? `Note ${draft.arrivalNote}` : "",
    "",
    "Checklist",
    ...(draft.checklist ?? []).map((item) => `${item.ok === true ? "OK" : item.ok === false ? "NO" : "--"}  ${item.label}`),
    "",
    "Damage marks",
    ...(draft.pins ?? []).map((pin) => `${pin.kind} at ${Math.round(pin.x)}%, ${Math.round(pin.y)}%  ${pin.note}`),
    (draft.pins ?? []).length === 0 ? "None marked" : "",
    "",
    `Photos on file: ${(draft.photos ?? []).map((photo) => photo.label).join(", ") || "none"}`,
    "",
    "This report was generated from the signed inspection. It is not a substitute for the photos.",
  ];
  return pdf(lines.filter((line) => line !== undefined));
}
