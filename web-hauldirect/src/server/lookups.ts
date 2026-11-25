// Public lookups the request form uses: ZIP code → "City, ST" and VIN → year / make / model (NHTSA vPIC).

const placeCache = new Map<string, string | null>();

export async function lookupZip(zip: string): Promise<string | null> {
  if (!/^\d{5}$/.test(zip)) return null;
  if (placeCache.has(zip)) return placeCache.get(zip) ?? null;
  try {
    const response = await fetch(`https://api.zippopotam.us/us/${zip}`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) {
      if (response.status === 404) placeCache.set(zip, null);
      return null;
    }
    const json = (await response.json()) as { places?: Array<{ "place name"?: string; "state abbreviation"?: string }> };
    const place = json.places?.[0];
    const label = place?.["place name"] && place["state abbreviation"] ? `${place["place name"]}, ${place["state abbreviation"]}` : null;
    placeCache.set(zip, label);
    return label;
  } catch {
    return null;
  }
}

export type VinDecode = { year: string; make: string; model: string; trim: string | null };

function titleCase(value: string): string {
  // NHTSA returns makes in capitals ("HONDA"); keep short brand acronyms (BMW, GMC, RAM) as they are.
  if (value.length <= 3) return value.toUpperCase();
  return value
    .toLowerCase()
    .split(/([\s-])/)
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join("");
}

export async function decodeVin(vin: string): Promise<VinDecode | null> {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return null;
  const response = await fetch(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`NHTSA answered ${response.status}`);
  const json = (await response.json()) as { Results?: Array<Record<string, string>> };
  const r = json.Results?.[0];
  if (!r || !r.ModelYear || !r.Make || !r.Model) return null;
  return { year: r.ModelYear, make: titleCase(r.Make), model: r.Model, trim: r.Trim ? r.Trim : null };
}
