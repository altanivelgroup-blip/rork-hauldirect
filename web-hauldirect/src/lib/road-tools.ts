import type { FleetLoad } from "@/lib/fleet";

export type MapProvider = "google" | "apple" | "waze";
export function stopAddress(load: FleetLoad, stop: "pickup" | "delivery") {
  return (stop === "pickup" ? [load.originStreet,load.originCity,load.originState,load.originZip] : [load.destStreet,load.destCity,load.destState,load.destZip]).filter(Boolean).join(", ");
}
export function navigationUrl(provider: MapProvider, address: string): string | null {
  if (!address.trim()) return null;
  const q = encodeURIComponent(address.trim());
  switch(provider) {
    case "google": return "https://www.google.com/maps/dir/?api=1&destination="+q+"&travelmode=driving";
    case "apple": return "https://maps.apple.com/?daddr="+q+"&dirflg=d";
    case "waze": return "https://waze.com/ul?q="+q+"&navigate=yes";
  }
}
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[,\s]+/g," ");
export function laneMatches(load:FleetLoad,from:string,to:string) {
  const matches=(place:string,query:string)=>normalize(query).split(" ").filter(Boolean).every(term=>normalize(place).includes(term));
  return matches(load.originCity+" "+load.originState,from)&&matches(load.destCity+" "+load.destState,to);
}
export type BackhaulQuote={id:string;pickup:string;delivery:string;pay:number;loaded:number;empty:number};
export function quoteRPM(quote:BackhaulQuote): number | null {
  if (!quote.pickup.trim()||!quote.delivery.trim()||![quote.pay,quote.loaded,quote.empty].every(Number.isFinite)||quote.pay<=0||quote.loaded<=0||quote.empty<0) return null;
  return quote.pay/(quote.loaded+quote.empty);
}
export function rankQuotes(quotes:BackhaulQuote[],returnFrom:string,returnTo:string) {
  const score=(q:BackhaulQuote)=>(normalize(returnFrom)&&normalize(q.pickup).includes(normalize(returnFrom))?1:0)+(normalize(returnTo)&&normalize(q.delivery).includes(normalize(returnTo))?1:0);
  return [...quotes].filter(q=>quoteRPM(q)!==null).sort((a,b)=>score(b)-score(a)||(quoteRPM(b)??0)-(quoteRPM(a)??0));
}
