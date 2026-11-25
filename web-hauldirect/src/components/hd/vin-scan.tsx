import { Camera, Keyboard, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { GoldButton } from "@/components/hd/brand";
import { Field, TextInput } from "@/components/hd/fields";

type Decode = { year: string; make: string; model: string };

const VIN = /[A-HJ-NPR-Z0-9]{17}/i;

export function VinScan({ onUse }: { onUse: (vin: string, decoded: Decode | null) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [decoded, setDecoded] = useState<Decode | null>(null);
  const [decoding, setDecoding] = useState(false);

  useEffect(() => {
    if (manual) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const video = videoRef.current;
    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setDenied("This browser has no camera. Enter the VIN instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (!video || stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        timer = window.setInterval(() => void detect(video), 700);
      } catch {
        setDenied("Camera access is off. Allow it in Settings, or enter the VIN.");
      }
    })();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [manual]);

  async function detect(video: HTMLVideoElement) {
    const text = await readFrame(video);
    const vin = text?.toUpperCase().match(VIN)?.[0];
    if (!vin || vin === found) return;
    setFound(vin);
    setDecoding(true);
    try {
      const res = await fetch(`/api/vin/${vin}`);
      const body = (await res.json()) as { year?: string; make?: string; model?: string };
      setDecoded(body.year && body.make ? { year: body.year, make: body.make, model: body.model ?? "" } : null);
    } catch {
      setDecoded(null);
    } finally {
      setDecoding(false);
    }
  }

  async function useTyped() {
    const vin = typed.toUpperCase();
    if (!VIN.test(vin)) return;
    setDecoding(true);
    try {
      const res = await fetch(`/api/vin/${vin}`);
      const body = (await res.json()) as { year?: string; make?: string; model?: string };
      onUse(vin, body.year && body.make ? { year: body.year, make: body.make, model: body.model ?? "" } : null);
    } catch {
      onUse(vin, null);
    }
  }

  return (
    <div>
      {!manual && (
        <div className="relative overflow-hidden rounded-[22px] border border-[#C9A24B]/50 bg-[#0F1A2B]">
          <video ref={videoRef} playsInline muted className="aspect-[3/4] w-full object-cover" />
          <div className="pointer-events-none absolute inset-6 rounded-[18px] border-2 border-[#E8C979]/80" />
          <div className="animate-scan pointer-events-none absolute inset-x-8 h-0.5 bg-[#E8C979] shadow-[0_0_16px_#E8C979]" />
          {denied && (
            <div className="absolute inset-0 grid place-items-center bg-[#0A0C10]/80 p-6 text-center text-[14px] text-[#F4F1EA]/75">
              <p>{denied}</p>
            </div>
          )}
        </div>
      )}
      {found && !manual && (
        <div className="mt-4 rounded-[16px] border border-[#C9A24B]/40 bg-[#141A24] p-4">
          <p className="font-mono text-[15px] tracking-wider text-[#E8C979]">{found}</p>
          <p className="mt-1 text-[14px] text-[#F4F1EA]/70">
            {decoding ? "Decoding…" : decoded ? `${decoded.year} ${decoded.make} ${decoded.model}` : "VIN read. Decode didn't match a record."}
          </p>
          <GoldButton className="mt-4" onClick={() => onUse(found, decoded)} type="button">
            Use This Vehicle
          </GoldButton>
        </div>
      )}
      {manual ? (
        <div className="mt-2">
          <Field id="manualVin" label="VIN" hint="17 letters and numbers. I, O and Q are never used.">
            <TextInput id="manualVin" value={typed} autoCapitalize="characters" maxLength={17} onChange={(e) => setTyped(e.target.value.toUpperCase())} className="font-mono" />
          </Field>
          <GoldButton className="mt-4" type="button" loading={decoding} disabled={!VIN.test(typed)} onClick={() => void useTyped()}>
            Use This Vehicle
          </GoldButton>
        </div>
      ) : (
        <button type="button" onClick={() => setManual(true)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-[#C9A24B]/40 py-3 text-[15px] font-semibold text-[#E8C979]">
          <Keyboard className="size-4" /> Enter VIN Manually
        </button>
      )}
      {!found && !manual && !denied && (
        <p className="mt-3 flex items-center justify-center gap-2 text-[13px] text-[#F4F1EA]/50">
          <Camera className="size-4 text-[#C9A24B]" /> Point at the VIN barcode or plate. <Loader2 className="size-3.5 animate-spin" />
        </p>
      )}
    </div>
  );
}

async function readFrame(video: HTMLVideoElement): Promise<string | null> {
  const win = window as unknown as {
    BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> };
    TextDetector?: new () => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> };
  };
  try {
    if (win.BarcodeDetector) {
      const detector = new win.BarcodeDetector({ formats: ["code_39", "code_128", "qr_code", "data_matrix"] });
      const codes = await detector.detect(video);
      const hit = codes.map((code) => code.rawValue ?? "").find((value) => VIN.test(value));
      if (hit) return hit;
    }
    if (win.TextDetector) {
      const texts = await new win.TextDetector().detect(video);
      return texts.map((item) => item.rawValue ?? "").join(" ");
    }
  } catch {
    return null;
  }
  return null;
}
