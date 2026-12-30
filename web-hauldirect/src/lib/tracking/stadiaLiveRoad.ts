import type { RouteCoordinate } from "./stadiaPreviewRoute";
import { requestStadiaPreviewRoute } from "./stadiaPreviewRoute";

type Dict = Record<string, unknown>;
const record = (v: unknown): Dict => v && typeof v === "object" && !Array.isArray(v) ? v as Dict : {};
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
export type PlannedStop = { street: string; city: string; state: string; zip: string; coordinate?: RouteCoordinate };
export type PlannedRoad = { points: RouteCoordinate[]; cityLevel: boolean };
// Fixed geography for explicit legacy location codes only; no fallback shipment data.
const LEGACY_CITIES: Record<string,[string,string]> = {LAX:["Los Angeles","CA"],LAS:["Las Vegas","NV"],PHX:["Phoenix","AZ"],SEA:["Seattle","WA"],DEN:["Denver","CO"],DAL:["Dallas","TX"],CHI:["Chicago","IL"],ATL:["Atlanta","GA"],MIA:["Miami","FL"],NYC:["New York","NY"],SLC:["Salt Lake City","UT"],HOU:["Houston","TX"]};
export function validStopCoordinate(lat: unknown, lng: unknown): RouteCoordinate | undefined {
  return typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? [lat, lng] : undefined;
}
/** Read only canonical stop fields. Never use fallback/demo coordinates or driver GPS. */
export function readPlannedStop(raw: Dict, kind: "pickup" | "delivery"): PlannedStop {
  const legacy = kind === "pickup" ? "origin" : "destination";
  const nested = [record(raw[kind]), record(record(raw.freight)[kind]), record(raw[legacy]), record(raw[kind+"Location"]),
    record(raw[kind+"Address"]), record(raw[legacy+"Address"])];
  const pick = (fields: string[]) => fields.map(k => text(raw[k])).find(Boolean) || "";
  const from = (fields: string[]) => nested.flatMap(o => fields.map(k => text(o[k]))).find(Boolean) || "";
  const candidate = pick([kind+"Address", kind+"Street", legacy+"Address"]) || from(["address","street","streetAddress","formattedAddress"]);
  // Only parse a complete, comma-separated US address if it is actually stored.
  const full = candidate.match(/^\s*(\d[^,]*),\s*([^,]+),?\s+([A-Z]{2})\s*(\d{5}(?:-\d{4})?)?(?:\s*,?\s*(?:USA|US|United States))?\s*$/i);
  // Freight forms can store "City, ST" in the stop address. Only accept
  // an explicit city/state pair, never a facility name or a lone airport code.
  const place = [candidate, text(raw[kind+"Location"]), text(raw[kind]), text(raw[legacy])]
    .map(value => value.match(/^([A-Za-z][A-Za-z .'-]*),\s*([A-Z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/i))
    .find(Boolean);
  const cityValue = pick([kind+"City", legacy+"City"]) || from(["city"]);
  const rawLegacy = text(raw[legacy]);
  const legacyCode = LEGACY_CITIES[rawLegacy.toUpperCase()];
  const explicit = cityValue || full?.[2]?.trim() || place?.[1]?.trim() || "";
  const [cityPart,statePart] = explicit.split(",").map(v=>v.trim());
  const codedCity=LEGACY_CITIES[cityPart?.toUpperCase() ?? ""];
  const city = codedCity?.[0] || cityPart || full?.[2]?.trim() || (candidate && legacyCode ? legacyCode[0]:"") || "";
  const state = pick([kind+"State", legacy+"State"]) || from(["state", "region"])
    || (/^[A-Z]{2}$/i.test(statePart??"")?statePart:"")
    || full?.[3] || place?.[2] || codedCity?.[1] || (legacyCode && normalize(legacyCode[0])===normalize(city)?legacyCode[1]:"");
  const zip = pick([kind+"Zip", kind+"ZipCode", legacy+"Zip"]) || from(["zip","zipCode","postalCode"]) || full?.[4] || place?.[3] || "";
  const street = /^\s*\d+/.test(candidate) && /[a-z]/i.test(candidate) ? (full?.[1]??candidate).trim() : "";
  const coordinate = validStopCoordinate(raw[kind+"Lat"], raw[kind+"Lng"])
    ?? validStopCoordinate(raw[kind+"Latitude"], raw[kind+"Longitude"])
    ?? validStopCoordinate(raw[legacy+"Lat"], raw[legacy+"Lng"])
    ?? validStopCoordinate(raw[legacy+"Latitude"], raw[legacy+"Longitude"])
    ?? nested.flatMap(o => [validStopCoordinate(o.lat, o.lng ?? o.lon), validStopCoordinate(o.latitude, o.longitude),
      validStopCoordinate(record(o.coordinates).lat, record(o.coordinates).lng),
      validStopCoordinate(record(o.coordinates).latitude, record(o.coordinates).longitude)]).find(Boolean);
  return { street, city, state, zip, coordinate };
}
export const stopUsable = (s: PlannedStop) => !!s.coordinate || (!!s.city && !!s.state);
type Geocode = { geometry?: { coordinates?: unknown[] }; properties?: { layer?: string; region_a?: string; region?: string; confidence?: number; match_type?: string; housenumber?: string; locality?: string; name?: string; postalcode?: string } };
const normalize = (s?: string) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function readGeocodedStop(result: unknown, stop: PlannedStop): RouteCoordinate {
  const features = (result as { features?: Geocode[] } | null)?.features;
  if (!Array.isArray(features)) throw new Error("Stop geocoding unavailable");
  for (const feature of features) {
    const p = feature.properties, coords = feature.geometry?.coordinates;
    if (!p || !coords || ![p.region_a,p.region].some(s=>normalize(s)===normalize(stop.state))) continue;
    if (!stop.street && ![p.locality,p.name].some(s=>normalize(s)===normalize(stop.city))) continue;
    const zipMatch = !!stop.zip && !!p.postalcode && stop.zip.slice(0,5)===p.postalcode.slice(0,5);
    const cityMatch = !!p.locality && normalize(p.locality)===normalize(stop.city);
    if (stop.street && (p.layer !== "address" || (!cityMatch && !zipMatch) || p.match_type === "fallback"
      || (typeof p.confidence === "number" && p.confidence < 0.8)
      || (stop.street.match(/^\s*(\d+)/)?.[1] !== undefined && normalize(p.housenumber) !== normalize(stop.street.match(/^\s*(\d+)/)?.[1])))) continue;
    if (!stop.street && !["locality","localadmin"].includes(p.layer ?? "")) continue;
    const coordinate = validStopCoordinate(coords[1],coords[0]);
    if (coordinate) return coordinate;
  }
  throw new Error("Stop could not be verified");
}
const geocodes = new Map<string, Promise<RouteCoordinate>>();
function geocodeStop(stop: PlannedStop): Promise<RouteCoordinate> {
  if (stop.coordinate) return Promise.resolve(stop.coordinate);
  if (!stopUsable(stop)) return Promise.reject(new Error("Missing shipment stop"));
  const query = [stop.street,stop.city,[stop.state,stop.street ? stop.zip : ""].filter(Boolean).join(" "),"USA"].filter(Boolean).join(", ");
  const key = JSON.stringify([query,!!stop.street]);
  const prior = geocodes.get(key);
  if (prior) return prior;
  const request = (async () => {
    const params = new URLSearchParams({text:query,"boundary.country":"US",size:"5"});
    // Search full addresses without excluding merged features. The response
    // still has to pass readGeocodedStop's strict address checks.
    if (!stop.street) params.set("layers","locality,localadmin");
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),20_000);
    try {
      const r = await fetch("https://api.stadiamaps.com/geocoding/v1/search?"+params,{
        signal:controller.signal,credentials:"omit",referrerPolicy:"strict-origin-when-cross-origin",
      });
      if (!r.ok) throw new Error("Stadia geocoding HTTP "+r.status);
      return readGeocodedStop(await r.json(),stop);
    } finally {clearTimeout(timer);}
  })();
  geocodes.set(key,request); return request;
}
export type RoadIssue = "Pickup stop missing"|"Delivery stop missing"|"Pickup address not verified"|"Delivery address not verified"|"Pickup lookup failed"|"Delivery lookup failed"|"Mapping access denied"|"Mapping quota reached"|"Same stop coordinates"|"Road routing failed";
class RoadLookupError extends Error {
  readonly issue:RoadIssue;
  constructor(issue:RoadIssue){super(issue);this.issue=issue;}
}
function providerIssue(error:unknown):RoadIssue|undefined {
  const message=error instanceof Error ? error.message : "";
  if (/HTTP (401|403)\b/.test(message)) return "Mapping access denied";
  if (/HTTP 429\b/.test(message)) return "Mapping quota reached";
}
export function roadIssue(error:unknown):RoadIssue {
  return error instanceof RoadLookupError ? error.issue : "Road routing failed";
}
export async function verifiedStop(stop:PlannedStop,kind:"Pickup"|"Delivery"){
  if(!stopUsable(stop)) throw new RoadLookupError(kind==="Pickup"?"Pickup stop missing":"Delivery stop missing");
  try { return { point: await geocodeStop(stop), cityLevel: !stop.coordinate && !stop.street }; }
  catch(error){
    const provider=providerIssue(error);
    if(provider)throw new RoadLookupError(provider);
    const unmatched=error instanceof Error && error.message==="Stop could not be verified";
    // An unverified street is never an exact stop. Resolve only its explicit
    // city/state for an approximate overview, never a driver location.
    if (unmatched && stop.street && stop.city && stop.state && !stop.coordinate) {
      try {
        const point = await geocodeStop({city:stop.city,state:stop.state,street:"",zip:""});
        return {point, cityLevel:true};
      } catch (cityError) {
        const issue = providerIssue(cityError);
        if (issue) throw new RoadLookupError(issue);
        if (!(cityError instanceof Error && cityError.message === "Stop could not be verified")) {
          throw new RoadLookupError(kind==="Pickup"?"Pickup lookup failed":"Delivery lookup failed");
        }
      }
    }
    throw new RoadLookupError(kind==="Pickup"?(unmatched?"Pickup address not verified":"Pickup lookup failed"):(unmatched?"Delivery address not verified":"Delivery lookup failed"));
  }
}
export async function requestPlannedRoad(origin: PlannedStop, destination: PlannedStop): Promise<PlannedRoad> {
  const [pickup,delivery] = await Promise.all([verifiedStop(origin,"Pickup"),verifiedStop(destination,"Delivery")]);
  const a = pickup.point, b = delivery.point;
  if (Math.hypot(a[0]-b[0],a[1]-b[1]) < 0.00001) throw new RoadLookupError("Same stop coordinates");
  try{return {points:await requestStadiaPreviewRoute(a,b),cityLevel:pickup.cityLevel || delivery.cityLevel};}
  catch(error){throw new RoadLookupError(providerIssue(error)??"Road routing failed");}
}
/** Distance along the actual planned road, never along a straight city corridor. */
export function roadProgress(points: readonly RouteCoordinate[], fix: RouteCoordinate): number | undefined {
  const scale = 69 * Math.cos(fix[0]*Math.PI/180);
  let total=0, nearest=Infinity, along=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1], b=points[i];
    const x=(a[1]-fix[1])*scale, y=(a[0]-fix[0])*69;
    const dx=(b[1]-a[1])*scale, dy=(b[0]-a[0])*69;
    const length=Math.hypot(dx,dy);
    if (!length) continue;
    const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(length*length)));
    const distance=Math.hypot(x+t*dx,y+t*dy);
    if(distance<nearest){nearest=distance;along=total+t*length;}
    total+=length;
  }
  // More than two miles from the road is a detour, not a projected live position.
  return total>0 && nearest<=2 ? Math.max(0,Math.min(99,Math.round(along/total*100))) : undefined;
}

