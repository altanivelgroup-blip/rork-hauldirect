import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { RouteCoordinate } from "@/lib/tracking/stadiaPreviewRoute";
import type { PlannedRoad } from "@/lib/tracking/stadiaLiveRoad";
import { roadProgress } from "@/lib/tracking/stadiaLiveRoad";
import { statusOf, transportMoving } from "@/lib/tracking/model";
import type { TrackingRow } from "@/lib/tracking/model";
import type { Lang } from "@/lib/fleet-i18n";
import { US_STATES } from "@/lib/tracking/usStates";
import { overviewPoint, plannedStopPoint, usableTileResponse } from "@/lib/tracking/overviewGeometry";

// Original Shipper Center geographic fallback and satellite geometry.
// Only actual device fixes can receive GPS markers or a progress overlay.
const tile=(z:number,x:number,y:number)=>`https://tiles.stadiamaps.com/tiles/alidade_satellite/${z}/${x}/${y}.jpg`;
function world([lat,lon]:RouteCoordinate) {
  const a=Math.max(-85,Math.min(85,lat))*Math.PI/180;
  return {x:(lon+180)/360,y:(1-Math.asinh(Math.tan(a))/Math.PI)/2};
}
type Item={row:TrackingRow;road?:PlannedRoad};
const action="rounded-lg border border-hd-gold/40 bg-[#141A24]/95 px-3 py-2 text-xs font-semibold text-hd-gold-hi";
let probe:Promise<boolean>|undefined;
function verifySatellite(){
  return probe??=fetch(tile(3,1,3),{credentials:"omit",referrerPolicy:"strict-origin-when-cross-origin"})
    .then(usableTileResponse).catch(()=>false);
}
function CheckedTile({url,left,top,onDenied}:{url:string;left:number;top:number;onDenied:()=>void}){
  const [src,setSrc]=useState("");
  const denied=useRef(onDenied);denied.current=onDenied;
  useEffect(()=>{
    const controller=new AbortController();let objectUrl="",active=true;
    setSrc("");
    void fetch(url,{signal:controller.signal,credentials:"omit",referrerPolicy:"strict-origin-when-cross-origin"})
      .then(async r=>{if(!usableTileResponse(r))throw Error("Satellite unavailable");return r.blob()})
      .then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setSrc(objectUrl)}})
      .catch(()=>{if(active&&!controller.signal.aborted)denied.current()});
    return()=>{active=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)};
  },[url]);
  return src?<img alt="" src={src} draggable={false} onError={()=>denied.current()} style={{position:"absolute",left,top,width:256,height:256}}/>:null;
}
export function TrackingMap({items,selected,onSelect,lang,wide=false}:{items:Item[];selected:string;onSelect:(key:string)=>void;lang:Lang;wide?:boolean}) {
  const t=(en:string,es:string)=>lang==="es"?es:en;
  const root=useRef<HTMLDivElement>(null), drag=useRef<{x:number;y:number}|null>(null);
  const [size,setSize]=useState({w:800,h:480}),[zoom,setZoom]=useState(0),[pan,setPan]=useState({x:0,y:0}),[tiles,setTiles]=useState<boolean>(),[full,setFull]=useState(false);
  const reset=()=>{setZoom(0);setPan({x:0,y:0});};
  useEffect(()=>{const el=root.current;if(!el)return;const ro=new ResizeObserver(()=>setSize({w:Math.max(1,el.clientWidth),h:Math.max(1,el.clientHeight)}));ro.observe(el);return()=>ro.disconnect();},[]);
  useEffect(()=>{let active=true;void verifySatellite().then(ok=>{if(active)setTiles(ok)});return()=>{active=false}},[]);
  useEffect(()=>{reset()},[selected,tiles]);
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setFull(false)};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)},[]);
  const stops=(it:Item)=>{const pts=it.road?.points;return pts?.length?[{point:pts[0],estimate:it.road!.cityLevel},{point:pts[pts.length-1],estimate:it.road!.cityLevel}]:[plannedStopPoint(it.row.pickup),plannedStopPoint(it.row.delivery)]};
  const pts=(it:Item):RouteCoordinate[]=>[...(it.road?.points??[]),...stops(it).flatMap(p=>p?[p.point]:[]),...(it.row.fix?[[it.row.fix.lat,it.row.fix.lng] as RouteCoordinate]:[])];
  const focused=items.filter(i=>i.row.key===selected), bounds=(focused.length?focused:items).flatMap(pts);
  const points=bounds.length?bounds:[[49,-125],[26,-67]] as RouteCoordinate[];
  const coords=points.map(world);let left=1,right=0,top=1,bottom=0;for(const c of coords){left=Math.min(left,c.x);right=Math.max(right,c.x);top=Math.min(top,c.y);bottom=Math.max(bottom,c.y)}
  const {w,h}=size, fit=Math.min(Math.max(w-90,100)/Math.max(1e-7,right-left),Math.max(h-100,100)/Math.max(1e-7,bottom-top));
  const z=Math.max(2,Math.min(17,Math.min(10,Math.floor(Math.log2(Math.max(1,fit/256))))+zoom)),scale=256*2**z,ox=Math.round((left+right)*scale/2-w/2-pan.x),oy=Math.round((top+bottom)*scale/2-h/2-pan.y);
  const project=(p:RouteCoordinate)=>{if(!tiles)return overviewPoint(p);const v=world(p);return{x:v.x*scale-ox,y:v.y*scale-oy}};
  const base=[];
  if(tiles)for(let y=Math.max(0,Math.floor(oy/256));y<Math.min(2**z,(oy+h)/256);y++)for(let x=Math.max(0,Math.floor(ox/256));x<Math.min(2**z,(ox+w)/256);x++){
    const url=tile(z,x,y);base.push(<CheckedTile key={url} url={url} left={x*256-ox} top={y*256-oy} onDenied={()=>setTiles(false)}/>)
  }
  function down(e:ReactPointerEvent<SVGSVGElement>){if(!tiles)return;drag.current={x:e.clientX-pan.x,y:e.clientY-pan.y};e.currentTarget.setPointerCapture(e.pointerId)}
  const mapClass=full?"fixed inset-0 z-50 overflow-hidden bg-[#121A25]":"relative overflow-hidden rounded-xl border border-hd-gold/25 bg-[#121A25] "+(wide?"h-[370px] sm:h-[min(56vh,550px)]":"h-[420px] sm:h-[520px]");
  return <div ref={root} className={mapClass}>
    <style>{'@media(prefers-reduced-motion:no-preference){@keyframes hdGpsRing{from{transform:scale(.8);opacity:.9}to{transform:scale(1.9);opacity:0}}.hdGpsPulse{animation:hdGpsRing 2s ease-out infinite}}'}</style>
    {base}
    <svg width="100%" height="100%" viewBox={tiles?undefined:"-15 -15 1030 630"} preserveAspectRatio="xMidYMid meet" style={{position:"absolute",inset:0,touchAction:tiles?"none":"auto",cursor:tiles?"grab":"default"}} onPointerDown={down} onPointerMove={e=>{if(drag.current)setPan({x:e.clientX-drag.current.x,y:e.clientY-drag.current.y})}} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
      {!tiles&&US_STATES.filter(s=>s.name!=="Puerto Rico").map(state=><path key={state.name} d={state.d} fill="#344657" stroke="#647687" strokeWidth=".8"/>)}
      {items.map(it=>{
        const {row,road}=it,status=statusOf(row),live=["moving","stopped","unknown"].includes(status),color=status==="moving"?"#36dc83":status==="stopped"?"#f6bf56":status==="unknown"?"#55b9df":"#8f9bac",fix=row.fix;
        // Do not join across out-of-range geometry in the overview.
        let pen=false;const d=road?.points.map(p=>{const v=project(p);if(!v){pen=false;return""}const cmd=pen?"L":"M";pen=true;return cmd+v.x.toFixed(1)+" "+v.y.toFixed(1)}).join(" ");
        const progress=fix&&live&&road&&transportMoving(row)&&road.points.every(p=>!!project(p))?roadProgress(road.points,[fix.lat,fix.lng]):undefined;
        const pin=fix?project([fix.lat,fix.lng]):undefined;
        const planned=stops(it);
        return <g key={row.key} role="button" tabIndex={0} aria-label={row.reference} onPointerDown={e=>e.stopPropagation()} onClick={()=>{onSelect(row.key);if(full)setFull(false)}} onKeyDown={e=>{if(e.key==="Enter"){onSelect(row.key);if(full)setFull(false)}}} style={{cursor:"pointer"}}>
          <title>{row.reference} · {row.vehicle}</title>
          {d?.trim()&&<><path d={d} stroke="#0A0C10" strokeWidth={7} fill="none" opacity=".8"/><path d={d} stroke="#D7B259" strokeWidth={3.5} strokeDasharray="8 7" fill="none"/>{progress!==undefined&&<path d={d} pathLength={100} stroke="#36dc83" strokeWidth={5} strokeDasharray={progress+" "+(100-progress)} fill="none"/>}</>}
          {planned.map((p,i)=>{const v=p&&project(p.point);if(!v||!p)return null;return <g key={i} transform={`translate(${v.x} ${v.y})`}><title>{row.reference} · {i?t("Delivery","Entrega"):t("Pickup","Recogida")}{p.estimate?t(" (city estimate)"," (ciudad estimada)"):""}</title><rect x="-4.5" y="-4.5" width="9" height="9" transform="rotate(45)" fill="#121A25" stroke="#E8C979" strokeWidth="2.5"/>{row.key===selected&&!pin&&i===0&&<text y="-13" textAnchor="middle" fill="#E8C979" stroke="#121A25" strokeWidth="3" paintOrder="stroke" fontSize="12" fontWeight="bold">{row.reference}</text>}</g>})}
          {pin&&<g transform={`translate(${pin.x} ${pin.y})`}><title>{row.reference} · {live?t("Current GPS","GPS actual"):t("Last known GPS","Último GPS")}</title>{live&&<circle r="12" className="hdGpsPulse" stroke={color} strokeWidth="3" fill="none"/>}<circle r={row.key===selected?10:8} fill={color} stroke="#fff" strokeWidth={2}/>{row.key===selected&&<text y={-18} fill="white" fontSize={12} textAnchor="middle" fontWeight="bold" stroke="#111" strokeWidth={4} paintOrder="stroke">{row.reference}</text>}</g>}
        </g>
      })}
    </svg>
    <div className="absolute left-3 top-3 max-w-[68%] rounded-lg bg-[#0A0C10]/90 p-2 text-xs">
      {tiles===true?"STADIA":tiles===false?t("Overview · Satellite unavailable","Vista general · Satélite no disponible"):t("Overview · Checking satellite…","Vista general · Verificando satélite…")}
      <p className="mt-1 text-[#C7CCD3]">{t("Gold diamonds: planned stops (city estimates if needed)","Rombos dorados: paradas planificadas (estimadas si es necesario)")}</p>
      <p className="mt-1 text-[#C7CCD3]">{t("Pulsing: live GPS · Gray: last known fix","Pulso: GPS actual · Gris: último GPS")}</p>
      {!bounds.length&&<p className="mt-1">{t("No known stops or GPS yet.","Sin paradas conocidas ni GPS.")}</p>}
    </div>
    <div className="absolute right-3 top-3 grid gap-1"><button type="button" className={action} onClick={()=>setFull(v=>!v)}>{full?t("Close","Cerrar"):t("Expand","Ampliar")}</button>{tiles&&<><button type="button" aria-label="Zoom in" className={action} onClick={()=>setZoom(v=>Math.min(12,v+1))}>+</button><button type="button" aria-label="Zoom out" className={action} onClick={()=>setZoom(v=>Math.max(-8,v-1))}>−</button><button type="button" className={action} onClick={reset}>{t("Fit","Centrar")}</button></>}</div>
    {tiles&&<div className="absolute bottom-0 right-0 bg-black/80 p-1 text-[10px] text-white">© CNES, Distribution Airbus DS, © Airbus DS, © PlanetObserver (Contains Copernicus Data) | <a href="https://stadiamaps.com/" target="_blank" rel="noreferrer">© Stadia Maps</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></div>}
  </div>
}
