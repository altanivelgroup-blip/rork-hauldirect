import { renderSVG } from "uqr";

export function QrMark({ value, label }: { value: string; label: string }) {
  const svg = renderSVG(value, {
    ecc: "M",
    border: 2,
    pixelSize: 8,
    blackColor: "#E8C979",
    whiteColor: "#141A24",
  });
  return (
    <div className="rounded-[18px] border border-[#C9A24B]/40 bg-[#141A24] p-4">
      <p className="text-[11px] font-semibold tracking-[0.22em] text-[#E8C979]">{label}</p>
      <div
        className="mx-auto mt-3 w-full max-w-[220px] [&_svg]:h-auto [&_svg]:w-full"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}
