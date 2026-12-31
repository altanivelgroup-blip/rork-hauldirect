import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import type { Auth, User } from "firebase/auth";
import { describe, expect, it, vi } from "vitest";
import { isoDate, formatPickupDate } from "@/lib/transport-request";
import { localizedScheduleStatus } from "@/lib/operator-i18n";

const { language } = vi.hoisted(() => ({language: {value: "en"}}));
vi.mock("@/components/hd/operator-chrome", () => ({
  useOperatorLanguage: () => language.value,
  OperatorWorkspace: ({children}: {children: ReactNode}) => <main>{children}</main>,
  OperatorGate: () => null,
}));
vi.mock("@/lib/config.functions", () => ({getPublicConfig: vi.fn()}));
vi.mock("@tanstack/react-router", () => ({createFileRoute: () => (options: unknown) => options, Link: ({children}: {children: ReactNode}) => <a>{children}</a>}));
import { ScheduleDesk } from "@/routes/operator/schedule";
import { DriversDesk } from "@/routes/operator/drivers";

const session = {user: {} as User, auth: {} as Auth, email:"owner@example.test"};
function render(lang: "en"|"es", page: "schedule"|"drivers") {
  language.value=lang;
  const client=new QueryClient({defaultOptions:{queries:{staleTime: Infinity}}});
  const date=isoDate(new Date());
  client.setQueryData(["operator-schedule",date],{dailyCapacity:4,days:[{date,state:"open",confirmedCount:0,pendingCount:1,blocked:false,reason:"",jobs:[]}]});
  client.setQueryData(["operator-drivers"],{drivers:[{id:"driver1",name:"Sample Driver",email:"driver@example.test",active:true}]});
  return renderToStaticMarkup(<QueryClientProvider client={client}>{page==="schedule"?<ScheduleDesk {...session}/>:<DriversDesk {...session}/>}</QueryClientProvider>);
}
describe("dispatcher bilingual pages",()=>{
  it("renders Spanish schedule headings, capacity, date, states and actions",()=>{
    const html=render("es","schedule");
    for(const text of ["DESPACHO","Agenda","Cargas por día","Guardar","Disponible","confirmadas","solicitadas","ESTE DÍA","Bloquear día","No hay recogidas confirmadas","Asignarme un trabajo"]) expect(html).toContain(text);
    expect(html).not.toContain("Loads per day"); expect(html).not.toContain("Assign a job to me");
  });
  it("preserves English schedule",()=>{
    const html=render("en","schedule");
    for(const text of ["DISPATCH","Schedule","Loads per day","Save","Open","confirmed","THIS DAY","Block day","Assign a job to me"]) expect(html).toContain(text);
  });
  it("renders Spanish driver rows, form, and actions without changing names or email",()=>{
    const html=render("es","drivers");
    for(const text of ["Conductores","Equipo sin configurar","Activo","Desactivar","Agregar conductor","Nombre","Correo electrónico","Contraseña inicial","Teléfono","Transportista","Camión","Remolque","Sample Driver","driver@example.test"]) expect(html).toContain(text);
    expect(html).not.toContain("Initial password");expect(html).not.toContain("Deactivate");
  });
  it("preserves English driver page",()=>{
    const html=render("en","drivers");
    for(const text of ["Drivers","Equipment not set","Active","Deactivate","Add a driver","Initial password","Carrier","Truck","Trailer","Sample Driver"]) expect(html).toContain(text);
  });
  it("localizes calendar dates and status codes while preserving default English format",()=>{
    expect(formatPickupDate("2026-12-31","long","es")).toMatch(/dic/i);
    expect(formatPickupDate("2027-01-02","short","es")).toMatch(/ene/i);
    expect(formatPickupDate("2026-12-31")).toBe(formatPickupDate("2026-12-31","long","en"));
    expect(["confirmed","picked_up","in_transit","delivered","cancelled"].map(localizedScheduleStatus)).toEqual(["Confirmado","Recogido","En tránsito","Entregado","Cancelado"]);
  });
});
